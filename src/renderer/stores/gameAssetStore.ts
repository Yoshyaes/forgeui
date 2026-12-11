/**
 * Game Asset Studio — session store.
 *
 * Holds the setup form (persisted to localStorage), this session's assets (in memory only: each
 * keeps its RAW image so post-processing can be re-run without regenerating), and the state of
 * the current generation. Generation goes through window.forgeAPI.comfyui.generateStudio; all
 * pixel work is done by @/lib/gameassets.
 */
import { create } from 'zustand'
import {
  buildGameAssetRequest,
  getAnimationAction,
  getAssetType,
  getStyle,
  loadPixelImage,
  GAME_ART_STYLES,
  GAME_ASSET_TYPES,
  type AssetView,
  type GameArtStyle,
  type GameAssetBuildResult,
  type GameAssetInput,
  type GameAssetOverrides,
  type PixelImage,
  type PostProcessRecipe,
  type SheetLayout,
} from '@/lib/gameassets'
import type { StudioCapabilities, StudioModelFamily, StudioQuality } from '../../shared/studio'
import type { GenerationProgress } from '../types/global'
import { controlsFromRecipe, processAsset, type PostControls, type ProcessedAsset } from '../components/gameassets/studioRecipe'
import { kebab, type AtlasFormat } from '../components/gameassets/exportFiles'

export const STUDIO_FAMILIES: StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']
export const FAMILY_LABELS: Record<StudioModelFamily, string> = {
  flux: 'FLUX',
  sdxl: 'SDXL',
  illustrious: 'Illustrious',
  'sdxl-lightning': 'SDXL Lightning',
}

export type PreviewBackground = 'checker' | 'dark' | 'light' | 'color'

export interface StudioSettings {
  styleId: string
  assetTypeId: string
  prompt: string
  extra: string
  view: 'auto' | AssetView
  /** Animation action id for sprite sheets. */
  action: string
  /** Grid layout overrides; null = the asset type's (or the action's) default. */
  cols: number | null
  rows: number | null
  family: 'auto' | StudioModelFamily
  quality: StudioQuality
  count: number
  seed: number
  seedLocked: boolean
  /** File name of an installed LoRA to apply ('' = none). Cleared when the style changes. */
  lora: string
  atlasFormat: AtlasFormat
  includeRaw: boolean
  previewBackground: PreviewBackground
  previewColor: string
}

export const DEFAULT_SETTINGS: StudioSettings = {
  styleId: GAME_ART_STYLES[0].id,
  assetTypeId: GAME_ASSET_TYPES[0].id,
  prompt: '',
  extra: '',
  view: 'auto',
  action: 'walk',
  cols: null,
  rows: null,
  family: 'auto',
  quality: 'standard',
  count: 1,
  seed: 0,
  seedLocked: false,
  lora: '',
  atlasFormat: 'json-hash',
  includeRaw: false,
  previewBackground: 'checker',
  previewColor: '#3b82f6',
}

const STORAGE_KEY = 'forgeui-game-asset-studio'
export const MAX_HISTORY = 24
export const LORA_STRENGTH = 0.8
export const REPROCESS_DEBOUNCE_MS = 90

export function loadStoredSettings(): StudioSettings {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<StudioSettings>
    const merged: StudioSettings = { ...DEFAULT_SETTINGS }
    for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof StudioSettings>) {
      const value = parsed[key]
      const fallback = DEFAULT_SETTINGS[key]
      if (value === null && fallback === null) continue
      if (value !== undefined && (fallback === null ? typeof value === 'number' : typeof value === typeof fallback)) {
        ;(merged as unknown as Record<string, unknown>)[key] = value
      }
    }
    if (!getStyle(merged.styleId)) merged.styleId = DEFAULT_SETTINGS.styleId
    if (!getAssetType(merged.assetTypeId)) merged.assetTypeId = DEFAULT_SETTINGS.assetTypeId
    merged.count = Math.max(1, Math.min(4, Math.floor(merged.count) || 1))
    return merged
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

function storeSettings(settings: StudioSettings): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Storage unavailable or full: settings simply do not persist.
  }
}

/** Families the engine reports as installed. With no report yet, nothing is assumed missing. */
export function availableFamilies(capabilities: StudioCapabilities | null): StudioModelFamily[] {
  if (!capabilities) return STUDIO_FAMILIES.slice()
  return STUDIO_FAMILIES.filter(f => capabilities.families?.[f]?.available)
}

export interface ResolvedFamily {
  family: StudioModelFamily
  note?: string
}

/**
 * Auto = the style's preferred family (the library's choice). When that family is not installed
 * the prompt is compiled for the first installed one instead, and the user is told.
 */
export function resolveFamily(settings: Pick<StudioSettings, 'family' | 'styleId'>, capabilities: StudioCapabilities | null): ResolvedFamily {
  const available = availableFamilies(capabilities)
  const preferred = getStyle(settings.styleId)?.preferredFamily ?? 'flux'
  const wanted = settings.family === 'auto' ? preferred : settings.family
  if (available.includes(wanted) || available.length === 0) return { family: wanted }
  const family = available[0]
  return {
    family,
    note:
      settings.family === 'auto'
        ? `This style works best on ${FAMILY_LABELS[wanted]}, which is not installed; using ${FAMILY_LABELS[family]} instead.`
        : `${FAMILY_LABELS[wanted]} is not installed; using ${FAMILY_LABELS[family]} instead.`,
  }
}

/**
 * Installed LoRAs whose file name contains one of the style's recommended keywords
 * ("pixel art" matches "Pixel_Art-XL.safetensors"). A name match only: nothing checks which model it is for.
 */
export function matchingLoras(style: GameArtStyle | undefined, capabilities: StudioCapabilities | null): string[] {
  const keywords = (style?.recommendedLoras ?? []).map(k => k.toLowerCase().replace(/[^a-z0-9]+/g, '')).filter(Boolean)
  if (keywords.length === 0 || !capabilities?.loras?.length) return []
  return capabilities.loras.filter(name => {
    const flat = name.toLowerCase().replace(/[^a-z0-9]+/g, '')
    return keywords.some(k => flat.includes(k))
  })
}

/** Does this asset type's framing use the {view} placeholder (so a view choice has any effect)? */
export function assetUsesView(assetTypeId: string): boolean {
  const asset = getAssetType(assetTypeId)
  return !!asset && (asset.prompts.natural.framing.includes('{view}') || asset.prompts.tags.framing.includes('{view}'))
}

/** The library input for the current form. Pure: used for the live preview of notes and for generation. */
export function buildStudioInput(settings: StudioSettings, capabilities: StudioCapabilities | null): { input: GameAssetInput; familyNote?: string } {
  const asset = getAssetType(settings.assetTypeId)
  const style = getStyle(settings.styleId)
  const overrides: GameAssetOverrides = {}
  // UI rule: a style with its own camera (isometric, top-down) keeps it — the view picker is hidden for
  // those styles, so a stale stored choice must not leak through as an override.
  if (settings.view !== 'auto' && !style?.view && assetUsesView(settings.assetTypeId)) overrides.view = settings.view
  if (asset?.grid) {
    if (asset.id === 'sprite-sheet') overrides.action = settings.action
    if (settings.cols !== null) overrides.cols = settings.cols
    if (settings.rows !== null) overrides.rows = settings.rows
  }
  if (settings.extra.trim()) overrides.extraPositive = settings.extra.trim()
  const resolved = resolveFamily(settings, capabilities)
  const input: GameAssetInput = {
    prompt: settings.prompt,
    styleId: settings.styleId,
    assetTypeId: settings.assetTypeId,
    family: resolved.family,
    quality: settings.quality,
    batchSize: settings.count,
    overrides,
  }
  if (settings.seedLocked) input.seed = settings.seed
  return { input, familyNote: resolved.note }
}

export interface StudioAsset {
  id: string
  createdAt: number
  source: 'generated' | 'imported'
  subject: string
  styleId: string
  assetTypeId: string
  seed?: number
  model?: StudioModelFamily
  /** The untouched image; every re-run of the clean-up starts from this. */
  raw: PixelImage
  rawDataUrl: string
  baseRecipe: PostProcessRecipe
  baseControls: PostControls
  controls: PostControls
  sheet?: SheetLayout
  tileable: boolean
  processed: ProcessedAsset
  /** Bumped on every completed re-run. */
  revision: number
  pending: boolean
  processError?: string
}

export interface StudioRunInfo {
  notes: string[]
  warnings: string[]
  positive?: string
  negative?: string
  model?: StudioModelFamily
  checkpoint?: string
}

interface GameAssetState {
  settings: StudioSettings
  assets: StudioAsset[]
  selectedId: string | null
  capabilities: StudioCapabilities | null
  capabilitiesLoading: boolean
  isGenerating: boolean
  progress: GenerationProgress | null
  error: string | null
  lastRun: StudioRunInfo | null

  updateSettings: (patch: Partial<StudioSettings>) => void
  loadCapabilities: () => Promise<void>
  generate: () => Promise<void>
  importImage: (dataUrl: string, name?: string) => Promise<StudioAsset | null>
  selectAsset: (id: string | null) => void
  removeAsset: (id: string) => void
  updateControls: (id: string, patch: Partial<PostControls>) => void
  resetControls: (id: string) => void
  /** Run a pending re-process immediately (also used by the debounce timer). */
  reprocessNow: (id: string) => void
  clearError: () => void
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
let idCounter = 0
const newId = () => {
  try {
    return crypto.randomUUID()
  } catch {
    return `asset-${Date.now()}-${++idCounter}`
  }
}

const OOM = /out of memory|outofmemory|\boom\b|allocation on device|not enough memory/i

function describeError(message: string): string {
  if (/ComfyUI restarted during this job/i.test(message)) {
    return 'ComfyUI restarted during this job. Generate again once the ComfyUI light in the status bar is green.'
  }
  if (OOM.test(message)) {
    if (/try draft quality/i.test(message)) return `Generation ran out of GPU memory (VRAM):\n${message}`
    return `Generation ran out of GPU memory (VRAM):\n${message}\n\nTry Draft quality or a smaller size. Close other GPU apps (e.g. Ollama) if they are running.`
  }
  return message
}

function runProcess(asset: Pick<StudioAsset, 'raw' | 'baseRecipe' | 'sheet' | 'tileable' | 'subject'>, controls: PostControls): ProcessedAsset {
  return processAsset(asset.raw, asset.baseRecipe, controls, {
    sheet: asset.sheet,
    tileable: asset.tileable,
    name: kebab(asset.subject, 24) || 'frame',
  })
}

function makeAsset(args: {
  raw: PixelImage
  rawDataUrl: string
  build: GameAssetBuildResult
  settings: StudioSettings
  source: StudioAsset['source']
  subject: string
  seed?: number
  model?: StudioModelFamily
}): StudioAsset {
  const { build, settings } = args
  const assetType = getAssetType(settings.assetTypeId)
  const fps = (settings.assetTypeId === 'sprite-sheet' ? getAnimationAction(settings.action)?.fps : undefined) ?? 10
  const controls = controlsFromRecipe(build.postProcess, build.sheet, fps)
  const partial = {
    raw: args.raw,
    baseRecipe: build.postProcess,
    sheet: build.sheet,
    tileable: !!assetType?.tileable,
    subject: args.subject,
  }
  return {
    ...partial,
    id: newId(),
    createdAt: Date.now(),
    source: args.source,
    styleId: settings.styleId,
    assetTypeId: settings.assetTypeId,
    seed: args.seed,
    model: args.model,
    rawDataUrl: args.rawDataUrl,
    baseControls: controls,
    controls,
    processed: runProcess(partial, controls),
    revision: 0,
    pending: false,
  }
}

export const useGameAssetStore = create<GameAssetState>((set, get) => ({
  settings: loadStoredSettings(),
  assets: [],
  selectedId: null,
  capabilities: null,
  capabilitiesLoading: false,
  isGenerating: false,
  progress: null,
  error: null,
  lastRun: null,

  updateSettings: patch => {
    const prev = get().settings
    const next = { ...prev, ...patch }
    // A different asset type (or animation) has a different default layout.
    if (patch.assetTypeId !== undefined && patch.assetTypeId !== prev.assetTypeId) {
      if (patch.cols === undefined) next.cols = null
      if (patch.rows === undefined) next.rows = null
    }
    if (patch.styleId !== undefined && patch.styleId !== prev.styleId && patch.lora === undefined) next.lora = ''
    if (patch.action !== undefined && patch.action !== prev.action && patch.cols === undefined) next.cols = null
    if (patch.count !== undefined) next.count = Math.max(1, Math.min(4, Math.floor(patch.count) || 1))
    set({ settings: next })
    storeSettings(next)
  },

  loadCapabilities: async () => {
    const api = window.forgeAPI?.comfyui
    if (!api?.getStudioCapabilities) {
      set({ capabilities: null })
      return
    }
    set({ capabilitiesLoading: true })
    try {
      const capabilities = await api.getStudioCapabilities()
      set({ capabilities: capabilities ?? null, capabilitiesLoading: false })
    } catch {
      set({ capabilities: null, capabilitiesLoading: false })
    }
  },

  generate: async () => {
    const state = get()
    if (state.isGenerating) return
    const settings = state.settings
    const subject = settings.prompt.trim()
    if (!subject) {
      set({ error: 'Describe the subject first, e.g. "a knight with a blue cape".' })
      return
    }
    const api = window.forgeAPI?.comfyui
    if (!api?.generateStudio) {
      set({ error: 'Generation is unavailable: the ComfyUI bridge is not loaded.' })
      return
    }

    let build: GameAssetBuildResult
    let familyNote: string | undefined
    try {
      const built = buildStudioInput(settings, state.capabilities)
      familyNote = built.familyNote
      build = buildGameAssetRequest(built.input)
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Could not build the request.' })
      return
    }
    const notes = familyNote ? [familyNote, ...build.notes] : build.notes
    if (settings.lora && matchingLoras(getStyle(settings.styleId), state.capabilities).includes(settings.lora)) {
      build.request.loras = [{ name: settings.lora, strength: LORA_STRENGTH }]
    }

    set({ isGenerating: true, error: null, progress: null, lastRun: { notes, warnings: [] } })
    const unsubscribe = api.onProgress?.((progress: GenerationProgress) => set({ progress }))
    try {
      const result = await api.generateStudio(build.request)
      const run: StudioRunInfo = {
        notes,
        warnings: result?.warnings ?? [],
        positive: result?.positive ?? build.request.prompt,
        negative: result?.negative ?? build.request.negativePrompt,
        model: result?.model,
        checkpoint: result?.checkpoint,
      }
      if (!result?.success || !result.images?.length) {
        set({ lastRun: run, error: describeError(result?.error || 'Generation failed: ComfyUI returned no image. Check the ComfyUI console for details.') })
        return
      }

      const created: StudioAsset[] = []
      const failures: string[] = []
      for (const image of result.images) {
        try {
          let dataUrl: string | null = null
          try {
            dataUrl = (await api.fetchImageAsDataUrl?.(image.url)) ?? null
          } catch {
            dataUrl = null
          }
          const src = dataUrl ?? image.url
          const raw = await loadPixelImage(src)
          created.push(makeAsset({ raw, rawDataUrl: src, build, settings, source: 'generated', subject, seed: image.seed, model: result.model ?? build.family }))
        } catch (err) {
          failures.push(err instanceof Error ? err.message : 'Could not read the generated image.')
        }
      }
      if (failures.length) run.warnings = [...run.warnings, `${failures.length} of ${result.images.length} image(s) could not be loaded: ${failures[0]}`]
      if (created.length === 0) {
        set({ lastRun: run, error: `The image was generated but could not be loaded for clean-up: ${failures[0] ?? 'unknown error'}` })
        return
      }

      const assets = [...created, ...get().assets].slice(0, MAX_HISTORY)
      const patch: Partial<GameAssetState> = { assets, selectedId: created[0].id, lastRun: run }
      const usedSeed = result.images[0]?.seed
      if (!settings.seedLocked && typeof usedSeed === 'number') {
        const nextSettings = { ...get().settings, seed: usedSeed }
        patch.settings = nextSettings
        storeSettings(nextSettings)
      }
      set(patch)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      set({ error: describeError(/fetch|network|ECONNREFUSED/i.test(message) ? `Could not reach ComfyUI. Is it running?\n${message}` : `Generation failed: ${message}`) })
    } finally {
      unsubscribe?.()
      set({ isGenerating: false, progress: null })
    }
  },

  importImage: async (dataUrl, name) => {
    const settings = get().settings
    try {
      const raw = await loadPixelImage(dataUrl)
      const build = buildGameAssetRequest(buildStudioInput(settings, get().capabilities).input)
      const subject = settings.prompt.trim() || (name ? name.replace(/\.[a-z0-9]+$/i, '') : 'imported image')
      const asset = makeAsset({ raw, rawDataUrl: dataUrl, build, settings, source: 'imported', subject })
      set({ assets: [asset, ...get().assets].slice(0, MAX_HISTORY), selectedId: asset.id, error: null })
      return asset
    } catch (err) {
      set({ error: `Could not import the image: ${err instanceof Error ? err.message : 'unknown error'}` })
      return null
    }
  },

  selectAsset: id => set({ selectedId: id }),

  removeAsset: id => {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    const assets = get().assets.filter(a => a.id !== id)
    const selectedId = get().selectedId === id ? (assets[0]?.id ?? null) : get().selectedId
    set({ assets, selectedId })
  },

  updateControls: (id, patch) => {
    const asset = get().assets.find(a => a.id === id)
    if (!asset) return
    const controls = { ...asset.controls, ...patch }
    // The export scale is applied at export time, so it never needs a re-run.
    const needsRun = (Object.keys(patch) as Array<keyof PostControls>).some(k => k !== 'exportScale' && patch[k] !== asset.controls[k])
    set({ assets: get().assets.map(a => (a.id === id ? { ...a, controls, pending: a.pending || needsRun } : a)) })
    if (!needsRun) return
    const existing = timers.get(id)
    if (existing) clearTimeout(existing)
    timers.set(
      id,
      setTimeout(() => get().reprocessNow(id), REPROCESS_DEBOUNCE_MS),
    )
  },

  resetControls: id => {
    const asset = get().assets.find(a => a.id === id)
    if (!asset) return
    set({ assets: get().assets.map(a => (a.id === id ? { ...a, controls: { ...a.baseControls }, pending: true } : a)) })
    get().reprocessNow(id)
  },

  reprocessNow: id => {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    const asset = get().assets.find(a => a.id === id)
    if (!asset || !asset.pending) return
    let next: StudioAsset
    try {
      next = { ...asset, processed: runProcess(asset, asset.controls), revision: asset.revision + 1, pending: false, processError: undefined }
    } catch (err) {
      next = { ...asset, pending: false, processError: err instanceof Error ? err.message : 'Clean-up failed.' }
    }
    set({ assets: get().assets.map(a => (a.id === id ? next : a)) })
  },

  clearError: () => set({ error: null }),
}))
