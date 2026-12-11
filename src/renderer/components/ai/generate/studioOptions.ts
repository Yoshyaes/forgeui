/**
 * Generate tab — pure option tables and helpers (no React, no IPC).
 *
 * Everything that turns UI state into a StudioGenerateRequest lives here so it can be
 * unit-tested without rendering the panel.
 */
import type {
  StudioCapabilities,
  StudioGenerateRequest,
  StudioLora,
  StudioModelFamily,
  StudioPromptMode,
  StudioQuality,
} from '../../../../shared/studio'
import type { StudioCapabilitiesDetail } from '../../../../services/comfyui/StudioEngine'
import { STUDIO_ASPECT_RATIOS, getStudioAspectRatio, getStudioStyle } from '../../../../services/ai/StudioStyles'

/** What getStudioCapabilities() really returns: the contract plus optional engine detail. */
export type StudioCaps = StudioCapabilities &
  Partial<Pick<StudioCapabilitiesDetail, 'checkpoints' | 'unets' | 'samplers' | 'schedulers' | 'ollamaLoadedModels'>>

export type ModelChoice = 'auto' | StudioModelFamily

export const STUDIO_FAMILY_ORDER: StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']

export const STUDIO_FAMILY_INFO: Record<StudioModelFamily, { label: string; hint: string }> = {
  flux: { label: 'FLUX', hint: 'best prompt understanding' },
  sdxl: { label: 'SDXL', hint: 'photoreal' },
  illustrious: { label: 'Illustrious', hint: 'anime & illustration' },
  'sdxl-lightning': { label: 'Lightning', hint: 'fastest' },
}

/** Mirrors the engine's routing order (StudioEngine FALLBACK_ORDER) so the UI can show what 'Auto' will pick. */
const FALLBACK_ORDER: Record<StudioModelFamily, StudioModelFamily[]> = {
  flux: ['flux', 'sdxl', 'illustrious', 'sdxl-lightning'],
  sdxl: ['sdxl', 'flux', 'illustrious', 'sdxl-lightning'],
  illustrious: ['illustrious', 'sdxl', 'flux', 'sdxl-lightning'],
  'sdxl-lightning': ['sdxl-lightning', 'sdxl', 'illustrious', 'flux'],
}

export const STUDIO_QUALITY_TIERS: ReadonlyArray<{ id: StudioQuality; label: string; hint: string }> = [
  { id: 'draft', label: 'Draft', hint: 'Seconds per image. Fewer steps — for trying ideas.' },
  { id: 'standard', label: 'Standard', hint: 'Full step count. The everyday setting.' },
  { id: 'high', label: 'High', hint: 'Adds a hires-fix pass on most models. Noticeably slower.' },
  { id: 'ultra', label: 'Ultra', hint: 'Hires fix plus 2× upscale where supported. Can take minutes per image.' },
]

export const STUDIO_PROMPT_MODES: ReadonlyArray<{ id: StudioPromptMode; label: string; hint: string }> = [
  { id: 'literal', label: 'Literal', hint: 'Sent exactly as typed.' },
  { id: 'enhanced', label: 'Enhanced', hint: 'Adds quality, lighting and composition terms by rule.' },
  { id: 'magic', label: 'Magic', hint: 'Rewritten by your local Ollama model before sending.' },
]

export function availableFamilies(caps: StudioCaps | null): StudioModelFamily[] {
  if (!caps) return []
  return STUDIO_FAMILY_ORDER.filter(f => caps.families?.[f]?.available)
}

/**
 * The family a request will run on. With capabilities this follows the engine's fallback
 * order; without them it is the family that would be asked for. null = nothing installed.
 */
export function predictFamily(model: ModelChoice, styleId: string | null | undefined, caps: StudioCaps | null): StudioModelFamily | null {
  const wanted: StudioModelFamily = model !== 'auto' ? model : getStudioStyle(styleId)?.preferredFamily ?? 'flux'
  if (!caps || !caps.connected) return wanted
  return FALLBACK_ORDER[wanted].find(f => caps.families?.[f]?.available) ?? null
}

/** FLUX and Lightning sample at cfg 1, where the negative prompt is never evaluated. */
export function negativeIsIgnored(family: StudioModelFamily | null, cfgOverride?: number): boolean {
  if (family !== 'flux' && family !== 'sdxl-lightning') return false
  return !(cfgOverride !== undefined && cfgOverride > 1)
}

export function resolveSize(ratioLabel: string, family: StudioModelFamily | null): { width: number; height: number } {
  const ratio = getStudioAspectRatio(ratioLabel) ?? STUDIO_ASPECT_RATIOS[0]
  return ratio.sizes[family ?? 'flux']
}

// ---------------------------------------------------------------------------
// Persisted settings
// ---------------------------------------------------------------------------

export interface StudioSettings {
  styleId: string | null
  ratio: string
  quality: StudioQuality
  count: number
  promptMode: StudioPromptMode
  model: ModelChoice
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  styleId: null,
  ratio: '1:1',
  quality: 'standard',
  count: 1,
  promptMode: 'literal',
  model: 'auto',
}

export const STUDIO_SETTINGS_KEY = 'forgeui.generate.settings.v1'

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback

export function loadStudioSettings(): StudioSettings {
  try {
    const raw = window.localStorage.getItem(STUDIO_SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_STUDIO_SETTINGS }
    const saved = JSON.parse(raw) as Partial<Record<keyof StudioSettings, unknown>>
    const count = Math.round(Number(saved.count))
    return {
      styleId: typeof saved.styleId === 'string' && getStudioStyle(saved.styleId) ? saved.styleId : null,
      ratio: typeof saved.ratio === 'string' && getStudioAspectRatio(saved.ratio) ? saved.ratio : DEFAULT_STUDIO_SETTINGS.ratio,
      quality: oneOf(saved.quality, ['draft', 'standard', 'high', 'ultra'], DEFAULT_STUDIO_SETTINGS.quality),
      count: count >= 1 && count <= 4 ? count : DEFAULT_STUDIO_SETTINGS.count,
      promptMode: oneOf(saved.promptMode, ['literal', 'enhanced', 'magic'], DEFAULT_STUDIO_SETTINGS.promptMode),
      model: oneOf(saved.model, ['auto', ...STUDIO_FAMILY_ORDER], DEFAULT_STUDIO_SETTINGS.model),
    }
  } catch {
    return { ...DEFAULT_STUDIO_SETTINGS }
  }
}

export function saveStudioSettings(settings: StudioSettings): void {
  try {
    window.localStorage.setItem(STUDIO_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Storage can be unavailable or full; the panel works without it.
  }
}

// ---------------------------------------------------------------------------
// Advanced overrides
// ---------------------------------------------------------------------------

export type AutoToggle = 'auto' | 'on' | 'off'

/** undefined / '' / 'auto' = let the quality tier decide. */
export interface StudioAdvanced {
  steps?: number
  cfg?: number
  guidance?: number
  sampler: string
  scheduler: string
  hiresFix: AutoToggle
  upscale: 'auto' | 'none' | '2x' | '4x'
  pag: AutoToggle
  loras: StudioLora[]
  checkpoint: string
}

export const DEFAULT_STUDIO_ADVANCED: StudioAdvanced = {
  sampler: '',
  scheduler: '',
  hiresFix: 'auto',
  upscale: 'auto',
  pag: 'auto',
  loras: [],
  checkpoint: '',
}

export function countAdvancedOverrides(advanced: StudioAdvanced): number {
  return [
    advanced.steps !== undefined,
    advanced.cfg !== undefined,
    advanced.guidance !== undefined,
    !!advanced.sampler,
    !!advanced.scheduler,
    advanced.hiresFix !== 'auto',
    advanced.upscale !== 'auto',
    advanced.pag !== 'auto',
    advanced.loras.length > 0,
    !!advanced.checkpoint,
  ].filter(Boolean).length
}

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

/** A seed typed by the user, or undefined when it is not a usable non-negative integer. */
export function parseSeed(text: string): number | undefined {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const seed = Number(trimmed)
  return Number.isSafeInteger(seed) ? seed : undefined
}

export interface StudioRequestInput {
  prompt: string
  negativePrompt: string
  settings: StudioSettings
  advanced: StudioAdvanced
  seed: string
  seedLocked: boolean
  initImage?: { image: string; denoise: number } | null
  capabilities: StudioCaps | null
}

/** Prompt mode and model that will really be requested, given what is installed. */
export function effectiveChoices(settings: StudioSettings, caps: StudioCaps | null): { promptMode: StudioPromptMode; model: ModelChoice } {
  const promptMode = settings.promptMode === 'magic' && !caps?.ollama ? 'enhanced' : settings.promptMode
  const model = settings.model !== 'auto' && caps?.connected && !caps.families?.[settings.model]?.available ? 'auto' : settings.model
  return { promptMode, model }
}

export function buildStudioRequest(input: StudioRequestInput): StudioGenerateRequest {
  const { settings, advanced, capabilities } = input
  const { promptMode, model } = effectiveChoices(settings, capabilities)
  const family = predictFamily(model, settings.styleId, capabilities)
  const { width, height } = resolveSize(settings.ratio, family)

  const request: StudioGenerateRequest = {
    // Sent as typed: the engine, not the UI, is the only place a prompt may be rewritten.
    prompt: input.prompt,
    promptMode,
    model,
    quality: settings.quality,
    width,
    height,
    batchSize: Math.min(4, Math.max(1, Math.round(settings.count))),
  }
  if (input.negativePrompt.trim()) request.negativePrompt = input.negativePrompt
  if (settings.styleId) request.styleId = settings.styleId

  const seed = input.seedLocked ? parseSeed(input.seed) : undefined
  if (seed !== undefined) request.seed = seed

  if (advanced.checkpoint) request.checkpoint = advanced.checkpoint
  if (advanced.steps !== undefined) request.steps = advanced.steps
  if (advanced.cfg !== undefined) request.cfg = advanced.cfg
  // Guidance only exists on FLUX; with an explicit checkpoint the family is the engine's call.
  if (advanced.guidance !== undefined && (family === 'flux' || advanced.checkpoint)) request.guidance = advanced.guidance
  if (advanced.sampler) request.sampler = advanced.sampler
  if (advanced.scheduler) request.scheduler = advanced.scheduler
  if (advanced.hiresFix !== 'auto') request.hiresFix = advanced.hiresFix === 'on'
  if (advanced.upscale !== 'auto') request.upscale = advanced.upscale
  if (advanced.pag !== 'auto') request.pag = advanced.pag === 'on'
  if (advanced.loras.length > 0) request.loras = advanced.loras.map(l => ({ name: l.name, strength: l.strength }))

  if (input.initImage?.image) request.initImage = { image: input.initImage.image, denoise: input.initImage.denoise }
  return request
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** The gallery record still carries a device bucket; derive it from the real orientation. */
export function galleryDeviceSize(width: number, height: number): 'mobile' | 'tablet' | 'desktop' {
  if (height > width) return 'mobile'
  return width > height ? 'desktop' : 'tablet'
}

/** CUDA, torch and system-RAM out-of-memory messages. A bare "CUDA error" is not enough. */
export function isOutOfMemoryError(error: string): boolean {
  return /out of memory|outofmemory|\boom\b|allocation on device|not enough memory/i.test(error)
}

export const OUT_OF_MEMORY_HINT =
  'Try Draft quality or a smaller size. Close other GPU apps (e.g. Ollama) if they are running.'

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`
}
