// Gallery types
export type ImageProvider = 'comfyui' | 'openai' | 'replicate'
export type GenerationMode = 'creative' | 'ui-design'
export type DeviceSize = 'mobile' | 'tablet' | 'desktop'
export type GallerySortBy = 'timestamp' | 'cost' | 'prompt' | 'favorite'
export type GallerySortOrder = 'asc' | 'desc'

export interface GeneratedImage {
  id: string
  prompt: string
  negativePrompt: string
  provider: ImageProvider
  mode: GenerationMode
  deviceSize: DeviceSize
  width: number
  height: number
  imageUrl: string
  localPath?: string
  thumbnailPath?: string
  timestamp: string
  cost: number | null
  favorite: boolean
  tags: string[]
  collectionId: string | null
}

export interface GeneratedImageSummary {
  id: string
  prompt: string
  provider: ImageProvider
  mode: GenerationMode
  imageUrl: string
  localPath?: string
  thumbnailPath?: string
  timestamp: string
  favorite: boolean
  width: number
  height: number
}

export interface ImageCollection {
  id: string
  name: string
  description: string
  color: string
  createdAt: string
  updatedAt: string
  coverImageId: string | null
  imageCount?: number
}

export interface GalleryFilters {
  search?: string
  providers?: ImageProvider[]
  modes?: GenerationMode[]
  favorites?: boolean
  collectionId?: string | null
  tags?: string[]
}

export interface ListGenerationsOptions {
  limit?: number
  offset?: number
  filters?: GalleryFilters
  sortBy?: GallerySortBy
  sortOrder?: GallerySortOrder
}

export interface GalleryStats {
  total: number
  byProvider: Record<string, number>
  byMode: Record<string, number>
  totalCost: number
  favorites: number
}

// Video types
export type VideoModel = 'wan-t2v' | 'wan-i2v' | 'ltx-t2v' | 'ltx-i2v'

// Only honored by the backend at numFrames === 81 (see CameraControlWorkflow.ts)
export type CameraMove =
  | 'truck-left' | 'truck-right'
  | 'pan-left' | 'pan-right'
  | 'tilt-up' | 'tilt-down'
  | 'zoom-in' | 'zoom-out'
  | 'orbit-left' | 'orbit-right'

export interface GeneratedVideo {
  id: string
  prompt: string
  negativePrompt: string
  model: VideoModel
  duration: number
  width: number
  height: number
  fps: number
  filePath: string
  thumbnailPath?: string
  videoUrl: string
  timestamp: string
  favorite: boolean
  tags: string[]
  projectId: string | null
  initImagePath?: string
  metadata: { steps?: number; seed?: number; guidanceScale?: number; motionStrength?: number }
}

export interface GeneratedVideoSummary {
  id: string
  prompt: string
  model: VideoModel
  filePath: string
  thumbnailPath?: string
  videoUrl: string
  timestamp: string
  favorite: boolean
  width: number
  height: number
  duration: number
  fps: number
}

export interface VideoFilters {
  search?: string
  model?: VideoModel
  favorites?: boolean
}

export interface VideoGenerationProgress {
  promptId: string
  status: 'queued' | 'running' | 'completed' | 'error'
  currentStep?: number
  totalSteps?: number
  currentNode?: string
  error?: string
}

export interface VideoUpscaleOptions {
  model?: string
  scale?: 2 | 4
  preserveAudio?: boolean
  fps?: number
}

export interface VideoModelStatus {
  wan: { t2v: boolean; i2v: boolean; lora: boolean; camera: boolean; reference: boolean; missingNodes: string[] }
  ltx: { t2v: boolean; i2v: boolean; reference: boolean; missingNodes: string[] }
  vhs: boolean
  vramWarning?: string
}

export interface DirectorShot {
  prompt: string
  cameraMoves: CameraMove[]
}

export interface DirectorProgress {
  runId: string
  shotIndex: number
  totalShots: number
  status: 'generating' | 'stitching' | 'completed' | 'error'
  error?: string
}

export interface PipelineStep {
  id: string
  name: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  result?: {
    success: boolean
    imageUrl?: string
    code?: string
    error?: string
    provider: string
    cost?: number
  }
  error?: string
}

export interface PipelineConfig {
  imageProvider: 'openai' | 'replicate' | 'local'
  codeProvider: 'openai' | 'anthropic' | 'local'
  generateImage: boolean
  generateCode: boolean
  analyzeDesign: boolean
  extractComponents: boolean
}

export interface GeneratedComponent {
  type: string
  name?: string
  text?: string
  x?: number
  y?: number
  width?: number
  height?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  children?: GeneratedComponent[]
}

// ComfyUI Advanced Options
export interface LoraConfig {
  name: string
  strength: number
}

export interface AdvancedGenerateOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
  checkpoint?: string
  loras?: LoraConfig[]
}

// Quality Mode System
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

// FLUX-specific options
export interface FluxGenerateOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
  model?: 'flux-dev' | 'flux-schnell'
  guidance?: number
}

// Model type detection
export type ModelType = 'sdxl' | 'sdxl-lightning' | 'flux-dev' | 'flux-schnell' | 'sd15' | 'unknown'

// FLUX models info
export interface FluxModelsInfo {
  unets: string[]
  clips: string[]
  vaes: string[]
}

// ControlNet types
export type ControlNetType = 'canny' | 'depth' | 'openpose' | 'lineart' | 'tile' | 'softedge'

export interface ControlNetGenerateOptions {
  controlnetModel: string
  controlnetType: ControlNetType
  strength?: number
  width?: number
  height?: number
  steps?: number
  cfg?: number
  checkpoint?: string
}

// IP-Adapter types
export type IPAdapterWeightType = 'standard' | 'style_transfer' | 'composition' | 'strong_style'

export interface IPAdapterGenerateOptions {
  ipadapterModel: string
  clipVisionModel?: string
  weight?: number
  weightType?: IPAdapterWeightType
  startAt?: number
  endAt?: number
  width?: number
  height?: number
  steps?: number
  cfg?: number
  checkpoint?: string
}

// Prompt Enhancer types
export type PromptCategory = 'ui-design' | 'photo' | 'illustration' | 'abstract' | 'logo' | 'icon' | 'general'

export interface PromptAnalysis {
  category: PromptCategory
  confidence: number
  keywords: string[]
  suggestedModifiers: string[]
  suggestedNegative: string
  recommendedModel: 'flux-dev' | 'flux-schnell' | 'sdxl' | 'sdxl-lightning'
}

export interface EnhancedPrompt {
  prompt: string
  negativePrompt: string
  analysis: PromptAnalysis
}

export interface StylePreset {
  id: string
  name: string
  description: string
  category: PromptCategory | 'all'
  promptSuffix: string
  negativeSuffix: string
  recommendedSettings?: {
    cfg?: number
    steps?: number
    sampler?: string
  }
}

export interface PipelineResult {
  success: boolean
  imageUrl?: string
  code?: string
  analysis?: { text: string; suggestions: string[] }
  components?: GeneratedComponent[]
  totalCost: number
  steps: PipelineStep[]
}

// ComfyUI Progress tracking types
export interface GenerationProgress {
  promptId: string
  status: 'queued' | 'running' | 'completed' | 'error'
  currentStep?: number
  totalSteps?: number
  currentNode?: string
  /** The node's class, e.g. UNETLoader or KSampler (Studio workflows only). */
  currentNodeType?: string
  /** Studio batches queue one prompt per image; these say which image this event belongs to (0-based). */
  batchIndex?: number
  batchTotal?: number
  preview?: string
  eta?: number
}

export interface ForgeAPI {
  versions: {
    node: () => string
    chrome: () => string
    electron: () => string
  }

  ollama: {
    checkConnection: () => Promise<{ connected: boolean; model?: string }>
    generate: (prompt: string, options?: object) => Promise<string>
    generateUI: (prompt: string, options?: object) => Promise<string>
    listModels: () => Promise<string[]>
  }

  comfyui: {
    checkConnection: () => Promise<{ connected: boolean; models?: string[]; error?: string }>
    /** Last result of the main process's health monitor. */
    getHealth: () => Promise<import('../../shared/comfyHealth').ComfyHealth>
    /** Checks now (re-detecting host and port) and returns the result. */
    checkHealth: () => Promise<import('../../shared/comfyHealth').ComfyHealth>
    /** Called whenever the health monitor's result changes. Returns an unsubscribe function. */
    onHealth: (callback: (health: import('../../shared/comfyHealth').ComfyHealth) => void) => () => void
    listModels: () => Promise<string[]>
    generateImage: (prompt: string, negativePrompt?: string, options?: object) => Promise<string | null>
    getCheckpoints: () => Promise<string[]>
    getLoRAs: () => Promise<string[]>
    getSamplers: () => Promise<string[]>
    getSchedulers: () => Promise<string[]>
    generateAdvanced: (prompt: string, negativePrompt?: string, options?: AdvancedGenerateOptions) => Promise<string | null>
    // FLUX support
    generateFlux: (prompt: string, negativePrompt?: string, options?: FluxGenerateOptions) => Promise<string | null>
    generateWithQualityMode: (prompt: string, negativePrompt?: string, qualityMode?: QualityMode, options?: object) => Promise<string | null>
    hasFluxSupport: () => Promise<boolean>
    getFluxModels: () => Promise<FluxModelsInfo>
    getUpscaleModels: () => Promise<string[]>
    // Upscaling
    upscaleImage: (imageFilename: string, options?: { model?: string; scale?: number }) => Promise<string | null>
    // Progress tracking
    generateWithProgress: (prompt: string, negativePrompt?: string, options?: object) => Promise<string | null>
    isWebSocketConnected: () => Promise<boolean>
    onProgress: (callback: (progress: GenerationProgress) => void) => () => void
    // ControlNet
    getControlNetModels: () => Promise<string[]>
    hasControlNetSupport: () => Promise<boolean>
    generateWithControlNet: (
      prompt: string,
      negativePrompt: string,
      referenceImageFilename: string,
      options: ControlNetGenerateOptions
    ) => Promise<string | null>
    // IP-Adapter
    getIPAdapterModels: () => Promise<string[]>
    getClipVisionModels: () => Promise<string[]>
    hasIPAdapterSupport: () => Promise<boolean>
    generateWithIPAdapter: (
      prompt: string,
      negativePrompt: string,
      styleReferenceFilename: string,
      options: IPAdapterGenerateOptions
    ) => Promise<string | null>
    // Batch generation
    generateBatch: (prompt: string, negativePrompt?: string, count?: number, options?: object) => Promise<string[]>
    generateBatchParallel: (prompt: string, negativePrompt?: string, count?: number, options?: object) => Promise<string[]>
    generateVariation: (sourceImageFilename: string, prompt: string, negativePrompt?: string, options?: object) => Promise<string | null>
    generateVariationBatch: (sourceImageFilename: string, prompt: string, negativePrompt?: string, count?: number, options?: object) => Promise<string[]>
    onBatchProgress: (callback: (progress: { completed: number; total: number; imageUrl?: string }) => void) => () => void
    // V2 Features
    getDebugInfo: () => Promise<{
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
    }>
    getLastFluxError: () => Promise<string | null>
    clearQueue: () => Promise<{ success: boolean; cleared: number }>
    getV2FeatureSupport: () => Promise<{
      pag: boolean
      gligen: boolean
      ultimateUpscale: boolean
      flux: boolean
      controlnet: boolean
    }>
    generateV2: (prompt: string, negativePrompt: string, options: object) => Promise<string | null>
    upscaleWithRefinement: (imageFilename: string, prompt: string, negativePrompt: string, options: object) => Promise<string | null>
    hasPAGSupport: () => Promise<boolean>
    hasGLIGENSupport: () => Promise<boolean>
    hasUltimateUpscaleSupport: () => Promise<boolean>
    getQualityModesV2: () => Promise<object>
    getDebugInfo: () => Promise<object>
    getLastFluxError: () => Promise<string | null>
    clearQueue: () => Promise<void>
    // Studio engine (src/shared/studio.ts)
    generateStudio: (request: import('../../shared/studio').StudioGenerateRequest) => Promise<import('../../shared/studio').StudioGenerateResult>
    getStudioCapabilities: () => Promise<import('../../shared/studio').StudioCapabilities>
    /** Cancels only the studio engine's own queued/running jobs; other ComfyUI work is untouched. */
    cancelStudio: () => Promise<{ success: boolean; cancelled: number }>
    fetchImageAsDataUrl: (imageUrl: string) => Promise<string | null>
    // Inpainting / Image editing
    uploadImage: (imageData: string, filename?: string) => Promise<string | null>
    inpaint: (
      sourceImageData: string,
      maskData: string,
      prompt: string,
      negativePrompt?: string,
      options?: {
        denoise?: number
        steps?: number
        cfg?: number
        checkpoint?: string
        useFlux?: boolean
      }
    ) => Promise<string | null>
    editImage: (
      sourceImageData: string,
      prompt: string,
      negativePrompt?: string,
      options?: {
        denoise?: number
        steps?: number
        cfg?: number
        checkpoint?: string
      }
    ) => Promise<string | null>
  }

  prompt: {
    analyze: (prompt: string) => Promise<PromptAnalysis>
    enhance: (
      prompt: string,
      options?: { stylePreset?: string; autoEnhance?: boolean; customNegative?: string }
    ) => Promise<EnhancedPrompt>
    getPresets: (category?: PromptCategory) => Promise<StylePreset[]>
    getPreset: (id: string) => Promise<StylePreset | undefined>
    suggest: (partialPrompt: string) => Promise<string[]>
    generateVariations: (basePrompt: string, count?: number) => Promise<string[]>
  }

  project: {
    create: (name: string) => Promise<{ id: string; name: string; created_at: string; updated_at: string; data: string }>
    open: (id: string) => Promise<{ id: string; name: string; created_at: string; updated_at: string; data: string; thumbnail: string | null } | null>
    save: (id: string, data: string, thumbnail?: string) => Promise<{ id: string; name: string } | null>
    list: () => Promise<Array<{ id: string; name: string; created_at: string; updated_at: string; thumbnail: string | null }>>
    delete: (id: string) => Promise<boolean>
    rename: (id: string, name: string) => Promise<{ id: string; name: string } | null>
    saveAIOutput: (projectId: string, output: object) => Promise<void>
  }

  export: {
    react: (data: object) => Promise<string>
    html: (data: object) => Promise<string>
    svg: (data: object) => Promise<string>
  }

  cloud: {
    setApiKey: (provider: string, key: string) => Promise<{ success: boolean }>
    getProviders: () => Promise<Array<{ provider: string; hasKey: boolean }>>
    checkConnections: () => Promise<Record<string, { connected: boolean; error?: string }>>
    getAvailableProviders: () => Promise<{ image: string[]; code: string[] }>
    generateImage: (prompt: string, provider: string, options?: object) => Promise<{ success: boolean; imageUrl?: string; error?: string; cost?: number }>
    imageToCode: (imageBase64: string, provider: string, options?: object) => Promise<{ success: boolean; code?: string; error?: string; cost?: number }>
    analyzeDesign: (imageBase64: string) => Promise<{ success: boolean; analysis?: string; suggestions?: string[]; error?: string }>
    runPipeline: (prompt: string, config: PipelineConfig) => Promise<PipelineResult>
    estimateCost: (config: PipelineConfig) => Promise<number>
    // Inpainting / Image editing
    inpaint: (
      provider: 'replicate',
      imageBase64: string,
      maskBase64: string,
      prompt: string,
      options?: {
        negativePrompt?: string
        numInferenceSteps?: number
        guidanceScale?: number
      }
    ) => Promise<string | null>
    editImage: (
      provider: 'replicate',
      imageBase64: string,
      prompt: string,
      options?: {
        negativePrompt?: string
        strength?: number
        numInferenceSteps?: number
        guidanceScale?: number
      }
    ) => Promise<string | null>
  }

  gallery: {
    addImage: (image: GeneratedImage) => Promise<GeneratedImage>
    listImages: (options?: ListGenerationsOptions) => Promise<{ items: GeneratedImageSummary[]; total: number }>
    getImage: (id: string) => Promise<GeneratedImage | null>
    updateImage: (id: string, updates: Partial<GeneratedImage>) => Promise<GeneratedImage | null>
    deleteImage: (id: string) => Promise<boolean>
    bulkDelete: (ids: string[]) => Promise<number>
    createCollection: (collection: ImageCollection) => Promise<ImageCollection>
    listCollections: () => Promise<ImageCollection[]>
    getCollection: (id: string) => Promise<ImageCollection | null>
    updateCollection: (id: string, updates: Partial<ImageCollection>) => Promise<ImageCollection | null>
    deleteCollection: (id: string) => Promise<boolean>
    getAllTags: () => Promise<string[]>
    getStats: () => Promise<GalleryStats>
    cacheImage: (imageUrl: string, id: string) => Promise<{ localPath?: string; thumbnailPath?: string; error?: string }>
    repairImages: () => Promise<{ repaired: number; failed: number; skipped: number; total: number; errors: string[] }>
    getImageData: (imagePath: string) => Promise<{ dataUrl?: string; error?: string }>
  }

  jobs: {
    setWatching: (on: boolean) => Promise<import('../../shared/jobs').JobFolderStatus>
    getStatus: () => Promise<import('../../shared/jobs').JobFolderStatus>
    openFolder: () => Promise<{ ok?: boolean; error?: string }>
    onStatus: (callback: (status: import('../../shared/jobs').JobFolderStatus) => void) => () => void
    onRun: (callback: (payload: import('../../shared/jobs').JobRunPayload) => void) => () => void
    reportResult: (requestId: string, outcome: import('../../shared/jobs').JobRunOutcome) => void
  }

  assets: {
    saveFiles: (payload: {
      files: Array<{ name: string; dataUrl?: string; text?: string }>
      suggestedFolderName?: string
    }) => Promise<{ success: boolean; directory?: string; written?: string[]; error?: string; canceled?: boolean }>
  }

  dialog: {
    openFile: (options?: { title?: string; filters?: { name: string; extensions: string[] }[]; multiple?: boolean }) => Promise<string | string[] | null>
  }

  file: {
    readAsBase64: (filePath: string) => Promise<string | null>
  }

  video: {
    checkModels: () => Promise<VideoModelStatus>
    generateTextToVideo: (prompt: string, negativePrompt: string, options: object) => Promise<GeneratedVideo | null>
    generateImageToVideo: (prompt: string, negativePrompt: string, initImageBase64: string, options: object) => Promise<GeneratedVideo | null>
    getVideos: (options?: object) => Promise<{ items: GeneratedVideoSummary[]; total: number }>
    getVideo: (id: string) => Promise<GeneratedVideo | null>
    deleteVideo: (id: string) => Promise<boolean>
    updateVideo: (id: string, updates: Partial<GeneratedVideo>) => Promise<GeneratedVideo | null>
    getVideoData: (filePath: string) => Promise<string | null>
    uploadVideo: (filePath: string, filename?: string) => Promise<string | null>
    upscaleVideo: (videoPath: string, options?: VideoUpscaleOptions) => Promise<GeneratedVideo | null>
    upscaleVideoById: (videoId: string, options?: VideoUpscaleOptions) => Promise<GeneratedVideo | null>
    onProgress: (callback: (progress: VideoGenerationProgress) => void) => () => void
  }

  director: {
    planShots: (concept: string, shotCount: number) => Promise<DirectorShot[]>
    generate: (concept: string, shots: DirectorShot[]) => Promise<GeneratedVideo | null>
    onProgress: (callback: (progress: DirectorProgress) => void) => () => void
  }

  onAIStream: (callback: (chunk: string) => void) => () => void
  onAIComplete: (callback: () => void) => () => void
  onPipelineProgress: (callback: (step: PipelineStep) => void) => () => void
}

declare global {
  interface Window {
    forgeAPI?: ForgeAPI
  }
}

export {}
