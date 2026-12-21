/**
 * Studio engine — everything between a StudioGenerateRequest and a workflow spec
 * that does not need I/O:
 *
 *   parseObjectInfo / buildStudioCapabilities   what is installed -> StudioCapabilities
 *   resolveStudioPlan                           request + capabilities -> family, checkpoint,
 *                                               tier settings, sizes, warnings
 *   resolveStudioPrompts                        style / prompt-mode / affix handling
 *   planToWorkflowSpec                          plan + prompts + seed -> StudioWorkflowSpec
 *
 * ComfyUIService.generateStudio() does the I/O around these.
 *
 * Tier values in STUDIO_TIERS were chosen by generating with the installed models
 * (FLUX.1-dev fp8, Juggernaut X, Illustrious XL v0.1, SDXL Lightning 8-step) on an
 * RTX 4080 SUPER and comparing outputs — see the notes beside each family.
 */
import type {
  StudioCapabilities,
  StudioGenerateRequest,
  StudioGenerateResult,
  StudioLora,
  StudioModelFamily,
  StudioPromptInput,
  StudioPromptOutput,
  StudioQuality,
  StudioErrorCode,
} from '../../shared/studio'
import { studioSizeMultiple, type StudioHiresMethod, type StudioReferenceSpec, type StudioWorkflowSpec } from './StudioWorkflow'

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

export const STUDIO_FAMILIES: StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']

/** Raw facts read from ComfyUI's /object_info. */
export interface StudioInstallSnapshot {
  checkpoints: string[]
  unets: string[]
  clips: string[]
  vaes: string[]
  loras: string[]
  upscaleModels: string[]
  samplers: string[]
  schedulers: string[]
  /** models/ipadapter and models/clip_vision (empty when the IP-Adapter nodes are missing). */
  ipadapters: string[]
  clipVisions: string[]
  /** Every node class ComfyUI knows about. */
  nodes: string[]
}

/** Files the reference stage uses: SDXL ViT-H IP-Adapters and their CLIP vision encoder. */
export interface StudioReferenceFiles {
  face?: string
  subject?: string
  clipVision: string
}

export interface StudioFluxFiles {
  unet: string
  clipL: string
  t5: string
  vae: string
  variant: 'dev' | 'schnell'
}

/** StudioCapabilities plus the detail the engine itself needs for routing. A superset, so it can be sent to the renderer as-is. */
export interface StudioCapabilitiesDetail extends StudioCapabilities {
  flux?: StudioFluxFiles
  /** Every image checkpoint / diffusion model, for the explicit `checkpoint` override. */
  checkpoints: string[]
  unets: string[]
  samplers: string[]
  schedulers: string[]
  /** Seamless-tile seam healing is possible (needs core mask/crop/stitch nodes). */
  tileable: boolean
  /** Identity references are possible: the IP-Adapter Plus nodes and SDXL ViT-H models are installed. */
  reference?: StudioReferenceFiles
  /** Models Ollama currently holds in VRAM (they compete with image generation for the GPU). */
  ollamaLoadedModels?: string[]
}

function comboOptions(field: unknown): string[] {
  // Old format: [["a","b"], {...}]   New format: ["COMBO", { options: ["a","b"] }]
  if (!Array.isArray(field)) return []
  const list = Array.isArray(field[0]) ? field[0] : (field[1] as { options?: unknown } | undefined)?.options
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string' && v.length > 0) : []
}

/** Pull the model lists and node inventory out of a full /object_info response. */
export function parseObjectInfo(objectInfo: Record<string, any> | null | undefined): StudioInstallSnapshot {
  const info = objectInfo ?? {}
  const combo = (node: string, input: string) => comboOptions(info[node]?.input?.required?.[input])
  return {
    checkpoints: combo('CheckpointLoaderSimple', 'ckpt_name'),
    unets: combo('UNETLoader', 'unet_name'),
    clips: combo('DualCLIPLoader', 'clip_name1'),
    vaes: combo('VAELoader', 'vae_name'),
    loras: combo('LoraLoader', 'lora_name'),
    upscaleModels: combo('UpscaleModelLoader', 'model_name'),
    samplers: combo('KSampler', 'sampler_name'),
    schedulers: combo('KSampler', 'scheduler'),
    ipadapters: combo('IPAdapterModelLoader', 'ipadapter_file'),
    clipVisions: combo('CLIPVisionLoader', 'clip_name'),
    nodes: Object.keys(info),
  }
}

const REFERENCE_NODES = ['IPAdapterModelLoader', 'IPAdapterAdvanced', 'CLIPVisionLoader', 'PrepImageForClipVision', 'LoadImage']

/**
 * The SDXL IP-Adapters this engine knows how to wire: the ViT-H "plus" models, which pair with
 * the ViT-H CLIP vision encoder. Other adapters (SD1.5, ViT-bigG, FaceID) need other encoders or
 * nodes and are ignored.
 */
export function pickReferenceFiles(snapshot: Pick<StudioInstallSnapshot, 'ipadapters' | 'clipVisions' | 'nodes'>): StudioReferenceFiles | undefined {
  if (!REFERENCE_NODES.every((n) => snapshot.nodes.includes(n))) return undefined
  const sdxlVitH = snapshot.ipadapters.filter((n) => /sdxl/i.test(n) && /vit[-_]?h/i.test(n) && /plus/i.test(n))
  const face = sdxlVitH.find((n) => /face/i.test(n))
  const subject = sdxlVitH.find((n) => !/face/i.test(n))
  const clipVision = pickFirst(snapshot.clipVisions, /vit[-_]?h[-_]?14/i, /vit[-_]?h/i)
  if (!clipVision || (!face && !subject)) return undefined
  return { ...(face ? { face } : {}), ...(subject ? { subject } : {}), clipVision }
}

const NOT_AN_SDXL_IMAGE_MODEL = /ltx|wan[\d_.-]|svd|video|hunyuan|cosmos|mochi|animatediff|flux|sd3|sd_?3\.?5|sd[_-]?1[._-]?5|v1-5|sd15|sd[_-]?2[._-]?1|stable[_-]?cascade|inpaint|refiner/i
const LIGHTNING_LIKE = /lightning|hyper[-_ ]?sd|turbo|dmd2|lcm/i
const ILLUSTRIOUS_LIKE = /illustrious|noob|pony|animagine|anime|hassaku|\bwai\b|waiNSFW/i
const FLUX_NOT_TXT2IMG = /kontext|fill|canny|depth|redux|control/i

/** Which Studio family a checkpoint in models/checkpoints belongs to, or null if it is not an SDXL-type image model. */
export function classifyCheckpoint(name: string): Exclude<StudioModelFamily, 'flux'> | null {
  if (NOT_AN_SDXL_IMAGE_MODEL.test(name)) return null
  if (LIGHTNING_LIKE.test(name)) return 'sdxl-lightning'
  if (ILLUSTRIOUS_LIKE.test(name)) return 'illustrious'
  return 'sdxl'
}

function pickFirst(names: string[], ...patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const hit = names.find((n) => pattern.test(n))
    if (hit) return hit
  }
  return undefined
}

function pickFluxFiles(snapshot: StudioInstallSnapshot): StudioFluxFiles | undefined {
  const candidates = snapshot.unets.filter((n) => /flux/i.test(n) && !FLUX_NOT_TXT2IMG.test(n))
  const unet = pickFirst(candidates, /dev/i, /schnell/i, /./)
  const clipL = pickFirst(snapshot.clips, /clip_l/i)
  // fp8 T5 first: on a 16GB card the fp16 encoder forces FLUX itself out of VRAM.
  const t5 = pickFirst(snapshot.clips.filter((n) => /t5/i.test(n) && !/umt5/i.test(n)), /fp8/i, /./)
  const vae = pickFirst(snapshot.vaes, /^ae\./i, /flux.*vae|vae.*flux/i)
  const has = (node: string) => snapshot.nodes.includes(node)
  if (!unet || !clipL || !t5 || !vae) return undefined
  if (!has('UNETLoader') || !has('DualCLIPLoader') || !has('FluxGuidance') || !has('ModelSamplingFlux') || !has('EmptySD3LatentImage')) return undefined
  return { unet, clipL, t5, vae, variant: /schnell/i.test(unet) ? 'schnell' : 'dev' }
}

const TILE_NODES = ['ImageCrop', 'ImageStitch', 'SolidMask', 'MaskComposite', 'MaskToImage', 'ImageToMask', 'ImageBlur', 'SetLatentNoiseMask', 'ImageCompositeMasked']

export function buildStudioCapabilities(
  snapshot: StudioInstallSnapshot | null,
  ollama: { available: boolean; loadedModels?: string[] } = { available: false }
): StudioCapabilitiesDetail {
  const empty: StudioCapabilitiesDetail = {
    connected: false,
    families: {
      flux: { available: false },
      sdxl: { available: false },
      illustrious: { available: false },
      'sdxl-lightning': { available: false },
    },
    loras: [],
    upscaleModels: [],
    pag: false,
    ollama: ollama.available,
    ollamaLoadedModels: ollama.loadedModels,
    checkpoints: [],
    unets: [],
    samplers: [],
    schedulers: [],
    tileable: false,
  }
  if (!snapshot) return empty

  const byFamily = (family: Exclude<StudioModelFamily, 'flux'>) => snapshot.checkpoints.filter((c) => classifyCheckpoint(c) === family)
  const sdxl = pickFirst(byFamily('sdxl'), /juggernaut/i, /realvis|dreamshaper|epicrealism|zavychroma|albedo/i, /./)
  const illustrious = pickFirst(byFamily('illustrious'), /illustrious/i, /noob/i, /./)
  const lightning = pickFirst(byFamily('sdxl-lightning'), /lightning.*8/i, /lightning/i, /./)
  const flux = pickFluxFiles(snapshot)
  const family = (checkpoint?: string) => (checkpoint ? { available: true, checkpoint } : { available: false })

  return {
    ...empty,
    connected: true,
    families: {
      flux: family(flux?.unet),
      sdxl: family(sdxl),
      illustrious: family(illustrious),
      'sdxl-lightning': family(lightning),
    },
    flux,
    loras: snapshot.loras,
    upscaleModels: snapshot.upscaleModels,
    pag: snapshot.nodes.includes('PerturbedAttentionGuidance'),
    checkpoints: snapshot.checkpoints.filter((c) => classifyCheckpoint(c) !== null),
    unets: snapshot.unets.filter((n) => /flux/i.test(n) && !FLUX_NOT_TXT2IMG.test(n)),
    samplers: snapshot.samplers,
    schedulers: snapshot.schedulers,
    tileable: TILE_NODES.every((n) => snapshot.nodes.includes(n)),
    reference: pickReferenceFiles(snapshot),
  }
}

// ---------------------------------------------------------------------------
// Tiers
// ---------------------------------------------------------------------------

export interface StudioTierSettings {
  steps: number
  cfg: number
  /** FLUX distilled guidance. */
  guidance?: number
  sampler: string
  scheduler: string
  /** 0 = off. */
  pagScale: number
  hires: { scale: number; denoise: number; steps: number } | null
  upscale: 'none' | '2x' | '4x'
  clipSkip?: number
}

/**
 * Quality tiers per family.
 *
 * sdxl (Juggernaut X) — measured on the target machine at 1024x1024:
 *   dpmpp_2m_sde/karras gave the most natural photographic texture of the samplers compared
 *   (vs dpmpp_2m/karras, euler_ancestral/normal, dpmpp_sde/karras). PAG 3.0 visibly improved
 *   coherence and facial structure for ~1.5x sampling time. Hires via 4x-UltraSharp then a
 *   0.45-0.5 denoise resample beat latent upscale (stray-hair artifacts) and 0.35 denoise (soft).
 * illustrious (Illustrious XL v0.1) — measured: euler_ancestral/normal, 28 steps, cfg 6 is clean
 *   at 832x1216; clip skip 2 is the checkpoint's convention and made no visible difference.
 * flux / sdxl-lightning — the standard published settings for those models (euler/simple with
 *   distilled guidance 3.5; euler/sgm_uniform at cfg 1). Not yet compared on this machine.
 */
export const STUDIO_TIERS: Record<StudioModelFamily, Record<StudioQuality, StudioTierSettings>> = {
  flux: {
    draft: { steps: 12, cfg: 1, guidance: 3.5, sampler: 'euler', scheduler: 'simple', pagScale: 0, hires: null, upscale: 'none' },
    standard: { steps: 24, cfg: 1, guidance: 3.5, sampler: 'euler', scheduler: 'simple', pagScale: 0, hires: null, upscale: 'none' },
    high: { steps: 30, cfg: 1, guidance: 3.5, sampler: 'euler', scheduler: 'simple', pagScale: 0, hires: null, upscale: 'none' },
    ultra: { steps: 30, cfg: 1, guidance: 3.5, sampler: 'euler', scheduler: 'simple', pagScale: 0, hires: { scale: 1.5, denoise: 0.3, steps: 12 }, upscale: 'none' },
  },
  sdxl: {
    draft: { steps: 14, cfg: 4, sampler: 'dpmpp_2m_sde', scheduler: 'karras', pagScale: 0, hires: null, upscale: 'none' },
    standard: { steps: 30, cfg: 5, sampler: 'dpmpp_2m_sde', scheduler: 'karras', pagScale: 3, hires: null, upscale: 'none' },
    high: { steps: 30, cfg: 5, sampler: 'dpmpp_2m_sde', scheduler: 'karras', pagScale: 3, hires: { scale: 1.5, denoise: 0.45, steps: 14 }, upscale: 'none' },
    ultra: { steps: 36, cfg: 5, sampler: 'dpmpp_2m_sde', scheduler: 'karras', pagScale: 3, hires: { scale: 1.5, denoise: 0.45, steps: 18 }, upscale: '2x' },
  },
  illustrious: {
    draft: { steps: 16, cfg: 5, sampler: 'euler_ancestral', scheduler: 'normal', pagScale: 0, hires: null, upscale: 'none', clipSkip: 2 },
    standard: { steps: 28, cfg: 6, sampler: 'euler_ancestral', scheduler: 'normal', pagScale: 0, hires: null, upscale: 'none', clipSkip: 2 },
    high: { steps: 28, cfg: 6, sampler: 'euler_ancestral', scheduler: 'normal', pagScale: 0, hires: { scale: 1.5, denoise: 0.4, steps: 14 }, upscale: 'none', clipSkip: 2 },
    ultra: { steps: 32, cfg: 6, sampler: 'euler_ancestral', scheduler: 'normal', pagScale: 0, hires: { scale: 1.5, denoise: 0.4, steps: 18 }, upscale: '2x', clipSkip: 2 },
  },
  // Step count is replaced by the count the checkpoint was distilled for (read from its filename).
  'sdxl-lightning': {
    draft: { steps: 8, cfg: 1, sampler: 'euler', scheduler: 'sgm_uniform', pagScale: 0, hires: null, upscale: 'none' },
    standard: { steps: 8, cfg: 1, sampler: 'euler', scheduler: 'sgm_uniform', pagScale: 0, hires: null, upscale: 'none' },
    high: { steps: 8, cfg: 1, sampler: 'euler', scheduler: 'sgm_uniform', pagScale: 0, hires: { scale: 1.5, denoise: 0.4, steps: 6 }, upscale: 'none' },
    ultra: { steps: 8, cfg: 1, sampler: 'euler', scheduler: 'sgm_uniform', pagScale: 0, hires: { scale: 1.5, denoise: 0.4, steps: 6 }, upscale: '2x' },
  },
}

/** PAG scale used when a request turns PAG on for a tier that has it off. */
/**
 * Reference defaults, chosen by generating expression, angle and room shots of one character
 * with Juggernaut X and the plus-face adapter: applied over the whole run (0..1) the adapter froze
 * the reference's expression on every image at any weight from 0.5 up, and a later start alone
 * did not free it; stopping at 0.65 let the prompt's smile and head turn through while the face
 * stayed recognisably the same person.
 */
export const STUDIO_REFERENCE_DEFAULTS = { weight: 0.7, start: 0.2, end: 0.65 } as const
/** The shortest part of sampling a reference may steer. */
const REFERENCE_MIN_SPAN = 0.1

export const STUDIO_PAG_DEFAULT_SCALE: Record<StudioModelFamily, number> ={ flux: 0, sdxl: 3, illustrious: 2.5, 'sdxl-lightning': 1.5 }

/** Seam-healing passes for `tileable`: enough denoise to rebuild the seam, sampled with the plain model. */
export const STUDIO_TILE_SETTINGS: Record<StudioModelFamily, { denoise: number; steps: number }> = {
  flux: { denoise: 0.75, steps: 14 },
  sdxl: { denoise: 0.7, steps: 16 },
  illustrious: { denoise: 0.7, steps: 16 },
  'sdxl-lightning': { denoise: 0.7, steps: 8 },
}

/** Hires defaults when a request turns hires-fix on for a tier that does not have it. */
export const STUDIO_HIRES_DEFAULTS: Record<StudioModelFamily, { scale: number; denoise: number; steps: number }> = {
  flux: { scale: 1.5, denoise: 0.3, steps: 12 },
  sdxl: { scale: 1.5, denoise: 0.45, steps: 14 },
  illustrious: { scale: 1.5, denoise: 0.4, steps: 14 },
  'sdxl-lightning': { scale: 1.5, denoise: 0.4, steps: 6 },
}

/** Base-pass pixel budgets. Outside them the model either wastes detail (too small) or duplicates subjects (too large). */
export const STUDIO_PIXEL_BUDGET: Record<StudioModelFamily, { min: number; native: number; max: number }> = {
  flux: { min: 0.5e6, native: 1024 * 1024, max: 2.1e6 },
  sdxl: { min: 0.65e6, native: 1024 * 1024, max: 1.35e6 },
  illustrious: { min: 0.65e6, native: 1024 * 1024, max: 1.35e6 },
  'sdxl-lightning': { min: 0.65e6, native: 1024 * 1024, max: 1.35e6 },
}

const FALLBACK_ORDER: Record<StudioModelFamily, StudioModelFamily[]> = {
  flux: ['flux', 'sdxl', 'illustrious', 'sdxl-lightning'],
  sdxl: ['sdxl', 'flux', 'illustrious', 'sdxl-lightning'],
  illustrious: ['illustrious', 'sdxl', 'flux', 'sdxl-lightning'],
  'sdxl-lightning': ['sdxl-lightning', 'sdxl', 'illustrious', 'flux'],
}

const FAMILY_LABEL: Record<StudioModelFamily, string> = {
  flux: 'FLUX',
  sdxl: 'SDXL',
  illustrious: 'Illustrious',
  'sdxl-lightning': 'SDXL Lightning',
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

export interface StudioPlanHints {
  /** Family the chosen style prefers; used only when request.model is 'auto' / unset. */
  preferredFamily?: StudioModelFamily
  /** Style-recommended FLUX guidance (used unless the request sets `guidance`). */
  guidance?: number
  /** Style-recommended CFG nudge for SDXL families (used unless the request sets `cfg`). */
  cfgNudge?: number
}

export interface StudioPlan {
  ok: true
  family: StudioModelFamily
  checkpoint: string
  flux?: { clipL: string; t5: string; vae: string }
  quality: StudioQuality
  /** Base-pass render size. */
  width: number
  height: number
  /** Exact final size when it differs from what the stages naturally produce. */
  outputSize?: { width: number; height: number }
  steps: number
  cfg: number
  guidance?: number
  sampler: string
  scheduler: string
  clipSkip?: number
  loras: StudioLora[]
  pagScale: number
  hires?: { scale: number; denoise: number; steps: number; method: StudioHiresMethod; upscaleModel?: string }
  tileable?: { denoise: number; steps: number }
  upscale?: { model: string; factor: 2 | 4 }
  /** Present when the request has an initImage. */
  initDenoise?: number
  /** Present when the request has a reference: everything but the uploaded filename. */
  reference?: Omit<StudioReferenceSpec, 'filename'>
  batchSize: number
  /** False when the negative prompt cannot affect the result (cfg 1), so it is not sent. */
  usesNegative: boolean
  warnings: string[]
}

export interface StudioPlanFailure {
  ok: false
  error: string
  warnings: string[]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const snapTo = (v: number, multiple: number) => Math.max(multiple, Math.round(v / multiple) * multiple)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function pickUpscaleModel(models: string[]): string | undefined {
  return pickFirst(models, /ultrasharp/i, /4x/i, /./)
}

/** Step count a few-step distilled checkpoint was trained for, read from its filename ("..._8step"). */
export function distilledStepCount(checkpoint: string, fallback = 8): number {
  const m = checkpoint.match(/(\d+)[-_ ]?steps?/i)
  const n = m ? parseInt(m[1], 10) : NaN
  return n >= 1 && n <= 16 ? n : fallback
}

function resolveFamily(
  request: StudioGenerateRequest,
  caps: StudioCapabilities,
  hints: StudioPlanHints,
  warnings: string[]
): { family: StudioModelFamily; checkpoint: string } | null {
  const detail = caps as Partial<StudioCapabilitiesDetail>

  // 1. Explicit file wins over family routing — if it is actually installed.
  if (request.checkpoint) {
    const name = request.checkpoint
    const known = STUDIO_FAMILIES.find((f) => caps.families[f].checkpoint === name)
    if (known) return { family: known, checkpoint: name }
    if (detail.unets?.includes(name)) return { family: 'flux', checkpoint: name }
    if (detail.checkpoints?.includes(name)) {
      const explicit = request.model && request.model !== 'auto' && request.model !== 'flux' ? request.model : null
      return { family: explicit ?? classifyCheckpoint(name) ?? 'sdxl', checkpoint: name }
    }
    warnings.push(`Checkpoint "${name}" is not installed; picked a model automatically instead.`)
  }

  // 2. Family routing with fallbacks.
  const explicitFamily = request.model && request.model !== 'auto' ? request.model : undefined
  const wanted = explicitFamily ?? hints.preferredFamily ?? 'flux'
  for (const family of FALLBACK_ORDER[wanted]) {
    const entry = caps.families[family]
    if (entry?.available && entry.checkpoint) {
      if (family !== wanted && (explicitFamily || hints.preferredFamily)) {
        warnings.push(`${FAMILY_LABEL[wanted]} is not installed; used ${FAMILY_LABEL[family]} (${entry.checkpoint}) instead.`)
      }
      return { family, checkpoint: entry.checkpoint }
    }
  }
  return null
}

interface ResolvedSize {
  width: number
  height: number
  /** Requested size differs from the render size by this factor (>1: requested is larger). */
  requestScale: number
  requested: { width: number; height: number }
}

function resolveRenderSize(family: StudioModelFamily, request: StudioGenerateRequest): ResolvedSize {
  const multiple = studioSizeMultiple(family)
  const budget = STUDIO_PIXEL_BUDGET[family]
  const reqW = clamp(Math.round(isNum(request.width) && request.width > 0 ? request.width : 1024), 64, 8192)
  const reqH = clamp(Math.round(isNum(request.height) && request.height > 0 ? request.height : 1024), 64, 8192)
  const pixels = reqW * reqH
  let scale = 1
  if (pixels > budget.max) scale = Math.sqrt(budget.max / pixels)
  else if (pixels < budget.min) scale = Math.sqrt(budget.native / pixels)
  const width = snapTo(reqW * scale, multiple)
  const height = snapTo(reqH * scale, multiple)
  return { width, height, requestScale: Math.sqrt(pixels / (width * height)), requested: { width: reqW, height: reqH } }
}

export function resolveStudioPlan(
  request: StudioGenerateRequest,
  capabilities: StudioCapabilities,
  hints: StudioPlanHints = {}
): StudioPlan | StudioPlanFailure {
  const warnings: string[] = []
  const detail = capabilities as Partial<StudioCapabilitiesDetail>

  if (!capabilities.connected) {
    return { ok: false, error: 'ComfyUI is not reachable. Start ComfyUI and try again.', warnings }
  }

  // The installed IP-Adapters are SDXL ones, so on Auto a reference steers routing to SDXL
  // (the default route and text-heavy prompts otherwise go to FLUX).
  const wantsReference = typeof request.reference?.image === 'string' && request.reference.image.length > 0
  const routingHints: StudioPlanHints =
    wantsReference && (!hints.preferredFamily || hints.preferredFamily === 'flux') ? { ...hints, preferredFamily: 'sdxl' } : hints
  const routed = resolveFamily(request, capabilities, routingHints, warnings)
  if (!routed) {
    return {
      ok: false,
      error: 'No usable image model is installed in ComfyUI (looked for FLUX in models/unet and SDXL checkpoints in models/checkpoints).',
      warnings,
    }
  }
  const { family, checkpoint } = routed
  const flux = family === 'flux'

  // --- Identity reference -------------------------------------------------
  // Fails instead of warning: someone who asked for the same face would otherwise get a stranger.
  let reference: StudioPlan['reference']
  if (wantsReference) {
    if (flux) {
      return {
        ok: false,
        error: 'A reference image needs an SDXL-family model (the installed IP-Adapters are for SDXL), but FLUX was chosen. Use model "sdxl", "illustrious" or "auto".',
        warnings,
      }
    }
    const files = detail.reference
    if (!files) {
      return {
        ok: false,
        error:
          'A reference image needs the ComfyUI_IPAdapter_plus nodes, an SDXL ViT-H IP-Adapter in models/ipadapter (e.g. ip-adapter-plus-face_sdxl_vit-h.safetensors) and the ViT-H CLIP vision model in models/clip_vision.',
        warnings,
      }
    }
    const focus = request.reference!.focus === 'subject' ? 'subject' : 'face'
    const ipadapter = focus === 'face' ? files.face ?? files.subject : files.subject ?? files.face
    if (focus === 'face' && !files.face) warnings.push('No face IP-Adapter is installed; used the general one, which holds a face less tightly.')
    if (focus === 'subject' && !files.subject) warnings.push('No general IP-Adapter is installed; used the face one, which ignores clothes and colours.')
    const { weight, start, end } = request.reference!
    let startAt = isNum(start) ? clamp(start, 0, 0.9) : STUDIO_REFERENCE_DEFAULTS.start
    let endAt = isNum(end) ? clamp(end, 0.1, 1) : STUDIO_REFERENCE_DEFAULTS.end
    if (endAt - startAt < REFERENCE_MIN_SPAN) {
      warnings.push(`The reference's start and end leave it less than ${REFERENCE_MIN_SPAN} of sampling; used ${STUDIO_REFERENCE_DEFAULTS.start}..${STUDIO_REFERENCE_DEFAULTS.end}.`)
      startAt = STUDIO_REFERENCE_DEFAULTS.start
      endAt = STUDIO_REFERENCE_DEFAULTS.end
    }
    reference = {
      ipadapter: ipadapter!,
      clipVision: files.clipVision,
      weight: isNum(weight) ? clamp(weight, 0.05, 1.5) : STUDIO_REFERENCE_DEFAULTS.weight,
      weightType: 'linear',
      startAt,
      endAt,
    }
  }
  const quality: StudioQuality = request.quality ?? 'standard'
  const tier = STUDIO_TIERS[family][quality] ?? STUDIO_TIERS[family].standard

  // --- Sampler settings ---------------------------------------------------
  let steps = tier.steps
  let cfg = tier.cfg
  let guidance = flux ? tier.guidance ?? 3.5 : undefined
  const schnell = flux && (detail.flux?.unet === checkpoint ? detail.flux.variant === 'schnell' : /schnell/i.test(checkpoint))
  if (schnell) steps = 4
  if (family === 'sdxl-lightning') steps = distilledStepCount(checkpoint, tier.steps)

  if (flux && isNum(hints.guidance)) guidance = hints.guidance
  if (!flux && family !== 'sdxl-lightning' && isNum(hints.cfgNudge)) cfg = clamp(cfg + hints.cfgNudge, 1.5, 12)

  if (isNum(request.steps)) steps = clamp(Math.round(request.steps), 1, 150)
  if (isNum(request.cfg)) cfg = clamp(request.cfg, 1, 30)
  if (flux && isNum(request.guidance)) guidance = clamp(request.guidance, 0, 30)
  if (!flux && isNum(request.guidance)) warnings.push('`guidance` only applies to FLUX and was ignored; use `cfg` for SDXL models.')

  let sampler = tier.sampler
  let scheduler = tier.scheduler
  if (request.sampler) {
    if (!detail.samplers?.length || detail.samplers.includes(request.sampler)) sampler = request.sampler
    else warnings.push(`Sampler "${request.sampler}" is not available in ComfyUI; used ${sampler}.`)
  }
  if (request.scheduler) {
    if (!detail.schedulers?.length || detail.schedulers.includes(request.scheduler)) scheduler = request.scheduler
    else warnings.push(`Scheduler "${request.scheduler}" is not available in ComfyUI; used ${scheduler}.`)
  }

  // --- LoRAs --------------------------------------------------------------
  const loras: StudioLora[] = []
  for (const lora of request.loras ?? []) {
    if (!lora?.name) continue
    if (!capabilities.loras.includes(lora.name)) {
      warnings.push(`LoRA "${lora.name}" is not installed and was skipped.`)
      continue
    }
    loras.push({ name: lora.name, strength: isNum(lora.strength) ? clamp(lora.strength, -4, 4) : 1 })
  }

  // --- PAG ----------------------------------------------------------------
  let pagScale = tier.pagScale
  if (request.pag === false) pagScale = 0
  if (request.pag === true && pagScale === 0) pagScale = STUDIO_PAG_DEFAULT_SCALE[family]
  if (flux) {
    if (request.pag === true) warnings.push('Perturbed-attention guidance has no effect on FLUX and was not applied.')
    pagScale = 0
  }
  if (pagScale > 0 && !capabilities.pag) {
    if (request.pag === true) warnings.push('The PerturbedAttentionGuidance node is not available in ComfyUI; PAG was not applied.')
    pagScale = 0
  }

  // --- Size ---------------------------------------------------------------
  const size = resolveRenderSize(family, request)
  const upscaleModel = pickUpscaleModel(capabilities.upscaleModels)

  // --- Hires fix ----------------------------------------------------------
  let hires: StudioPlan['hires']
  const hiresDefaults = tier.hires ?? STUDIO_HIRES_DEFAULTS[family]
  let hiresWanted: { scale: number; denoise: number; steps: number } | null = tier.hires
  if (request.hiresFix === false) hiresWanted = null
  else if (request.hiresFix === true) hiresWanted = { ...hiresDefaults }
  else if (request.hiresFix && typeof request.hiresFix === 'object') {
    hiresWanted = {
      ...hiresDefaults,
      ...(isNum(request.hiresFix.scale) ? { scale: clamp(request.hiresFix.scale, 1.1, 2) } : {}),
      ...(isNum(request.hiresFix.denoise) ? { denoise: clamp(request.hiresFix.denoise, 0.05, 1) } : {}),
    }
  }

  // The requested size is beyond what the model renders coherently in one pass:
  // render at the budget and let the hires pass carry it up to the requested size.
  const oversize = size.requestScale > 1.02
  const undersize = size.requestScale < 0.98
  if (oversize) {
    if (request.hiresFix !== false && quality !== 'draft') {
      hiresWanted = { ...(hiresWanted ?? hiresDefaults), scale: clamp(size.requestScale, 1.1, 2) }
      warnings.push(
        `${size.requested.width}x${size.requested.height} is larger than ${FAMILY_LABEL[family]} renders well in one pass; rendered at ${size.width}x${size.height} and refined up with a hires pass.`
      )
    } else {
      hiresWanted = request.hiresFix === false ? null : hiresWanted
      warnings.push(
        `${size.requested.width}x${size.requested.height} is larger than ${FAMILY_LABEL[family]} renders well in one pass; rendered at ${size.width}x${size.height} and resized. Use a higher quality tier or hires fix for real detail at this size.`
      )
    }
  }
  if (hiresWanted) {
    hires = {
      ...hiresWanted,
      method: upscaleModel ? 'model' : 'pixel',
      upscaleModel,
    }
  }

  // --- Upscale ------------------------------------------------------------
  let upscale: StudioPlan['upscale']
  const upscaleWanted = request.upscale ?? tier.upscale
  if (upscaleWanted !== 'none') {
    if (upscaleModel) upscale = { model: upscaleModel, factor: upscaleWanted === '4x' ? 4 : 2 }
    else if (request.upscale) warnings.push('No upscale model is installed in ComfyUI (models/upscale_models); upscale was skipped.')
  }

  // --- Output size --------------------------------------------------------
  // Stages multiply the *requested* size; when the render size had to differ from it,
  // a final resize lands on exactly what was asked for.
  let outputSize: StudioPlan['outputSize']
  if (oversize || undersize) {
    const factor = upscale?.factor ?? 1
    const hiresFactor = oversize ? 1 : hires?.scale ?? 1
    outputSize = {
      width: Math.round(size.requested.width * hiresFactor * factor),
      height: Math.round(size.requested.height * hiresFactor * factor),
    }
  }

  // --- Tileable -----------------------------------------------------------
  let tileable: StudioPlan['tileable']
  if (request.tileable) {
    if (detail.tileable === false) {
      warnings.push('Seamless tiling needs core ComfyUI mask/crop nodes that are missing; the image was NOT made tileable.')
    } else {
      tileable = { ...STUDIO_TILE_SETTINGS[family] }
      if (undersize || oversize) {
        warnings.push('Seamless tiling was applied before the final resize; resampling can leave a faint seam. Request a size inside the model budget for an exact tile.')
      }
    }
  }

  // --- img2img ------------------------------------------------------------
  let initDenoise: number | undefined
  if (request.initImage?.image) {
    initDenoise = isNum(request.initImage.denoise) ? clamp(request.initImage.denoise, 0.05, 1) : 0.6
  }

  const batchSize = clamp(Math.round(isNum(request.batchSize) ? request.batchSize : 1), 1, 4)
  if (isNum(request.batchSize) && request.batchSize > 4) warnings.push('Batch size is limited to 4 images per request.')

  return {
    ok: true,
    family,
    checkpoint,
    flux: flux
      ? {
          clipL: detail.flux?.clipL ?? 'clip_l.safetensors',
          t5: detail.flux?.t5 ?? 't5xxl_fp8_e4m3fn.safetensors',
          vae: detail.flux?.vae ?? 'ae.safetensors',
        }
      : undefined,
    quality,
    width: size.width,
    height: size.height,
    outputSize,
    steps,
    cfg,
    guidance,
    sampler,
    scheduler,
    clipSkip: flux ? undefined : tier.clipSkip,
    loras,
    pagScale,
    hires,
    tileable,
    upscale,
    initDenoise,
    reference,
    batchSize,
    // At cfg 1 the sampler never evaluates the negative conditioning.
    usesNegative: cfg > 1,
    warnings,
  }
}

/** The `settings` block of a StudioGenerateResult. */
export function planToSettings(plan: StudioPlan): NonNullable<StudioGenerateResult['settings']> {
  return {
    width: plan.width,
    height: plan.height,
    steps: plan.steps,
    cfg: plan.cfg,
    guidance: plan.guidance,
    sampler: plan.sampler,
    scheduler: plan.scheduler,
    hiresFix: !!plan.hires,
    upscale: plan.upscale ? (plan.upscale.factor === 4 ? '4x' : '2x') : 'none',
    pag: plan.pagScale > 0,
  }
}

export function planToWorkflowSpec(
  plan: StudioPlan,
  run: { positive: string; negative: string; seed: number; initImageFilename?: string; referenceFilename?: string; filenamePrefix?: string }
): StudioWorkflowSpec {
  return {
    family: plan.family,
    checkpoint: plan.checkpoint,
    flux: plan.flux,
    positive: run.positive,
    negative: run.negative,
    width: plan.width,
    height: plan.height,
    batchSize: 1,
    seed: run.seed,
    steps: plan.steps,
    cfg: plan.cfg,
    guidance: plan.guidance,
    sampler: plan.sampler,
    scheduler: plan.scheduler,
    clipSkip: plan.clipSkip,
    loras: plan.loras,
    pagScale: plan.pagScale > 0 ? plan.pagScale : undefined,
    initImage:
      plan.initDenoise !== undefined && run.initImageFilename
        ? { filename: run.initImageFilename, denoise: plan.initDenoise }
        : undefined,
    reference: plan.reference && run.referenceFilename ? { ...plan.reference, filename: run.referenceFilename } : undefined,
    hires: plan.hires,
    tileable: plan.tileable,
    upscale: plan.upscale,
    outputSize: plan.outputSize,
    filenamePrefix: run.filenamePrefix,
  }
}

/** A seed ComfyUI accepts and JavaScript represents exactly. */
export function randomStudioSeed(random: () => number = Math.random): number {
  return Math.floor(random() * 0xffffffffffff)
}

export function resolveStudioSeed(requested: number | undefined, random: () => number = Math.random): number {
  if (isNum(requested) && requested >= 0) return Math.floor(requested)
  return randomStudioSeed(random)
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

export interface StudioPromptDeps {
  compileStudioPrompt: (input: StudioPromptInput) => StudioPromptOutput
  expandPromptWithLLM: (prompt: string, family: StudioModelFamily, styleId?: string) => Promise<string | null>
}

export interface ResolvedStudioPrompts {
  positive: string
  negative: string
  warnings: string[]
}

/** Join prompt fragments. A fragment that ends in whitespace is glued straight onto the next one; otherwise a comma separates them. */
export function joinPromptParts(parts: Array<string | undefined>): string {
  let out = ''
  for (const raw of parts) {
    if (!raw || !raw.trim()) continue
    if (!out) {
      out = raw.replace(/^\s+/, '')
      continue
    }
    const glued = /\s$/.test(out) || /^\s/.test(raw)
    if (glued) out = out.replace(/\s+$/, '') + ' ' + raw.replace(/^\s+/, '')
    else out = out.replace(/[,\s]+$/, '') + ', ' + raw.replace(/^[,\s]+/, '')
  }
  return out.trim().replace(/,\s*$/, '')
}

/**
 * Style + prompt-mode compilation (delegated to the prompt compiler), then the
 * caller's promptAffixes: positive = prefix + compiled + suffix,
 * negative = compiled negative + affix negative.
 */
export async function resolveStudioPrompts(
  request: StudioGenerateRequest,
  plan: Pick<StudioPlan, 'family' | 'usesNegative'>,
  deps: StudioPromptDeps
): Promise<ResolvedStudioPrompts> {
  const warnings: string[] = []
  const family = plan.family
  let mode = request.promptMode ?? 'literal'
  let prompt = request.prompt ?? ''

  if (mode === 'magic') {
    let expanded: string | null = null
    try {
      expanded = await deps.expandPromptWithLLM(prompt, family, request.styleId)
    } catch {
      expanded = null
    }
    if (expanded && expanded.trim()) prompt = expanded.trim()
    else warnings.push('Ollama was not available for prompt expansion; used the rule-based enhanced prompt instead.')
    mode = 'enhanced'
  }

  const compiled = deps.compileStudioPrompt({
    prompt,
    negativePrompt: request.negativePrompt,
    styleId: request.styleId,
    promptMode: mode,
    family,
  })

  const affixes = request.promptAffixes ?? {}
  const positive = joinPromptParts([affixes.prefix, compiled.positive, affixes.suffix])
  let negative = joinPromptParts([compiled.negative, affixes.negative])

  if (!plan.usesNegative) {
    if ((request.negativePrompt && request.negativePrompt.trim()) || (affixes.negative && affixes.negative.trim())) {
      warnings.push(
        family === 'flux'
          ? 'FLUX runs at cfg 1 and ignores negative prompts, so the negative prompt was not sent. Describe what you want instead, or set cfg above 1 (slower).'
          : 'At cfg 1 the negative prompt has no effect, so it was not sent.'
      )
    }
    negative = ''
  }

  return { positive, negative, warnings }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Turn a ComfyUI execution_error payload into one readable line, with a hint when it is out-of-memory. */
export function describeComfyError(error: {
  exception_type?: string
  exception_message?: string
  node_type?: string
  node_id?: string
  traceback?: string[]
} | string | null | undefined): string {
  if (!error) return 'ComfyUI reported an error without details.'
  const text =
    typeof error === 'string'
      ? error
      : [error.node_type ? `${error.node_type}:` : '', error.exception_type ?? '', error.exception_message ?? '']
          .map((s) => String(s).trim())
          .filter(Boolean)
          .join(' ') || (error.traceback ?? []).slice(-1)[0] || 'ComfyUI reported an error without details.'
  return isOutOfMemoryText(text) ? `${text.trim()} — ${OUT_OF_MEMORY_ADVICE}` : text.trim()
}

/** Advice appended to out-of-memory errors. */
export const OUT_OF_MEMORY_ADVICE =
  'the GPU ran out of memory. Try Draft quality or a smaller size. Close other GPU apps (e.g. Ollama) if they are running.'

/** CUDA, torch and system-RAM out-of-memory messages. A bare "CUDA error" is not enough. */
export function isOutOfMemoryText(text: string): boolean {
  return /out of memory|OutOfMemory|Allocation on device|not enough memory|\bOOM\b/i.test(text)
}

/** What kind of failure an engine error is, for the UI's message and the job folder's retry. */
export function classifyStudioError(message: string | undefined): StudioErrorCode | undefined {
  if (!message) return undefined
  if (/ComfyUI restarted during this job/i.test(message)) return 'comfy-restarted'
  if (isOutOfMemoryText(message)) return 'out-of-memory'
  if (/ComfyUI is not reachable|Could not reach ComfyUI/i.test(message)) return 'comfy-offline'
  return undefined
}

/** Flatten ComfyUI's /prompt validation response ({ error, node_errors }) into one readable line. */
export function describeComfyValidationError(body: any, fallback = 'ComfyUI rejected the workflow.'): string {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body ? body : fallback
  const parts: string[] = []
  const top = body.error
  if (typeof top === 'string') parts.push(top)
  else if (top?.message) parts.push(String(top.message) + (top.details ? ` (${top.details})` : ''))
  for (const [nodeId, nodeError] of Object.entries<any>(body.node_errors ?? {})) {
    for (const e of nodeError?.errors ?? []) {
      parts.push(`${nodeError.class_type ?? 'node'} [${nodeId}]: ${e.message ?? 'invalid input'}${e.details ? ` (${e.details})` : ''}`)
    }
  }
  return parts.length ? parts.join('; ') : fallback
}
