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

class VideoGenerationService {
  private mainWindow: BrowserWindow | null = null
  private videoCacheDir: string = ''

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
    const wanI2VEncode = await checkNode(WAN_NODES.i2vEncode)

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
   * Generate a video from a text prompt.
   */
  async generateTextToVideo(
    prompt: string,
    negativePrompt: string,
    options: TextToVideoOptions
  ): Promise<GeneratedVideo | null> {
    const { model } = options
    const clientId = comfyuiService.getClientId()
    const id = uuidv4()

    // Reference image ("character lock") is T2V only (Wan via WanVideoVACEEncode, LTX
    // via LTXVAddGuide) — see WanVideoWorkflow.ts / LTXVideoWorkflow.ts for why neither
    // composes with I2V's own image-to-video encoding.
    let referenceImageFilename: string | undefined
    if (options.referenceImage) {
      const uploaded = await comfyuiService.uploadImage(options.referenceImage, `video_reference_${Date.now()}.png`)
      if (!uploaded) {
        this.notifyProgress(id, { promptId: id, status: 'error', error: 'Failed to upload reference image' })
        return null
      }
      referenceImageFilename = uploaded
    }

    // Source video (video-to-video style transfer) is Wan T2V only — see
    // WanVideoWorkflow.ts's appendReferenceImageEmbeds.
    let sourceVideoFilename: string | undefined
    if (options.sourceVideoPath && model !== 'ltx-t2v') {
      const uploaded = await comfyuiService.uploadVideo(options.sourceVideoPath)
      if (!uploaded) {
        this.notifyProgress(id, { promptId: id, status: 'error', error: 'Failed to upload source video' })
        return null
      }
      sourceVideoFilename = uploaded
    }

    let workflow
    let saveNodeId: string
    let fps: number
    let width: number
    let height: number
    let numFrames: number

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
      workflow = createLTXVideoWorkflow(prompt, negativePrompt, ltxOpts, clientId)
      saveNodeId = LTX_SAVE_NODE_ID
      fps = ltxOpts.fps!
      width = ltxOpts.width!
      height = ltxOpts.height!
      numFrames = ltxOpts.numFrames!
    } else {
      // wan-t2v (default)
      const wanOpts: WanVideoOptions = {
        width: options.width ?? 832,
        height: options.height ?? 480,
        numFrames: options.numFrames ?? 81,
        fps: options.fps ?? 15,
        steps: options.steps ?? 30,
        cfg: options.guidanceScale ?? 6.0,
        shift: 5.0,
        seed: options.seed,
        teaCache: options.teaCache ?? true,
        modelName: options.modelName,
        loras: options.loras,
        enableVaeTiling: options.enableVaeTiling,
        cameraMoves: options.cameraMoves,
        referenceImageFilename,
        sourceVideoFilename,
      }
      workflow = createWanT2VWorkflow(prompt, negativePrompt, wanOpts, clientId)
      saveNodeId = WAN_T2V_SAVE_NODE_ID
      fps = wanOpts.fps!
      width = wanOpts.width!
      height = wanOpts.height!
      numFrames = wanOpts.numFrames!
    }

    this.notifyProgress(id, { promptId: id, status: 'queued' })

    const result = await comfyuiService.queuePrompt(workflow)
    if (!result?.prompt_id) {
      this.notifyProgress(id, { promptId: id, status: 'error', error: 'Failed to queue workflow' })
      return null
    }

    const promptId = result.prompt_id

    this.notifyProgress(promptId, { promptId, status: 'queued' })

    const videoUrl = await this.waitForVideo(promptId, saveNodeId)
    if (!videoUrl) {
      this.notifyProgress(promptId, { promptId, status: 'error', error: 'Generation timed out or failed' })
      return null
    }

    const { filePath, thumbnailPath } = await this.cacheVideoLocally(videoUrl, id)
    const duration = numFrames / fps

    const video: GeneratedVideo = {
      id,
      prompt,
      negativePrompt,
      model,
      duration,
      width,
      height,
      fps,
      filePath,
      thumbnailPath,
      videoUrl,
      timestamp: new Date().toISOString(),
      favorite: false,
      tags: [],
      projectId: null,
      metadata: {
        steps: options.steps,
        seed: options.seed,
        guidanceScale: options.guidanceScale,
      },
    }

    databaseService.addVideo(video)
    this.notifyProgress(promptId, { promptId, status: 'completed' })
    return video
  }

  /**
   * Generate a video from an image.
   * @param initImageBase64 Base64-encoded PNG/JPEG of the init image
   */
  async generateImageToVideo(
    prompt: string,
    negativePrompt: string,
    initImageBase64: string,
    options: ImageToVideoOptions
  ): Promise<GeneratedVideo | null> {
    const clientId = comfyuiService.getClientId()
    const id = uuidv4()
    const timestamp = Date.now()

    // Upload init image to ComfyUI
    const initFilename = await comfyuiService.uploadImage(initImageBase64, `video_init_${timestamp}.png`)
    if (!initFilename) {
      this.notifyProgress(id, { promptId: id, status: 'error', error: 'Failed to upload init image' })
      return null
    }

    const model: VideoModel = options.model === 'ltx-i2v' ? 'ltx-i2v' : 'wan-i2v'

    let workflow
    let saveNodeId: string
    let fps: number
    let width: number
    let height: number
    let numFrames: number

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
      workflow = createLTXImageToVideoWorkflow(prompt, negativePrompt, ltxOpts, clientId)
      saveNodeId = LTX_SAVE_NODE_ID
      fps = ltxOpts.fps!
      width = ltxOpts.width!
      height = ltxOpts.height!
      numFrames = ltxOpts.numFrames!
    } else {
      const wanOpts: WanVideoOptions = {
        width: options.width ?? 832,
        height: options.height ?? 480,
        numFrames: options.numFrames ?? 81,
        fps: options.fps ?? 15,
        steps: options.steps ?? 30,
        cfg: options.guidanceScale ?? 6.0,
        shift: 5.0,
        seed: options.seed,
        initImageFilename: initFilename,
        teaCache: options.teaCache ?? true,
        modelName: options.modelName,
        loras: options.loras,
        enableVaeTiling: options.enableVaeTiling,
        cameraMoves: options.cameraMoves,
      }

      workflow = createWanI2VWorkflow(prompt, negativePrompt, wanOpts, clientId)
      saveNodeId = WAN_I2V_SAVE_NODE_ID
      fps = wanOpts.fps!
      width = wanOpts.width!
      height = wanOpts.height!
      numFrames = wanOpts.numFrames!
    }

    this.notifyProgress(id, { promptId: id, status: 'queued' })

    const result = await comfyuiService.queuePrompt(workflow)
    if (!result?.prompt_id) {
      this.notifyProgress(id, { promptId: id, status: 'error', error: 'Failed to queue workflow' })
      return null
    }

    const promptId = result.prompt_id
    this.notifyProgress(promptId, { promptId, status: 'queued' })

    const videoUrl = await this.waitForVideo(promptId, saveNodeId)
    if (!videoUrl) {
      this.notifyProgress(promptId, { promptId, status: 'error', error: 'Generation timed out or failed' })
      return null
    }

    const { filePath, thumbnailPath } = await this.cacheVideoLocally(videoUrl, id)
    const duration = numFrames / fps

    const video: GeneratedVideo = {
      id,
      prompt,
      negativePrompt,
      model,
      duration,
      width,
      height,
      fps,
      filePath,
      thumbnailPath,
      videoUrl,
      timestamp: new Date().toISOString(),
      favorite: false,
      tags: [],
      projectId: null,
      metadata: {
        steps: options.steps,
        seed: options.seed,
        guidanceScale: options.guidanceScale,
        motionStrength: options.motionStrength,
      },
    }

    databaseService.addVideo(video)
    this.notifyProgress(promptId, { promptId, status: 'completed' })
    return video
  }

  /**
   * Poll ComfyUI /history until the video output is ready.
   * VHS_VideoCombine stores output in `outputs[saveNodeId].gifs[0]` (regardless of format).
   * Falls back to checking `videos[0]` for forward compatibility.
   */
  private waitForVideo(
    promptId: string,
    saveNodeId: string,
    timeoutMs: number = 900000  // 15 minutes
  ): Promise<string | null> {
    console.log(`[VideoGen] Waiting for video prompt ${promptId}`)
    const baseUrl = comfyuiService.getBaseUrl()

    return new Promise((resolve) => {
      let resolved = false
      let checkCount = 0
      const startTime = Date.now()
      let consecutiveNotFoundNotInQueue = 0
      const MAX_NOT_FOUND = 120 // 4 minutes at 2s intervals

      const check = async () => {
        if (resolved) return
        checkCount++

        if (Date.now() - startTime > timeoutMs) {
          console.error('[VideoGen] Timed out waiting for video')
          resolved = true
          resolve(null)
          return
        }

        try {
          // Check execution status first
          const execStatus = await comfyuiService.getExecutionStatus(promptId)

          if (checkCount % 15 === 0) {
            const elapsed = Math.round((Date.now() - startTime) / 1000)
            console.log(`[VideoGen] Waiting for ${promptId} (${elapsed}s) status: ${execStatus.status}`)
          }

          if (execStatus.status === 'error') {
            console.error('[VideoGen] Workflow error:', execStatus.error)
            resolved = true
            resolve(null)
            return
          }

          if (execStatus.status === 'not_found') {
            consecutiveNotFoundNotInQueue++
            if (consecutiveNotFoundNotInQueue >= MAX_NOT_FOUND) {
              console.error('[VideoGen] Prompt not found after extended wait — likely rejected')
              resolved = true
              resolve(null)
              return
            }
          } else {
            consecutiveNotFoundNotInQueue = 0
          }

          if (execStatus.status === 'completed') {
            const histResp = await fetch(`${baseUrl}/history/${promptId}`)
            if (histResp.ok) {
              const history = await histResp.json()
              const promptHistory = history[promptId]

              const nodeOutput = promptHistory?.outputs?.[saveNodeId]

              // VHS stores video output in .gifs[] regardless of output format
              const videoFile = nodeOutput?.gifs?.[0] ?? nodeOutput?.videos?.[0] ?? null

              if (videoFile) {
                const videoUrl = `${baseUrl}/view?filename=${videoFile.filename}&subfolder=${videoFile.subfolder || ''}&type=${videoFile.type || 'output'}`
                console.log('[VideoGen] Video ready:', videoUrl)
                resolved = true
                resolve(videoUrl)
                return
              }

              // Try scanning all output nodes if expected node is empty
              for (const [, output] of Object.entries(promptHistory?.outputs ?? {})) {
                const o = output as any
                const fallback = o?.gifs?.[0] ?? o?.videos?.[0] ?? null
                if (fallback) {
                  const videoUrl = `${baseUrl}/view?filename=${fallback.filename}&subfolder=${fallback.subfolder || ''}&type=${fallback.type || 'output'}`
                  console.log('[VideoGen] Video found at fallback node:', videoUrl)
                  resolved = true
                  resolve(videoUrl)
                  return
                }
              }
            }
          }
        } catch (err) {
          console.error('[VideoGen] Error checking history:', err)
        }

        setTimeout(check, 2000)
      }

      setTimeout(check, 3000)
    })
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
