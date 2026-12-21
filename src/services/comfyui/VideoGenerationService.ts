/**
 * Video Generation Service
 *
 * Orchestrates AI video generation via ComfyUI using open-source models:
 * - Wan 2.6 (Alibaba, Apache 2.0) — text-to-video + image-to-video
 * - LTX-2.3 (Lightricks, Apache 2.0) — text-to-video, near real-time
 *
 * Requires ComfyUI extensions:
 *   ComfyUI-WanVideoWrapper: https://github.com/kijai/ComfyUI-WanVideoWrapper
 *   ComfyUI-LTXVideo:        https://github.com/Lightricks/ComfyUI-LTXVideo
 *   ComfyUI-VideoHelperSuite: https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite
 */

import { BrowserWindow, app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { v4 as uuidv4 } from 'uuid'
import { comfyuiService } from './ComfyUIService'
import { databaseService, GeneratedVideo, VideoModel } from '../database/DatabaseService'
import {
  createWanT2VWorkflow,
  createWanI2VWorkflow,
  WanVideoOptions,
  WanLoraConfig,
  WAN_NODES,
  WAN_T2V_SAVE_NODE_ID,
  WAN_I2V_SAVE_NODE_ID,
} from './WanVideoWorkflow'
import {
  createLTXVideoWorkflow,
  createLTXImageToVideoWorkflow,
  LTXVideoOptions,
  LTXImageToVideoOptions,
  LTX_NODES,
  LTX_SAVE_NODE_ID,
} from './LTXVideoWorkflow'
import { CameraMove, CAMERA_ATI_NODE } from './CameraControlWorkflow'
import { checkWorkflowAgainstComfy, describeSchemaProblems, type WorkflowNodes } from './nodeSchema'
import { COMFY_RESTARTED_MESSAGE } from '../../shared/studio'
import type { ComfyUIWorkflow } from './ComfyUIService'

export interface TextToVideoOptions {
  model: VideoModel
  width?: number
  height?: number
  numFrames?: number
  fps?: number
  steps?: number
  guidanceScale?: number
  seed?: number
  teaCache?: boolean
  modelName?: string
  loras?: WanLoraConfig[]         // chained onto the diffusion model before sampling
  enableVaeTiling?: boolean       // required at 720p+ to avoid VRAM OOM during decode
  cameraMoves?: CameraMove[]      // Wan only, and only honored at numFrames === 81
  referenceImage?: string         // T2V only ("character lock") — base64 PNG/JPEG, uploaded then passed to WanVideoVACEEncode (Wan) or LTXVAddGuide (LTX)
  sourceVideoPath?: string        // Wan T2V only (video-to-video style transfer) — local file path, uploaded then passed to WanVideoVACEEncode's input_frames
}

export interface ImageToVideoOptions extends TextToVideoOptions {
  motionStrength?: number
}

export interface VideoGenerationProgress {
  promptId: string
  status: 'queued' | 'running' | 'completed' | 'error'
  currentStep?: number
  totalSteps?: number
  currentNode?: string
  error?: string
}

export interface VideoModelStatus {
  wan: {
    t2v: boolean
    i2v: boolean
    lora: boolean
    camera: boolean
    reference: boolean
    missingNodes: string[]
  }
  ltx: {
    t2v: boolean
    i2v: boolean
    reference: boolean
    missingNodes: string[]
  }
  vhs: boolean
  vramWarning?: string
}

export type VideoErrorCode =
  | 'comfy-restarted'
  | 'comfy-offline'
  | 'schema-mismatch'
  | 'upload-failed'
  | 'rejected'
  | 'failed'
  | 'timeout'

export type VideoRunResult =
  | { ok: true; video: GeneratedVideo; promptId: string; warnings: string[]; durationMs: number; numFrames: number }
  | { ok: false; error: string; errorCode?: VideoErrorCode }

interface VideoRunSpec {
  workflow: ComfyUIWorkflow
  saveNodeId: string
  /** For messages: "Wan image-to-video graph". */
  label: string
  family: 'wan' | 'ltx'
  prompt: string
  negativePrompt: string
  model: VideoModel
  fps: number
  width: number
  height: number
  numFrames: number
  options: TextToVideoOptions | ImageToVideoOptions
  workflowSeed?: number
}

/**
 * Wan 2.1 14B settings that are safe on this class of machine (RTX 4080 SUPER 16 GB,
 * 32 GB RAM, Comfy Desktop in --lowvram). See jobs\README.md and CHANGELOG.md.
 *
 * - blocksToSwap 20: about 8 GB of the 15.4 GB model on the GPU; sampling fit in VRAM.
 * - numFrames 49 by default (81 at most for jobs): ~3 s at 16 fps and far shorter runs.
 * - VAE tiling always on: the decode and the I2V encode then fit beside other work.
 * - offloadAfterSampling false: the 2026-12-13 crash ("Windows fatal exception: access
 *   violation" in offload_transformer) came when the sampler moved the GPU half of the
 *   model (~8 GB) back into RAM after the last step and Windows ran out of commit (event
 *   26, "Virtual Memory Minimum Too Low", at the same second). Leaving it on the GPU and
 *   asking ComfyUI to free memory after the run (POST /free) avoids that spike.
 */
export const WAN_SAFE_DEFAULTS = {
  width: 832,
  height: 480,
  numFrames: 49,
  maxFrames: 81,
  fps: 16,
  steps: 25,
  blocksToSwap: 20,
  enableVaeTiling: true,
  offloadAfterSampling: false,
} as const

/** Below this much free RAM before a Wan run, ForgeUI warns. */
const WAN_MIN_FREE_RAM = 16 * 1024 ** 3
/** How long a Wan run waits for ComfyUI to finish other people's jobs before queueing anyway. */
const WAN_IDLE_WAIT_MS = 30 * 60 * 1000
/** Longest a video may take once queued. Wan 81 frames at ~56 s/step x 30 steps is ~30 min. */
const VIDEO_TIMEOUT_MS = { wan: 75 * 60 * 1000, ltx: 30 * 60 * 1000 } as const

function wanSafeOptions(options: TextToVideoOptions): Pick<
  WanVideoOptions,
  'width' | 'height' | 'numFrames' | 'fps' | 'steps' | 'blocksToSwap' | 'enableVaeTiling' | 'offloadAfterSampling'
> {
  return {
    width: options.width ?? WAN_SAFE_DEFAULTS.width,
    height: options.height ?? WAN_SAFE_DEFAULTS.height,
    numFrames: options.numFrames ?? WAN_SAFE_DEFAULTS.numFrames,
    fps: options.fps ?? WAN_SAFE_DEFAULTS.fps,
    steps: options.steps ?? WAN_SAFE_DEFAULTS.steps,
    blocksToSwap: WAN_SAFE_DEFAULTS.blocksToSwap,
    // Always tiled on this machine, whatever the preset asked for.
    enableVaeTiling: true,
    offloadAfterSampling: WAN_SAFE_DEFAULTS.offloadAfterSampling,
  }
}

function findSeed(prompt: Record<string, any>): number | undefined {
  for (const node of Object.values(prompt)) {
    const seed = node?.inputs?.seed
    if (typeof seed === 'number') return seed
  }
  return undefined
}

class VideoGenerationService {
  private mainWindow: BrowserWindow | null = null
  private videoCacheDir: string = ''
  private videoChain: Promise<unknown> = Promise.resolve()
  /** Poll interval while waiting for ComfyUI to go idle (tests shorten it). */
  idlePollMs = 5000
  /** Pause after POST /free before checking free RAM (tests shorten it). */
  freeSettleMs = 3000

  setMainWindow(window: BrowserWindow) {
    this.mainWindow = window
  }

  /** Expose the cache dir so DirectorService can stitch shot files together. */
  getVideoCacheDir(): string {
    return this.videoCacheDir
  }

  initialize() {
    const userDataPath = app.getPath('userData')
    this.videoCacheDir = path.join(userDataPath, 'videos')
    if (!fs.existsSync(this.videoCacheDir)) {
      fs.mkdirSync(this.videoCacheDir, { recursive: true })
    }
  }

  /**
   * Check which video model extensions are available in ComfyUI.
   * Probes /object_info/{NodeName} endpoints to verify node availability.
   */
  async checkVideoModels(): Promise<VideoModelStatus> {
    const baseUrl = comfyuiService.getBaseUrl()
    const status: VideoModelStatus = {
      wan: { t2v: false, i2v: false, lora: false, camera: false, reference: false, missingNodes: [] },
      ltx: { t2v: false, i2v: false, reference: false, missingNodes: [] },
      vhs: false,
    }

    // ComfyUI's /object_info/<name> endpoint returns HTTP 200 with an empty `{}` body
    // for a node type that doesn't exist — it does NOT 404. Checking resp.ok alone
    // reports every node as "available" regardless of whether the extension providing
    // it is actually installed, so the body must be parsed and the node name confirmed
    // present as a key.
    const checkNode = async (nodeName: string): Promise<boolean> => {
      try {
        const resp = await fetch(`${baseUrl}/object_info/${nodeName}`, { signal: AbortSignal.timeout(5000) })
        if (!resp.ok) return false
        const data = await resp.json()
        return !!data && typeof data === 'object' && nodeName in data
      } catch {
        return false
      }
    }

    // Check VHS
    status.vhs = await checkNode(WAN_NODES.videoOutput)

    // Check Wan nodes (actual node names from ComfyUI-WanVideoWrapper)
    const wanModelLoader = await checkNode(WAN_NODES.modelLoader)
    const wanVAELoader = await checkNode(WAN_NODES.vaeLoader)
    const wanT5Loader = await checkNode(WAN_NODES.t5Loader)
    const wanTextEncode = await checkNode(WAN_NODES.textEncode)
    const wanEmptyEmbeds = await checkNode(WAN_NODES.emptyEmbeds)
    const wanSampler = await checkNode(WAN_NODES.sampler)
    const wanDecode = await checkNode(WAN_NODES.decode)
    const wanI2VEncode =
      (await checkNode(WAN_NODES.i2vEncode)) &&
      (await checkNode(WAN_NODES.clipVisionEncode)) &&
      (await checkNode(WAN_NODES.clipVisionLoader))

    const wanCoreReady = wanModelLoader && wanVAELoader && wanT5Loader && wanTextEncode && wanSampler && wanDecode && status.vhs
    status.wan.t2v = wanCoreReady && wanEmptyEmbeds
    status.wan.i2v = wanCoreReady && wanI2VEncode
    status.wan.lora = await checkNode(WAN_NODES.loraSelect)
    status.wan.camera = await checkNode(CAMERA_ATI_NODE)
    status.wan.reference = await checkNode(WAN_NODES.vaceEncode)

    const wanMissing = [
      !wanModelLoader && WAN_NODES.modelLoader,
      !wanVAELoader && WAN_NODES.vaeLoader,
      !wanT5Loader && WAN_NODES.t5Loader,
      !wanTextEncode && WAN_NODES.textEncode,
      !wanSampler && WAN_NODES.sampler,
      !wanDecode && WAN_NODES.decode,
      !status.vhs && WAN_NODES.videoOutput,
    ].filter(Boolean) as string[]
    status.wan.missingNodes = wanMissing

    // Check LTX's custom nodes (native KSampler/UNETLoader/CLIPLoader/VAELoader/VAEDecode
    // ship with ComfyUI itself, so only the LTX-specific extension nodes need probing).
    const ltxConditioning = await checkNode(LTX_NODES.conditioning)
    const ltxModelSampling = await checkNode(LTX_NODES.modelSampling)
    const ltxEmptyLatent = await checkNode(LTX_NODES.emptyLatent)
    const ltxImgToVideo = await checkNode(LTX_NODES.imgToVideo)
    const ltxAddGuide = await checkNode(LTX_NODES.addGuide)

    status.ltx.t2v = ltxConditioning && ltxModelSampling && ltxEmptyLatent && status.vhs
    status.ltx.i2v = ltxConditioning && ltxModelSampling && ltxImgToVideo && status.vhs
    status.ltx.reference = status.ltx.t2v && ltxAddGuide

    const ltxMissing = [
      !ltxConditioning && LTX_NODES.conditioning,
      !ltxModelSampling && LTX_NODES.modelSampling,
      !ltxEmptyLatent && LTX_NODES.emptyLatent,
      !ltxImgToVideo && LTX_NODES.imgToVideo,
      !status.vhs && LTX_NODES.videoOutput,
    ].filter(Boolean) as string[]
    status.ltx.missingNodes = ltxMissing

    // Check VRAM (warn if < 10GB free — Ollama contention risk)
    try {
      const sysResp = await fetch(`${baseUrl}/system_stats`, { signal: AbortSignal.timeout(3000) })
      if (sysResp.ok) {
        const sysData = await sysResp.json()
        const freeVram = sysData?.devices?.[0]?.vram_free ?? null
        if (freeVram !== null && freeVram < 10 * 1024 * 1024 * 1024) {
          const freeGB = (freeVram / (1024 ** 3)).toFixed(1)
          status.vramWarning = `Only ${freeGB}GB VRAM free. Wan 2.6 needs ~10GB+. Close other GPU apps (e.g. Ollama) before generating.`
        }
      }
    } catch {
      // Non-critical: silently ignore
    }

    return status
  }

  /**
   * Generate a video from a text prompt. Returns null on failure; the reason goes out as a
   * 'video:progress' error first (the Video tab shows it). See generateTextToVideoDetailed.
   */
  async generateTextToVideo(
    prompt: string,
    negativePrompt: string,
    options: TextToVideoOptions
  ): Promise<GeneratedVideo | null> {
    const result = await this.generateTextToVideoDetailed(prompt, negativePrompt, options)
    return result.ok ? result.video : null
  }

  /** Generate a video from an image. Returns null on failure, like generateTextToVideo. */
  async generateImageToVideo(
    prompt: string,
    negativePrompt: string,
    initImageBase64: string,
    options: ImageToVideoOptions
  ): Promise<GeneratedVideo | null> {
    const result = await this.generateImageToVideoDetailed(prompt, negativePrompt, initImageBase64, options)
    return result.ok ? result.video : null
  }

  /** Text to video, with the reason when it fails. */
  async generateTextToVideoDetailed(
    prompt: string,
    negativePrompt: string,
    options: TextToVideoOptions
  ): Promise<VideoRunResult> {
    const id = uuidv4()
    return this.exclusive(async () => {
      const { model } = options
      const clientId = comfyuiService.getClientId()

      // Reference image ("character lock") is T2V only (Wan via WanVideoVACEEncode, LTX
      // via LTXVAddGuide) — see WanVideoWorkflow.ts / LTXVideoWorkflow.ts for why neither
      // composes with I2V's own image-to-video encoding.
      let referenceImageFilename: string | undefined
      if (options.referenceImage) {
        const uploaded = await comfyuiService.uploadImage(options.referenceImage, `video_reference_${Date.now()}.png`)
        if (!uploaded) return this.fail(id, 'Could not upload the reference image to ComfyUI.', 'upload-failed')
        referenceImageFilename = uploaded
      }

      // Source video (video-to-video style transfer) is Wan T2V only — see
      // WanVideoWorkflow.ts's appendReferenceImageEmbeds.
      let sourceVideoFilename: string | undefined
      if (options.sourceVideoPath && model !== 'ltx-t2v') {
        const uploaded = await comfyuiService.uploadVideo(options.sourceVideoPath)
        if (!uploaded) return this.fail(id, 'Could not upload the source video to ComfyUI.', 'upload-failed')
        sourceVideoFilename = uploaded
      }

      if (model === 'ltx-t2v') {
        const ltxOpts: LTXVideoOptions = {
          width: options.width ?? 768,
          height: options.height ?? 512,
          numFrames: options.numFrames ?? 121,
          fps: options.fps ?? 24,
          steps: options.steps ?? 30,
          cfg: options.guidanceScale ?? 3.0,
          seed: options.seed,
          modelName: options.modelName,
          enableVaeTiling: options.enableVaeTiling,
          loras: options.loras,
          referenceImageFilename,
        }
        return this.runVideo(id, {
          workflow: createLTXVideoWorkflow(prompt, negativePrompt, ltxOpts, clientId),
          saveNodeId: LTX_SAVE_NODE_ID,
          label: 'LTX text-to-video graph',
          family: 'ltx',
          prompt,
          negativePrompt,
          model,
          fps: ltxOpts.fps!,
          width: ltxOpts.width!,
          height: ltxOpts.height!,
          numFrames: ltxOpts.numFrames!,
          options,
        })
      }

      // wan-t2v (default)
      const wanOpts: WanVideoOptions = {
        ...wanSafeOptions(options),
        cfg: options.guidanceScale ?? 6.0,
        shift: 5.0,
        seed: options.seed,
        teaCache: options.teaCache ?? true,
        modelName: options.modelName,
        loras: options.loras,
        cameraMoves: options.cameraMoves,
        referenceImageFilename,
        sourceVideoFilename,
      }
      return this.runVideo(id, {
        workflow: createWanT2VWorkflow(prompt, negativePrompt, wanOpts, clientId),
        saveNodeId: WAN_T2V_SAVE_NODE_ID,
        label: 'Wan text-to-video graph',
        family: 'wan',
        prompt,
        negativePrompt,
        model: 'wan-t2v',
        fps: wanOpts.fps!,
        width: wanOpts.width!,
        height: wanOpts.height!,
        numFrames: wanOpts.numFrames!,
        options,
      })
    })
  }

  /**
   * Image to video, with the reason when it fails.
   * @param initImageBase64 Base64-encoded PNG/JPEG of the init image (a data URL is fine)
   */
  async generateImageToVideoDetailed(
    prompt: string,
    negativePrompt: string,
    initImageBase64: string,
    options: ImageToVideoOptions
  ): Promise<VideoRunResult> {
    const id = uuidv4()
    return this.exclusive(async () => {
      const clientId = comfyuiService.getClientId()

      const initFilename = await comfyuiService.uploadImage(initImageBase64, `video_init_${Date.now()}.png`)
      if (!initFilename) return this.fail(id, 'Could not upload the init image to ComfyUI.', 'upload-failed')

      const model: VideoModel = options.model === 'ltx-i2v' ? 'ltx-i2v' : 'wan-i2v'

      if (model === 'ltx-i2v') {
        const ltxOpts: LTXImageToVideoOptions = {
          width: options.width ?? 768,
          height: options.height ?? 512,
          numFrames: options.numFrames ?? 97,
          fps: options.fps ?? 24,
          steps: options.steps ?? 30,
          cfg: options.guidanceScale ?? 3.0,
          seed: options.seed,
          modelName: options.modelName,
          initImageFilename: initFilename,
          strength: options.motionStrength,
          enableVaeTiling: options.enableVaeTiling,
          loras: options.loras,
        }
        return this.runVideo(id, {
          workflow: createLTXImageToVideoWorkflow(prompt, negativePrompt, ltxOpts, clientId),
          saveNodeId: LTX_SAVE_NODE_ID,
          label: 'LTX image-to-video graph',
          family: 'ltx',
          prompt,
          negativePrompt,
          model,
          fps: ltxOpts.fps!,
          width: ltxOpts.width!,
          height: ltxOpts.height!,
          numFrames: ltxOpts.numFrames!,
          options,
        })
      }

      const wanOpts: WanVideoOptions = {
        ...wanSafeOptions(options),
        cfg: options.guidanceScale ?? 6.0,
        shift: 5.0,
        seed: options.seed,
        initImageFilename: initFilename,
        teaCache: options.teaCache ?? true,
        modelName: options.modelName,
        loras: options.loras,
        cameraMoves: options.cameraMoves,
      }
      return this.runVideo(id, {
        workflow: createWanI2VWorkflow(prompt, negativePrompt, wanOpts, clientId),
        saveNodeId: WAN_I2V_SAVE_NODE_ID,
        label: 'Wan image-to-video graph',
        family: 'wan',
        prompt,
        negativePrompt,
        model,
        fps: wanOpts.fps!,
        width: wanOpts.width!,
        height: wanOpts.height!,
        numFrames: wanOpts.numFrames!,
        options,
      })
    })
  }

  /** ForgeUI runs one video at a time (the Video tab and the job folder share this). */
  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const queued = this.videoChain.then(run, run)
    this.videoChain = queued.catch(() => undefined)
    return queued
  }

  private fail(id: string, error: string, errorCode?: VideoErrorCode): VideoRunResult {
    this.notifyProgress(id, { promptId: id, status: 'error', error })
    return { ok: false, error, ...(errorCode ? { errorCode } : {}) }
  }

  /**
   * Checks the graph against the installed nodes, gets ComfyUI ready (for Wan: frees the
   * models other jobs left in memory), queues the graph, waits for the video and saves it.
   */
  private async runVideo(id: string, run: VideoRunSpec): Promise<VideoRunResult> {
    const startedAt = Date.now()
    const warnings: string[] = []
    const baseUrl = comfyuiService.getBaseUrl()

    // 1. Node-schema check: an input the installed node pack no longer takes would
    //    otherwise be accepted by ComfyUI and fail mid-run.
    const check = await checkWorkflowAgainstComfy(baseUrl, run.workflow.prompt as WorkflowNodes)
    if ('unreachable' in check) {
      return this.fail(id, `Could not reach ComfyUI at ${baseUrl} to check the video nodes: ${check.unreachable}`, 'comfy-offline')
    }
    if (check.problems.length > 0) {
      const message = describeSchemaProblems(check.problems, run.label)
      console.error('[VideoGen]', message)
      return this.fail(id, message, 'schema-mismatch')
    }

    // 2. Wan 14B needs most of this machine's RAM: wait until ComfyUI is idle, then have it
    //    drop what earlier jobs left loaded, so the run does not push Windows out of memory.
    if (run.family === 'wan') {
      const ready = await this.prepareComfyForWan(id)
      warnings.push(...ready.warnings)
    }

    // 3. Queue.
    this.notifyProgress(id, { promptId: id, status: 'queued' })
    const queued = await comfyuiService.queueWorkflow(run.workflow)
    if ('error' in queued) return this.fail(id, queued.error, 'rejected')
    const promptId = queued.promptId
    this.notifyProgress(promptId, { promptId, status: 'queued' })

    // 4. Wait, telling a ComfyUI crash/restart apart from a slow run.
    const outcome = await comfyuiService.waitForVideoFiles(promptId, run.saveNodeId, VIDEO_TIMEOUT_MS[run.family])
    if ('error' in outcome) {
      if (outcome.restarted) {
        const error =
          `${COMFY_RESTARTED_MESSAGE} ComfyUI stopped while it was making this video and lost it ` +
          '(and anything else it had queued). ' +
          (run.family === 'wan'
            ? 'With Wan 14B this is usually Windows running short of system memory (RAM plus page file), not the GPU. '
            : '') +
          'The video was not run again automatically. Generate it again once the ComfyUI light is green.'
        return this.fail(promptId, error, 'comfy-restarted')
      }
      if (run.family === 'wan') void comfyuiService.freeMemory()
      return this.fail(promptId, outcome.error, /^Timed out/.test(outcome.error) ? 'timeout' : 'failed')
    }

    // 5. Give the memory back for the next job (the 14B model alone is ~15 GB).
    if (run.family === 'wan') void comfyuiService.freeMemory()

    const file = outcome.files[0]
    const videoUrl = `${baseUrl}/view?filename=${encodeURIComponent(file.filename)}&subfolder=${encodeURIComponent(file.subfolder || '')}&type=${file.type || 'output'}`
    const { filePath, thumbnailPath } = await this.cacheVideoLocally(videoUrl, id)
    if (!filePath) warnings.push('The video was made but could not be copied into ForgeUI; it is still in ComfyUI\'s output folder.')

    const video: GeneratedVideo = {
      id,
      prompt: run.prompt,
      negativePrompt: run.negativePrompt,
      model: run.model,
      duration: run.numFrames / run.fps,
      width: run.width,
      height: run.height,
      fps: run.fps,
      filePath,
      thumbnailPath,
      videoUrl,
      timestamp: new Date().toISOString(),
      favorite: false,
      tags: [],
      projectId: null,
      metadata: {
        steps: run.options.steps,
        seed: run.workflowSeed ?? findSeed(run.workflow.prompt),
        guidanceScale: run.options.guidanceScale,
        ...('motionStrength' in run.options ? { motionStrength: (run.options as ImageToVideoOptions).motionStrength } : {}),
      },
    }

    databaseService.addVideo(video)
    this.notifyProgress(promptId, { promptId, status: 'completed' })
    return { ok: true, video, promptId, warnings, durationMs: Date.now() - startedAt, numFrames: run.numFrames }
  }

  /**
   * Waits (up to WAN_IDLE_WAIT_MS) until ComfyUI has nothing running or queued, then asks it
   * to unload models and clear its cache. ComfyUI applies that between prompts, so it never
   * interrupts someone else's job; a model a later job needs is just loaded again.
   */
  private async prepareComfyForWan(id: string): Promise<{ warnings: string[] }> {
    const warnings: string[] = []
    const until = Date.now() + WAN_IDLE_WAIT_MS
    let announced = -1
    for (;;) {
      const counts = await comfyuiService.getQueueCounts()
      const busy = counts ? counts.running + counts.pending : 0
      if (busy === 0) break
      if (Date.now() >= until) {
        warnings.push(`ComfyUI still had ${busy} other job(s) after ${Math.round(WAN_IDLE_WAIT_MS / 60000)} min; the video was queued behind them.`)
        break
      }
      if (busy !== announced) {
        announced = busy
        this.notifyProgress(id, { promptId: id, status: 'queued', currentNode: `Waiting for ${busy} other ComfyUI job(s) to finish first` })
      }
      await new Promise((resolve) => setTimeout(resolve, this.idlePollMs))
    }

    if (await comfyuiService.freeMemory()) {
      // ComfyUI frees between prompts; when idle that is right away. Give it a moment.
      await new Promise((resolve) => setTimeout(resolve, this.freeSettleMs))
    }
    const free = await comfyuiService.getFreeRam()
    if (free !== null && free < WAN_MIN_FREE_RAM) {
      const gbFree = (free / 1024 ** 3).toFixed(1)
      const msg = `Only ${gbFree} GB of RAM is free. Wan 14B needs about ${Math.round(WAN_MIN_FREE_RAM / 1024 ** 3)} GB; close other programs if ComfyUI crashes.`
      console.warn('[VideoGen]', msg)
      warnings.push(msg)
    }
    return { warnings }
  }

  /**
   * Download a video from ComfyUI and cache it locally.
   * Also attempts to extract a thumbnail via ffmpeg.
   */
  private async cacheVideoLocally(
    videoUrl: string,
    id: string
  ): Promise<{ filePath: string; thumbnailPath?: string }> {
    const filePath = path.join(this.videoCacheDir, `${id}.mp4`)
    const thumbnailPath = path.join(this.videoCacheDir, `${id}_thumb.png`)

    try {
      const resp = await fetch(videoUrl)
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)

      const buffer = Buffer.from(await resp.arrayBuffer())
      fs.writeFileSync(filePath, buffer)
      console.log('[VideoGen] Cached video to', filePath)

      // Attempt thumbnail extraction via ffmpeg
      const thumb = await this.extractFirstFrame(filePath, thumbnailPath)
      return { filePath, thumbnailPath: thumb ?? undefined }
    } catch (err) {
      console.error('[VideoGen] Failed to cache video locally:', err)
      // Return empty path — UI will use videoUrl as fallback
      return { filePath: '' }
    }
  }

  /**
   * Extract the first frame of a video as a PNG thumbnail using ffmpeg.
   * Fails gracefully if ffmpeg is not on PATH.
   */
  private extractFirstFrame(videoPath: string, outputPath: string): Promise<string | null> {
    return new Promise((resolve) => {
      try {
        const proc = spawn('ffmpeg', [
          '-i', videoPath,
          '-frames:v', '1',
          '-q:v', '2',
          outputPath,
          '-y',
        ], { stdio: 'pipe' })

        proc.on('close', (code) => {
          if (code === 0 && fs.existsSync(outputPath)) {
            resolve(outputPath)
          } else {
            resolve(null)
          }
        })

        proc.on('error', () => resolve(null))

        // Kill if hangs
        setTimeout(() => { proc.kill(); resolve(null) }, 15000)
      } catch {
        resolve(null)
      }
    })
  }

  /**
   * Send a progress update to the renderer via IPC.
   */
  private notifyProgress(promptId: string, progress: VideoGenerationProgress): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('video:progress', { ...progress, promptId })
    }
  }

  /**
   * Probe video metadata (width, height, fps) using ffprobe.
   * Returns defaults if ffprobe is unavailable.
   */
  private probeVideoMetadata(videoPath: string): Promise<{ width: number; height: number; fps: number }> {
    return new Promise((resolve) => {
      try {
        const proc = spawn('ffprobe', [
          '-v', 'error',
          '-select_streams', 'v:0',
          '-show_entries', 'stream=width,height,r_frame_rate',
          '-of', 'csv=p=0',
          videoPath,
        ])

        let output = ''
        proc.stdout.on('data', (data: Buffer) => { output += data.toString() })
        proc.on('close', () => {
          const parts = output.trim().split(',')
          if (parts.length >= 3) {
            const width = parseInt(parts[0]) || 0
            const height = parseInt(parts[1]) || 0
            // r_frame_rate is fraction like "30/1" or "24000/1001"
            const fpsParts = parts[2].split('/')
            const fps = fpsParts.length === 2
              ? Math.round(parseInt(fpsParts[0]) / parseInt(fpsParts[1]))
              : parseInt(parts[2]) || 24
            resolve({ width, height, fps })
          } else {
            resolve({ width: 0, height: 0, fps: 24 })
          }
        })
        proc.on('error', () => resolve({ width: 0, height: 0, fps: 24 }))

        setTimeout(() => { try { proc.kill() } catch {} resolve({ width: 0, height: 0, fps: 24 }) }, 10000)
      } catch {
        resolve({ width: 0, height: 0, fps: 24 })
      }
    })
  }

  /**
   * Upscale a video file from disk.
   * 1. Probes metadata (resolution, fps)
   * 2. Uploads to ComfyUI
   * 3. Runs the upscale workflow
   * 4. Caches result and saves to database
   */
  async upscaleVideo(
    videoPath: string,
    options: { model?: string; scale?: 2 | 4; preserveAudio?: boolean } = {}
  ): Promise<GeneratedVideo | null> {
    const id = uuidv4()
    const promptId = `upscale_${id}`
    const scale = options.scale || 2

    this.notifyProgress(promptId, { promptId, status: 'running', currentNode: 'Probing video metadata...' })

    // Probe source video
    const meta = await this.probeVideoMetadata(videoPath)
    console.log('[VideoGen] Source video metadata:', meta)

    this.notifyProgress(promptId, { promptId, status: 'running', currentNode: 'Uploading video to ComfyUI...' })

    // Upload to ComfyUI
    console.log('[VideoGen] Uploading video:', videoPath)
    const uploadedFilename = await comfyuiService.uploadVideo(videoPath)
    if (!uploadedFilename) {
      console.error('[VideoGen] Video upload failed for:', videoPath)
      this.notifyProgress(promptId, { promptId, status: 'error', error: 'Failed to upload video to ComfyUI' })
      return null
    }
    console.log('[VideoGen] Video uploaded as:', uploadedFilename)

    this.notifyProgress(promptId, { promptId, status: 'running', currentNode: 'Upscaling video frames...' })

    // Run upscale workflow
    console.log('[VideoGen] Starting upscale workflow. Scale:', scale, 'Model:', options.model, 'FPS:', meta.fps)
    const result = await comfyuiService.upscaleVideo(uploadedFilename, {
      model: options.model,
      scale,
      fps: meta.fps,
      preserveAudio: options.preserveAudio,
    })

    if (!result) {
      this.notifyProgress(promptId, { promptId, status: 'error', error: 'Video upscale failed' })
      return null
    }

    // Download and cache the result
    const baseUrl = comfyuiService.getBaseUrl()
    const videoUrl = `${baseUrl}/view?filename=${result.filename}&subfolder=${result.subfolder}&type=${result.type}`
    const { filePath, thumbnailPath } = await this.cacheVideoLocally(videoUrl, id)

    const outWidth = meta.width ? meta.width * scale : 0
    const outHeight = meta.height ? meta.height * scale : 0

    const video: GeneratedVideo = {
      id,
      prompt: `Upscaled ${scale}x (${options.model || '4x-UltraSharp.pth'})`,
      negativePrompt: '',
      model: 'wan-t2v' as VideoModel, // closest fit — upscale has no dedicated model type
      duration: 0,
      width: outWidth,
      height: outHeight,
      fps: meta.fps,
      filePath,
      thumbnailPath,
      videoUrl,
      timestamp: new Date().toISOString(),
      favorite: false,
      tags: ['upscaled'],
      projectId: null,
      metadata: { steps: undefined, seed: undefined, guidanceScale: undefined },
    }

    databaseService.addVideo(video)
    this.notifyProgress(promptId, { promptId, status: 'completed' })
    return video
  }

  /**
   * Upscale an existing gallery video by its ID.
   */
  async upscaleVideoById(
    videoId: string,
    options: { model?: string; scale?: 2 | 4; preserveAudio?: boolean } = {}
  ): Promise<GeneratedVideo | null> {
    const sourceVideo = databaseService.getVideo(videoId)
    if (!sourceVideo || !sourceVideo.filePath) {
      console.error('[VideoGen] Video not found or has no file path:', videoId)
      return null
    }
    return this.upscaleVideo(sourceVideo.filePath, options)
  }
}

export const videoGenerationService = new VideoGenerationService()
