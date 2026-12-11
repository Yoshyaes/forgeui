/**
 * Game Asset Studio UI — the bridge between what the user sees (PostControls) and what the
 * asset library runs (PostProcessRecipe). Pure functions, no DOM.
 *
 *   controlsFromRecipe(recipe, sheet?)        the control values a freshly built recipe implies
 *   recipeFromControls(base, controls)        the recipe to run for the current control values
 *   sheetFromControls(base, controls)         rows / cols / cell size for sprite sheets
 *   processAsset(raw, base, controls, ...)    run it and collect everything the UI shows
 *
 * The export scale is deliberately NOT part of the recipe that gets run: the processed image is
 * kept at its native pixel grid (so the preview scales with CSS and changing the scale is free)
 * and the nearest-neighbour upscale is applied at export time.
 */
import {
  applyRecipeDetailed,
  countColors,
  extractPalette,
  processSpriteSheet,
  seamError,
  type Atlas,
  type DitherMode,
  type PixelImage,
  type PostProcessRecipe,
  type RGB,
  type SheetLayout,
  type SpriteFrame,
} from '@/lib/gameassets'

export type PixelGridSetting = 'off' | 'auto' | number
export type OutlineSetting = 'none' | 'inner' | 'outer'

export interface PostControls {
  removeBackground: boolean
  /**
   * RGB distance 2-200 treated as background, or 0 = Auto: the library derives it from the noise
   * of each image's own backdrop (the tuned default; a fixed value is only a manual override).
   */
  tolerance: number
  /** Longest side of the asset in real pixels (cell size for sheets). */
  pixelGrid: PixelGridSetting
  /** 'adaptive' or a named palette id. */
  paletteId: string
  /** Colour cap; 0 = no limit. */
  maxColors: number
  dither: DitherMode
  outline: OutlineSetting
  outlineColor: string
  trim: boolean
  padPowerOfTwo: boolean
  /** Integer nearest-neighbour scale applied when exporting. */
  exportScale: number
  /** Sprite sheets only. */
  rows: number
  cols: number
  fps: number
}

export const PIXEL_GRID_SIZES = [16, 24, 32, 48, 64, 96, 128, 192, 256]
/** Offered scales. A style default outside this list (8-bit sprites default to 16x) is offered for that asset too. */
export const EXPORT_SCALES = [1, 2, 3, 4, 6, 8]
export const MAX_EXPORT_SCALE = 16
export const MAX_EXPORT_SIDE = 4096
/** 0 = Auto (let the library measure the backdrop). */
export const DEFAULT_TOLERANCE = 0

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function controlsFromRecipe(recipe: PostProcessRecipe, sheet?: SheetLayout, fps = 10): PostControls {
  let pixelGrid: PixelGridSetting = 'off'
  if (sheet) pixelGrid = sheet.cellSize ?? 'off'
  else if (recipe.pixelate) pixelGrid = recipe.pixelate.size
  return {
    removeBackground: !!recipe.background,
    tolerance: recipe.background?.tolerance ?? DEFAULT_TOLERANCE,
    pixelGrid,
    paletteId: recipe.palette?.id ?? 'adaptive',
    maxColors: recipe.palette?.maxColors ?? 0,
    dither: recipe.palette?.dither ?? 'none',
    outline: recipe.outline?.mode ?? 'none',
    outlineColor: recipe.outline?.color ?? '#000000',
    trim: !!recipe.trim,
    padPowerOfTwo: !!recipe.padPowerOfTwo,
    exportScale: clamp(Math.floor(recipe.upscale ?? 1), 1, MAX_EXPORT_SCALE),
    rows: sheet?.rows ?? 1,
    cols: sheet?.cols ?? 1,
    fps,
  }
}

/**
 * Rebuild the recipe from the style's base recipe and the current controls. Sections the controls
 * do not expose (seamless, background mode, sample mode, anchor) are carried over from `base`.
 * For sheets the pixel grid is the CELL size and travels in the sheet layout (sheetFromControls);
 * the library only reads the presence and sample mode of `pixelate` there, so it is carried over.
 */
export function recipeFromControls(base: PostProcessRecipe, c: PostControls, isSheet = false): PostProcessRecipe {
  const recipe: PostProcessRecipe = {}
  if (base.seamless) recipe.seamless = base.seamless

  const soft = base.background?.mode === 'black-to-alpha'
  if (c.removeBackground) {
    recipe.background = soft
      ? { ...base.background! }
      : base.background
        ? withTolerance(base.background, c.tolerance)
        : withTolerance({ mode: 'flood-holes', color: 'auto', removeShadows: true }, c.tolerance)
  }
  const removed = !!recipe.background

  const pixel = c.pixelGrid !== 'off'
  if (pixel) {
    const fit = base.pixelate?.fit ?? (removed ? 'content' : 'frame')
    recipe.pixelate = isSheet
      ? (base.pixelate ?? { size: c.pixelGrid === 'auto' ? 64 : (c.pixelGrid as number), fit: 'frame', sample: 'dominant' })
      : c.pixelGrid === 'auto'
        ? { size: 'auto', fallbackSize: typeof base.pixelate?.size === 'number' ? base.pixelate.size : 64, fit, sample: base.pixelate?.sample ?? 'dominant' }
        : { size: c.pixelGrid as number, fit: removed ? fit : 'frame', sample: base.pixelate?.sample ?? 'dominant' }
    if (removed && !soft) {
      recipe.alphaThreshold = base.alphaThreshold ?? 128
      recipe.peelFringe = base.peelFringe ?? 1
      recipe.despeckle = base.despeckle ?? 3
    }
    // A uniform square cell, unless the user asked for a tight trim or the size is not known up front.
    if (!isSheet && typeof c.pixelGrid === 'number' && removed && recipe.pixelate.fit === 'content' && !c.trim) {
      recipe.frame = { width: c.pixelGrid, height: c.pixelGrid, anchor: base.frame?.anchor ?? 'center' }
    }
  } else if (removed && !soft) {
    recipe.defringe = true
  }

  if (c.paletteId !== 'adaptive' || c.maxColors > 0) {
    recipe.palette = {
      id: c.paletteId,
      ...(base.palette?.colors?.length && c.paletteId === (base.palette.id ?? 'adaptive') ? { colors: base.palette.colors } : {}),
      ...(c.maxColors > 0 ? { maxColors: c.maxColors } : {}),
      dither: c.dither,
      ...(base.palette?.ditherStrength !== undefined ? { ditherStrength: base.palette.ditherStrength } : {}),
    }
  }

  if (c.trim) recipe.trim = { padding: base.trim?.padding ?? (pixel ? 0 : 8) }
  if (c.outline !== 'none') recipe.outline = { mode: c.outline, color: c.outlineColor }
  if (c.padPowerOfTwo) recipe.padPowerOfTwo = true
  return recipe
}

type BackgroundStep = NonNullable<PostProcessRecipe['background']>

/** Apply the tolerance control: 0 (Auto) leaves the library to measure it, so none is sent. */
function withTolerance(bg: BackgroundStep, tolerance: number): BackgroundStep {
  const { tolerance: _drop, ...rest } = bg
  void _drop
  return tolerance > 0 ? { ...rest, tolerance } : rest
}

export function sheetFromControls(base: SheetLayout, c: PostControls): SheetLayout & { fps: number } {
  const sheet: SheetLayout & { fps: number } = {
    rows: clamp(Math.floor(c.rows) || 1, 1, 12),
    cols: clamp(Math.floor(c.cols) || 1, 1, 12),
    anchor: base.anchor,
    fps: clamp(Math.floor(c.fps) || 10, 1, 60),
  }
  if (typeof c.pixelGrid === 'number') sheet.cellSize = c.pixelGrid
  else if (c.pixelGrid === 'auto' && base.cellSize) sheet.cellSize = base.cellSize
  return sheet
}

export interface ProcessedAsset {
  /** Result at its native pixel grid (no export upscale). */
  image: PixelImage
  width: number
  height: number
  colorCount: number
  /** Up to 32 swatches: the exact palette when small, otherwise the dominant colours. */
  palette: RGB[]
  warnings: string[]
  /** Sprite sheets: atlas matching `image`, cells, and whether the uniform grid fallback was used. */
  atlas?: Atlas
  frames?: SpriteFrame[]
  usedGrid?: boolean
  /** Tileable assets: seam score of the raw and the processed image (~1 seamless, >2 visible). */
  seam?: { before: number; after: number }
  /** Wall-clock time of the run. */
  ms: number
}

const MAX_SWATCHES = 32

export function processAsset(
  raw: PixelImage,
  base: PostProcessRecipe,
  controls: PostControls,
  options: { sheet?: SheetLayout; name?: string; tileable?: boolean } = {},
): ProcessedAsset {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const recipe = recipeFromControls(base, controls, !!options.sheet)
  let image: PixelImage
  let warnings: string[]
  let atlas: Atlas | undefined
  let frames: SpriteFrame[] | undefined
  let usedGrid: boolean | undefined
  let exact: RGB[] | undefined

  if (options.sheet) {
    const sheet = sheetFromControls(options.sheet, controls)
    const out = processSpriteSheet(raw, { ...sheet, name: options.name }, recipe)
    image = out.image
    atlas = out.atlas
    frames = out.frames
    usedGrid = out.usedGrid
    warnings = out.warnings
  } else {
    const out = applyRecipeDetailed(raw, recipe)
    image = out.image
    warnings = out.warnings
    exact = out.palette
  }

  const colorCount = exact ? exact.length : countColors(image)
  const palette = exact && exact.length <= MAX_SWATCHES ? exact : extractPalette(image, Math.min(MAX_SWATCHES, 16))
  const result: ProcessedAsset = {
    image,
    width: image.width,
    height: image.height,
    colorCount,
    palette,
    warnings,
    ms: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started,
  }
  if (atlas) result.atlas = atlas
  if (frames) result.frames = frames
  if (usedGrid !== undefined) result.usedGrid = usedGrid
  if (options.tileable) result.seam = { before: seamError(raw).score, after: seamError(image).score }
  return result
}

/** Largest allowed export scale for an image, so the exported PNG never exceeds MAX_EXPORT_SIDE. */
export function maxExportScale(width: number, height: number): number {
  return Math.max(1, Math.floor(MAX_EXPORT_SIDE / Math.max(1, width, height)))
}

export function effectiveExportScale(controls: PostControls, width: number, height: number): number {
  return clamp(Math.floor(controls.exportScale) || 1, 1, maxExportScale(width, height))
}

/** Human label for a seam score. */
export function seamLabel(score: number): { text: string; tone: 'good' | 'warn' | 'bad' } {
  if (!Number.isFinite(score)) return { text: 'not measurable', tone: 'warn' }
  if (score <= 1.5) return { text: 'tiles cleanly', tone: 'good' }
  if (score <= 2) return { text: 'faint seam', tone: 'warn' }
  return { text: 'visible seam', tone: 'bad' }
}
