import { BrowserWindow } from 'electron'
import http from 'node:http'
import NodeWebSocket from 'ws'
import {
  QUALITY_MODES_V2,
  QualityModeV2,
  QualityModeConfigV2,
  ADVANCED_SAMPLERS,
  getRecommendedPAGScale,
} from './QualityPresetsV2'
import { createFluxPAGWorkflow, createSDXLPAGWorkflow, PAGFluxOptions, PAGGenerateOptions } from './PAGWorkflow'
import { createFluxMultiPassWorkflow, createSDXLMultiPassWorkflow, getMultiPassConfig } from './MultiPassWorkflow'
import { createUpscaleRefineSimpleWorkflow, UPSCALE_MODELS } from './AdvancedUpscaleWorkflow'
import { COMFY_RESTARTED_MESSAGE } from '../../shared/studio'
import type { StudioGenerateRequest, StudioGenerateResult, StudioImage, StudioQuality } from '../../shared/studio'
import { buildStudioWorkflow } from './StudioWorkflow'
import {
  buildStudioCapabilities,
  classifyStudioError,
  describeComfyError,
  describeComfyValidationError,
  parseObjectInfo,
  planToSettings,
  planToWorkflowSpec,
  resolveStudioPlan,
  resolveStudioPrompts,
  resolveStudioSeed,
  type StudioCapabilitiesDetail,
} from './StudioEngine'
import { compileStudioPrompt, expandPromptWithLLM, getStylePreferredFamily } from '../ai/StudioPrompt'
import { getStudioStyle } from '../ai/StudioStyles'
import { discoverComfyDesktopAddresses, type DiscoveredComfyAddress } from './comfyDesktopPorts'

const OLLAMA_URL = 'http://127.0.0.1:11434'
/** Per-image wait budget. Generous: a cold model load on a GPU shared with Ollama can take minutes. */
const STUDIO_TIMEOUT_MS: Record<StudioQuality, number> = {
  draft: 10 * 60 * 1000,
  standard: 10 * 60 * 1000,
  high: 20 * 60 * 1000,
  ultra: 30 * 60 * 1000,
}

// Fallback list, tried after the ports Comfy Desktop's own files name (comfyDesktopPorts.ts).
// 127.0.0.1 is more reliable on Windows. 8188 (default), 8000 (Comfy Desktop legacy), 8001 (Comfy Desktop)
const COMFYUI_HOSTS = [
  { host: '127.0.0.1', port: 8188 },
  { host: '127.0.0.1', port: 8001 },
  { host: '127.0.0.1', port: 8000 },
  { host: 'localhost', port: 8188 },
  { host: 'localhost', port: 8001 },
  { host: 'localhost', port: 8000 },
]

export interface ComfyUIWorkflow {
  prompt: Record<string, any>
  client_id?: string
}

export interface GenerateImageOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
}

export interface LoraConfig {
  name: string
  strength: number // 0.0 to 1.0
}

export interface AdvancedGenerateOptions extends GenerateImageOptions {
  checkpoint?: string
  loras?: LoraConfig[]
}

// Quality mode presets for different use cases
export type QualityMode = 'preview' | 'fast' | 'balanced' | 'quality' | 'maximum'

export interface QualityModeConfig {
  name: string
  description: string
  estimatedTime: string
  model: 'sdxl-lightning' | 'flux-schnell' | 'flux-dev'
  steps: number
  cfg: number
  sampler: string
  scheduler: string
  upscale?: boolean
  upscaleModel?: string
}

export const QUALITY_MODES: Record<QualityMode, QualityModeConfig> = {
  preview: {
    name: 'Preview',
    description: 'Instant previews for quick iteration',
    estimatedTime: '2-3 seconds',
    model: 'sdxl-lightning',
    steps: 4,
    cfg: 1.5,
    sampler: 'euler',
    scheduler: 'sgm_uniform',
  },
  fast: {
    name: 'Fast',
    description: 'Quick generation with good quality',
    estimatedTime: '8-12 seconds',
    model: 'flux-schnell',
    steps: 4,
    cfg: 1.0,
    sampler: 'euler',
    scheduler: 'simple',
  },
  balanced: {
    name: 'Balanced',
    description: 'Good balance of speed and quality',
    estimatedTime: '30-60 seconds',
    model: 'flux-dev',
    steps: 20,
    cfg: 1.0,
    sampler: 'euler',
    scheduler: 'simple',
  },
  quality: {
    name: 'Quality',
    description: 'High quality output',
    estimatedTime: '1-2 minutes',
    model: 'flux-dev',
    steps: 25,
    cfg: 1.0,
    sampler: 'euler',
    scheduler: 'simple',
  },
  maximum: {
    name: 'Maximum',
    description: 'Best possible quality with upscaling',
    estimatedTime: '2-4 minutes',
    model: 'flux-dev',
    steps: 25,
    cfg: 1.0,
    sampler: 'euler',
    scheduler: 'simple',
    upscale: true,
    upscaleModel: '4x-UltraSharp',
  },
}

// FLUX-specific options
export interface FluxGenerateOptions extends GenerateImageOptions {
  model?: 'flux-dev' | 'flux-schnell'
  guidance?: number  // FLUX uses guidance instead of CFG
}

/**
 * Electron's main process runs Node 20, which has no global WebSocket, so without this
 * fallback the progress socket could never connect there. Prefer the global when it
 * exists (newer Node, and the tests stub it), otherwise use the `ws` package.
 */
function getWebSocketCtor(): typeof WebSocket {
  return typeof globalThis.WebSocket !== 'undefined'
    ? globalThis.WebSocket
    : (NodeWebSocket as unknown as typeof WebSocket)
}

// Model type detection
export type ModelType = 'sdxl' | 'sdxl-lightning' | 'flux-dev' | 'flux-schnell' | 'sd15' | 'unknown'

export function detectModelType(checkpointName: string): ModelType {
  const name = checkpointName.toLowerCase()

  if (name.includes('flux') && name.includes('schnell')) return 'flux-schnell'
  if (name.includes('flux') && (name.includes('dev') || name.includes('fp8'))) return 'flux-dev'
  if (name.includes('flux')) return 'flux-dev' // Default FLUX to dev
  if (name.includes('lightning')) return 'sdxl-lightning'
  if (name.includes('sdxl') || name.includes('xl')) return 'sdxl'
  if (name.includes('sd15') || name.includes('v1-5') || name.includes('1.5')) return 'sd15'

  return 'unknown'
}

// Get recommended settings for a model type
export function getModelDefaults(modelType: ModelType): { steps: number; cfg: number; sampler: string; scheduler: string } {
  switch (modelType) {
    case 'flux-dev':
      return { steps: 20, cfg: 1.0, sampler: 'euler', scheduler: 'simple' }
    case 'flux-schnell':
      return { steps: 4, cfg: 1.0, sampler: 'euler', scheduler: 'simple' }
    case 'sdxl-lightning':
      return { steps: 8, cfg: 1.5, sampler: 'euler', scheduler: 'sgm_uniform' }
    case 'sdxl':
      return { steps: 25, cfg: 7.0, sampler: 'euler', scheduler: 'normal' }
    case 'sd15':
      return { steps: 30, cfg: 7.5, sampler: 'euler_ancestral', scheduler: 'normal' }
    default:
      return { steps: 20, cfg: 7.0, sampler: 'euler', scheduler: 'normal' }
  }
}

/**
 * Build the exact positive/negative strings sent to ComfyUI for a quality-mode generation.
 *
 * The user's prompt is sent VERBATIM unless they explicitly opt into enhancement
 * (`exactPrompt === false`). This is the single place the UI-design suffix is applied, so the
 * "literal prompt by default" guarantee can be tested without standing up a full generation.
 * FLUX is flow-matching and ignores negative prompts, so its negative is always empty.
 */
export function buildQualityPrompts(
  prompt: string,
  negativePrompt: string,
  modeConfig: { model: string; promptSuffix: string; negativePromptSuffix: string },
  exactPrompt?: boolean
): { positive: string; negative: string } {
  const positive = exactPrompt ? prompt : prompt + modeConfig.promptSuffix
  const isFluxModel = modeConfig.model === 'flux-dev' || modeConfig.model === 'flux-schnell'
  const negative = isFluxModel
    ? ''
    : exactPrompt
      ? negativePrompt
      : (negativePrompt || '') + modeConfig.negativePromptSuffix
  return { positive, negative }
}

// Progress tracking types
export interface GenerationProgress {
  promptId: string
  status: 'queued' | 'running' | 'completed' | 'error'
  currentStep?: number
  totalSteps?: number
  currentNode?: string
  preview?: string  // Base64 preview image
  eta?: number      // Estimated seconds remaining
}

export type ProgressCallback = (progress: GenerationProgress) => void

/** An image ComfyUI reports in /history outputs. */
type StudioImageRef = { filename: string; subfolder?: string; type?: string }

/** One image of a Studio batch: its prompt, seed and output shape. */
interface StudioJob {
  index: number
  promptId: string
  seed: number
  saveNodeId: string
  width: number
  height: number
  /** Already finished before this run started (collected from /history). */
  images?: StudioImageRef[]
}

/** A prompt a ComfyUI restart cut off, kept for the retry. */
type StudioOrphan = Omit<StudioJob, 'images'>

class ComfyUIService {
  private mainWindow: BrowserWindow | null = null
  /** Reads the port Comfy Desktop chose from its own files. Replaced in tests. */
  private discoverAddresses: () => DiscoveredComfyAddress[] = () => discoverComfyDesktopAddresses()
  private clientId: string = ''
  private ws: WebSocket | null = null
  private baseUrl: string = 'http://127.0.0.1:8188'
  private progressCallbacks: Map<string, ProgressCallback> = new Map()
  private wsConnected: boolean = false
  // Track errors received via WebSocket for each prompt
  private promptErrors: Map<string, string> = new Map()
  // WebSocket auto-reconnection state
  private wsReconnectAttempts: number = 0
  private wsReconnectTimer: ReturnType<typeof setTimeout> | null = null
  /** Bumped when an open socket closes, so a waiting generation can tell the connection dropped. */
  private wsDrops: number = 0
  // Capability cache to avoid repeated HTTP requests
  private capabilityCache: {
    fluxCapabilities?: { fluxGuidance: boolean; unetLoader: boolean; dualClipLoader: boolean; modelSamplingFlux: boolean; emptySD3LatentImage: boolean; vaeLoader: boolean }
    fluxModels?: { unetModels: string[]; clipModels: string[]; vaeModels: string[] }
    cachedAt: number
  } = { cachedAt: 0 }
  private readonly CAPABILITY_CACHE_TTL = 60000 // 1 minute

  constructor() {
    this.clientId = this.generateClientId()
  }

  private generateClientId(): string {
    return 'forge-' + Math.random().toString(36).substring(2, 15)
  }

  setMainWindow(window: BrowserWindow) {
    this.mainWindow = window
  }

  /**
   * Connect to ComfyUI WebSocket for real-time progress
   */
  private async connectWebSocket(): Promise<void> {
    if (this.wsConnected && this.ws?.readyState === getWebSocketCtor().OPEN) {
      return // Already connected
    }

    return new Promise((resolve, reject) => {
      try {
        const wsUrl = this.baseUrl.replace('http://', 'ws://').replace('https://', 'wss://')
        const socket = new (getWebSocketCtor())(`${wsUrl}/ws?clientId=${this.clientId}`)
        this.ws = socket
        let opened = false
        // A socket that has been replaced (e.g. after a host change) must not touch the current one's state.
        const current = () => this.ws === socket

        socket.onopen = () => {
          opened = true
          if (!current()) return
          if (this.wsReconnectAttempts > 0) console.log('[ComfyUI] WebSocket reconnected')
          this.wsConnected = true
          this.wsReconnectAttempts = 0
          resolve()
        }

        socket.onmessage = (event) => {
          this.handleWebSocketMessage(event.data)
        }

        socket.onerror = () => {
          // The close event follows and says what happened; the error event carries no detail.
          if (current()) this.wsConnected = false
        }

        socket.onclose = () => {
          if (!current()) return
          if (opened) {
            this.wsDrops++
            console.log('[ComfyUI] WebSocket closed')
          }
          this.wsConnected = false
          this.ws = null
          this.scheduleReconnect()
        }

        // Timeout for connection
        setTimeout(() => {
          if (!opened) {
            reject(new Error('WebSocket connection timeout'))
          }
        }, 5000)
      } catch (error) {
        reject(error)
      }
    })
  }

  /**
   * Schedule WebSocket reconnection with exponential backoff
   */
  private scheduleReconnect(): void {
    if (this.wsReconnectTimer) return // Already scheduled

    const delay = Math.min(1000 * Math.pow(2, this.wsReconnectAttempts), 30000) // 1s, 2s, 4s, ... 30s max
    this.wsReconnectAttempts++

    // One line per outage, not one per attempt.
    if (this.wsReconnectAttempts === 1) console.log('[ComfyUI] WebSocket reconnecting in the background')

    this.wsReconnectTimer = setTimeout(() => {
      this.wsReconnectTimer = null
      this.connectWebSocket().then(() => {
        this.wsReconnectAttempts = 0 // Reset on success
      }).catch(() => {
        // Will trigger onclose -> scheduleReconnect again
      })
    }, delay)
  }

  /**
   * The health monitor saw ComfyUI come back: reconnect the socket now instead of
   * waiting out the backoff, and forget capabilities read from the old process.
   */
  onServerBack(): void {
    this.studioCapabilities = null
    if (!this.wsReconnectTimer) return
    clearTimeout(this.wsReconnectTimer)
    this.wsReconnectTimer = null
    this.wsReconnectAttempts = 0
    this.connectWebSocket().catch(() => {
      // onclose schedules the next attempt
    })
  }

  /** Is a Studio generation queued or running? The health monitor polls faster while one is. */
  hasActiveStudioWork(): boolean {
    return this.studioActive.size > 0
  }

  /**
   * Handle incoming WebSocket messages from ComfyUI
   */
  private handleWebSocketMessage(data: string): void {
    try {
      const message = JSON.parse(data)
      const { type, data: msgData } = message

      switch (type) {
        case 'status':
          // Queue status update
          if (msgData?.status?.exec_info) {
            // Could use this for queue position info
          }
          break

        case 'execution_start':
          // Generation started
          if (msgData?.prompt_id) {
            this.notifyProgress(msgData.prompt_id, {
              promptId: msgData.prompt_id,
              status: 'running',
              currentStep: 0,
            })
          }
          break

        case 'executing':
          // Node is executing
          if (msgData?.prompt_id && msgData?.node) {
            this.notifyProgress(msgData.prompt_id, {
              promptId: msgData.prompt_id,
              status: 'running',
              currentNode: msgData.node,
              ...this.nodeTypeOf(msgData.prompt_id, msgData.node),
            })
          }
          // null node means execution finished
          if (msgData?.prompt_id && msgData?.node === null) {
            this.notifyProgress(msgData.prompt_id, {
              promptId: msgData.prompt_id,
              status: 'completed',
            })
          }
          break

        case 'progress':
          // Step progress update (from KSampler nodes)
          if (msgData?.prompt_id) {
            this.notifyProgress(msgData.prompt_id, {
              promptId: msgData.prompt_id,
              status: 'running',
              currentStep: msgData.value,
              totalSteps: msgData.max,
              ...(msgData.node ? { currentNode: msgData.node, ...this.nodeTypeOf(msgData.prompt_id, msgData.node) } : {}),
            })
          }
          break

        case 'executed':
          // Node completed with output
          if (msgData?.prompt_id) {
            // Could send intermediate outputs here
          }
          break

        case 'execution_cached':
          // Cached nodes being used
          break

        case 'execution_error':
          // Error occurred - capture the full error details
          if (msgData?.prompt_id) {
            const errorMessage = msgData.exception_message ||
              msgData.traceback?.join('\n') ||
              (msgData.exception_type ? `${msgData.exception_type}: ${msgData.exception_message || 'Unknown error'}` : null) ||
              'Execution error (no details provided)'
            console.error('[ComfyUI] WebSocket execution_error:', errorMessage)
            console.error('[ComfyUI] Full error data:', JSON.stringify(msgData, null, 2))

            // Store the error for this prompt
            this.promptErrors.set(msgData.prompt_id, errorMessage)

            this.notifyProgress(msgData.prompt_id, {
              promptId: msgData.prompt_id,
              status: 'error',
            })
          }
          break
      }
    } catch (error) {
      // Non-JSON message or parse error
      console.debug('ComfyUI WS non-JSON message:', data)
    }
  }

  /**
   * Notify progress callbacks for a specific prompt
   */
  private notifyProgress(promptId: string, progress: Partial<GenerationProgress>): void {
    const callback = this.progressCallbacks.get(promptId)
    if (callback) {
      callback({
        promptId,
        status: 'running',
        ...progress,
      } as GenerationProgress)
    }

    // Also send to main window for UI updates
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('comfyui:progress', {
        promptId,
        ...progress,
        ...(this.studioBatch.get(promptId) ?? {}),
      })
    }
  }

  /**
   * Register a progress callback for a prompt
   */
  onProgress(promptId: string, callback: ProgressCallback): () => void {
    this.progressCallbacks.set(promptId, callback)
    return () => this.progressCallbacks.delete(promptId)
  }

  /**
   * Get current WebSocket connection status
   */
  isWebSocketConnected(): boolean {
    return this.wsConnected && this.ws?.readyState === getWebSocketCtor().OPEN
  }

  /** Expose base URL for use by VideoGenerationService */
  getBaseUrl(): string {
    return this.baseUrl
  }

  /** Expose client ID so video workflows share the same WS connection */
  getClientId(): string {
    return this.clientId
  }

  // Use native http module for more reliable connection checking
  private httpGet(host: string, port: number, path: string, timeoutMs: number = 3000, quiet: boolean = false): Promise<{ ok: boolean; data?: string }> {
    return new Promise((resolve) => {
      const req = http.request(
        {
          hostname: host,
          port: port,
          path: path,
          method: 'GET',
          timeout: timeoutMs,
        },
        (res) => {
          let data = ''
          res.on('data', (chunk) => {
            data += chunk
          })
          res.on('end', () => {
            resolve({ ok: res.statusCode === 200, data })
          })
        }
      )

      req.on('error', (err) => {
        if (!quiet) console.log(`ComfyUI HTTP error for ${host}:${port}${path}:`, err.message)
        resolve({ ok: false })
      })

      req.on('timeout', () => {
        if (!quiet) console.log(`ComfyUI timeout for ${host}:${port}${path}`)
        req.destroy()
        resolve({ ok: false })
      })

      req.end()
    })
  }

  /** The address that answered last, or null if baseUrl does not parse. */
  private currentHost(): { host: string; port: number } | null {
    try {
      const url = new URL(this.baseUrl)
      return { host: url.hostname, port: Number(url.port) || 80 }
    } catch {
      return null
    }
  }

  /**
   * Full detection order: the ports Comfy Desktop's own files name (it moves to another
   * port when its usual one is taken), then the fixed list. Read fresh on every call.
   */
  private detectionOrder(skip: { host: string; port: number } | null): Array<{ host: string; port: number; source?: string }> {
    let discovered: DiscoveredComfyAddress[] = []
    try {
      discovered = this.discoverAddresses()
    } catch {
      discovered = []
    }
    const seen = new Set<string>(skip ? [`${skip.host}:${skip.port}`] : [])
    const order: Array<{ host: string; port: number; source?: string }> = []
    for (const h of [...discovered, ...COMFYUI_HOSTS]) {
      const key = `${h.host}:${h.port}`
      if (seen.has(key)) continue
      seen.add(key)
      order.push(h)
    }
    return order
  }

  /** Switch to the host that answered. A socket bound to the old host is closed so it reconnects. */
  private adoptBaseUrl(url: string, source?: string): void {
    if (url === this.baseUrl) return
    console.log(`[ComfyUI] Found at ${url} (was ${this.baseUrl})${source ? `, from Comfy Desktop's ${source}` : ''}`)
    this.baseUrl = url
    this.studioCapabilities = null
    if (this.ws) {
      const old = this.ws
      this.ws = null
      this.wsConnected = false
      try {
        old.close()
      } catch {
        // already closed
      }
      this.scheduleReconnect()
    }
  }

  /**
   * Is ComfyUI reachable? Tries the address that answered last; if that fails, runs full
   * detection again (Comfy Desktop's own files, then the fixed list) and switches to
   * whichever answers. Logs nothing: the health monitor logs changes.
   */
  async probeHealth(timeoutMs: number = 2000): Promise<{ connected: boolean; url?: string }> {
    const current = this.currentHost()
    if (current && (await this.httpGet(current.host, current.port, '/system_stats', timeoutMs, true)).ok) {
      return { connected: true, url: this.baseUrl }
    }
    for (const { host, port, source } of this.detectionOrder(current)) {
      const result = await this.httpGet(host, port, '/system_stats', timeoutMs, true)
      if (result.ok) {
        this.adoptBaseUrl(`http://${host}:${port}`, source)
        return { connected: true, url: this.baseUrl }
      }
    }
    return { connected: false }
  }

  async checkConnection(): Promise<{ connected: boolean; models?: string[]; error?: string }> {
    const health = await this.probeHealth(3000)
    if (!health.connected) {
      return { connected: false, error: "ComfyUI not reachable at Comfy Desktop's port or at 8188, 8001 or 8000" }
    }
    let models: string[] = []
    try {
      const url = new URL(this.baseUrl)
      const modelsResult = await this.httpGet(url.hostname, Number(url.port) || 80, '/object_info/CheckpointLoaderSimple', 3000, true)
      if (modelsResult.ok && modelsResult.data) {
        const data = JSON.parse(modelsResult.data)
        models = data?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || []
      }
    } catch {
      // The connection is fine even when the model list cannot be read.
    }
    return { connected: true, models }
  }

  async getModels(): Promise<string[]> {
    return this.getCheckpoints()
  }

  async getCheckpoints(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/CheckpointLoaderSimple`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || []
    } catch {
      return []
    }
  }

  async getLoRAs(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/LoraLoader`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.LoraLoader?.input?.required?.lora_name?.[0] || []
    } catch {
      return []
    }
  }

  async getSamplers(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/KSampler`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.KSampler?.input?.required?.sampler_name?.[0] || []
    } catch {
      return []
    }
  }

  async getSchedulers(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/KSampler`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.KSampler?.input?.required?.scheduler?.[0] || []
    } catch {
      return []
    }
  }

  createSDXLLightningWorkflow(
    prompt: string,
    negativePrompt: string = '',
    options: GenerateImageOptions = {}
  ): ComfyUIWorkflow {
    const {
      width = 1024,
      height = 1024,
      steps = 8, // SDXL-Lightning 8-step model
      cfg = 1.5, // Lower CFG for Lightning
      sampler = 'euler',
      scheduler = 'sgm_uniform',
      seed = Math.floor(Math.random() * 2147483647),
    } = options

    return {
      prompt: {
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: {
            ckpt_name: 'sdxl_lightning_8step.safetensors',
          },
        },
        '2': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: prompt,
            clip: ['1', 1],
          },
        },
        '3': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: negativePrompt,
            clip: ['1', 1],
          },
        },
        '4': {
          class_type: 'EmptyLatentImage',
          inputs: {
            width,
            height,
            batch_size: 1,
          },
        },
        '5': {
          class_type: 'KSampler',
          inputs: {
            seed,
            steps,
            cfg,
            sampler_name: sampler,
            scheduler,
            denoise: 1,
            model: ['1', 0],
            positive: ['2', 0],
            negative: ['3', 0],
            latent_image: ['4', 0],
          },
        },
        '6': {
          class_type: 'VAEDecode',
          inputs: {
            samples: ['5', 0],
            vae: ['1', 2],
          },
        },
        '7': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: 'ForgeUI',
            images: ['6', 0],
          },
        },
      },
      client_id: this.clientId,
    }
  }

  createAdvancedWorkflow(
    prompt: string,
    negativePrompt: string = '',
    options: AdvancedGenerateOptions = {}
  ): ComfyUIWorkflow {
    const {
      width = 1024,
      height = 1024,
      steps = 20,
      cfg = 7,
      sampler = 'euler',
      scheduler = 'normal',
      seed = Math.floor(Math.random() * 2147483647),
      checkpoint = 'sdxl_lightning_8step.safetensors',
      loras = [],
    } = options

    const workflowPrompt: Record<string, any> = {}
    let nodeId = 1

    // 1. Checkpoint loader
    const checkpointNodeId = String(nodeId++)
    workflowPrompt[checkpointNodeId] = {
      class_type: 'CheckpointLoaderSimple',
      inputs: {
        ckpt_name: checkpoint,
      },
    }

    // Track current model and clip outputs
    let currentModelOutput: [string, number] = [checkpointNodeId, 0]
    let currentClipOutput: [string, number] = [checkpointNodeId, 1]

    // 2. Add LoRA loaders if any
    for (const lora of loras) {
      const loraNodeId = String(nodeId++)
      workflowPrompt[loraNodeId] = {
        class_type: 'LoraLoader',
        inputs: {
          lora_name: lora.name,
          strength_model: lora.strength,
          strength_clip: lora.strength,
          model: currentModelOutput,
          clip: currentClipOutput,
        },
      }
      currentModelOutput = [loraNodeId, 0]
      currentClipOutput = [loraNodeId, 1]
    }

    // 3. Positive prompt encoder
    const positiveNodeId = String(nodeId++)
    workflowPrompt[positiveNodeId] = {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: prompt,
        clip: currentClipOutput,
      },
    }

    // 4. Negative prompt encoder
    const negativeNodeId = String(nodeId++)
    workflowPrompt[negativeNodeId] = {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt,
        clip: currentClipOutput,
      },
    }

    // 5. Empty latent image
    const latentNodeId = String(nodeId++)
    workflowPrompt[latentNodeId] = {
      class_type: 'EmptyLatentImage',
      inputs: {
        width,
        height,
        batch_size: 1,
      },
    }

    // 6. KSampler
    const samplerNodeId = String(nodeId++)
    workflowPrompt[samplerNodeId] = {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps,
        cfg,
        sampler_name: sampler,
        scheduler,
        denoise: 1,
        model: currentModelOutput,
        positive: [positiveNodeId, 0],
        negative: [negativeNodeId, 0],
        latent_image: [latentNodeId, 0],
      },
    }

    // 7. VAE Decode
    const vaeNodeId = String(nodeId++)
    workflowPrompt[vaeNodeId] = {
      class_type: 'VAEDecode',
      inputs: {
        samples: [samplerNodeId, 0],
        vae: [checkpointNodeId, 2],
      },
    }

    // 8. Save image - store this node id for history lookup
    const saveNodeId = String(nodeId++)
    workflowPrompt[saveNodeId] = {
      class_type: 'SaveImage',
      inputs: {
        filename_prefix: 'ForgeUI',
        images: [vaeNodeId, 0],
      },
    }

    // Store the save node id for later reference
    workflowPrompt._saveNodeId = saveNodeId

    return {
      prompt: workflowPrompt,
      client_id: this.clientId,
    }
  }

  /**
   * Create a FLUX workflow for high-quality image generation
   * FLUX uses a different architecture with separate UNET, CLIP, and VAE loaders
   * Note: This requires the FLUX models to be installed in ComfyUI
   */
  createFluxWorkflow(
    prompt: string,
    negativePrompt: string = '',
    options: FluxGenerateOptions = {}
  ): ComfyUIWorkflow {
    const {
      width = 1024,
      height = 1024,
      steps = 20,
      cfg = 1.0,  // FLUX uses low CFG
      sampler = 'euler',
      scheduler = 'simple',
      seed = Math.floor(Math.random() * 2147483647),
      model = 'flux-dev',
      guidance = 3.5,  // FLUX guidance scale
    } = options

    // Determine model filename based on type
    const unetName = model === 'flux-schnell'
      ? 'flux1-schnell-fp8.safetensors'
      : 'flux1-dev-fp8.safetensors'

    // FLUX workflow uses different node types
    // This is a ComfyUI workflow for FLUX with FP8 quantization
    return {
      prompt: {
        // Load FLUX UNET
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: unetName,
            weight_dtype: 'fp8_e4m3fn',
          },
        },
        // Load dual CLIP (CLIP_L + T5XXL for FLUX)
        '2': {
          class_type: 'DualCLIPLoader',
          inputs: {
            clip_name1: 'clip_l.safetensors',
            clip_name2: 't5xxl_fp8_e4m3fn.safetensors',
            type: 'flux',
          },
        },
        // Load FLUX VAE
        '3': {
          class_type: 'VAELoader',
          inputs: {
            vae_name: 'ae.safetensors',
          },
        },
        // CLIP Text Encode for positive prompt (FLUX style)
        '4': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: prompt,
            clip: ['2', 0],
          },
        },
        // Empty conditioning for negative (FLUX doesn't use negative prompts the same way)
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: negativePrompt || '',
            clip: ['2', 0],
          },
        },
        // Empty latent image
        '6': {
          class_type: 'EmptySD3LatentImage',
          inputs: {
            width,
            height,
            batch_size: 1,
          },
        },
        // FLUX Guidance node (Schnell uses 0, Dev uses guidance scale)
        '7': {
          class_type: 'FluxGuidance',
          inputs: {
            guidance: model === 'flux-schnell' ? 0 : guidance,
            conditioning: ['4', 0],
          },
        },
        // FLUX requires SamplerCustomAdvanced instead of KSampler
        // Node 8: RandomNoise - generates initial noise tensor
        '8': {
          class_type: 'RandomNoise',
          inputs: {
            noise_seed: seed,
          },
        },
        // Node 9: BasicGuider - guides generation with FluxGuidance conditioning
        '9': {
          class_type: 'BasicGuider',
          inputs: {
            model: ['1', 0],        // From UNETLoader
            conditioning: ['7', 0], // From FluxGuidance
          },
        },
        // Node 10: KSamplerSelect - selects sampler algorithm
        '10': {
          class_type: 'KSamplerSelect',
          inputs: {
            sampler_name: sampler,
          },
        },
        // Node 11: BasicScheduler - schedules sigma values for steps
        '11': {
          class_type: 'BasicScheduler',
          inputs: {
            model: ['1', 0],        // From UNETLoader
            scheduler: scheduler,
            steps: model === 'flux-schnell' ? Math.min(steps, 4) : steps,
            denoise: 1.0,
          },
        },
        // Node 12: SamplerCustomAdvanced - main FLUX sampling engine
        '12': {
          class_type: 'SamplerCustomAdvanced',
          inputs: {
            noise: ['8', 0],        // From RandomNoise
            guider: ['9', 0],       // From BasicGuider
            sampler: ['10', 0],     // From KSamplerSelect
            sigmas: ['11', 0],      // From BasicScheduler
            latent_image: ['6', 0], // From EmptySD3LatentImage
          },
        },
        // Node 13: VAEDecode
        '13': {
          class_type: 'VAEDecode',
          inputs: {
            samples: ['12', 0],     // From SamplerCustomAdvanced
            vae: ['3', 0],
          },
        },
        // Node 14: SaveImage
        '14': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: 'ForgeUI_FLUX',
            images: ['13', 0],
          },
        },
        _saveNodeId: '14',
      },
      client_id: this.clientId,
    }
  }

  /**
   * Create a FLUX workflow with dynamically detected model filenames
   */
  createFluxWorkflowDynamic(
    prompt: string,
    negativePrompt: string = '',
    options: FluxGenerateOptions = {},
    modelFiles: {
      unetName: string
      clipLName: string
      t5Name: string
      vaeName: string
    }
  ): ComfyUIWorkflow {
    const {
      width = 1024,
      height = 1024,
      steps = 20,
      cfg = 1.0,
      sampler = 'euler',
      scheduler = 'simple',
      seed = Math.floor(Math.random() * 2147483647),
      guidance = 3.5,
    } = options

    const { unetName, clipLName, t5Name, vaeName } = modelFiles

    return {
      prompt: {
        '1': {
          class_type: 'UNETLoader',
          inputs: {
            unet_name: unetName,
            weight_dtype: 'fp8_e4m3fn',
          },
        },
        '2': {
          class_type: 'DualCLIPLoader',
          inputs: {
            clip_name1: clipLName,
            clip_name2: t5Name,
            type: 'flux',
          },
        },
        '3': {
          class_type: 'VAELoader',
          inputs: {
            vae_name: vaeName,
          },
        },
        '4': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: prompt,
            clip: ['2', 0],
          },
        },
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: negativePrompt || '',
            clip: ['2', 0],
          },
        },
        '6': {
          class_type: 'EmptySD3LatentImage',
          inputs: {
            width,
            height,
            batch_size: 1,
          },
        },
        '7': {
          class_type: 'FluxGuidance',
          inputs: {
            // Schnell uses 0 guidance, Dev uses guidance scale
            guidance: unetName.includes('schnell') ? 0 : guidance,
            conditioning: ['4', 0],
          },
        },
        // FLUX requires SamplerCustomAdvanced instead of KSampler
        // Node 8: RandomNoise - generates initial noise tensor
        '8': {
          class_type: 'RandomNoise',
          inputs: {
            noise_seed: seed,
          },
        },
        // Node 9: BasicGuider - guides generation with FluxGuidance conditioning
        '9': {
          class_type: 'BasicGuider',
          inputs: {
            model: ['1', 0],        // From UNETLoader
            conditioning: ['7', 0], // From FluxGuidance
          },
        },
        // Node 10: KSamplerSelect - selects sampler algorithm
        '10': {
          class_type: 'KSamplerSelect',
          inputs: {
            sampler_name: sampler,
          },
        },
        // Node 11: BasicScheduler - schedules sigma values for steps
        '11': {
          class_type: 'BasicScheduler',
          inputs: {
            model: ['1', 0],        // From UNETLoader
            scheduler: scheduler,
            steps: steps,
            denoise: 1.0,
          },
        },
        // Node 12: SamplerCustomAdvanced - main FLUX sampling engine
        '12': {
          class_type: 'SamplerCustomAdvanced',
          inputs: {
            noise: ['8', 0],        // From RandomNoise
            guider: ['9', 0],       // From BasicGuider
            sampler: ['10', 0],     // From KSamplerSelect
            sigmas: ['11', 0],      // From BasicScheduler
            latent_image: ['6', 0], // From EmptySD3LatentImage
          },
        },
        // Node 13: VAEDecode
        '13': {
          class_type: 'VAEDecode',
          inputs: {
            samples: ['12', 0],     // From SamplerCustomAdvanced
            vae: ['3', 0],
          },
        },
        // Node 14: SaveImage
        '14': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: 'ForgeUI_FLUX',
            images: ['13', 0],
          },
        },
        _saveNodeId: '14',
      },
      client_id: this.clientId,
    }
  }

  /**
   * Create a FLUX workflow using checkpoint loader (single file approach)
   * This is an alternative workflow for FLUX checkpoints that include all components
   */
  createFluxCheckpointWorkflow(
    prompt: string,
    negativePrompt: string = '',
    options: FluxGenerateOptions & { checkpoint?: string } = {}
  ): ComfyUIWorkflow {
    const {
      width = 1024,
      height = 1024,
      steps = 20,
      cfg = 1.0,
      sampler = 'euler',
      scheduler = 'simple',
      seed = Math.floor(Math.random() * 2147483647),
      checkpoint = 'flux1-dev-fp8.safetensors',
      guidance = 3.5,
    } = options

    // For FLUX checkpoints, we can use CheckpointLoaderSimple
    // but need to handle the guidance differently
    return {
      prompt: {
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: {
            ckpt_name: checkpoint,
          },
        },
        '2': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: prompt,
            clip: ['1', 1],
          },
        },
        '3': {
          class_type: 'CLIPTextEncode',
          inputs: {
            text: negativePrompt || '',
            clip: ['1', 1],
          },
        },
        '4': {
          class_type: 'EmptyLatentImage',
          inputs: {
            width,
            height,
            batch_size: 1,
          },
        },
        // Add guidance for FLUX models (Schnell uses 0)
        '5': {
          class_type: 'FluxGuidance',
          inputs: {
            guidance: checkpoint.includes('schnell') ? 0 : guidance,
            conditioning: ['2', 0],
          },
        },
        // FLUX requires SamplerCustomAdvanced instead of KSampler
        // Node 6: RandomNoise - generates initial noise tensor
        '6': {
          class_type: 'RandomNoise',
          inputs: {
            noise_seed: seed,
          },
        },
        // Node 7: BasicGuider - guides generation with FluxGuidance conditioning
        '7': {
          class_type: 'BasicGuider',
          inputs: {
            model: ['1', 0],        // From CheckpointLoaderSimple
            conditioning: ['5', 0], // From FluxGuidance
          },
        },
        // Node 8: KSamplerSelect - selects sampler algorithm
        '8': {
          class_type: 'KSamplerSelect',
          inputs: {
            sampler_name: sampler,
          },
        },
        // Node 9: BasicScheduler - schedules sigma values for steps
        '9': {
          class_type: 'BasicScheduler',
          inputs: {
            model: ['1', 0],        // From CheckpointLoaderSimple
            scheduler: scheduler,
            steps: steps,
            denoise: 1.0,
          },
        },
        // Node 10: SamplerCustomAdvanced - main FLUX sampling engine
        '10': {
          class_type: 'SamplerCustomAdvanced',
          inputs: {
            noise: ['6', 0],        // From RandomNoise
            guider: ['7', 0],       // From BasicGuider
            sampler: ['8', 0],      // From KSamplerSelect
            sigmas: ['9', 0],       // From BasicScheduler
            latent_image: ['4', 0], // From EmptyLatentImage
          },
        },
        // Node 11: VAEDecode
        '11': {
          class_type: 'VAEDecode',
          inputs: {
            samples: ['10', 0],     // From SamplerCustomAdvanced
            vae: ['1', 2],          // From CheckpointLoaderSimple
          },
        },
        // Node 12: SaveImage
        '12': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: 'ForgeUI_FLUX',
            images: ['11', 0],
          },
        },
        _saveNodeId: '12',
      },
      client_id: this.clientId,
    }
  }

  /**
   * Get available FLUX models from ComfyUI
   */
  async getFluxModels(): Promise<{ unets: string[]; clips: string[]; vaes: string[] }> {
    const result = { unets: [] as string[], clips: [] as string[], vaes: [] as string[] }

    try {
      // Get UNET models
      const unetResponse = await fetch(`${this.baseUrl}/object_info/UNETLoader`)
      if (unetResponse.ok) {
        const data = await unetResponse.json()
        result.unets = data?.UNETLoader?.input?.required?.unet_name?.[0] || []
      }

      // Get CLIP models (for DualCLIPLoader)
      const clipResponse = await fetch(`${this.baseUrl}/object_info/DualCLIPLoader`)
      if (clipResponse.ok) {
        const data = await clipResponse.json()
        result.clips = data?.DualCLIPLoader?.input?.required?.clip_name1?.[0] || []
      }

      // Get VAE models
      const vaeResponse = await fetch(`${this.baseUrl}/object_info/VAELoader`)
      if (vaeResponse.ok) {
        const data = await vaeResponse.json()
        result.vaes = data?.VAELoader?.input?.required?.vae_name?.[0] || []
      }
    } catch (error) {
      console.error('Failed to get FLUX models:', error)
    }

    return result
  }

  /**
   * Get available upscale models from ComfyUI
   */
  async getUpscaleModels(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/UpscaleModelLoader`)
      if (!response.ok) return []

      const data = await response.json()
      const modelNameField = data?.UpscaleModelLoader?.input?.required?.model_name
      // ComfyUI returns ["COMBO", { multiselect: false, options: ["model1.pth", ...] }]
      const modelList = modelNameField?.[1]?.options || (Array.isArray(modelNameField?.[0]) ? modelNameField[0] : [])
      return Array.isArray(modelList) ? modelList.filter((m: unknown) => typeof m === 'string' && m.length > 0) : []
    } catch {
      return []
    }
  }

  /**
   * Check if FLUX nodes are available in ComfyUI
   * Returns detailed info about what FLUX capabilities are available
   */
  async hasFluxSupport(): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/object_info/FluxGuidance`
      console.log('[ComfyUI] Checking FLUX support at:', url)
      const response = await fetch(url)
      console.log('[ComfyUI] FluxGuidance response status:', response.status, response.ok)
      if (!response.ok) {
        // Try alternative - some setups use different node names
        const altUrl = `${this.baseUrl}/object_info/ModelSamplingFlux`
        console.log('[ComfyUI] Trying alternative FLUX node:', altUrl)
        const altResponse = await fetch(altUrl)
        console.log('[ComfyUI] ModelSamplingFlux response status:', altResponse.status, altResponse.ok)
        return altResponse.ok
      }
      return true
    } catch (error) {
      console.error('[ComfyUI] hasFluxSupport error:', error)
      return false
    }
  }

  /**
   * Check if UNETLoader is available (needed for FLUX from unet/ folder)
   */
  async hasUNETLoader(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/UNETLoader`)
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Get available FLUX model files from ComfyUI
   */
  async getFluxModelsAvailable(): Promise<{
    unetModels: string[]
    clipModels: string[]
    vaeModels: string[]
  }> {
    const now = Date.now()
    if (this.capabilityCache.fluxModels && now - this.capabilityCache.cachedAt < this.CAPABILITY_CACHE_TTL) {
      return this.capabilityCache.fluxModels
    }

    const result = {
      unetModels: [] as string[],
      clipModels: [] as string[],
      vaeModels: [] as string[],
    }

    try {
      // Get UNET models
      const unetResp = await fetch(`${this.baseUrl}/object_info/UNETLoader`)
      if (unetResp.ok) {
        const data = await unetResp.json()
        result.unetModels = data?.UNETLoader?.input?.required?.unet_name?.[0] || []
      }
    } catch { /* ignore */ }

    try {
      // Get CLIP models (from DualCLIPLoader)
      const clipResp = await fetch(`${this.baseUrl}/object_info/DualCLIPLoader`)
      if (clipResp.ok) {
        const data = await clipResp.json()
        result.clipModels = data?.DualCLIPLoader?.input?.required?.clip_name1?.[0] || []
      }
    } catch { /* ignore */ }

    try {
      // Get VAE models
      const vaeResp = await fetch(`${this.baseUrl}/object_info/VAELoader`)
      if (vaeResp.ok) {
        const data = await vaeResp.json()
        result.vaeModels = data?.VAELoader?.input?.required?.vae_name?.[0] || []
      }
    } catch { /* ignore */ }

    this.capabilityCache.fluxModels = result
    if (!this.capabilityCache.cachedAt) this.capabilityCache.cachedAt = now
    return result
  }

  /**
   * Invalidate capability cache (call when connection changes)
   */
  invalidateCapabilityCache(): void {
    this.capabilityCache = { cachedAt: 0 }
    this.studioCapabilities = null
  }

  /**
   * Get detailed FLUX capability info (cached for 60 seconds)
   */
  async getFluxCapabilities(): Promise<{
    fluxGuidance: boolean
    unetLoader: boolean
    dualClipLoader: boolean
    modelSamplingFlux: boolean
    emptySD3LatentImage: boolean
    vaeLoader: boolean
  }> {
    const now = Date.now()
    if (this.capabilityCache.fluxCapabilities && now - this.capabilityCache.cachedAt < this.CAPABILITY_CACHE_TTL) {
      return this.capabilityCache.fluxCapabilities
    }

    const checks = await Promise.all([
      fetch(`${this.baseUrl}/object_info/FluxGuidance`).then(r => r.ok).catch(() => false),
      fetch(`${this.baseUrl}/object_info/UNETLoader`).then(r => r.ok).catch(() => false),
      fetch(`${this.baseUrl}/object_info/DualCLIPLoader`).then(r => r.ok).catch(() => false),
      fetch(`${this.baseUrl}/object_info/ModelSamplingFlux`).then(r => r.ok).catch(() => false),
      fetch(`${this.baseUrl}/object_info/EmptySD3LatentImage`).then(r => r.ok).catch(() => false),
      fetch(`${this.baseUrl}/object_info/VAELoader`).then(r => r.ok).catch(() => false),
    ])
    const result = {
      fluxGuidance: checks[0],
      unetLoader: checks[1],
      dualClipLoader: checks[2],
      modelSamplingFlux: checks[3],
      emptySD3LatentImage: checks[4],
      vaeLoader: checks[5],
    }
    this.capabilityCache.fluxCapabilities = result
    this.capabilityCache.cachedAt = now
    return result
  }

  /**
   * Validate that all nodes in a workflow exist in ComfyUI
   */
  async validateWorkflow(workflow: ComfyUIWorkflow): Promise<{
    valid: boolean
    missingNodes: string[]
    errors: string[]
  }> {
    const errors: string[] = []
    const missingNodes: string[] = []
    const nodeTypes = new Set<string>()

    // Extract all class_type values from workflow
    for (const [nodeId, node] of Object.entries(workflow.prompt)) {
      if (nodeId.startsWith('_')) continue // Skip internal markers
      if (node && typeof node === 'object' && 'class_type' in node) {
        nodeTypes.add(node.class_type)
      }
    }

    // Check each node type exists
    for (const nodeType of nodeTypes) {
      try {
        const response = await fetch(`${this.baseUrl}/object_info/${nodeType}`)
        if (!response.ok) {
          missingNodes.push(nodeType)
          errors.push(`Node type '${nodeType}' not found in ComfyUI`)
        }
      } catch (error) {
        missingNodes.push(nodeType)
        errors.push(`Failed to check node type '${nodeType}': ${error}`)
      }
    }

    return {
      valid: missingNodes.length === 0,
      missingNodes,
      errors,
    }
  }

  /**
   * Generate image using FLUX model
   * Returns either an image URL, or null on failure
   * Call getLastFluxError() after a null result to get error details
   */
  private lastFluxError: string | null = null

  getLastFluxError(): string | null {
    return this.lastFluxError
  }

  async generateFlux(
    prompt: string,
    negativePrompt: string = '',
    options: FluxGenerateOptions = {}
  ): Promise<string | null> {
    this.lastFluxError = null

    // Cap resolution for FLUX to avoid excessively slow generation
    // FLUX at >1024px on longest side uses significantly more VRAM and time
    const maxDim = 1024
    const w = options.width || 1024
    const h = options.height || 1024
    if (w > maxDim || h > maxDim) {
      const scale = maxDim / Math.max(w, h)
      options.width = Math.round((w * scale) / 8) * 8
      options.height = Math.round((h * scale) / 8) * 8
      console.log(`[ComfyUI] Capped FLUX resolution from ${w}x${h} to ${options.width}x${options.height}`)
    }

    // Ensure we're connected to the right port (8188 or 8000)
    const connectionCheck = await this.checkConnection()
    if (!connectionCheck.connected) {
      this.lastFluxError = 'Cannot connect to ComfyUI. Is it running?'
      console.error('[ComfyUI] ' + this.lastFluxError)
      return null
    }

    // First check what FLUX capabilities are available
    console.log('[ComfyUI] generateFlux called, checking FLUX capabilities...')
    console.log('[ComfyUI] Using baseUrl:', this.baseUrl)

    const capabilities = await this.getFluxCapabilities()
    console.log('[ComfyUI] FLUX capabilities:', capabilities)

    // Also check what model files are available
    const fluxModels = await this.getFluxModelsAvailable()
    console.log('[ComfyUI] Available FLUX models:', fluxModels)

    let workflow: ComfyUIWorkflow

    if (capabilities.unetLoader && capabilities.dualClipLoader) {
      // Check if we have the required model files
      const hasUnet = fluxModels.unetModels.some(m => m.toLowerCase().includes('flux'))
      const hasClipL = fluxModels.clipModels.some(m => m.toLowerCase().includes('clip_l') || m.toLowerCase().includes('clip-l'))
      const hasT5 = fluxModels.clipModels.some(m => m.toLowerCase().includes('t5'))
      const hasVae = fluxModels.vaeModels.some(m => m.toLowerCase().includes('ae') || m.toLowerCase().includes('flux'))

      console.log('[ComfyUI] Model file check:', { hasUnet, hasClipL, hasT5, hasVae })

      if (!hasUnet || !hasClipL || !hasT5 || !hasVae) {
        const missing = [
          !hasUnet && 'FLUX UNET (flux1-dev-fp8.safetensors in models/unet/)',
          !hasClipL && 'clip_l.safetensors (in models/clip/)',
          !hasT5 && 't5xxl_fp8_e4m3fn.safetensors (in models/clip/)',
          !hasVae && 'ae.safetensors (in models/vae/)'
        ].filter(Boolean).join(', ')
        this.lastFluxError = `Missing FLUX model files: ${missing}. Available: unet=${fluxModels.unetModels.join(',')}, clip=${fluxModels.clipModels.join(',')}, vae=${fluxModels.vaeModels.join(',')}`
        console.log('[ComfyUI] ' + this.lastFluxError)
        // Fall back to SDXL if model files are missing
        return this.generateImage(prompt, negativePrompt, {
          ...options,
          steps: options.steps || 20,
          cfg: options.cfg || 7.0,
        })
      }

      // Find the actual model filenames
      const unetName = fluxModels.unetModels.find(m => m.toLowerCase().includes('flux')) || 'flux1-dev-fp8.safetensors'
      const clipLName = fluxModels.clipModels.find(m => m.toLowerCase().includes('clip_l') || m.toLowerCase().includes('clip-l')) || 'clip_l.safetensors'
      const t5Name = fluxModels.clipModels.find(m => m.toLowerCase().includes('t5')) || 't5xxl_fp8_e4m3fn.safetensors'
      const vaeName = fluxModels.vaeModels.find(m => m === 'ae.safetensors')
        || fluxModels.vaeModels.find(m => m.toLowerCase() === 'ae.safetensors')
        || fluxModels.vaeModels.find(m => m.toLowerCase().startsWith('ae'))
        || 'ae.safetensors'

      console.log('[ComfyUI] Using model files:', { unetName, clipLName, t5Name, vaeName })

      // Use the full FLUX workflow with separate loaders (models/unet/)
      console.log('[ComfyUI] Using FLUX UNET workflow (models/unet/)')
      workflow = this.createFluxWorkflowDynamic(prompt, negativePrompt, options, {
        unetName,
        clipLName,
        t5Name,
        vaeName,
      })

      // Validate workflow before queueing (skip if capabilities are cached - nodes don't change mid-session)
      const skipValidation = this.capabilityCache.cachedAt > 0 && Date.now() - this.capabilityCache.cachedAt < this.CAPABILITY_CACHE_TTL
      if (skipValidation) {
        console.log('[ComfyUI] Skipping workflow validation (capabilities cached)')
      }
      const validation = skipValidation ? { valid: true, missingNodes: [] as string[], errors: [] as string[] } : await this.validateWorkflow(workflow)
      if (!validation.valid) {
        this.lastFluxError = `Workflow validation failed. Missing nodes: ${validation.missingNodes.join(', ')}`
        console.error('[ComfyUI] ' + this.lastFluxError)
        console.error('[ComfyUI] Errors:', validation.errors)

        // If EmptySD3LatentImage is missing, try using EmptyLatentImage instead
        if (validation.missingNodes.includes('EmptySD3LatentImage')) {
          console.log('[ComfyUI] EmptySD3LatentImage not available, trying EmptyLatentImage...')
          // Modify the workflow to use EmptyLatentImage instead
          if (workflow.prompt['6'] && workflow.prompt['6'].class_type === 'EmptySD3LatentImage') {
            workflow.prompt['6'].class_type = 'EmptyLatentImage'
            console.log('[ComfyUI] Switched to EmptyLatentImage')
            // Clear error if we fixed the only missing node
            if (validation.missingNodes.length === 1) {
              this.lastFluxError = null
            }
          }
        }

        // If FluxGuidance is missing, we can't proceed with FLUX
        if (validation.missingNodes.includes('FluxGuidance')) {
          this.lastFluxError = 'FluxGuidance node not available in ComfyUI. FLUX support may not be installed.'
          console.error('[ComfyUI] ' + this.lastFluxError)
          // Fall back to SDXL
          return this.generateImage(prompt, negativePrompt, {
            ...options,
            steps: options.steps || 20,
            cfg: options.cfg || 7.0,
          })
        }
      } else {
        console.log('[ComfyUI] Workflow validation passed')
      }
    } else if (capabilities.fluxGuidance) {
      // Fall back to checkpoint-based workflow with FluxGuidance
      console.log('[ComfyUI] Using FLUX checkpoint workflow (models/checkpoints/)')
      workflow = this.createFluxCheckpointWorkflow(prompt, negativePrompt, options)
    } else {
      // No FLUX support - try standard SDXL workflow
      console.log('[ComfyUI] No FLUX nodes available, using standard SDXL workflow')
      return this.generateImage(prompt, negativePrompt, {
        ...options,
        steps: options.steps || 20,
        cfg: options.cfg || 7.0,
      })
    }

    const saveNodeId = workflow.prompt._saveNodeId as string
    delete workflow.prompt._saveNodeId

    // Log the workflow for debugging
    console.log('[ComfyUI] Queueing FLUX workflow...')
    console.log('[ComfyUI] Workflow nodes:', Object.keys(workflow.prompt))
    console.log('[ComfyUI] Save node ID:', saveNodeId)

    // Log actual workflow structure for debugging
    for (const [nodeId, node] of Object.entries(workflow.prompt)) {
      const nodeAny = node as any
      if (nodeAny?.class_type) {
        console.log(`[ComfyUI]   Node ${nodeId}: ${nodeAny.class_type}`)
      }
    }

    const result = await this.queuePrompt(workflow)

    if (!result) {
      this.lastFluxError = 'Failed to queue FLUX workflow - ComfyUI rejected the prompt. Check node compatibility.'
      console.error('[ComfyUI] ' + this.lastFluxError)
      return null
    }
    console.log('[ComfyUI] FLUX workflow queued successfully, prompt_id:', result.prompt_id)

    // Verify the workflow is actually in the queue (with retries)
    let inQueue = false
    for (let retry = 0; retry < 3; retry++) {
      const queueStatus = await this.getQueueStatus()
      console.log('[ComfyUI] Queue after submission:', queueStatus.running.length, 'running,', queueStatus.pending.length, 'pending')

      inQueue = queueStatus.running.some(q => q.prompt_id === result.prompt_id || (q as any)[1] === result.prompt_id) ||
                queueStatus.pending.some(q => q.prompt_id === result.prompt_id || (q as any)[1] === result.prompt_id)

      if (inQueue) {
        console.log('[ComfyUI] Workflow verified in queue')
        break
      }

      // Not in queue yet - might need a moment to appear
      if (retry < 2) {
        console.log('[ComfyUI] Workflow not yet visible in queue, retrying in 500ms...')
        await new Promise(r => setTimeout(r, 500))
      }
    }

    if (!inQueue) {
      console.warn('[ComfyUI] Workflow not found in queue after submission - it may have started executing immediately or was rejected')
    }

    // Wait for the image to be generated (10 minute timeout for FLUX)
    // With proper settings (lowvram + split-cross-attention), FLUX fp8 on RTX 4080 takes ~20-40s
    // 10 minutes provides generous safety margin for slower systems or complex workflows
    const imageUrl = await this.waitForImage(result.prompt_id, saveNodeId, 600000)

    if (!imageUrl) {
      // Get final execution status for debugging
      const finalStatus = await this.getExecutionStatus(result.prompt_id)
      const queue = await this.getQueueStatus()
      const stillRunning = queue.running.some(q => q.prompt_id === result.prompt_id || (q as any)[1] === result.prompt_id)
      const stillPending = queue.pending.some(q => q.prompt_id === result.prompt_id || (q as any)[1] === result.prompt_id)

      if (stillRunning || stillPending) {
        this.lastFluxError = `Generation timed out but ComfyUI is still ${stillRunning ? 'running' : 'pending'}. The image may complete in ComfyUI - check ComfyUI directly.`
      } else if (finalStatus.status === 'not_found') {
        this.lastFluxError = finalStatus.error || 'Workflow was never executed by ComfyUI. Check ComfyUI console for errors or missing models/nodes.'
      } else {
        this.lastFluxError = finalStatus.error || `Workflow execution failed with status: ${finalStatus.status}`
      }
      console.error('[ComfyUI] FLUX generation failed. Final status:', finalStatus, 'Still running:', stillRunning, 'Still pending:', stillPending)
    }

    return imageUrl
  }

  /**
   * Generate image using quality mode preset
   */
  async generateWithQualityMode(
    prompt: string,
    negativePrompt: string = '',
    qualityMode: QualityMode = 'balanced',
    baseOptions: GenerateImageOptions = {}
  ): Promise<string | null> {
    const modeConfig = QUALITY_MODES[qualityMode]

    const options = {
      ...baseOptions,
      steps: baseOptions.steps || modeConfig.steps,
      cfg: baseOptions.cfg || modeConfig.cfg,
      sampler: baseOptions.sampler || modeConfig.sampler,
      scheduler: baseOptions.scheduler || modeConfig.scheduler,
    }

    // Cap resolution for FLUX models to avoid excessively slow generation
    // FLUX at >1024px on longest side uses significantly more VRAM and time
    if (modeConfig.model === 'flux-dev' || modeConfig.model === 'flux-schnell') {
      const maxDim = 1024
      const w = options.width || 1024
      const h = options.height || 1024
      if (w > maxDim || h > maxDim) {
        const scale = maxDim / Math.max(w, h)
        // Round to nearest multiple of 8 (required by latent space)
        options.width = Math.round((w * scale) / 8) * 8
        options.height = Math.round((h * scale) / 8) * 8
        console.log(`[ComfyUI] Capped FLUX resolution from ${w}x${h} to ${options.width}x${options.height}`)
      }
    }

    // Route to appropriate generation method based on model
    switch (modeConfig.model) {
      case 'flux-dev':
      case 'flux-schnell':
        return this.generateFlux(prompt, negativePrompt, {
          ...options,
          model: modeConfig.model,
        })

      case 'sdxl-lightning':
      default:
        return this.generateImage(prompt, negativePrompt, options)
    }
  }

  async queuePrompt(workflow: ComfyUIWorkflow): Promise<{ prompt_id: string; error?: string } | null> {
    try {
      // Ensure WebSocket is connected for progress tracking
      try {
        await this.connectWebSocket()
      } catch (wsError) {
        console.warn('WebSocket connection failed, progress tracking disabled:', wsError)
      }

      // Strip internal metadata keys that would crash ComfyUI 0.18.5+
      const cleanWorkflow = { ...workflow, prompt: { ...workflow.prompt } }
      delete cleanWorkflow.prompt._saveNodeId

      const response = await fetch(`${this.baseUrl}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanWorkflow),
      })

      // Read the response body regardless of status
      const responseText = await response.text()
      let result: any = null

      try {
        result = JSON.parse(responseText)
      } catch {
        console.error('[ComfyUI] Failed to parse response as JSON:', responseText)
      }

      if (!response.ok) {
        // Extract error details from ComfyUI response
        const errorInfo = result?.error || result?.node_errors || responseText
        console.error('[ComfyUI] Queue prompt failed:', response.status, response.statusText)
        console.error('[ComfyUI] Error details:', JSON.stringify(errorInfo, null, 2))

        // Check for specific node errors
        if (result?.node_errors) {
          for (const [nodeId, errors] of Object.entries(result.node_errors)) {
            console.error(`[ComfyUI] Node ${nodeId} errors:`, errors)
          }
        }

        return null
      }

      // Notify that prompt is queued
      if (result?.prompt_id) {
        this.notifyProgress(result.prompt_id, {
          promptId: result.prompt_id,
          status: 'queued',
        })
      }

      // Log queue position
      console.log('[ComfyUI] Prompt queued with ID:', result?.prompt_id)
      if (result?.number !== undefined) {
        console.log('[ComfyUI] Queue position:', result.number)
      }

      return result
    } catch (error) {
      console.error('[ComfyUI] Failed to queue prompt:', error)
      return null
    }
  }

  /**
   * Check ComfyUI queue status
   */
  async getQueueStatus(): Promise<{
    running: { prompt_id: string; prompt: any }[]
    pending: { prompt_id: string; prompt: any }[]
  }> {
    try {
      const response = await fetch(`${this.baseUrl}/queue`)
      if (!response.ok) {
        return { running: [], pending: [] }
      }
      const data = await response.json()
      return {
        running: data.queue_running || [],
        pending: data.queue_pending || [],
      }
    } catch {
      return { running: [], pending: [] }
    }
  }

  /**
   * Interrupt the current generation
   */
  async interruptGeneration(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/interrupt`, {
        method: 'POST',
      })
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Clear the entire ComfyUI queue (removes all pending and running jobs)
   */
  async clearQueue(): Promise<{ success: boolean; cleared: number }> {
    try {
      // First get current queue status
      const queueResponse = await fetch(`${this.baseUrl}/queue`)
      const queueData = await queueResponse.json()
      const totalJobs = (queueData.queue_running?.length || 0) + (queueData.queue_pending?.length || 0)

      // Interrupt current job
      await fetch(`${this.baseUrl}/interrupt`, { method: 'POST' })

      // Clear the queue
      const clearResponse = await fetch(`${this.baseUrl}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear: true }),
      })

      if (clearResponse.ok) {
        console.log(`[ComfyUI] Cleared queue: ${totalJobs} jobs removed`)
        return { success: true, cleared: totalJobs }
      }
      return { success: false, cleared: 0 }
    } catch (error) {
      console.error('[ComfyUI] Failed to clear queue:', error)
      return { success: false, cleared: 0 }
    }
  }

  /**
   * Check execution status and get any error messages from history
   * Status values:
   * - 'not_found': Prompt not in history (hasn't started or was rejected)
   * - 'pending': Prompt exists but waiting to execute
   * - 'running': Currently executing
   * - 'completed': Finished successfully
   * - 'error': Failed with error
   */
  async getExecutionStatus(promptId: string): Promise<{
    status: 'not_found' | 'pending' | 'running' | 'completed' | 'error'
    error?: string
    nodeErrors?: Record<string, any>
  }> {
    try {
      const historyResponse = await fetch(`${this.baseUrl}/history/${promptId}`)
      if (!historyResponse.ok) {
        return { status: 'not_found' }
      }

      const history = await historyResponse.json()
      const promptHistory = history[promptId]

      if (!promptHistory) {
        return { status: 'not_found' }
      }

      // Check for execution status
      if (promptHistory.status) {
        const statusStr = promptHistory.status.status_str
        if (statusStr === 'error') {
          // Extract error messages
          let errorMessage = 'Execution failed'
          const nodeErrors: Record<string, any> = {}

          if (promptHistory.status.messages) {
            for (const msg of promptHistory.status.messages) {
              if (msg[0] === 'execution_error') {
                const errorData = msg[1]
                errorMessage = errorData.exception_message || errorData.traceback?.join('\n') || 'Unknown error'
                if (errorData.node_id) {
                  nodeErrors[errorData.node_id] = {
                    type: errorData.node_type,
                    error: errorMessage
                  }
                }
              }
            }
          }

          return { status: 'error', error: errorMessage, nodeErrors }
        }
        if (statusStr === 'success') {
          return { status: 'completed' }
        }
      }

      // Check if there are outputs (completed)
      if (promptHistory.outputs && Object.keys(promptHistory.outputs).length > 0) {
        return { status: 'completed' }
      }

      return { status: 'running' }
    } catch (error) {
      console.error('[ComfyUI] Failed to get execution status:', error)
      return { status: 'not_found' }
    }
  }

  /**
   * Generate image with real-time progress tracking
   * @param prompt Text prompt
   * @param negativePrompt Negative prompt
   * @param options Generation options
   * @param onProgress Progress callback
   * @returns Image URL or null
   */
  async generateWithProgress(
    prompt: string,
    negativePrompt: string = '',
    options: GenerateImageOptions = {},
    onProgress?: ProgressCallback
  ): Promise<string | null> {
    const workflow = this.createSDXLLightningWorkflow(prompt, negativePrompt, options)
    const result = await this.queuePrompt(workflow)

    if (!result) return null

    // Register progress callback if provided
    let unsubscribe: (() => void) | undefined
    if (onProgress) {
      unsubscribe = this.onProgress(result.prompt_id, onProgress)
    }

    // Wait for the image to be generated
    return new Promise((resolve) => {
      let resolved = false

      const checkHistory = async () => {
        if (resolved) return
        try {
          // Check for WebSocket-reported errors first
          const wsError = this.promptErrors.get(result.prompt_id)
          if (wsError) {
            console.error('[ComfyUI] Workflow failed:', wsError)
            this.promptErrors.delete(result.prompt_id)
            if (onProgress) {
              onProgress({ promptId: result.prompt_id, status: 'error' })
            }
            unsubscribe?.()
            resolved = true
            resolve(null)
            return
          }

          // Check for execution errors via history
          const execStatus = await this.getExecutionStatus(result.prompt_id)
          if (execStatus.status === 'error') {
            console.error('[ComfyUI] Workflow execution failed:', execStatus.error)
            if (onProgress) {
              onProgress({ promptId: result.prompt_id, status: 'error' })
            }
            unsubscribe?.()
            resolved = true
            resolve(null)
            return
          }

          const historyResponse = await fetch(`${this.baseUrl}/history/${result.prompt_id}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[result.prompt_id]

            // Search all output nodes for images (not just hardcoded '7')
            if (promptHistory?.outputs) {
              for (const nodeId of Object.keys(promptHistory.outputs)) {
                if (promptHistory.outputs[nodeId]?.images?.[0]) {
                  const image = promptHistory.outputs[nodeId].images[0]
                  const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`

                  // Notify completion
                  if (onProgress) {
                    onProgress({ promptId: result.prompt_id, status: 'completed' })
                  }
                  unsubscribe?.()
                  resolved = true
                  resolve(imageUrl)
                  return
                }
              }
            }
          }

          // Check again in 1000ms (reduced from 500ms)
          setTimeout(checkHistory, 1000)
        } catch {
          setTimeout(checkHistory, 1000)
        }
      }

      // Start checking after a short delay
      setTimeout(checkHistory, 1000)

      // Timeout after 2 minutes
      setTimeout(() => {
        if (!resolved) {
          resolved = true
          unsubscribe?.()
          this.progressCallbacks.delete(result.prompt_id)
          this.promptErrors.delete(result.prompt_id)
          resolve(null)
        }
      }, 120000)
    })
  }

  async generateImage(
    prompt: string,
    negativePrompt: string = '',
    options: GenerateImageOptions = {}
  ): Promise<string | null> {
    const workflow = this.createSDXLLightningWorkflow(prompt, negativePrompt, options)
    const result = await this.queuePrompt(workflow)

    if (!result) return null

    // Wait for the image to be generated
    return new Promise((resolve) => {
      let resolved = false

      const checkHistory = async () => {
        if (resolved) return
        try {
          // Check for WebSocket-reported errors first
          const wsError = this.promptErrors.get(result.prompt_id)
          if (wsError) {
            console.error('[ComfyUI] Workflow failed:', wsError)
            this.promptErrors.delete(result.prompt_id)
            resolved = true
            resolve(null)
            return
          }

          // Check for execution errors via history
          const execStatus = await this.getExecutionStatus(result.prompt_id)
          if (execStatus.status === 'error') {
            console.error('[ComfyUI] Workflow execution failed:', execStatus.error)
            resolved = true
            resolve(null)
            return
          }

          const historyResponse = await fetch(`${this.baseUrl}/history/${result.prompt_id}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[result.prompt_id]

            // Search all output nodes for images (not just hardcoded '7')
            if (promptHistory?.outputs) {
              for (const nodeId of Object.keys(promptHistory.outputs)) {
                if (promptHistory.outputs[nodeId]?.images?.[0]) {
                  const image = promptHistory.outputs[nodeId].images[0]
                  const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
                  resolved = true
                  resolve(imageUrl)
                  return
                }
              }
            }
          }

          // Check again in 1000ms (reduced from 500ms)
          setTimeout(checkHistory, 1000)
        } catch {
          setTimeout(checkHistory, 1000)
        }
      }

      // Start checking after a short delay
      setTimeout(checkHistory, 1000)

      // Timeout after 2 minutes
      setTimeout(() => {
        if (!resolved) {
          resolved = true
          this.progressCallbacks.delete(result.prompt_id)
          this.promptErrors.delete(result.prompt_id)
          resolve(null)
        }
      }, 120000)
    })
  }

  async getImage(filename: string, subfolder: string = '', type: string = 'output'): Promise<string> {
    return `${this.baseUrl}/view?filename=${filename}&subfolder=${subfolder}&type=${type}`
  }

  /**
   * Fetch an image from ComfyUI and return it as a base64 data URL
   * This bypasses CORS issues when using images on canvas
   */
  async fetchImageAsDataUrl(imageUrl: string): Promise<string | null> {
    try {
      const response = await fetch(imageUrl)
      if (!response.ok) {
        console.error('[ComfyUI] Failed to fetch image:', response.status)
        return null
      }

      const arrayBuffer = await response.arrayBuffer()
      const base64 = Buffer.from(arrayBuffer).toString('base64')
      const contentType = response.headers.get('content-type') || 'image/png'
      return `data:${contentType};base64,${base64}`
    } catch (error) {
      console.error('[ComfyUI] Error fetching image as data URL:', error)
      return null
    }
  }

  async generateAdvanced(
    prompt: string,
    negativePrompt: string = '',
    options: AdvancedGenerateOptions = {}
  ): Promise<string | null> {
    const workflow = this.createAdvancedWorkflow(prompt, negativePrompt, options)
    const saveNodeId = workflow.prompt._saveNodeId
    delete workflow.prompt._saveNodeId // Remove our internal marker before sending

    const result = await this.queuePrompt(workflow)

    if (!result) return null

    // Reuse the shared wait loop so checkpoint generations get the same execution-error /
    // CUDA-OOM capture (into lastFluxError) and stuck-pending detection as the FLUX/quality
    // paths — instead of silently timing out after 3 minutes with no diagnostic.
    return this.waitForImage(result.prompt_id, saveNodeId, 180000)
  }

  /**
   * Upscale an existing image using an upscale model
   */
  async upscaleImage(
    imageFilename: string,
    options: { model?: string; scale?: number } = {}
  ): Promise<string | null> {
    const {
      model = '4x-UltraSharp.pth',
      scale = 4,
    } = options

    const workflow: ComfyUIWorkflow = {
      prompt: {
        '1': {
          class_type: 'LoadImage',
          inputs: {
            image: imageFilename,
          },
        },
        '2': {
          class_type: 'UpscaleModelLoader',
          inputs: {
            model_name: model,
          },
        },
        '3': {
          class_type: 'ImageUpscaleWithModel',
          inputs: {
            upscale_model: ['2', 0],
            image: ['1', 0],
          },
        },
        '4': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: `ForgeUI_upscaled_${scale}x`,
            images: ['3', 0],
          },
        },
      },
      client_id: this.clientId,
    }

    console.log('[ComfyUI upscaleImage] Queuing workflow for', imageFilename, 'model:', model, 'scale:', scale)
    const result = await this.queuePrompt(workflow)

    if (!result) {
      console.error('[ComfyUI upscaleImage] Failed to queue prompt')
      return null
    }

    console.log('[ComfyUI upscaleImage] Queued prompt_id:', result.prompt_id)

    return new Promise((resolve) => {
      let pollCount = 0
      const checkHistory = async () => {
        pollCount++
        try {
          const historyResponse = await fetch(`${this.baseUrl}/history/${result.prompt_id}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[result.prompt_id]

            if (promptHistory?.outputs?.['4']?.images?.[0]) {
              const image = promptHistory.outputs['4'].images[0]
              const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
              console.log('[ComfyUI upscaleImage] SUCCESS - Image URL:', imageUrl)
              resolve(imageUrl)
              return
            }

            if (promptHistory?.status?.status_str === 'error') {
              console.error('[ComfyUI upscaleImage] Workflow error:', JSON.stringify(promptHistory.status))
              resolve(null)
              return
            }
          }

          if (pollCount % 10 === 0) {
            console.log('[ComfyUI upscaleImage] Still waiting... poll #', pollCount)
          }
          setTimeout(checkHistory, 500)
        } catch (err) {
          console.error('[ComfyUI upscaleImage] Poll error:', err)
          setTimeout(checkHistory, 500)
        }
      }

      setTimeout(checkHistory, 1000)
      // Timeout after 3 minutes for upscaling
      setTimeout(() => {
        console.error('[ComfyUI upscaleImage] Timed out after 3 minutes')
        resolve(null)
      }, 180000)
    })
  }

  /**
   * Get available ControlNet models from ComfyUI
   */
  async getControlNetModels(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/ControlNetLoader`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.ControlNetLoader?.input?.required?.control_net_name?.[0] || []
    } catch {
      return []
    }
  }

  /**
   * Check if ControlNet preprocessors are available
   */
  async hasControlNetSupport(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/CannyEdgePreprocessor`)
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Generate image with ControlNet guidance
   */
  async generateWithControlNet(
    prompt: string,
    negativePrompt: string,
    referenceImageFilename: string,
    options: {
      controlnetModel: string
      controlnetType: string
      strength?: number
      width?: number
      height?: number
      steps?: number
      cfg?: number
      checkpoint?: string
    }
  ): Promise<string | null> {
    const {
      controlnetModel,
      controlnetType,
      strength = 0.8,
      width = 1024,
      height = 1024,
      steps = 25,
      cfg = 7.0,
      checkpoint = 'sdxl_lightning_8step.safetensors',
    } = options

    // Map controlnet type to preprocessor
    const preprocessors: Record<string, string> = {
      canny: 'CannyEdgePreprocessor',
      depth: 'DepthAnythingPreprocessor',
      openpose: 'OpenposePreprocessor',
      lineart: 'LineArtPreprocessor',
      tile: 'TilePreprocessor',
      softedge: 'HEDPreprocessor',
    }

    const preprocessorNode = preprocessors[controlnetType] || 'CannyEdgePreprocessor'

    const workflow: ComfyUIWorkflow = {
      prompt: {
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: { ckpt_name: checkpoint },
        },
        '2': {
          class_type: 'LoadImage',
          inputs: { image: referenceImageFilename },
        },
        '3': {
          class_type: preprocessorNode,
          inputs: {
            image: ['2', 0],
            resolution: Math.min(width, height),
          },
        },
        '4': {
          class_type: 'ControlNetLoader',
          inputs: { control_net_name: controlnetModel },
        },
        '5': {
          class_type: 'CLIPTextEncode',
          inputs: { text: prompt, clip: ['1', 1] },
        },
        '6': {
          class_type: 'CLIPTextEncode',
          inputs: { text: negativePrompt || 'blurry, low quality', clip: ['1', 1] },
        },
        '7': {
          class_type: 'ControlNetApplyAdvanced',
          inputs: {
            positive: ['5', 0],
            negative: ['6', 0],
            control_net: ['4', 0],
            image: ['3', 0],
            strength: strength,
            start_percent: 0.0,
            end_percent: 1.0,
          },
        },
        '8': {
          class_type: 'EmptyLatentImage',
          inputs: { width, height, batch_size: 1 },
        },
        '9': {
          class_type: 'KSampler',
          inputs: {
            seed: Math.floor(Math.random() * 2147483647),
            steps,
            cfg,
            sampler_name: 'euler',
            scheduler: 'normal',
            denoise: 1.0,
            model: ['1', 0],
            positive: ['7', 0],
            negative: ['7', 1],
            latent_image: ['8', 0],
          },
        },
        '10': {
          class_type: 'VAEDecode',
          inputs: { samples: ['9', 0], vae: ['1', 2] },
        },
        '11': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: `ForgeUI_ControlNet_${controlnetType}`,
            images: ['10', 0],
          },
        },
      },
      client_id: this.clientId,
    }

    const result = await this.queuePrompt(workflow)
    if (!result) return null

    return new Promise((resolve) => {
      const checkHistory = async () => {
        try {
          const historyResponse = await fetch(`${this.baseUrl}/history/${result.prompt_id}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[result.prompt_id]

            if (promptHistory?.outputs?.['11']?.images?.[0]) {
              const image = promptHistory.outputs['11'].images[0]
              const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
              resolve(imageUrl)
              return
            }
          }
          setTimeout(checkHistory, 500)
        } catch {
          setTimeout(checkHistory, 500)
        }
      }

      setTimeout(checkHistory, 1000)
      setTimeout(() => resolve(null), 300000)
    })
  }

  /**
   * Get available IP-Adapter models from ComfyUI
   */
  async getIPAdapterModels(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/IPAdapterModelLoader`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.IPAdapterModelLoader?.input?.required?.ipadapter_file?.[0] || []
    } catch {
      return []
    }
  }

  /**
   * Get available CLIP Vision models
   */
  async getClipVisionModels(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/CLIPVisionLoader`)
      if (!response.ok) return []

      const data = await response.json()
      return data?.CLIPVisionLoader?.input?.required?.clip_name?.[0] || []
    } catch {
      return []
    }
  }

  /**
   * Check if IP-Adapter nodes are available
   */
  async hasIPAdapterSupport(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/IPAdapterAdvanced`)
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Generate image with IP-Adapter style transfer
   */
  async generateWithIPAdapter(
    prompt: string,
    negativePrompt: string,
    styleReferenceFilename: string,
    options: {
      ipadapterModel: string
      clipVisionModel?: string
      weight?: number
      width?: number
      height?: number
      steps?: number
      cfg?: number
      checkpoint?: string
    }
  ): Promise<string | null> {
    const {
      ipadapterModel,
      clipVisionModel = 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
      weight = 0.7,
      width = 1024,
      height = 1024,
      steps = 25,
      cfg = 7.0,
      checkpoint = 'sdxl_lightning_8step.safetensors',
    } = options

    const workflow: ComfyUIWorkflow = {
      prompt: {
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: { ckpt_name: checkpoint },
        },
        '2': {
          class_type: 'LoadImage',
          inputs: { image: styleReferenceFilename },
        },
        '3': {
          class_type: 'CLIPVisionLoader',
          inputs: { clip_name: clipVisionModel },
        },
        '4': {
          class_type: 'IPAdapterModelLoader',
          inputs: { ipadapter_file: ipadapterModel },
        },
        '5': {
          // IPAdapterApply was removed from ComfyUI_IPAdapter_plus (v2); IPAdapterAdvanced replaces it.
          class_type: 'IPAdapterAdvanced',
          inputs: {
            model: ['1', 0],
            ipadapter: ['4', 0],
            image: ['2', 0],
            clip_vision: ['3', 0],
            weight: weight,
            weight_type: 'linear',
            combine_embeds: 'concat',
            start_at: 0.0,
            end_at: 1.0,
            embeds_scaling: 'V only',
          },
        },
        '6': {
          class_type: 'CLIPTextEncode',
          inputs: { text: prompt, clip: ['1', 1] },
        },
        '7': {
          class_type: 'CLIPTextEncode',
          inputs: { text: negativePrompt || 'blurry, low quality', clip: ['1', 1] },
        },
        '8': {
          class_type: 'EmptyLatentImage',
          inputs: { width, height, batch_size: 1 },
        },
        '9': {
          class_type: 'KSampler',
          inputs: {
            seed: Math.floor(Math.random() * 2147483647),
            steps,
            cfg,
            sampler_name: 'euler',
            scheduler: 'normal',
            denoise: 1.0,
            model: ['5', 0],
            positive: ['6', 0],
            negative: ['7', 0],
            latent_image: ['8', 0],
          },
        },
        '10': {
          class_type: 'VAEDecode',
          inputs: { samples: ['9', 0], vae: ['1', 2] },
        },
        '11': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: 'ForgeUI_IPAdapter',
            images: ['10', 0],
          },
        },
      },
      client_id: this.clientId,
    }

    const result = await this.queuePrompt(workflow)
    if (!result) return null

    return new Promise((resolve) => {
      const checkHistory = async () => {
        try {
          const historyResponse = await fetch(`${this.baseUrl}/history/${result.prompt_id}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[result.prompt_id]

            if (promptHistory?.outputs?.['11']?.images?.[0]) {
              const image = promptHistory.outputs['11'].images[0]
              const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
              resolve(imageUrl)
              return
            }
          }
          setTimeout(checkHistory, 500)
        } catch {
          setTimeout(checkHistory, 500)
        }
      }

      setTimeout(checkHistory, 1000)
      setTimeout(() => resolve(null), 300000)
    })
  }

  /**
   * Generate multiple variations of the same prompt
   * @param prompt Base prompt
   * @param negativePrompt Negative prompt
   * @param count Number of variations (default 4)
   * @param options Generation options
   * @param onProgress Progress callback for batch
   * @returns Array of image URLs
   */
  async generateBatch(
    prompt: string,
    negativePrompt: string = '',
    count: number = 4,
    options: GenerateImageOptions = {},
    onProgress?: (completed: number, total: number, imageUrl?: string) => void
  ): Promise<string[]> {
    const results: string[] = []
    const baseSeed = options.seed ?? Math.floor(Math.random() * 2147483647)

    // Generate each variation with a different seed
    for (let i = 0; i < count; i++) {
      const variationOptions = {
        ...options,
        seed: baseSeed + i,
      }

      const imageUrl = await this.generateImage(prompt, negativePrompt, variationOptions)

      if (imageUrl) {
        results.push(imageUrl)
      }

      // Notify progress
      if (onProgress) {
        onProgress(i + 1, count, imageUrl || undefined)
      }
    }

    return results
  }

  /**
   * Generate batch with parallel execution (faster but uses more VRAM)
   * Note: Only use if you have enough VRAM for parallel generations
   * @param prompt Base prompt
   * @param negativePrompt Negative prompt
   * @param count Number of variations
   * @param options Generation options
   * @returns Array of image URLs
   */
  async generateBatchParallel(
    prompt: string,
    negativePrompt: string = '',
    count: number = 4,
    options: GenerateImageOptions = {}
  ): Promise<string[]> {
    const baseSeed = options.seed ?? Math.floor(Math.random() * 2147483647)

    // Create promises for all generations
    const promises = Array.from({ length: count }, (_, i) => {
      const variationOptions = {
        ...options,
        seed: baseSeed + i,
      }
      return this.generateImage(prompt, negativePrompt, variationOptions)
    })

    // Wait for all to complete
    const results = await Promise.all(promises)

    // Filter out nulls
    return results.filter((url): url is string => url !== null)
  }

  /**
   * Generate variations from an existing image (img2img style)
   * Creates variations by adding noise to the source image
   * @param sourceImageFilename Filename of source image in ComfyUI
   * @param prompt Prompt for generation
   * @param negativePrompt Negative prompt
   * @param options Generation options including denoise level
   * @returns Image URL or null
   */
  async generateVariation(
    sourceImageFilename: string,
    prompt: string,
    negativePrompt: string = '',
    options: GenerateImageOptions & { denoise?: number } = {}
  ): Promise<string | null> {
    const {
      steps = 20,
      cfg = 7.0,
      sampler = 'euler',
      scheduler = 'normal',
      seed = Math.floor(Math.random() * 2147483647),
      denoise = 0.5, // Lower = more similar to original
    } = options
    // Note: width/height not used - img2img inherits dimensions from source image

    // Get first available checkpoint
    const checkpoints = await this.getCheckpoints()
    const checkpoint = checkpoints[0] || 'sdxl_lightning_8step.safetensors'

    const workflow: ComfyUIWorkflow = {
      prompt: {
        '1': {
          class_type: 'CheckpointLoaderSimple',
          inputs: { ckpt_name: checkpoint },
        },
        '2': {
          class_type: 'LoadImage',
          inputs: { image: sourceImageFilename },
        },
        '3': {
          class_type: 'CLIPTextEncode',
          inputs: { text: prompt, clip: ['1', 1] },
        },
        '4': {
          class_type: 'CLIPTextEncode',
          inputs: { text: negativePrompt || 'blurry, low quality', clip: ['1', 1] },
        },
        // Encode image to latent
        '5': {
          class_type: 'VAEEncode',
          inputs: {
            pixels: ['2', 0],
            vae: ['1', 2],
          },
        },
        // Add noise and denoise (img2img)
        '6': {
          class_type: 'KSampler',
          inputs: {
            seed,
            steps,
            cfg,
            sampler_name: sampler,
            scheduler,
            denoise, // This controls similarity - lower = more like original
            model: ['1', 0],
            positive: ['3', 0],
            negative: ['4', 0],
            latent_image: ['5', 0],
          },
        },
        '7': {
          class_type: 'VAEDecode',
          inputs: {
            samples: ['6', 0],
            vae: ['1', 2],
          },
        },
        '8': {
          class_type: 'SaveImage',
          inputs: {
            filename_prefix: 'ForgeUI_Variation',
            images: ['7', 0],
          },
        },
        _saveNodeId: '8',
      },
      client_id: this.clientId,
    }

    const saveNodeId = workflow.prompt._saveNodeId
    delete workflow.prompt._saveNodeId

    const result = await this.queuePrompt(workflow)
    if (!result) return null

    return new Promise((resolve) => {
      const checkHistory = async () => {
        try {
          const historyResponse = await fetch(`${this.baseUrl}/history/${result.prompt_id}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[result.prompt_id]

            if (promptHistory?.outputs?.[saveNodeId]?.images?.[0]) {
              const image = promptHistory.outputs[saveNodeId].images[0]
              const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
              resolve(imageUrl)
              return
            }
          }
          setTimeout(checkHistory, 500)
        } catch {
          setTimeout(checkHistory, 500)
        }
      }

      setTimeout(checkHistory, 1000)
      setTimeout(() => resolve(null), 120000)
    })
  }

  /**
   * Generate multiple variations from an existing image
   * @param sourceImageFilename Filename of source image
   * @param prompt Prompt for generation
   * @param negativePrompt Negative prompt
   * @param count Number of variations
   * @param options Generation options
   * @returns Array of image URLs
   */
  async generateVariationBatch(
    sourceImageFilename: string,
    prompt: string,
    negativePrompt: string = '',
    count: number = 4,
    options: GenerateImageOptions & { denoise?: number } = {}
  ): Promise<string[]> {
    const results: string[] = []
    const baseSeed = options.seed ?? Math.floor(Math.random() * 2147483647)

    for (let i = 0; i < count; i++) {
      const variationOptions = {
        ...options,
        seed: baseSeed + i,
      }

      const imageUrl = await this.generateVariation(
        sourceImageFilename,
        prompt,
        negativePrompt,
        variationOptions
      )

      if (imageUrl) {
        results.push(imageUrl)
      }
    }

    return results
  }

  // ============================================
  // V2 ENHANCED GENERATION METHODS
  // State-of-the-art diffusion techniques
  // ============================================

  /**
   * Check if PAG (Perturbed-Attention Guidance) nodes are available
   * Checks for both node naming conventions used by different PAG implementations
   */
  async hasPAGSupport(): Promise<boolean> {
    try {
      // Check for sd-perturbed-attention node naming
      const response1 = await fetch(`${this.baseUrl}/object_info/PerturbedAttention`)
      if (response1.ok) return true

      // Check for alternative naming convention
      const response2 = await fetch(`${this.baseUrl}/object_info/PerturbedAttentionGuidance`)
      return response2.ok
    } catch {
      return false
    }
  }

  /**
   * Check if GLIGEN nodes are available for layout-aware generation
   */
  async hasGLIGENSupport(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/GLIGENLoader`)
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Check if UltimateSDUpscale is available for tiled upscaling
   */
  async hasUltimateSDUpscaleSupport(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/object_info/UltimateSDUpscale`)
      return response.ok
    } catch {
      return false
    }
  }

  /**
   * Get available V2 quality modes
   */
  getQualityModesV2(): Record<QualityModeV2, QualityModeConfigV2> {
    return QUALITY_MODES_V2
  }

  /**
   * Generate image using V2 quality mode with advanced techniques
   * This is the recommended method for best quality results
   *
   * @param exactPrompt - When true, sends prompt verbatim without UI-specific enhancements
   */
  async generateWithQualityModeV2(
    prompt: string,
    negativePrompt: string = '',
    qualityMode: QualityModeV2 = 'balanced',
    baseOptions: GenerateImageOptions & { exactPrompt?: boolean } = {}
  ): Promise<string | null> {
    const modeConfig = QUALITY_MODES_V2[qualityMode]
    const { exactPrompt, ...restOptions } = baseOptions

    // Literal prompt by default: only append the UI-design suffix when the user opts in.
    // (FLUX ignores negative prompts — handled inside the helper.)
    const { positive: enhancedPrompt, negative: enhancedNegative } =
      buildQualityPrompts(prompt, negativePrompt, modeConfig, exactPrompt)

    if (exactPrompt) {
      console.log('[ComfyUI] Using exact prompt mode - no enhancements applied')
    }

    // Check for PAG support
    const hasPAG = modeConfig.pag.enabled ? await this.hasPAGSupport() : false

    // For instant/fast modes, use simple generation
    if (qualityMode === 'instant' || qualityMode === 'fast') {
      const options = {
        ...restOptions,
        width: restOptions.width || 1024,
        height: restOptions.height || 1024,
        steps: modeConfig.steps,
        cfg: modeConfig.cfg,
        sampler: modeConfig.sampler.sampler,
        scheduler: modeConfig.sampler.scheduler,
      }

      if (modeConfig.model === 'sdxl-lightning') {
        return this.generateImage(enhancedPrompt, enhancedNegative, options)
      } else {
        return this.generateFlux(enhancedPrompt, enhancedNegative, {
          ...options,
          model: modeConfig.model,
        })
      }
    }

    // For balanced/quality/maximum modes, use enhanced techniques
    if (modeConfig.multiPass.enabled) {
      // Use multi-pass refinement
      return this.generateWithMultiPass(
        enhancedPrompt,
        enhancedNegative,
        qualityMode,
        restOptions
      )
    } else if (hasPAG && modeConfig.pag.enabled) {
      // Use PAG-enhanced generation
      return this.generateWithPAG(
        enhancedPrompt,
        enhancedNegative,
        {
          ...restOptions,
          steps: modeConfig.steps,
          cfg: modeConfig.cfg,
          pag: { pagScale: modeConfig.pag.scale },
          sampler: modeConfig.sampler,
        },
        modeConfig.model === 'flux-dev' || modeConfig.model === 'flux-schnell'
      )
    } else {
      // Fallback to standard generation with advanced sampler
      const options = {
        ...restOptions,
        steps: modeConfig.steps,
        cfg: modeConfig.cfg,
        sampler: modeConfig.sampler.sampler,
        scheduler: modeConfig.sampler.scheduler,
      }

      if (modeConfig.model === 'flux-dev' || modeConfig.model === 'flux-schnell') {
        return this.generateFlux(enhancedPrompt, enhancedNegative, {
          ...options,
          model: modeConfig.model,
        })
      } else {
        return this.generateImage(enhancedPrompt, enhancedNegative, options)
      }
    }
  }

  /**
   * Generate image with PAG (Perturbed-Attention Guidance)
   * PAG dramatically improves structure and coherence
   */
  async generateWithPAG(
    prompt: string,
    negativePrompt: string = '',
    options: PAGGenerateOptions | PAGFluxOptions = {},
    isFlux: boolean = true
  ): Promise<string | null> {
    // Verify PAG support
    const hasPAG = await this.hasPAGSupport()
    if (!hasPAG) {
      console.warn('PAG nodes not available, falling back to standard generation')
      // Fallback to standard generation
      if (isFlux) {
        return this.generateFlux(prompt, negativePrompt, options as PAGFluxOptions)
      } else {
        return this.generateImage(prompt, negativePrompt, options)
      }
    }

    let workflow: ComfyUIWorkflow

    if (isFlux) {
      workflow = createFluxPAGWorkflow(
        prompt,
        negativePrompt,
        options as PAGFluxOptions,
        this.clientId
      )
    } else {
      workflow = createSDXLPAGWorkflow(
        prompt,
        negativePrompt,
        options as PAGGenerateOptions,
        this.clientId
      )
    }

    const saveNodeId = workflow.prompt._saveNodeId as string
    delete workflow.prompt._saveNodeId

    const result = await this.queuePrompt(workflow)
    if (!result) return null

    return this.waitForImage(result.prompt_id, saveNodeId, 300000)
  }

  /**
   * Generate image with multi-pass refinement pipeline
   * Produces dramatically better detail and sharpness
   */
  async generateWithMultiPass(
    prompt: string,
    negativePrompt: string = '',
    qualityLevel: 'balanced' | 'quality' | 'maximum' = 'quality',
    baseOptions: GenerateImageOptions = {}
  ): Promise<string | null> {
    const width = baseOptions.width || 1024
    const height = baseOptions.height || 1024

    const modeConfig = QUALITY_MODES_V2[qualityLevel]
    const multiPassConfig = getMultiPassConfig(qualityLevel, width, height)

    // Add PAG if supported
    const hasPAG = await this.hasPAGSupport()
    if (hasPAG && modeConfig.pag.enabled) {
      multiPassConfig.pag = modeConfig.pag
    }

    // Determine model type
    const isFlux = modeConfig.model === 'flux-dev' || modeConfig.model === 'flux-schnell'

    let workflow: ComfyUIWorkflow

    if (isFlux) {
      workflow = createFluxMultiPassWorkflow(
        prompt,
        negativePrompt,
        {
          ...multiPassConfig,
          fluxGuidance: 3.5,
        },
        this.clientId
      )
    } else {
      workflow = createSDXLMultiPassWorkflow(
        prompt,
        negativePrompt,
        multiPassConfig,
        this.clientId
      )
    }

    const saveNodeId = workflow.prompt._saveNodeId as string
    delete workflow.prompt._saveNodeId

    const result = await this.queuePrompt(workflow)
    if (!result) return null

    // Multi-pass takes longer, use 5 minute timeout
    return this.waitForImage(result.prompt_id, saveNodeId, 300000)
  }

  /**
   * Enhanced upscale with optional refinement
   * Best for UI designs with text
   */
  async upscaleWithRefinement(
    imageFilename: string,
    prompt: string = 'high quality, sharp details',
    negativePrompt: string = 'blurry, low quality',
    options: {
      scale?: 2 | 4
      model?: string
      refine?: boolean
      refineDenoise?: number
    } = {}
  ): Promise<string | null> {
    const {
      scale = 4,
      model = UPSCALE_MODELS.ultraSharp,
      refine = true,
      refineDenoise = 0.2,
    } = options

    if (!refine) {
      // Simple upscale without refinement
      return this.upscaleImage(imageFilename, { model, scale })
    }

    // Create upscale + refine workflow
    const workflow = createUpscaleRefineSimpleWorkflow(
      imageFilename,
      prompt,
      negativePrompt,
      {
        model,
        scale,
        refineEnabled: true,
        refineDenoise,
        refineSteps: 12,
        refineSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      },
      this.clientId
    )

    const saveNodeId = workflow.prompt._saveNodeId as string
    delete workflow.prompt._saveNodeId

    const result = await this.queuePrompt(workflow)
    if (!result) return null

    // Tiled upscale with refinement can take 10-15 minutes for large images
    return this.waitForImage(result.prompt_id, saveNodeId, 900000)
  }

  /**
   * Helper method to wait for image generation to complete
   * Now with proper error detection, reporting, and stuck-pending detection
   */
  private waitForImage(promptId: string, saveNodeId: string, timeoutMs: number = 120000): Promise<string | null> {
    // Log WebSocket status for debugging
    console.log(`[ComfyUI] waitForImage started for prompt ${promptId}`)
    console.log(`[ComfyUI] WebSocket connected: ${this.wsConnected}, readyState: ${this.ws?.readyState ?? 'no socket'}`)

    return new Promise((resolve) => {
      let hasResolved = false
      let checkCount = 0
      const startTime = Date.now()

      // Track stuck-pending state: if prompt is not_found AND not in queue for too long, fail early
      // Use 2 minutes (240 checks) to allow for slow model loading on some systems
      let consecutiveNotFoundNotInQueue = 0
      const MAX_NOT_FOUND_NOT_IN_QUEUE = 240 // 2 minutes (240 * 500ms polling interval)

      const checkHistory = async () => {
        if (hasResolved) return
        checkCount++

        try {
          // Get queue status for stuck-pending detection
          const queue = await this.getQueueStatus()
          const inRunning = queue.running.some(q => q.prompt_id === promptId || (q as any)[1] === promptId)
          const inPending = queue.pending.some(q => q.prompt_id === promptId || (q as any)[1] === promptId)

          // Log progress every 10 checks (5 seconds)
          if (checkCount % 10 === 0) {
            const elapsed = Math.round((Date.now() - startTime) / 1000)
            console.log(`[ComfyUI] Waiting for prompt ${promptId} (${elapsed}s elapsed)`)
            console.log(`[ComfyUI] Queue status: ${queue.running.length} running, ${queue.pending.length} pending`)

            if (inRunning) {
              console.log('[ComfyUI] Our prompt is currently running')
            } else if (inPending) {
              console.log('[ComfyUI] Our prompt is waiting in queue')
            } else {
              console.log('[ComfyUI] Our prompt is not in the active queue (may be processing or completed)')
            }
          }

          // First check execution status for errors
          const execStatus = await this.getExecutionStatus(promptId)

          // Check for WebSocket errors first (these arrive before history is updated)
          const wsError = this.promptErrors.get(promptId)
          if (wsError) {
            console.error('[ComfyUI] Workflow failed (WebSocket error):', wsError)
            this.lastFluxError = wsError
            this.promptErrors.delete(promptId) // Clean up
            hasResolved = true
            resolve(null)
            return
          }

          // Stuck-pending detection: if not_found and not in queue, likely rejected silently
          if (execStatus.status === 'not_found') {
            if (!inRunning && !inPending) {
              consecutiveNotFoundNotInQueue++
              if (consecutiveNotFoundNotInQueue >= MAX_NOT_FOUND_NOT_IN_QUEUE) {
                const elapsed = Math.round((Date.now() - startTime) / 1000)
                console.error(`[ComfyUI] Workflow stuck: not found in history or queue after ${elapsed}s`)
                this.lastFluxError = `Workflow not found in ComfyUI queue or history after ${elapsed}s. It may have been rejected silently. Check ComfyUI console for errors.`
                hasResolved = true
                resolve(null)
                return
              }
            } else {
              // Still in queue, reset counter
              consecutiveNotFoundNotInQueue = 0
            }
          } else {
            // Found in history, reset counter
            consecutiveNotFoundNotInQueue = 0
          }

          if (execStatus.status === 'error') {
            console.error('[ComfyUI] Workflow execution failed:', execStatus.error)
            if (execStatus.nodeErrors) {
              console.error('[ComfyUI] Node errors:', JSON.stringify(execStatus.nodeErrors, null, 2))
            }
            this.lastFluxError = execStatus.error || 'Workflow execution failed'
            hasResolved = true
            resolve(null)
            return
          }

          if (execStatus.status === 'completed') {
            // Check for output
            const historyResponse = await fetch(`${this.baseUrl}/history/${promptId}`)
            if (historyResponse.ok) {
              const history = await historyResponse.json()
              const promptHistory = history[promptId]

              if (promptHistory?.outputs?.[saveNodeId]?.images?.[0]) {
                const image = promptHistory.outputs[saveNodeId].images[0]
                const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
                console.log('[ComfyUI] Image generation completed:', imageUrl)
                this.promptErrors.delete(promptId) // Clean up
                hasResolved = true
                resolve(imageUrl)
                return
              } else {
                // Completed but no output at expected node - check all nodes
                console.log('[ComfyUI] Completed but no output at node', saveNodeId)
                console.log('[ComfyUI] Available outputs:', Object.keys(promptHistory?.outputs || {}))

                // Try to find any image output
                for (const [nodeId, output] of Object.entries(promptHistory?.outputs || {})) {
                  const outputAny = output as any
                  if (outputAny?.images?.[0]) {
                    const image = outputAny.images[0]
                    const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
                    console.log('[ComfyUI] Found image at node', nodeId, ':', imageUrl)
                    hasResolved = true
                    resolve(imageUrl)
                    return
                  }
                }
              }
            }
          }

          // Check for completed output (backup check)
          const historyResponse = await fetch(`${this.baseUrl}/history/${promptId}`)
          if (historyResponse.ok) {
            const history = await historyResponse.json()
            const promptHistory = history[promptId]

            if (promptHistory?.outputs?.[saveNodeId]?.images?.[0]) {
              const image = promptHistory.outputs[saveNodeId].images[0]
              const imageUrl = `${this.baseUrl}/view?filename=${image.filename}&subfolder=${image.subfolder || ''}&type=${image.type || 'output'}`
              hasResolved = true
              resolve(imageUrl)
              return
            }
          }

          // Check again in 500ms
          setTimeout(checkHistory, 500)
        } catch (error) {
          console.error('[ComfyUI] Error checking history:', error)
          setTimeout(checkHistory, 500)
        }
      }

      // Start checking after a short delay
      setTimeout(checkHistory, 1000)

      // Timeout
      setTimeout(async () => {
        if (!hasResolved) {
          const elapsed = Math.round((Date.now() - startTime) / 1000)
          console.error(`[ComfyUI] Workflow timed out after ${elapsed}s`)

          // Get final queue status
          const queue = await this.getQueueStatus()
          console.error('[ComfyUI] Final queue status:', queue)

          // Get final execution status
          const execStatus = await this.getExecutionStatus(promptId)
          console.error('[ComfyUI] Final execution status:', execStatus)

          this.lastFluxError = `Timeout after ${elapsed}s. Status: ${execStatus.status}. Queue: ${queue.running.length} running, ${queue.pending.length} pending`

          hasResolved = true
          resolve(null)
        }
      }, timeoutMs)
    })
  }

  // ==========================================
  // INPAINTING / IMAGE EDITING METHODS
  // ==========================================

  /**
   * Upload an image to ComfyUI's input folder
   * Required for inpainting and other image-based workflows
   * @param imageData Base64 encoded image data (with or without data URL prefix)
   * @param filename Desired filename (will be made unique)
   * @returns The filename as stored in ComfyUI, or null on failure
   */
  async uploadImage(imageData: string, filename: string = 'image.png'): Promise<string | null> {
    try {
      // Remove data URL prefix if present
      const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '')

      // Convert base64 to binary
      const binaryData = Buffer.from(base64Data, 'base64')

      // Create form data
      const formData = new FormData()
      const blob = new Blob([binaryData], { type: 'image/png' })
      formData.append('image', blob, filename)
      formData.append('type', 'input')
      formData.append('overwrite', 'true')

      const response = await fetch(`${this.baseUrl}/upload/image`, {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        console.error('[ComfyUI] Image upload failed:', response.statusText)
        return null
      }

      const result = await response.json()
      console.log('[ComfyUI] Image uploaded successfully:', result.name)
      return result.name
    } catch (error) {
      console.error('[ComfyUI] Error uploading image:', error)
      return null
    }
  }

  /**
   * Inpaint an image using a mask
   * @param sourceImageData Base64 source image to edit
   * @param maskData Base64 mask (white = areas to edit, black = preserve)
   * @param prompt Description of what to generate in the masked area
   * @param negativePrompt What to avoid
   * @param options Additional options (denoise, steps, etc.)
   * @returns URL to the generated image, or null on failure
   */
  async inpaint(
    sourceImageData: string,
    maskData: string,
    prompt: string,
    negativePrompt: string = '',
    options: {
      denoise?: number
      steps?: number
      cfg?: number
      checkpoint?: string
      useFlux?: boolean
    } = {}
  ): Promise<string | null> {
    const {
      denoise = 0.85,
      steps = 25,
      cfg = 7.0,
      checkpoint,
      useFlux = false,
    } = options

    // Upload source image
    const timestamp = Date.now()
    const sourceFilename = await this.uploadImage(sourceImageData, `inpaint_source_${timestamp}.png`)
    if (!sourceFilename) {
      console.error('[ComfyUI] Failed to upload source image for inpainting')
      return null
    }

    // Upload mask image
    const maskFilename = await this.uploadImage(maskData, `inpaint_mask_${timestamp}.png`)
    if (!maskFilename) {
      console.error('[ComfyUI] Failed to upload mask image for inpainting')
      return null
    }

    // Import the workflow creator
    const { createInpaintWorkflow, createFluxInpaintWorkflow } = await import('./InpaintWorkflow')

    let workflow: ComfyUIWorkflow
    if (useFlux && await this.hasFluxSupport()) {
      workflow = createFluxInpaintWorkflow(
        prompt,
        negativePrompt,
        sourceFilename,
        maskFilename,
        { denoise, steps },
        this.clientId
      )
    } else {
      workflow = createInpaintWorkflow(
        prompt,
        negativePrompt,
        sourceFilename,
        maskFilename,
        {
          denoise,
          steps,
          cfg,
          checkpoint: checkpoint || 'sdxl_lightning_8step.safetensors',
        },
        this.clientId
      )
    }

    const saveNodeId = workflow.prompt._saveNodeId as string
    delete workflow.prompt._saveNodeId

    console.log('[ComfyUI] Queueing inpaint workflow...')
    const result = await this.queuePrompt(workflow)
    if (!result) {
      console.error('[ComfyUI] Failed to queue inpaint workflow')
      return null
    }

    // Inpainting may take a while, use 5 minute timeout
    return this.waitForImage(result.prompt_id, saveNodeId, 300000)
  }

  /**
   * Edit an entire image (img2img) without a mask
   * @param sourceImageData Base64 source image to edit
   * @param prompt Description of the desired changes
   * @param negativePrompt What to avoid
   * @param options Additional options (denoise controls how much to change)
   * @returns URL to the generated image, or null on failure
   */
  async editImage(
    sourceImageData: string,
    prompt: string,
    negativePrompt: string = '',
    options: {
      denoise?: number // 0.3 = subtle, 0.5 = moderate, 0.75 = significant
      steps?: number
      cfg?: number
      checkpoint?: string
    } = {}
  ): Promise<string | null> {
    const {
      denoise = 0.75,
      steps = 25,
      cfg = 7.0,
      checkpoint,
    } = options

    // Upload source image
    const timestamp = Date.now()
    const sourceFilename = await this.uploadImage(sourceImageData, `edit_source_${timestamp}.png`)
    if (!sourceFilename) {
      console.error('[ComfyUI] Failed to upload source image for editing')
      return null
    }

    // Import the workflow creator
    const { createImg2ImgWorkflow } = await import('./InpaintWorkflow')

    const workflow = createImg2ImgWorkflow(
      prompt,
      negativePrompt,
      sourceFilename,
      {
        denoise,
        steps,
        cfg,
        checkpoint: checkpoint || 'sdxl_lightning_8step.safetensors',
      },
      this.clientId
    )

    const saveNodeId = workflow.prompt._saveNodeId as string
    delete workflow.prompt._saveNodeId

    console.log('[ComfyUI] Queueing img2img workflow...')
    const result = await this.queuePrompt(workflow)
    if (!result) {
      console.error('[ComfyUI] Failed to queue img2img workflow')
      return null
    }

    return this.waitForImage(result.prompt_id, saveNodeId, 300000)
  }

  /**
   * Get feature support status for V2 enhancements
   */
  async getV2FeatureSupport(): Promise<{
    pag: boolean
    gligen: boolean
    ultimateUpscale: boolean
    flux: boolean
    controlnet: boolean
  }> {
    const [pag, gligen, ultimateUpscale, flux, controlnet] = await Promise.all([
      this.hasPAGSupport(),
      this.hasGLIGENSupport(),
      this.hasUltimateSDUpscaleSupport(),
      this.hasFluxSupport(),
      this.hasControlNetSupport(),
    ])

    return { pag, gligen, ultimateUpscale, flux, controlnet }
  }

  /**
   * Get debug information about the current connection state
   */
  async getDebugInfo(): Promise<{
    baseUrl: string
    clientId: string
    wsConnected: boolean
    hasFluxSupport: boolean
    fluxCapabilities: {
      fluxGuidance: boolean
      unetLoader: boolean
      dualClipLoader: boolean
      modelSamplingFlux: boolean
      emptySD3LatentImage: boolean
      vaeLoader: boolean
    }
    fluxModels: {
      unetModels: string[]
      clipModels: string[]
      vaeModels: string[]
    }
    connectionTest: { connected: boolean; error?: string }
  }> {
    let connectionTest: { connected: boolean; error?: string } = { connected: false }
    let hasFlux = false

    try {
      // Test the current baseUrl
      const response = await fetch(`${this.baseUrl}/system_stats`, {
        method: 'GET',
        signal: AbortSignal.timeout(3000)
      })
      connectionTest = { connected: response.ok }
    } catch (error) {
      connectionTest = {
        connected: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }

    try {
      hasFlux = await this.hasFluxSupport()
    } catch {
      hasFlux = false
    }

    // Get detailed FLUX capabilities
    let fluxCapabilities = {
      fluxGuidance: false,
      unetLoader: false,
      dualClipLoader: false,
      modelSamplingFlux: false,
      emptySD3LatentImage: false,
      vaeLoader: false,
    }
    try {
      fluxCapabilities = await this.getFluxCapabilities()
    } catch {
      // Keep defaults
    }

    // Get available FLUX model files
    let fluxModels = {
      unetModels: [] as string[],
      clipModels: [] as string[],
      vaeModels: [] as string[],
    }
    try {
      fluxModels = await this.getFluxModelsAvailable()
    } catch {
      // Keep defaults
    }

    return {
      baseUrl: this.baseUrl,
      clientId: this.clientId,
      wsConnected: this.wsConnected,
      hasFluxSupport: hasFlux,
      fluxCapabilities,
      fluxModels,
      connectionTest
    }
  }

  /**
   * Upload a video file to ComfyUI's input folder.
   * VHS nodes accept videos uploaded through the /upload/image endpoint.
   * @param filePath Absolute path to the video file on disk
   * @param filename Optional filename override
   * @returns The filename as stored in ComfyUI, or null on failure
   */
  async uploadVideo(filePath: string, filename?: string): Promise<string | null> {
    try {
      const fs = await import('node:fs')
      const path = await import('node:path')
      const videoFilename = filename || path.basename(filePath)

      // Determine ComfyUI's input directory by querying /system_stats or using known paths
      let inputDir: string | null = null

      // Try to get input dir from ComfyUI's /system_stats endpoint
      try {
        const resp = await fetch(`${this.baseUrl}/system_stats`)
        if (resp.ok) {
          // ComfyUI doesn't expose input dir in system_stats, so try common locations
        }
      } catch {}

      // Known ComfyUI input directories (check in order)
      const candidateDirs = [
        'C:\\Users\\soon2\\Documents\\ComfyUI\\input',
        path.join(process.env.USERPROFILE || '', 'Documents', 'ComfyUI', 'input'),
        path.join(process.env.APPDATA || '', 'ComfyUI', 'input'),
      ]

      for (const dir of candidateDirs) {
        if (fs.existsSync(dir)) {
          inputDir = dir
          break
        }
      }

      if (!inputDir) {
        console.error('[ComfyUI] Could not find ComfyUI input directory')
        // Fallback: try HTTP upload anyway
        return this.uploadVideoViaHTTP(filePath, videoFilename)
      }

      // Copy the video file to ComfyUI's input directory
      const destPath = path.join(inputDir, videoFilename)
      fs.copyFileSync(filePath, destPath)
      console.log('[ComfyUI] Video copied to input dir:', destPath)
      return videoFilename
    } catch (error) {
      console.error('[ComfyUI] Error uploading video:', error)
      return null
    }
  }

  /** Fallback: upload video via HTTP (may fail for large files) */
  private async uploadVideoViaHTTP(filePath: string, videoFilename: string): Promise<string | null> {
    try {
      const fs = await import('node:fs')
      const path = await import('node:path')
      const videoBuffer = fs.readFileSync(filePath)
      const ext = path.extname(videoFilename).toLowerCase().slice(1)
      const mimeMap: Record<string, string> = {
        mp4: 'video/mp4', webm: 'video/webm', avi: 'video/x-msvideo',
        mov: 'video/quicktime', mkv: 'video/x-matroska',
      }
      const mime = mimeMap[ext] || 'video/mp4'

      const formData = new FormData()
      const blob = new Blob([videoBuffer], { type: mime })
      formData.append('image', blob, videoFilename)
      formData.append('type', 'input')
      formData.append('overwrite', 'true')

      const response = await fetch(`${this.baseUrl}/upload/image`, {
        method: 'POST',
        body: formData,
      })

      if (!response.ok) {
        console.error('[ComfyUI] Video HTTP upload failed:', response.statusText)
        return null
      }

      const result = await response.json()
      console.log('[ComfyUI] Video uploaded via HTTP:', result.name)
      return result.name
    } catch (error) {
      console.error('[ComfyUI] Error in HTTP video upload:', error)
      return null
    }
  }

  /**
   * Upscale a video that has already been uploaded to ComfyUI.
   * @param videoFilename The filename in ComfyUI's input folder
   * @param options Upscale options (model, scale, fps, preserveAudio)
   * @returns Object with output filename info, or null on failure
   */
  async upscaleVideo(
    videoFilename: string,
    options: { model?: string; scale?: 2 | 4; fps?: number; preserveAudio?: boolean }
  ): Promise<{ filename: string; subfolder: string; type: string } | null> {
    try {
      const { createVideoUpscaleWorkflow, getVideoUpscaleSaveNodeId } = await import('./VideoUpscaleWorkflow')

      const scale = options.scale || 2
      const workflow = createVideoUpscaleWorkflow(videoFilename, {
        model: options.model || '4x-UltraSharp.pth',
        scale,
        fps: options.fps || 24,
        preserveAudio: options.preserveAudio !== false,
      }, this.clientId)

      const saveNodeId = getVideoUpscaleSaveNodeId(scale)

      const queueResult = await this.queuePrompt(workflow)
      if (!queueResult?.prompt_id) {
        console.error('[ComfyUI] Failed to queue video upscale workflow')
        return null
      }

      console.log('[ComfyUI] Video upscale queued, promptId:', queueResult.prompt_id)

      // Poll for completion — video upscaling can take a while
      const timeout = 30 * 60 * 1000 // 30 minutes
      const pollInterval = 2000
      const startTime = Date.now()

      while (Date.now() - startTime < timeout) {
        await new Promise(resolve => setTimeout(resolve, pollInterval))

        try {
          const historyResponse = await fetch(`${this.baseUrl}/history/${queueResult.prompt_id}`)
          if (!historyResponse.ok) continue

          const history = await historyResponse.json()
          const entry = history[queueResult.prompt_id]
          if (!entry) continue

          // Check for errors
          if (entry.status?.status_str === 'error') {
            console.error('[ComfyUI] Video upscale failed:', entry.status)
            return null
          }

          // Check for output — VHS_VideoCombine stores in gifs[] or videos[]
          const outputs = entry.outputs?.[saveNodeId]
          if (outputs) {
            const videoOutput = outputs.gifs?.[0] || outputs.videos?.[0]
            if (videoOutput) {
              console.log('[ComfyUI] Video upscale complete:', videoOutput)
              return {
                filename: videoOutput.filename,
                subfolder: videoOutput.subfolder || '',
                type: videoOutput.type || 'output',
              }
            }
          }
        } catch {
          // Continue polling
        }
      }

      console.error('[ComfyUI] Video upscale timed out')
      return null
    } catch (error) {
      console.error('[ComfyUI] Error in upscaleVideo:', error)
      return null
    }
  }

  // ==========================================
  // STUDIO ENGINE (single request/response contract — see src/shared/studio.ts)
  // ==========================================

  private studioCapabilities: { value: StudioCapabilitiesDetail; cachedAt: number } | null = null
  /** promptId -> position in the current Studio batch, merged into progress events. */
  private studioBatch: Map<string, { batchIndex: number; batchTotal: number }> = new Map()
  /** Prompt ids of studio jobs that are queued or running, so a cancel touches only them. */
  private studioActive: Set<string> = new Set()
  private studioCancelled: Set<string> = new Set()
  /** promptId -> { nodeId: class_type } for the Studio workflows in flight, so progress can say what a node is. */
  private studioNodeTypes: Map<string, Record<string, string>> = new Map()
  /**
   * Prompts of runs that a ComfyUI restart cut off, by the request's resumeKey, and the batch
   * positions that had already finished. The next run with the same key skips the finished
   * ones and collects the cut-off ones from /history (or waits for them) instead of
   * generating them again. Kept for an hour.
   */
  private studioOrphans: Map<string, { savedAt: number; prompts: StudioOrphan[]; done: number[] }> = new Map()
  private readonly STUDIO_ORPHAN_TTL_MS = 60 * 60 * 1000

  private keepStudioOrphans(key: string, prompts: StudioOrphan[], done: number[]): void {
    this.pruneStudioOrphans()
    this.studioOrphans.set(key, { savedAt: Date.now(), prompts, done })
  }

  private takeStudioOrphans(key: string): { prompts: StudioOrphan[]; done: number[] } {
    this.pruneStudioOrphans()
    const entry = this.studioOrphans.get(key)
    this.studioOrphans.delete(key)
    return { prompts: entry?.prompts ?? [], done: entry?.done ?? [] }
  }

  private pruneStudioOrphans(): void {
    const now = Date.now()
    for (const [key, entry] of this.studioOrphans) {
      if (now - entry.savedAt > this.STUDIO_ORPHAN_TTL_MS) this.studioOrphans.delete(key)
    }
  }

  /**
   * Where is a prompt from before ComfyUI went away? 'done' with its images (ComfyUI kept or
   * restored it and finished it), 'queued' (still waiting or running), or 'lost'.
   */
  private async findStudioPrompt(
    promptId: string,
    saveNodeId: string
  ): Promise<{ state: 'done'; images: StudioImageRef[] } | { state: 'queued' } | { state: 'lost' }> {
    const history = await this.fetchJsonState(`${this.baseUrl}/history/${encodeURIComponent(promptId)}`, 10000)
    const entry = history.state === 'ok' ? history.data?.[promptId] : undefined
    const images = entry?.outputs?.[saveNodeId]?.images
    if (Array.isArray(images) && images.length > 0) return { state: 'done', images }
    // In the history without an image: it failed or was interrupted, so it has to run again.
    if (entry) return { state: 'lost' }
    const queue = await this.fetchJsonState(`${this.baseUrl}/queue`, 10000)
    if (queue.state === 'ok') {
      const entries = [...(queue.data?.queue_running ?? []), ...(queue.data?.queue_pending ?? [])]
      if (entries.some((q: any) => q?.prompt_id === promptId || q?.[1] === promptId)) return { state: 'queued' }
    }
    return { state: 'lost' }
  }

  private recordNodeTypes(promptId: string, prompt: Record<string, unknown>): void {
    const types: Record<string, string> = {}
    for (const [nodeId, node] of Object.entries(prompt)) {
      const classType = (node as { class_type?: unknown })?.class_type
      if (typeof classType === 'string') types[nodeId] = classType
    }
    this.studioNodeTypes.set(promptId, types)
  }

  private nodeTypeOf(promptId: string, nodeId: string): { currentNodeType?: string } {
    const type = this.studioNodeTypes.get(promptId)?.[nodeId]
    return type ? { currentNodeType: type } : {}
  }

  /**
   * Cancel studio generations only: removes this engine's pending prompts from the
   * ComfyUI queue and interrupts the running job if (and only if) it is one of ours.
   * Other work in the queue (e.g. a video render) is left alone.
   */
  async cancelStudio(): Promise<{ success: boolean; cancelled: number }> {
    const ids = [...this.studioActive]
    if (ids.length === 0) return { success: true, cancelled: 0 }
    ids.forEach((id) => this.studioCancelled.add(id))
    try {
      await fetch(`${this.baseUrl}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delete: ids }),
      })
      const queue = await this.getQueueStatus()
      const runningOurs = queue.running.some((q: any) => ids.includes(q?.prompt_id ?? q?.[1]))
      if (runningOurs) await fetch(`${this.baseUrl}/interrupt`, { method: 'POST' })
      return { success: true, cancelled: ids.length }
    } catch (error) {
      console.error('[ComfyUI] cancelStudio failed:', error)
      return { success: false, cancelled: 0 }
    }
  }
  private studioPollMs: number = 750

  private async fetchJson(url: string, timeoutMs: number, init?: RequestInit): Promise<any | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { ...init, signal: controller.signal })
      if (!response.ok) return null
      return await response.json()
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Like fetchJson, but says why there is no data: 'down' when the connection was refused
   * or reset (nothing is listening), 'slow' on a timeout or an HTTP error (ComfyUI is busy).
   */
  private async fetchJsonState(url: string, timeoutMs: number): Promise<{ state: 'ok'; data: any } | { state: 'down' | 'slow' }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) return { state: 'slow' }
      return { state: 'ok', data: await response.json() }
    } catch {
      return { state: controller.signal.aborted ? 'slow' : 'down' }
    } finally {
      clearTimeout(timer)
    }
  }

  /** Is Ollama up, and is it holding models in VRAM right now? */
  private async probeOllama(): Promise<{ available: boolean; loadedModels: string[] }> {
    const ps = await this.fetchJson(`${OLLAMA_URL}/api/ps`, 1500)
    if (!ps) return { available: false, loadedModels: [] }
    const loadedModels = Array.isArray(ps.models)
      ? ps.models.filter((m: any) => (m?.size_vram ?? 0) > 0).map((m: any) => String(m.name ?? m.model))
      : []
    return { available: true, loadedModels }
  }

  /**
   * What the local install can do: which model families are usable (and with which
   * file), LoRAs, upscalers, PAG, Ollama. Cached for a minute; failures are not cached.
   */
  async getStudioCapabilities(forceRefresh: boolean = false): Promise<StudioCapabilitiesDetail> {
    const now = Date.now()
    if (!forceRefresh && this.studioCapabilities && now - this.studioCapabilities.cachedAt < this.CAPABILITY_CACHE_TTL) {
      return this.studioCapabilities.value
    }

    const ollamaProbe = this.probeOllama()
    let objectInfo = await this.fetchJson(`${this.baseUrl}/object_info`, 15000)
    if (!objectInfo) {
      // baseUrl may be stale (ComfyUI Desktop uses 8000/8001): rediscover, then retry once.
      const connection = await this.checkConnection()
      if (connection.connected) objectInfo = await this.fetchJson(`${this.baseUrl}/object_info`, 15000)
    }
    const ollama = await ollamaProbe

    if (!objectInfo) {
      this.studioCapabilities = null
      return buildStudioCapabilities(null, ollama)
    }
    const value = buildStudioCapabilities(parseObjectInfo(objectInfo), ollama)
    this.studioCapabilities = { value, cachedAt: now }
    return value
  }

  /** Queue a workflow and report ComfyUI's validation error instead of swallowing it. */
  private async queueStudioPrompt(
    prompt: Record<string, unknown>,
    batch?: { batchIndex: number; batchTotal: number }
  ): Promise<{ promptId: string } | { error: string }> {
    try {
      await this.connectWebSocket()
    } catch (wsError) {
      console.warn('[ComfyUI] WebSocket connection failed, progress tracking disabled:', wsError)
    }
    try {
      const response = await fetch(`${this.baseUrl}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, client_id: this.clientId }),
      })
      const text = await response.text()
      let body: any = null
      try {
        body = JSON.parse(text)
      } catch {
        body = text
      }
      if (!response.ok || !body?.prompt_id) {
        const error = describeComfyValidationError(body, `ComfyUI rejected the workflow (HTTP ${response.status}).`)
        console.error('[ComfyUI] Studio prompt rejected:', error)
        return { error }
      }
      if (batch) this.studioBatch.set(body.prompt_id, batch)
      this.recordNodeTypes(body.prompt_id, prompt)
      this.notifyProgress(body.prompt_id, { promptId: body.prompt_id, status: 'queued' })
      return { promptId: body.prompt_id }
    } catch (error) {
      return { error: `Could not reach ComfyUI at ${this.baseUrl}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  /**
   * Queue any workflow and say why when ComfyUI refuses it (the validation error, naming
   * the node), instead of returning null.
   */
  async queueWorkflow(workflow: ComfyUIWorkflow): Promise<{ promptId: string } | { error: string }> {
    try {
      await this.connectWebSocket()
    } catch {
      // Progress messages are optional; history polling still finds the result.
    }
    try {
      const response = await fetch(`${this.baseUrl}/prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow.prompt, client_id: workflow.client_id ?? this.clientId }),
      })
      const text = await response.text()
      let body: any = null
      try {
        body = JSON.parse(text)
      } catch {
        body = text
      }
      if (!response.ok || !body?.prompt_id) {
        return { error: describeComfyValidationError(body, `ComfyUI rejected the workflow (HTTP ${response.status}).`) }
      }
      return { promptId: body.prompt_id }
    } catch (error) {
      return { error: `Could not reach ComfyUI at ${this.baseUrl}: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  /**
   * Ask ComfyUI to unload its models and drop its node cache (POST /free). ComfyUI applies
   * this between prompts, never in the middle of one, so it is safe while other work runs.
   */
  async freeMemory(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/free`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unload_models: true, free_memory: true }),
        signal: AbortSignal.timeout(5000),
      })
      return response.ok
    } catch {
      return false
    }
  }

  /** How many prompts ComfyUI is running and holding, or null when it does not answer. */
  async getQueueCounts(): Promise<{ running: number; pending: number } | null> {
    const queue = await this.fetchJsonState(`${this.baseUrl}/queue`, 5000)
    if (queue.state !== 'ok') return null
    return {
      running: Array.isArray(queue.data?.queue_running) ? queue.data.queue_running.length : 0,
      pending: Array.isArray(queue.data?.queue_pending) ? queue.data.queue_pending.length : 0,
    }
  }

  /** Free system RAM as ComfyUI sees it (bytes), or null. */
  async getFreeRam(): Promise<number | null> {
    const stats = await this.fetchJsonState(`${this.baseUrl}/system_stats`, 5000)
    const free = stats.state === 'ok' ? stats.data?.system?.ram_free : undefined
    return typeof free === 'number' ? free : null
  }

  /**
   * Wait for a queued prompt and return every image its save node produced, or the real error.
   *
   * ComfyUI keeps its queue in memory, so a restart loses the prompt. That shows up as:
   * - nothing listening for a few polls in a row (Comfy Desktop is restarting), or
   * - ComfyUI answering but the prompt in neither the queue nor the history: right away
   *   after the socket dropped (a new process), otherwise after a few polls (the queue was
   *   cleared or ComfyUI restarted between two polls).
   * Both end with `restarted: true` and COMFY_RESTARTED_MESSAGE.
   */
  private async waitForStudioImages(
    promptId: string,
    saveNodeId: string,
    timeoutMs: number,
    pollMs: number = this.studioPollMs
  ): Promise<{ images: Array<{ filename: string; subfolder?: string; type?: string }> } | { error: string; restarted?: boolean }> {
    const outcome = await this.waitForPromptFiles(promptId, saveNodeId, timeoutMs, pollMs, 'images')
    return 'files' in outcome ? { images: outcome.files } : outcome
  }

  /**
   * Wait for a queued video prompt (VHS_VideoCombine output), with the same ComfyUI-restart
   * detection as images: a crash or restart that loses the prompt ends with `restarted: true`
   * and COMFY_RESTARTED_MESSAGE instead of polling until the timeout.
   */
  waitForVideoFiles(
    promptId: string,
    saveNodeId: string,
    timeoutMs: number,
    pollMs: number = 2000
  ): Promise<{ files: Array<{ filename: string; subfolder?: string; type?: string }> } | { error: string; restarted?: boolean }> {
    return this.waitForPromptFiles(promptId, saveNodeId, timeoutMs, pollMs, 'video')
  }

  private async waitForPromptFiles(
    promptId: string,
    saveNodeId: string,
    timeoutMs: number,
    pollMs: number,
    kind: 'images' | 'video'
  ): Promise<{ files: Array<{ filename: string; subfolder?: string; type?: string }> } | { error: string; restarted?: boolean }> {
    const startedAt = Date.now()
    const dropsAtStart = this.wsDrops
    let missing = 0
    let down = 0
    const MAX_MISSING = 8 // polls with ComfyUI answering but the prompt neither queued nor in history
    const MAX_DOWN = 3 // polls in a row with nothing listening
    const restarted = () => {
      this.promptErrors.delete(promptId)
      return { error: COMFY_RESTARTED_MESSAGE, restarted: true as const }
    }
    // Before giving up, look once for ComfyUI at another address: if it answers there, keep
    // polling it (the queue/history checks then tell whether the prompt survived).
    let reprobed = false
    const movedElsewhere = async (): Promise<boolean> => {
      if (reprobed) return false
      reprobed = true
      const before = this.baseUrl
      const found = await this.probeHealth()
      if (!found.connected || this.baseUrl === before) return false
      down = 0
      return true
    }

    while (Date.now() - startedAt < timeoutMs) {
      if (this.studioCancelled.has(promptId)) return { error: 'Generation was cancelled.' }
      await new Promise((resolve) => setTimeout(resolve, pollMs))

      const history = await this.fetchJsonState(`${this.baseUrl}/history/${promptId}`, 10000)
      if (history.state === 'down') {
        if (++down >= MAX_DOWN && !(await movedElsewhere())) return restarted()
        continue
      }
      down = 0
      // Busy (slow answer or HTTP error): keep waiting. Loading a big model can stall the server.
      if (history.state !== 'ok') continue
      const entry = history.data?.[promptId]

      if (entry) {
        missing = 0
        const messages: any[] = entry.status?.messages ?? []
        if (entry.status?.status_str === 'error') {
          const failure = messages.find((m) => m?.[0] === 'execution_error')?.[1]
          const interrupted = messages.some((m) => m?.[0] === 'execution_interrupted')
          const wsError = this.promptErrors.get(promptId)
          this.promptErrors.delete(promptId)
          return { error: interrupted && !failure ? 'Generation was cancelled.' : describeComfyError(failure ?? wsError) }
        }
        const files = kind === 'images' ? entry.outputs?.[saveNodeId]?.images : findVideoFiles(entry.outputs, saveNodeId)
        if (Array.isArray(files) && files.length > 0) {
          this.promptErrors.delete(promptId)
          return { files }
        }
        if (entry.status?.completed || entry.status?.status_str === 'success') {
          return { error: `ComfyUI finished the workflow but produced no ${kind === 'images' ? 'image' : 'video'}.` }
        }
        continue
      }

      // Not in history yet. The WebSocket reports failures before history is written.
      const wsError = this.promptErrors.get(promptId)
      if (wsError) {
        this.promptErrors.delete(promptId)
        return { error: describeComfyError(wsError) }
      }

      const queue = await this.fetchJsonState(`${this.baseUrl}/queue`, 10000)
      if (queue.state === 'down') {
        if (++down >= MAX_DOWN && !(await movedElsewhere())) return restarted()
        continue
      }
      if (queue.state !== 'ok') continue
      const entries = [...(queue.data?.queue_running ?? []), ...(queue.data?.queue_pending ?? [])]
      const queued = entries.some((q: any) => q?.prompt_id === promptId || q?.[1] === promptId)
      if (queued) {
        missing = 0
        continue
      }
      // Two misses even after a socket drop: the prompt may have finished between the two fetches.
      const socketDropped = this.wsDrops !== dropsAtStart
      if (++missing >= (socketDropped ? 2 : MAX_MISSING)) return restarted()
    }

    return { error: `Timed out after ${Math.round((Date.now() - startedAt) / 1000)}s waiting for ComfyUI. The job may still be running; check the ComfyUI queue.` }
  }

  /**
   * Studio generation: routes to the best installed model for the request, applies
   * the quality tier, and returns every image with its seed plus exactly what was sent.
   * Never throws and never returns a bare null — failures are in `result.error`.
   */
  async generateStudio(request: StudioGenerateRequest): Promise<StudioGenerateResult> {
    const warnings: string[] = []
    const fail = (error: string, extra: Partial<StudioGenerateResult> = {}): StudioGenerateResult => {
      const errorCode = classifyStudioError(error)
      return {
        success: false,
        images: [],
        ...extra,
        warnings: warnings.length ? warnings : undefined,
        error,
        ...(errorCode ? { errorCode } : {}),
      }
    }

    try {
      if (!request || typeof request !== 'object') return fail('No generation request was provided.')
      const hasText = [request.prompt, request.promptAffixes?.prefix, request.promptAffixes?.suffix].some(
        (s) => typeof s === 'string' && s.trim().length > 0
      )
      if (!hasText) return fail('The prompt is empty.')

      const capabilities = await this.getStudioCapabilities()

      const style = request.styleId ? getStudioStyle(request.styleId) : undefined
      if (request.styleId && !style) warnings.push(`Style "${request.styleId}" was not found and was ignored.`)
      // Only FLUX renders requested lettering reliably, so on Auto a prompt that asks
      // for specific text overrides the style's usual family.
      const stylePreferred = getStylePreferredFamily(request.styleId)
      const asksForText = /["“][^"”]{2,}["”]/.test(request.prompt ?? '')
      const autoModel = !request.checkpoint && (!request.model || request.model === 'auto')
      const textToFlux = asksForText && autoModel && stylePreferred !== 'flux' && capabilities.families?.flux?.available === true
      if (textToFlux && stylePreferred) {
        warnings.push('The prompt asks for specific text, so Auto used FLUX (the installed model that renders lettering reliably).')
      }
      const plan = resolveStudioPlan(request, capabilities, {
        preferredFamily: textToFlux ? 'flux' : stylePreferred,
        guidance: style?.recommended?.guidance,
        cfgNudge: style?.recommended?.cfgNudge,
      })
      warnings.push(...plan.warnings)
      if (!plan.ok) return fail(plan.error)

      const prompts = await resolveStudioPrompts(request, plan, { compileStudioPrompt, expandPromptWithLLM })
      warnings.push(...prompts.warnings)

      const described: Partial<StudioGenerateResult> = {
        model: plan.family,
        checkpoint: plan.checkpoint,
        positive: prompts.positive,
        negative: prompts.negative,
        settings: planToSettings(plan),
      }
      if (!prompts.positive.trim()) return fail('The prompt is empty.', described)

      // A model Ollama is holding in VRAM pushes the image model into shared memory.
      if (capabilities.ollama) {
        const ollama = await this.probeOllama()
        if (ollama.loadedModels.length > 0) {
          warnings.push(
            `Ollama is holding ${ollama.loadedModels.join(', ')} in GPU memory; generation will be slower until it unloads.`
          )
        }
      }

      let initImageFilename: string | undefined
      if (plan.initDenoise !== undefined && request.initImage) {
        const source = request.initImage.image
        if (/^data:/i.test(source)) {
          const uploaded = await this.uploadImage(source, `studio_init_${Date.now()}.png`)
          if (!uploaded) return fail('Could not upload the source image to ComfyUI.', described)
          initImageFilename = uploaded
        } else {
          initImageFilename = source
        }
      }

      let referenceFilename: string | undefined
      if (plan.reference && request.reference) {
        const source = request.reference.image
        if (/^data:/i.test(source)) {
          const uploaded = await this.uploadImage(source, `studio_ref_${Date.now()}.png`)
          if (!uploaded) return fail('Could not upload the reference image to ComfyUI.', described)
          referenceFilename = uploaded
        } else {
          referenceFilename = source
        }
      }

      // One prompt per image: each image then really is reproducible from the seed
      // reported for it (a latent batch shares one seed), and a failure part-way
      // through a batch does not lose the images that already finished.
      const firstSeed = resolveStudioSeed(request.seed)
      const resumeKey = typeof request.resumeKey === 'string' && request.resumeKey.trim() ? request.resumeKey : undefined
      // What an earlier try of this run left: prompts ComfyUI going away cut off, and the
      // batch positions that had finished (the caller already has those images).
      const resume = resumeKey ? this.takeStudioOrphans(resumeKey) : { prompts: [], done: [] }
      const orphans = resume.prompts
      const jobs: StudioJob[] = []
      let queueError: string | undefined
      let resumed = 0
      for (let i = 0; i < plan.batchSize; i++) {
        if (resume.done.includes(i)) continue
        const orphan = orphans.find((o) => o.index === i)
        // A prompt that has to run again keeps its original seed.
        const seed = orphan?.seed ?? firstSeed + i
        const built = buildStudioWorkflow(
          planToWorkflowSpec(plan, { positive: prompts.positive, negative: prompts.negative, seed, initImageFilename, referenceFilename })
        )
        const shape = { index: i, seed, saveNodeId: built.saveNodeId, width: built.outputWidth, height: built.outputHeight }
        if (orphan && orphan.saveNodeId === shape.saveNodeId && orphan.width === shape.width && orphan.height === shape.height) {
          const found = await this.findStudioPrompt(orphan.promptId, orphan.saveNodeId)
          if (found.state === 'done') {
            jobs.push({ ...shape, promptId: orphan.promptId, images: found.images })
            resumed++
            continue
          }
          if (found.state === 'queued') {
            jobs.push({ ...shape, promptId: orphan.promptId })
            this.studioActive.add(orphan.promptId)
            this.studioBatch.set(orphan.promptId, { batchIndex: i, batchTotal: plan.batchSize })
            this.recordNodeTypes(orphan.promptId, built.prompt)
            resumed++
            continue
          }
        }
        const queued = await this.queueStudioPrompt(built.prompt, { batchIndex: i, batchTotal: plan.batchSize })
        if ('error' in queued) {
          queueError = queued.error
          break
        }
        jobs.push({ ...shape, promptId: queued.promptId })
        this.studioActive.add(queued.promptId)
      }
      if (resumed > 0) {
        console.log(`[ComfyUI] Picked up ${resumed} of ${plan.batchSize} image(s) from before ComfyUI went away; not generating them again.`)
      }
      if (jobs.length === 0) return fail(queueError ?? 'ComfyUI rejected the workflow.', described)

      const timeoutMs = STUDIO_TIMEOUT_MS[plan.quality] ?? STUDIO_TIMEOUT_MS.standard
      const images: StudioImage[] = []
      const errors: string[] = queueError ? [queueError] : []
      let lostToRestart = false
      const cutOff: StudioOrphan[] = []
      const finished: number[] = []
      for (const job of jobs) {
        // A restart loses every prompt still queued, so there is nothing left to wait for.
        const outcome = job.images
          ? { images: job.images }
          : lostToRestart
            ? { error: COMFY_RESTARTED_MESSAGE, restarted: true }
            : await this.waitForStudioImages(job.promptId, job.saveNodeId, timeoutMs)
        this.studioBatch.delete(job.promptId)
        this.studioActive.delete(job.promptId)
        this.studioCancelled.delete(job.promptId)
        this.studioNodeTypes.delete(job.promptId)
        if ('error' in outcome) {
          if ('restarted' in outcome && outcome.restarted) {
            lostToRestart = true
            const { images: _none, ...orphan } = job
            cutOff.push(orphan)
          }
          errors.push(outcome.error)
          continue
        }
        finished.push(job.index)
        for (const image of outcome.images) {
          images.push({
            url: `${this.baseUrl}/view?filename=${encodeURIComponent(image.filename)}&subfolder=${encodeURIComponent(image.subfolder || '')}&type=${image.type || 'output'}`,
            seed: job.seed,
            width: job.width,
            height: job.height,
          })
        }
      }

      // Remember what the restart cut off, and what had finished, so a retry of this run
      // generates only what is missing.
      if (resumeKey && cutOff.length > 0) this.keepStudioOrphans(resumeKey, cutOff, [...resume.done, ...finished])

      if (images.length === 0) return fail(errors[0] ?? 'ComfyUI produced no image.', described)
      // Images lost to a restart are reported in `incomplete` (they can be retried), not as failures.
      const failures = errors.filter((e) => e !== COMFY_RESTARTED_MESSAGE)
      if (failures.length > 0) {
        warnings.push(`${failures.length} of ${plan.batchSize} images failed: ${failures[0]}`)
      }
      const incomplete = cutOff.length > 0 ? { missing: cutOff.length, total: plan.batchSize, errorCode: 'comfy-restarted' as const } : undefined
      if (incomplete) {
        console.log(`[ComfyUI] ComfyUI restarted mid-batch: ${incomplete.missing} of ${incomplete.total} image(s) are missing; a retry generates only those.`)
      }
      return { success: true, images, ...described, warnings: warnings.length ? warnings : undefined, ...(incomplete ? { incomplete } : {}) }
    } catch (error) {
      console.error('[ComfyUI] generateStudio failed:', error)
      return fail(error instanceof Error ? error.message : String(error))
    }
  }
}

/**
 * The video file(s) a prompt wrote: VHS_VideoCombine reports them under `gifs` whatever the
 * format (`videos` on some versions). Looks at the save node first, then any output node.
 */
export function findVideoFiles(
  outputs: Record<string, any> | undefined,
  saveNodeId: string
): Array<{ filename: string; subfolder?: string; type?: string }> | null {
  if (!outputs) return null
  const pick = (o: any) => {
    const list = Array.isArray(o?.gifs) && o.gifs.length ? o.gifs : Array.isArray(o?.videos) && o.videos.length ? o.videos : null
    return list ? list.filter((f: any) => f && typeof f.filename === 'string' && /\.(mp4|webm|mov|mkv)$/i.test(f.filename)) : null
  }
  const own = pick(outputs[saveNodeId])
  if (own?.length) return own
  for (const output of Object.values(outputs)) {
    const found = pick(output)
    if (found?.length) return found
  }
  return null
}

export const comfyuiService = new ComfyUIService()
