/**
 * Studio generation contract — the single request/response shape shared by the
 * main-process generation engine, the prompt/style compiler, the Generate tab and
 * the Game Asset Studio.
 *
 * TYPES ONLY. No runtime code here, so both the Electron main process and the
 * renderer can import it without pulling anything in.
 *
 * IPC channel:   'comfyui:generate-studio'
 * Renderer call: window.forgeAPI.comfyui.generateStudio(request)
 */

/** Model families the engine can route to. 'auto' lets the engine pick from what is installed. */
export type StudioModelFamily = 'flux' | 'sdxl' | 'illustrious' | 'sdxl-lightning'

/**
 * Effort tier. The engine maps this to steps / hires-fix / upscale per model family.
 * draft = seconds, for iteration. ultra = best the hardware can do.
 */
export type StudioQuality = 'draft' | 'standard' | 'high' | 'ultra'

/**
 * literal  — send the prompt exactly as typed (plus the style's affixes if a style is chosen).
 * enhanced — rule-based, model-aware rewrite (quality/lighting/composition terms, tag order).
 * magic    — LLM expansion through local Ollama; falls back to 'enhanced' if Ollama is down.
 */
export type StudioPromptMode = 'literal' | 'enhanced' | 'magic'

export interface StudioLora {
  name: string
  strength: number
}

export interface StudioGenerateRequest {
  prompt: string
  negativePrompt?: string

  /** Id of a general style from the style library (src/services/ai). Optional. */
  styleId?: string
  promptMode?: StudioPromptMode

  /**
   * Extra prompt text supplied by a caller that compiles its own prompts
   * (the Game Asset Studio does this). Applied after style/prompt-mode processing:
   * positive = prefix + compiled + suffix, negative = compiled negative + negative.
   */
  promptAffixes?: { prefix?: string; suffix?: string; negative?: string }

  model?: 'auto' | StudioModelFamily
  /** Explicit checkpoint/unet filename. Overrides `model` routing when set. */
  checkpoint?: string
  loras?: StudioLora[]

  quality?: StudioQuality
  width?: number
  height?: number

  /** Per-field overrides of whatever the quality tier would choose. */
  steps?: number
  cfg?: number
  /** FLUX distilled guidance. */
  guidance?: number
  sampler?: string
  scheduler?: string
  /** Omit or -1 for random. The seed actually used is returned per image. */
  seed?: number

  /** Images per request, 1-4. Each gets its own seed (seed, seed+1, ...). */
  batchSize?: number

  /**
   * Names one logical run across retries (the job id for job-folder runs, the run id for the
   * panel). When a run with this key was cut off by a ComfyUI restart, the next run with the
   * same key first collects the original prompts' images from /history (or waits for them if
   * they are still queued) and only queues what is really lost, with the original seeds.
   */
  resumeKey?: string

  /** Second pass at higher resolution. true = engine defaults. */
  hiresFix?: boolean | { scale?: number; denoise?: number }
  /** Model upscale applied after generation. */
  upscale?: 'none' | '2x' | '4x'
  /** Perturbed-attention guidance. undefined = engine decides from quality tier. */
  pag?: boolean

  /** Make the image tile seamlessly (textures, tilesets). */
  tileable?: boolean

  /**
   * img2img / variation source: a data URL, or a filename already uploaded to ComfyUI's input dir.
   * denoise 0..1 (lower = closer to the source).
   */
  initImage?: { image: string; denoise?: number }

  /**
   * Identity reference, applied with IP-Adapter: every image keeps the look of this image's
   * subject while the prompt decides pose, expression, framing and setting. A data URL, or a
   * filename already uploaded to ComfyUI's input dir. SDXL families only (not FLUX).
   *   weight  0.05..1.5, default 0.7. Higher holds the likeness harder but copies the
   *           reference's pose and expression more.
   *   start, end  the part of sampling (0..1) the reference steers, default 0.2..0.65. The
   *           prompt alone sets the pose in the first steps and the expression and fine detail
   *           in the last ones; 0..1 holds the likeness hardest but freezes the reference's
   *           expression on every image.
   *   focus   'face' (default) uses the face model; 'subject' the general model, which also
   *           carries clothes and colours but holds a face less tightly.
   */
  reference?: { image: string; weight?: number; start?: number; end?: number; focus?: StudioReferenceFocus }
}

export type StudioReferenceFocus = 'face' | 'subject'

export interface StudioImage {
  /** ComfyUI /view URL of the output image. */
  url: string
  seed: number
  width: number
  height: number
}

export interface StudioGenerateResult {
  success: boolean
  images: StudioImage[]
  /** Family and file actually used after routing. */
  model?: StudioModelFamily
  checkpoint?: string
  /** Exact strings sent to the model — shown in the UI so nothing is hidden from the user. */
  positive?: string
  negative?: string
  /** Resolved technical settings actually used. */
  settings?: {
    width: number
    height: number
    steps: number
    cfg: number
    guidance?: number
    sampler: string
    scheduler: string
    hiresFix: boolean
    upscale: 'none' | '2x' | '4x'
    pag: boolean
  }
  /** Non-fatal notes, e.g. "illustrious not installed, used sdxl" or "Ollama offline, used enhanced". */
  warnings?: string[]
  error?: string
  /** What kind of failure `error` is, when the engine can tell. */
  errorCode?: StudioErrorCode
  /**
   * A ComfyUI restart cut the batch short: the images returned are real, but `missing` of the
   * batch's `total` were lost. The same request with the same resumeKey generates only those.
   */
  incomplete?: StudioIncomplete
}

export interface StudioIncomplete {
  missing: number
  total: number
  errorCode: 'comfy-restarted'
}

/**
 * - comfy-restarted: ComfyUI went away (or lost the prompt) while it was running.
 * - comfy-offline: ComfyUI could not be reached to start the generation.
 * - out-of-memory: the GPU (or system RAM) ran out of memory.
 */
export type StudioErrorCode = 'comfy-restarted' | 'comfy-offline' | 'out-of-memory'

export const STUDIO_ERROR_CODES: readonly StudioErrorCode[] = ['comfy-restarted', 'comfy-offline', 'out-of-memory']

export const COMFY_RESTARTED_MESSAGE = 'ComfyUI restarted during this job.'

/** Shown while a model is loading for longer than MODEL_LOADING_NOTICE_AFTER_MS. */
export const MODEL_LOADING_NOTICE = 'Loading model, first run is slow'
export const MODEL_LOADING_NOTICE_AFTER_MS = 60_000

/** What the engine reports about the local install, so UIs can show only what will work. */
export interface StudioCapabilities {
  connected: boolean
  families: Record<StudioModelFamily, { available: boolean; checkpoint?: string }>
  loras: string[]
  upscaleModels: string[]
  pag: boolean
  ollama: boolean
}

/**
 * Prompt compiler signature. Implemented in src/services/ai/StudioPrompt.ts as
 * `compileStudioPrompt`, called by the engine. Pure and synchronous for
 * 'literal' and 'enhanced'; 'magic' is handled by the async `expandPromptWithLLM`
 * in the same module, whose output is then passed through here as 'enhanced'.
 */
export interface StudioPromptInput {
  prompt: string
  negativePrompt?: string
  styleId?: string
  promptMode: StudioPromptMode
  family: StudioModelFamily
}

export interface StudioPromptOutput {
  positive: string
  negative: string
  /** Family the chosen style works best on; the engine uses it when request.model is 'auto'. */
  preferredFamily?: StudioModelFamily
}

export type CompileStudioPrompt = (input: StudioPromptInput) => StudioPromptOutput
/** Returns the expanded prompt, or null if the LLM is unavailable. */
export type ExpandPromptWithLLM = (prompt: string, family: StudioModelFamily, styleId?: string) => Promise<string | null>
/** Family a style prefers, without compiling. Returns undefined for unknown/absent styles. */
export type GetStylePreferredFamily = (styleId?: string) => StudioModelFamily | undefined
