/**
 * Game Asset Studio — request builder.
 *
 * buildGameAssetRequest({ prompt, styleId, assetTypeId, family?, quality?, seed?, batchSize?, overrides? })
 *   -> { request, postProcess, notes, family, backgroundKey?, sheet?, nativeSize? }
 *
 *   request      a StudioGenerateRequest with promptMode 'literal' and a fully compiled prompt —
 *                pass it straight to window.forgeAPI.comfyui.generateStudio(request).
 *   postProcess  the PostProcessRecipe for applyRecipe(image, postProcess) (whole image), or for
 *                processSpriteSheet(image, sheet, postProcess) when `sheet` is present.
 *   notes        things the user should know (experimental type, model caveats, contradictions).
 *   sheet        rows/cols/cell size for grid assets (sprite sheets, icon sets, tilesets, VFX strips).
 *   nativeSize   expected longest side of the processed result in real pixels (pixel styles only).
 *
 * compileGameAssetPrompt(...)  the prompt-only part, exported for previews.
 * pickBackgroundKey(subject)   key-colour heuristic (light grey unless the subject is grey/white, etc.).
 * FAMILY_PROFILES              per-family quality affixes and baseline negatives (data, tune here).
 * ASPECT_SIZES                 generation size per aspect at a 1024 base.
 *
 * Throws only for an unknown styleId / assetTypeId.
 */
import type { StudioGenerateRequest, StudioModelFamily, StudioQuality } from '../../../shared/studio'
import { ANIMATION_ACTIONS, BACKGROUND_KEYS, VIEW_PHRASES, getAnimationAction, getAssetType } from './assetTypes'
import { getStyle, getStylePrompt } from './styles'
import type {
  AssetAspect,
  AssetView,
  BackgroundKey,
  DitherMode,
  GameArtStyle,
  GameAssetType,
  PostProcessRecipe,
} from './types'

export interface FamilyProfile {
  /** true = natural-language sentences (FLUX); false = comma-separated tags. */
  natural: boolean
  /** Whether the model uses a negative prompt at all. */
  usesNegative: boolean
  qualityPrefix: string
  negative: string
}

export const FAMILY_PROFILES: Record<StudioModelFamily, FamilyProfile> = {
  flux: { natural: true, usesNegative: false, qualityPrefix: '', negative: '' },
  sdxl: {
    natural: false,
    usesNegative: true,
    qualityPrefix: '',
    negative: 'low quality, worst quality, jpeg artifacts, watermark, signature, text',
  },
  'sdxl-lightning': {
    natural: false,
    usesNegative: true,
    qualityPrefix: '',
    negative: 'low quality, worst quality, jpeg artifacts, watermark, signature, text',
  },
  illustrious: {
    natural: false,
    usesNegative: true,
    qualityPrefix: 'masterpiece, best quality, absurdres',
    negative: 'worst quality, low quality, bad anatomy, bad hands, jpeg artifacts, signature, watermark, text, username',
  },
}

/** [width, height] at baseSize 1024. All multiples of 64 and within SDXL/FLUX trained buckets. */
export const ASPECT_SIZES: Record<AssetAspect, [number, number]> = {
  square: [1024, 1024],
  portrait: [832, 1216],
  landscape: [1216, 832],
  wide: [1344, 768],
  ultrawide: [1536, 640],
}

export interface GameAssetOverrides {
  /** Generation size; rounded to a multiple of 8 and clamped to 256-2048. */
  width?: number
  height?: number
  view?: AssetView
  backgroundKey?: BackgroundKey
  /** Force background removal on/off for isolated assets. */
  removeBackground?: boolean
  /** Real pixels per sprite unit (pixel styles), replacing the style's grid. 0 disables pixelation. */
  pixelGrid?: number
  paletteId?: string
  paletteColors?: string[]
  maxColors?: number
  dither?: DitherMode
  /** null removes the style's outline. */
  outline?: { mode: 'outer' | 'inner'; color: string } | null
  /** Final integer display upscale. */
  upscale?: number
  padPowerOfTwo?: boolean
  /** Grid layout for sheets / sets. `frames` is shorthand for cols on single-row sheets. */
  rows?: number
  cols?: number
  frames?: number
  /** Animation action id for sprite sheets (see ANIMATION_ACTIONS). */
  action?: string
  /** Appended verbatim to the positive / negative prompt. */
  extraPositive?: string
  extraNegative?: string
}

export interface GameAssetInput {
  /** The subject, e.g. "a knight with a blue cape". Style and framing are added for you. */
  prompt: string
  styleId: string
  assetTypeId: string
  /** Defaults to the style's preferred family. */
  family?: StudioModelFamily
  quality?: StudioQuality
  seed?: number
  batchSize?: number
  overrides?: GameAssetOverrides
}

export interface SheetLayout {
  rows: number
  cols: number
  /** Target size of one cell in real pixels (pixel styles only). */
  cellSize?: number
  anchor: 'center' | 'bottom'
}

export interface GameAssetBuildResult {
  request: StudioGenerateRequest
  postProcess: PostProcessRecipe
  notes: string[]
  /** Family the prompt was compiled for. */
  family: StudioModelFamily
  /** Key colour requested behind an isolated asset. */
  backgroundKey?: BackgroundKey
  sheet?: SheetLayout
  /** Expected longest side of the processed asset in real pixels (before display upscale). */
  nativeSize?: number
}

const PINKISH = /\b(pink|magenta|purple|violet|fuchsia|lilac|lavender|rose|amethyst)\b/i
const GREENISH = /\b(green|grass|leaf|leaves|plant|tree|forest|slime|emerald|goblin|orc|moss|lime|cactus|frog)\b/i
const BLUISH = /\b(blue|water|ice|ocean|sapphire|sky|cyan|azure)\b/i
const NEUTRALISH = /\b(gr[ae]y|silver|white|snow|ghost|smoke|cloud|ash|steel|chrome|marble|pearl|bone|skeleton)\b/i

/**
 * Key colour for an isolated asset. Light grey by default: in live tests (FLUX, 2026-11-21) every
 * saturated key bled into the subject (magenta tinted robots and wooden chests pink, green tinted
 * glass), while light grey left colours untouched and cut out cleanly. Subjects that are themselves
 * grey/white get a saturated key instead, picked to avoid the subject's own hue.
 */
export function pickBackgroundKey(subject: string): BackgroundKey {
  if (!NEUTRALISH.test(subject)) return 'light-gray'
  if (!GREENISH.test(subject)) return 'green'
  if (!PINKISH.test(subject)) return 'magenta'
  if (!BLUISH.test(subject)) return 'blue'
  return 'white'
}

const round = (v: number, m: number) => Math.max(m, Math.round(v / m) * m)

function cleanSubject(prompt: string): string {
  return prompt
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,;:\s]+$/, '')
}

function dedupeTags(text: string): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(',')) {
    const t = raw.trim()
    if (!t) continue
    const k = t.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t)
  }
  return out.join(', ')
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
}

interface Layout {
  rows: number
  cols: number
  frames: number
  action: string
}

function resolveLayout(asset: GameAssetType, o: GameAssetOverrides): Layout {
  const action = getAnimationAction(o.action) ?? (asset.id === 'sprite-sheet' ? ANIMATION_ACTIONS[1] : undefined)
  const clampN = (v: number | undefined, d: number) => Math.max(1, Math.min(12, Math.floor(v ?? d)))
  let rows = clampN(o.rows, asset.grid?.rows ?? 1)
  let cols = clampN(o.cols ?? (rows === 1 || !o.rows ? o.frames : undefined), asset.grid?.cols ?? 1)
  if (asset.id === 'sprite-sheet' && o.cols === undefined && o.frames === undefined && action) cols = action.frames
  if (!asset.grid) {
    rows = 1
    cols = 1
  }
  return { rows, cols, frames: rows * cols, action: action?.phrase ?? 'animation' }
}

export interface CompiledPrompt {
  positive: string
  negative: string
  view: AssetView
  backgroundKey?: BackgroundKey
}

/** Compile subject + style + asset type into the exact prompt strings for one model family. */
export function compileGameAssetPrompt(
  subjectRaw: string,
  style: GameArtStyle,
  asset: GameAssetType,
  family: StudioModelFamily,
  overrides: GameAssetOverrides = {},
): CompiledPrompt {
  const profile = FAMILY_PROFILES[family]
  const tpl = getStylePrompt(style, family)
  const framingTpl = profile.natural ? asset.prompts.natural : asset.prompts.tags
  const subject = cleanSubject(subjectRaw)
  const view: AssetView = overrides.view ?? style.view ?? asset.defaultView ?? 'front'
  const layout = resolveLayout(asset, overrides)
  const vars = {
    view: profile.natural ? VIEW_PHRASES[view].natural : VIEW_PHRASES[view].tags,
    rows: String(layout.rows),
    cols: String(layout.cols),
    frames: String(layout.frames),
    action: layout.action,
  }
  const framing = fill(framingTpl.framing, vars)
  const backgroundKey =
    asset.background === 'isolated'
      ? (overrides.backgroundKey ?? asset.backgroundKey ?? style.post.backgroundKey ?? pickBackgroundKey(subject))
      : undefined
  const key = backgroundKey ? BACKGROUND_KEYS[backgroundKey] : undefined
  const extra = overrides.extraPositive?.trim()

  let positive: string
  if (profile.natural) {
    const head = subject ? `${tpl.medium} ${framingTpl.noun} of ${subject}.` : `${tpl.medium} ${framingTpl.noun}.`
    const parts = [head, framing, tpl.details]
    if (key) {
      parts.push(
        `Isolated on a plain flat solid ${key.natural} background, a completely uniform empty backdrop, no ground, no floor, no cast shadow, no text.`,
      )
    }
    if (extra) parts.push(extra.replace(/[.\s]+$/, '') + '.')
    positive = parts.join(' ')
  } else {
    const parts = [profile.qualityPrefix, tpl.medium, framingTpl.noun, subject, framing, tpl.details]
    if (key) parts.push(`simple background, ${key.tags}, flat background`)
    if (extra) parts.push(extra)
    positive = dedupeTags(parts.filter(Boolean).join(', '))
  }

  let negative = ''
  if (profile.usesNegative) {
    const parts = [tpl.negative, framingTpl.negative ?? '', profile.negative]
    if (key) parts.push('detailed background, scenery, gradient background, drop shadow, floor')
    if (overrides.extraNegative) parts.push(overrides.extraNegative)
    // A term cannot be both wanted and unwanted: drop negatives that appear verbatim as positive tags.
    const wanted = new Set(positive.toLowerCase().split(',').map(t => t.trim()))
    negative = dedupeTags(parts.filter(Boolean).join(', '))
      .split(', ')
      .filter(t => !wanted.has(t.toLowerCase()))
      .join(', ')
  }
  return { positive, negative, view, backgroundKey }
}

export function buildGameAssetRequest(input: GameAssetInput): GameAssetBuildResult {
  const style = getStyle(input.styleId)
  if (!style) throw new Error(`Unknown game art style: ${input.styleId}`)
  const asset = getAssetType(input.assetTypeId)
  if (!asset) throw new Error(`Unknown game asset type: ${input.assetTypeId}`)
  const o = input.overrides ?? {}
  const family = input.family ?? style.preferredFamily
  const notes: string[] = []
  const compiled = compileGameAssetPrompt(input.prompt, style, asset, family, o)
  const layout = resolveLayout(asset, o)

  // ---- size
  const [aw, ah] = ASPECT_SIZES[asset.aspect]
  const scale = style.baseSize / 1024
  let width = round(aw * scale, 64)
  let height = round(ah * scale, 64)
  if (o.width) width = Math.min(2048, Math.max(256, round(o.width, 8)))
  if (o.height) height = Math.min(2048, Math.max(256, round(o.height, 8)))

  // ---- recipe
  const isolated = asset.background === 'isolated'
  const removeBg = isolated && (o.removeBackground ?? style.post.removeBackground)
  const grid = o.pixelGrid ?? style.post.pixelGrid
  const pixel = grid !== undefined && grid > 0
  const isSheet = !!asset.grid
  const cellUnits = asset.grid ? asset.gridUnits / asset.grid.cols : asset.gridUnits
  const recipe: PostProcessRecipe = {}
  let nativeSize: number | undefined
  let cellSize: number | undefined

  if (asset.tileable) recipe.seamless = { blend: 0.35 }

  if (removeBg) {
    const key = compiled.backgroundKey ?? 'white'
    if (key === 'black' && asset.category === 'vfx') recipe.background = { mode: 'black-to-alpha' }
    // No tolerance: the cut-out derives it from the backdrop's own noise. Enclosed gaps (between
    // legs, inside a handle) are cleared too; that pass uses a tighter colour match and a minimum
    // area, and in live tests it never ate into a subject.
    else recipe.background = { mode: 'flood-holes', color: 'auto', removeShadows: true }
  }

  if (pixel) {
    const longest = Math.max(width, height)
    if (isSheet) {
      cellSize = Math.max(4, Math.round(grid * cellUnits))
      const perCell = Math.max(layout.cols, layout.rows * (width / height))
      nativeSize = Math.min(Math.floor(longest / 2), Math.round(cellSize * perCell))
    } else {
      nativeSize = Math.min(Math.floor(longest / 2), Math.max(4, Math.round(grid * asset.gridUnits)))
    }
    const contentFit = isolated && removeBg && asset.fit === 'content'
    recipe.pixelate = { size: nativeSize, fit: contentFit ? 'content' : 'frame', sample: 'dominant' }
    if (removeBg && recipe.background?.mode !== 'black-to-alpha') {
      recipe.alphaThreshold = 128
      recipe.peelFringe = 1
      recipe.despeckle = 3
    }
    const scene = !isolated || isSheet
    const maxColors = o.maxColors ?? (scene ? (style.post.sceneMaxColors ?? (style.post.maxColors ? style.post.maxColors * 2 : undefined)) : style.post.maxColors)
    recipe.palette = {
      id: o.paletteId ?? style.post.paletteId ?? 'adaptive',
      ...(o.paletteColors?.length ? { colors: o.paletteColors } : {}),
      ...(maxColors ? { maxColors } : {}),
      dither: o.dither ?? style.post.dither ?? 'none',
    }
    if (contentFit) recipe.frame = { width: nativeSize, height: nativeSize, anchor: asset.anchor }
    const up = o.upscale ?? style.post.upscale ?? Math.max(1, Math.floor(512 / nativeSize))
    // Keep the exported image a sensible size whatever the grid is.
    recipe.upscale = Math.max(1, Math.min(up, Math.floor(2048 / nativeSize)))
  } else {
    if (removeBg && recipe.background?.mode !== 'black-to-alpha') {
      recipe.defringe = true
      if (!isSheet) recipe.trim = { padding: 8 }
    }
    if (o.paletteId || o.paletteColors?.length || o.maxColors) {
      recipe.palette = {
        id: o.paletteId ?? 'adaptive',
        ...(o.paletteColors?.length ? { colors: o.paletteColors } : {}),
        ...(o.maxColors ? { maxColors: o.maxColors } : {}),
        dither: o.dither ?? 'none',
      }
    }
    if (o.upscale && o.upscale > 1) recipe.upscale = Math.floor(o.upscale)
  }

  const outline = o.outline === null ? undefined : (o.outline ?? style.post.outline)
  if (outline && removeBg && !isSheet) recipe.outline = outline
  if (o.padPowerOfTwo) recipe.padPowerOfTwo = true

  // ---- notes
  if (asset.experimental) notes.push(`Experimental: ${asset.caveat ?? 'results are unreliable for this asset type.'}`)
  else if (asset.caveat) notes.push(asset.caveat)
  if (family === 'flux') {
    if (o.extraNegative) notes.push('FLUX ignores negative prompts; the extra negative text was not sent.')
  } else if (pixel && style.category !== 'retro-3d') {
    notes.push(
      'Without a pixel-art LoRA, SDXL-family models draw soft, over-detailed "pixel art". FLUX gives cleaner shapes for this style; the pixel grid, palette and transparency come from post-processing either way.',
    )
  }
  if (family === 'sdxl-lightning') notes.push('Lightning is a fast draft model: expect weaker prompt adherence and layout than the style\'s preferred model.')
  if (family === 'illustrious' && style.category !== 'anime' && !style.prompts.illustrious) {
    notes.push('Illustrious is an anime model; this style has no Illustrious-specific template and will lean towards anime.')
  }
  if (asset.id === 'iso-building' && style.view && style.view !== 'isometric') {
    notes.push(`"${asset.name}" is always drawn isometric, which conflicts with the ${style.view} view of "${style.name}".`)
  }
  if (isolated && !removeBg) notes.push('Background removal is off: the asset keeps its flat background.')
  if (removeBg && compiled.backgroundKey === 'white') {
    notes.push('White key background: white or very light parts of the subject that touch the background can be removed with it, and cast shadows are kept.')
  }
  if (asset.tileable) notes.push('The image is checked for seams after generation and cross-faded at the edges only if a seam is found.')
  if (pixel && nativeSize) {
    notes.push(
      isSheet
        ? `Pixel grid: ${cellSize}px per cell, about ${nativeSize}px across the sheet.`
        : `Pixel grid: ${nativeSize}px on the longest side, exported at ${recipe.upscale ?? 1}x.`,
    )
  }

  // ---- request
  const request: StudioGenerateRequest = {
    prompt: compiled.positive,
    negativePrompt: compiled.negative,
    promptMode: 'literal',
    model: family,
    quality: input.quality ?? 'standard',
    width,
    height,
  }
  if (input.seed !== undefined) request.seed = input.seed
  if (input.batchSize !== undefined) request.batchSize = Math.max(1, Math.min(4, Math.floor(input.batchSize)))
  if (asset.tileable) request.tileable = true
  if (pixel) {
    // The image is downsampled to a pixel grid, so extra model resolution is wasted time.
    request.hiresFix = false
    request.upscale = 'none'
  }

  const result: GameAssetBuildResult = { request, postProcess: recipe, notes, family }
  if (compiled.backgroundKey) result.backgroundKey = compiled.backgroundKey
  if (isSheet) result.sheet = { rows: layout.rows, cols: layout.cols, anchor: asset.anchor, ...(cellSize ? { cellSize } : {}) }
  if (nativeSize) result.nativeSize = nativeSize
  return result
}

/**
 * The era-authentic version of a pixel style's grid and colour cap, scaled from the current values
 * so it works for any asset type (an icon is half a sprite unit, a sheet cell is one) and for sheets.
 * Returns undefined when the style has no separate authentic size or the grid is off/auto.
 */
export function getAuthenticPixelSize(
  styleId: string,
  current: { pixelGrid: number | 'off' | 'auto'; maxColors: number },
): { pixelGrid: number; maxColors: number } | undefined {
  const post = getStyle(styleId)?.post
  if (!post?.retroGrid || !post.pixelGrid || typeof current.pixelGrid !== 'number') return undefined
  const pixelGrid = Math.max(4, Math.round((current.pixelGrid * post.retroGrid) / post.pixelGrid))
  let maxColors = current.maxColors
  if (post.retroMaxColors && post.maxColors && current.maxColors > 0) {
    maxColors = Math.max(2, Math.round((current.maxColors * post.retroMaxColors) / post.maxColors))
  }
  return { pixelGrid, maxColors }
}
