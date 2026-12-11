/**
 * Game Asset Studio — sprite sheets: slicing, frame normalisation, packing, atlas exporters.
 *
 * Slice      sliceGrid(image, { rows, cols, margin?, spacing? })     uniform grid -> SpriteFrame[]
 *            detectSprites(image, { minGap?, minSize? })             sprites by connected components (handles overlap)
 *            detectCells(image, opts?)                               their bounding rects
 *            sliceAuto(image, expected?)                             detected sprites (also when N differs), else the grid
 * Normalise  normalizeFrames(frames, { cellWidth?, cellHeight?, anchor?, padding? })
 *              trims every frame and re-centres it on uniform cells with a shared baseline
 * Pack       packFrames(frames, { columns?, padding?, powerOfTwo?, names? }) -> { image, atlas }
 * Pipeline   processSpriteSheet(image, sheet, recipe) -> { image, atlas, frames }
 *              the full path for a generated sheet: background removal on the whole image, slice,
 *              one shared scale for every frame, pixelate, re-centre, pack, shared palette, upscale
 * Export     toJsonHash(atlas)        TexturePacker "JSON (Hash)" — Phaser / PixiJS load it directly
 *            toAsepriteJson(atlas)    Aseprite-style JSON (frames + meta.frameTags, durations in ms)
 *            toGodotSpriteFrames(atlas) Godot 4 SpriteFrames .tres text (AtlasTexture sub-resources)
 *            toUnityJson(atlas)       documented JSON for a Unity importer script: rects with
 *                                     BOTTOM-LEFT origin, pixelsPerUnit, normalised pivots
 *            toCssSprites(atlas)      CSS classes + a steps() keyframe animation
 * Preview    frameIndexAt(timeMs, fps, frameCount, { loop?, pingPong? })
 *
 * Atlas rects are always top-left origin in sheet pixels; only toUnityJson flips Y.
 */
import { parseHex } from './palettes'
import {
  alphaThreshold,
  applyRecipe,
  blit,
  createImage,
  crop,
  cutOutBackground,
  despeckle,
  estimateBackground,
  getContentBounds,
  nextPowerOfTwo,
  outline as outlineOp,
  padToSize,
  pixelate,
  upscaleNearest,
} from './pixelOps'
import type { PixelImage, PostProcessRecipe, Rect } from './types'

export interface SpriteFrame {
  image: PixelImage
  index: number
  /** Where the frame came from in its source sheet. */
  source: Rect
}

export interface AtlasFrame extends Rect {
  name: string
  /** Frame duration in milliseconds. */
  duration: number
}

export interface AtlasAnimation {
  name: string
  /** First and last frame index, inclusive. */
  from: number
  to: number
  loop: boolean
}

export interface Atlas {
  /** Image file name written into the exports. */
  image: string
  width: number
  height: number
  frames: AtlasFrame[]
  animations: AtlasAnimation[]
}

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------

export interface GridOptions {
  rows: number
  cols: number
  /** Outer border of the sheet to skip, in pixels. */
  margin?: number
  /** Gap between cells, in pixels. */
  spacing?: number
}

/** Cell rectangles of a uniform grid, row-major. Cell sizes are floored; leftover pixels at the right/bottom are ignored. */
export function gridRects(width: number, height: number, options: GridOptions): Rect[] {
  const rows = Math.max(1, Math.floor(options.rows))
  const cols = Math.max(1, Math.floor(options.cols))
  const margin = options.margin ?? 0
  const spacing = options.spacing ?? 0
  const cw = Math.max(1, Math.floor((width - margin * 2 - spacing * (cols - 1)) / cols))
  const ch = Math.max(1, Math.floor((height - margin * 2 - spacing * (rows - 1)) / rows))
  const rects: Rect[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rects.push({ x: margin + c * (cw + spacing), y: margin + r * (ch + spacing), width: cw, height: ch })
    }
  }
  return rects
}

/** Cut a sheet into frames on a uniform grid, row-major. */
export function sliceGrid(image: PixelImage, options: GridOptions): SpriteFrame[] {
  return gridRects(image.width, image.height, options).map((source, index) => ({ image: crop(image, source), index, source }))
}

export interface DetectOptions {
  /**
   * Pixels closer than this (Chebyshev distance) belong to the same sprite. 1 = plain 8-connectivity.
   * Default: about 1/128 of the smaller side, so anti-aliasing gaps do not split a sprite.
   */
  minGap?: number
  /** Sprites narrower or shorter than this are dropped. Default: about 1/64 of the smaller side. */
  minSize?: number
  alphaThreshold?: number
}

export interface DetectedSprite {
  /** Tight bounds in the sheet. */
  rect: Rect
  /** The sprite alone on a transparent canvas of `rect` size — pixels of overlapping neighbours are excluded. */
  image: PixelImage
  /** Opaque pixel count. */
  area: number
}

/**
 * Find the individual sprites on a sheet with a transparent background by connected components
 * (not by gutters, so sprites whose bounding boxes overlap — a cape trailing over the previous
 * frame — are still separated). Small detached fragments (sparks, a sword tip) are attached to
 * the nearest sprite. Returned row-major: top to bottom, then left to right.
 */
export function detectSprites(image: PixelImage, options: DetectOptions = {}): DetectedSprite[] {
  const { data: d, width: w, height: h } = image
  const gap = Math.max(1, Math.floor(options.minGap ?? Math.max(1, Math.round(Math.min(w, h) / 128))))
  const minSize = options.minSize ?? Math.max(1, Math.round(Math.min(w, h) / 64))
  const thr = options.alphaThreshold ?? 128
  const n = w * h
  const label = new Int32Array(n)
  const stack = new Int32Array(n)
  interface Comp {
    id: number
    minX: number
    minY: number
    maxX: number
    maxY: number
    area: number
  }
  const comps: Comp[] = []
  for (let start = 0; start < n; start++) {
    if (label[start] || d[start * 4 + 3] < thr) continue
    const c: Comp = { id: comps.length + 1, minX: w, minY: h, maxX: -1, maxY: -1, area: 0 }
    let sp = 0
    stack[sp++] = start
    label[start] = c.id
    while (sp > 0) {
      const p = stack[--sp]
      const x = p % w
      const y = (p - x) / w
      c.area++
      if (x < c.minX) c.minX = x
      if (x > c.maxX) c.maxX = x
      if (y < c.minY) c.minY = y
      if (y > c.maxY) c.maxY = y
      const y0 = Math.max(0, y - gap)
      const y1 = Math.min(h - 1, y + gap)
      const x0 = Math.max(0, x - gap)
      const x1 = Math.min(w - 1, x + gap)
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const q = ny * w + nx
          if (!label[q] && d[q * 4 + 3] >= thr) {
            label[q] = c.id
            stack[sp++] = q
          }
        }
      }
    }
    comps.push(c)
  }
  if (comps.length === 0) return []

  // Attach small fragments to the nearest main sprite (by bounding-box distance).
  let largest = 0
  for (const c of comps) largest = Math.max(largest, c.area)
  const main = comps.filter(c => c.area >= largest * 0.12)
  const owner = new Int32Array(comps.length + 1)
  for (const c of main) owner[c.id] = c.id
  const boxDist = (a: Comp, b: Comp) => Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX), Math.max(a.minY - b.maxY, b.minY - a.maxY))
  for (const c of comps) {
    if (owner[c.id]) continue
    let best: Comp | null = null
    let bestD = Infinity
    for (const m of main) {
      const dist = boxDist(c, m)
      if (dist < bestD) {
        bestD = dist
        best = m
      }
    }
    // Only fragments that sit right next to a sprite belong to it; far-away specks are dropped.
    if (best && bestD <= gap * 4) {
      owner[c.id] = best.id
      best.minX = Math.min(best.minX, c.minX)
      best.minY = Math.min(best.minY, c.minY)
      best.maxX = Math.max(best.maxX, c.maxX)
      best.maxY = Math.max(best.maxY, c.maxY)
      best.area += c.area
    } else if (c.maxX - c.minX + 1 >= minSize && c.maxY - c.minY + 1 >= minSize && c.area >= largest * 0.02) {
      owner[c.id] = c.id
      main.push(c)
    }
  }
  const kept = main.filter(c => c.maxX - c.minX + 1 >= minSize && c.maxY - c.minY + 1 >= minSize)

  // Row-major order: sprites whose vertical extents overlap by half share a row.
  kept.sort((a, b) => a.minY - b.minY || a.minX - b.minX)
  const rowsOut: Comp[][] = []
  for (const c of kept) {
    const row = rowsOut.find(r => {
      const top = Math.max(r[0].minY, c.minY)
      const bottom = Math.min(r[0].maxY, c.maxY)
      return bottom - top + 1 >= Math.min(r[0].maxY - r[0].minY + 1, c.maxY - c.minY + 1) * 0.5
    })
    if (row) row.push(c)
    else rowsOut.push([c])
  }
  const ordered = rowsOut.flatMap(r => r.sort((a, b) => a.minX - b.minX))

  return ordered.map(c => {
    const rect = { x: c.minX, y: c.minY, width: c.maxX - c.minX + 1, height: c.maxY - c.minY + 1 }
    const out = createImage(rect.width, rect.height)
    for (let y = 0; y < rect.height; y++) {
      for (let x = 0; x < rect.width; x++) {
        const p = (rect.y + y) * w + rect.x + x
        if (label[p] && owner[label[p]] === c.id) {
          const o = (y * rect.width + x) * 4
          out.data[o] = d[p * 4]
          out.data[o + 1] = d[p * 4 + 1]
          out.data[o + 2] = d[p * 4 + 2]
          out.data[o + 3] = d[p * 4 + 3]
        }
      }
    }
    return { rect, image: out, area: c.area }
  })
}

/** Bounding rects of detectSprites, row-major. Needs a transparent background (run background removal first). */
export function detectCells(image: PixelImage, options: DetectOptions = {}): Rect[] {
  return detectSprites(image, options).map(s => s.rect)
}

/**
 * Slice by detected sprites.
 *  - no `expected`: whatever was found.
 *  - found === expected: the detected sprites.
 *  - found !== expected but the sprites form a clean set (similar sizes, and a single row when one
 *    row was expected): the detected sprites are still used — models often draw N±1 frames, and a
 *    uniform grid would cut every character in half. `found` reports the real count.
 *  - otherwise: the uniform grid (`usedGrid: true`).
 */
export function sliceAuto(image: PixelImage, expected?: GridOptions): { frames: SpriteFrame[]; usedGrid: boolean; found: number } {
  const sprites = detectSprites(image)
  const found = sprites.length
  const asFrames = () => sprites.map((s, index) => ({ image: s.image, index, source: s.rect }))
  if (!expected) return { frames: asFrames(), usedGrid: false, found }
  if (found === expected.rows * expected.cols) return { frames: asFrames(), usedGrid: false, found }
  if (found >= 2) {
    const hs = sprites.map(s => s.rect.height).sort((a, b) => a - b)
    const ws = sprites.map(s => s.rect.width).sort((a, b) => a - b)
    const mh = hs[hs.length >> 1]
    const mw = ws[ws.length >> 1]
    const similar = sprites.every(s => s.rect.height >= mh * 0.6 && s.rect.height <= mh * 1.6 && s.rect.width >= mw * 0.4 && s.rect.width <= mw * 2.2)
    const oneRow = sprites.every(s => {
      const top = Math.max(s.rect.y, sprites[0].rect.y)
      const bottom = Math.min(s.rect.y + s.rect.height, sprites[0].rect.y + sprites[0].rect.height)
      return bottom - top >= Math.min(s.rect.height, sprites[0].rect.height) * 0.5
    })
    if (similar && (expected.rows > 1 || oneRow)) return { frames: asFrames(), usedGrid: false, found }
  }
  return { frames: sliceGrid(image, expected), usedGrid: true, found }
}

// ---------------------------------------------------------------------------
// Normalise
// ---------------------------------------------------------------------------

export interface NormalizeOptions {
  /** Cell size; defaults to the largest trimmed frame plus padding. */
  cellWidth?: number
  cellHeight?: number
  /** bottom = feet on a shared baseline (characters); center = centred both ways (items, VFX). */
  anchor?: 'bottom' | 'center'
  /** Transparent pixels kept around the largest frame when the cell size is derived. Default 0. */
  padding?: number
}

/**
 * Trim each frame to its content and place it on uniform cells: centred horizontally, and either
 * sitting on a shared baseline (`bottom`) or centred vertically. Empty frames stay empty.
 */
export function normalizeFrames(frames: SpriteFrame[], options: NormalizeOptions = {}): SpriteFrame[] {
  const anchor = options.anchor ?? 'bottom'
  const padding = options.padding ?? 0
  const trimmed = frames.map(f => {
    const b = getContentBounds(f.image)
    return b ? crop(f.image, b) : null
  })
  let maxW = 1
  let maxH = 1
  for (const t of trimmed) {
    if (!t) continue
    maxW = Math.max(maxW, t.width)
    maxH = Math.max(maxH, t.height)
  }
  const cw = options.cellWidth ?? maxW + padding * 2
  const ch = options.cellHeight ?? maxH + padding * 2
  return frames.map((f, i) => {
    const t = trimmed[i]
    const cell = createImage(cw, ch)
    if (t) {
      const dx = Math.floor((cw - t.width) / 2)
      const dy = anchor === 'bottom' ? ch - padding - t.height : Math.floor((ch - t.height) / 2)
      blit(t, cell, 0, 0, dx, dy, t.width, t.height)
    }
    return { image: cell, index: f.index, source: f.source }
  })
}

// ---------------------------------------------------------------------------
// Pack
// ---------------------------------------------------------------------------

export interface PackOptions {
  /** Frames per row. Default: all frames in one row up to 8, then a near-square grid. */
  columns?: number
  /** Transparent gap between cells and around the sheet. Default 0. */
  padding?: number
  /** Grow the sheet to power-of-two dimensions (frames stay top-left). */
  powerOfTwo?: boolean
  /** Frame names; default "frame_0", "frame_1"... */
  names?: string[]
  /** Base name for default frame names and the atlas image ("hero" -> hero.png, hero_0...). */
  name?: string
  /** Frames per second, written as each frame's duration. Default 10. */
  fps?: number
  /** Animation tags. Default: one looping tag covering every frame. */
  animations?: AtlasAnimation[]
}

/** Lay frames out on a grid sheet (cells sized to the largest frame, frames top-left in their cell). */
export function packFrames(frames: Array<SpriteFrame | PixelImage>, options: PackOptions = {}): { image: PixelImage; atlas: Atlas } {
  const images = frames.map(f => ('image' in f ? f.image : f))
  const n = images.length
  const pad = Math.max(0, Math.floor(options.padding ?? 0))
  const base = options.name ?? 'frame'
  const columns = Math.max(1, Math.min(Math.max(1, n), Math.floor(options.columns ?? (n <= 8 ? Math.max(1, n) : Math.ceil(Math.sqrt(n))))))
  const rows = Math.max(1, Math.ceil(n / columns))
  let cw = 1
  let ch = 1
  for (const im of images) {
    cw = Math.max(cw, im.width)
    ch = Math.max(ch, im.height)
  }
  let width = pad + columns * (cw + pad)
  let height = pad + rows * (ch + pad)
  if (options.powerOfTwo) {
    width = nextPowerOfTwo(width)
    height = nextPowerOfTwo(height)
  }
  const sheet = createImage(width, height)
  const duration = Math.round(1000 / Math.max(1, options.fps ?? 10))
  const atlasFrames: AtlasFrame[] = images.map((im, i) => {
    const x = pad + (i % columns) * (cw + pad)
    const y = pad + Math.floor(i / columns) * (ch + pad)
    blit(im, sheet, 0, 0, x, y, im.width, im.height)
    return { name: options.names?.[i] ?? `${base}_${i}`, x, y, width: cw, height: ch, duration }
  })
  const animations = options.animations ?? (n > 0 ? [{ name: options.name ?? 'default', from: 0, to: n - 1, loop: true }] : [])
  return {
    image: sheet,
    atlas: { image: `${options.name ?? 'sheet'}.png`, width, height, frames: atlasFrames, animations },
  }
}

/** Atlas with every rect multiplied by an integer factor (use after upscaling the sheet image). */
export function scaleAtlas(atlas: Atlas, factor: number): Atlas {
  const f = Math.max(1, Math.floor(factor))
  return {
    ...atlas,
    width: atlas.width * f,
    height: atlas.height * f,
    frames: atlas.frames.map(fr => ({ ...fr, x: fr.x * f, y: fr.y * f, width: fr.width * f, height: fr.height * f })),
    animations: atlas.animations.map(a => ({ ...a })),
  }
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

export interface SheetInput {
  /** Expected layout. Omit both (or pass 0) to rely entirely on sprite detection. */
  rows?: number
  cols?: number
  /** Target cell size in real pixels. Omit for non-pixel styles (frames keep their resolution). */
  cellSize?: number
  anchor?: 'center' | 'bottom'
  /** Find the sprites by connected components first (default true); falls back to the uniform grid. */
  autoDetect?: boolean
  name?: string
  fps?: number
}

export interface ProcessedSheet {
  /** Packed sheet, display-upscaled by recipe.upscale. */
  image: PixelImage
  /** Atlas matching `image` (already scaled). */
  atlas: Atlas
  /** Individual cells at native resolution (before the shared palette and upscale). */
  frames: SpriteFrame[]
  /** True when sprite detection failed and the uniform grid was used. */
  usedGrid: boolean
  /** Sprites actually found by detection (may differ from rows × cols). */
  found: number
  warnings: string[]
}

/**
 * Turn a generated sheet into a clean, uniform sprite sheet + atlas.
 * Unlike applyRecipe on the whole image, every frame is trimmed and re-centred on its own cell,
 * all frames share ONE scale factor (so the character does not change size between frames) and
 * ONE palette. Pass the `sheet` and `postProcess` returned by buildGameAssetRequest.
 *
 * Recipe fields used: background, defringe (non-pixel), pixelate.sample, pixelate.size (as the
 * sheet width when sheet.cellSize is absent), frame (as the cell size when sheet.cellSize is
 * absent), alphaThreshold, despeckle, palette, outline, padPowerOfTwo, upscale.
 * Not used: seamless, trim (cells are uniform by design), peelFringe beyond the background step.
 *
 * When the model draws a different number of frames than requested, the frames it actually drew
 * are kept (see sliceAuto) and the count is reported in `warnings` and `found`.
 */
export function processSpriteSheet(image: PixelImage, sheet: SheetInput, recipe: PostProcessRecipe): ProcessedSheet {
  const warnings: string[] = []
  const anchor = sheet.anchor ?? 'bottom'
  const rows = Math.max(0, Math.floor(sheet.rows ?? 0))
  const cols = Math.max(0, Math.floor(sheet.cols ?? 0))
  const known = rows > 0 && cols > 0
  const grid = { rows: Math.max(1, rows), cols: Math.max(1, cols) }
  const soft = recipe.background?.mode === 'black-to-alpha'

  let cellSize = sheet.cellSize
  if (!cellSize && recipe.frame) cellSize = Math.max(recipe.frame.width, recipe.frame.height)
  if (!cellSize && recipe.pixelate && typeof recipe.pixelate.size === 'number' && known) {
    cellSize = Math.round(recipe.pixelate.size / Math.max(grid.cols, grid.rows * (image.width / image.height)))
  }

  // 1. Background off the whole sheet at full resolution.
  const cut = !recipe.background
    ? image
    : cellSize
      ? cutOnly(image, recipe, cellSize * grid.cols)
      : applyRecipe(image, { background: recipe.background, defringe: recipe.defringe })

  // 2. Slice.
  let frames: SpriteFrame[]
  let usedGrid = true
  let found = 0
  const hasAlpha = !!recipe.background || getContentBounds(cut) !== null
  if (sheet.autoDetect !== false && hasAlpha && !soft && (recipe.background || !known)) {
    const auto = sliceAuto(cut, known ? grid : undefined)
    frames = auto.frames
    usedGrid = auto.usedGrid
    found = auto.found
    const want = grid.rows * grid.cols
    if (usedGrid) {
      warnings.push(`Found ${found} separate sprites instead of ${want} and they do not form a clean set; sliced on a uniform ${grid.cols}x${grid.rows} grid instead.`)
    } else if (known && found !== want) {
      warnings.push(`The model drew ${found} sprites where ${want} were requested; all ${found} were kept.`)
    } else if (!known && found === 0) {
      warnings.push('No sprites were found on the sheet.')
    }
  } else {
    frames = sliceGrid(cut, grid)
    found = frames.length
    if (!known) warnings.push('No grid was given and sprites could not be detected (the sheet has no transparent background); the whole image was used as one frame.')
  }

  // 3. One scale for all frames, then pixelate each.
  const outline = recipe.outline
  if (cellSize) {
    const cell = Math.max(2, Math.floor(cellSize))
    // Keep a 1px margin for an outer outline so it is never clipped by the cell.
    const inner = outline?.mode === 'outer' ? Math.max(1, cell - 2) : cell
    const bounds = frames.map(f => getContentBounds(f.image, soft ? 16 : 128))
    let longest = 1
    for (const b of bounds) if (b) longest = Math.max(longest, b.width, b.height)
    const scale = Math.min(1, inner / longest)
    frames = frames.map((f, i) => {
      const b = bounds[i]
      if (!b) return { ...f, image: createImage(1, 1) }
      let im = crop(f.image, b)
      im = pixelate(im, Math.max(1, Math.round(b.width * scale)), Math.max(1, Math.round(b.height * scale)), recipe.pixelate?.sample ?? 'dominant')
      if (!soft) {
        im = alphaThreshold(im, recipe.alphaThreshold ?? 128)
        if (recipe.despeckle && recipe.despeckle > 1) im = despeckle(im, recipe.despeckle, { fillHoles: true })
      }
      return { ...f, image: im }
    })
    frames = normalizeFrames(frames, { cellWidth: inner, cellHeight: inner, anchor })
    if (inner !== cell) frames = frames.map(f => ({ ...f, image: padToSize(f.image, cell, cell) }))
  } else {
    frames = normalizeFrames(frames, { anchor, padding: 2 })
  }
  if (outline && !soft) {
    const color = parseHex(outline.color) ?? [0, 0, 0]
    frames = frames.map(f => ({ ...f, image: outlineOp(f.image, { mode: outline.mode, color, expand: false }) }))
  }

  // 4. Pack, then palette on the packed sheet so every frame shares it.
  const count = frames.length
  const columns = known && count === grid.rows * grid.cols ? grid.cols : !known || grid.rows === 1 ? (count <= 12 ? Math.max(1, count) : Math.ceil(Math.sqrt(count))) : grid.cols
  const packed = packFrames(frames, { columns, name: sheet.name, fps: sheet.fps })
  let out = packed.image
  if (recipe.palette) out = applyRecipe(out, { palette: recipe.palette })
  if (recipe.padPowerOfTwo) out = padToSize(out, nextPowerOfTwo(out.width), nextPowerOfTwo(out.height), 'top-left')
  let atlas: Atlas = { ...packed.atlas, width: out.width, height: out.height }
  const up = recipe.upscale && recipe.upscale > 1 ? Math.floor(recipe.upscale) : 1
  if (up > 1) {
    out = upscaleNearest(out, up)
    atlas = scaleAtlas(atlas, up)
  }
  return { image: out, atlas, frames, usedGrid, found, warnings }
}

/** Background step only, with the halo peel sized for a sheet that will end up `targetWidth` px wide. */
function cutOnly(image: PixelImage, recipe: PostProcessRecipe, targetWidth: number): PixelImage {
  const bg = recipe.background!
  if (bg.mode === 'black-to-alpha' || bg.mode === 'chroma') return applyRecipe(image, { background: bg })
  const model = estimateBackground(image)
  if (model.transparent) return image
  const explicit = bg.color && bg.color !== 'auto' ? parseHex(bg.color) : null
  if (explicit) {
    model.color = explicit
    model.coeffs.fill(0)
    for (let ch = 0; ch < 3; ch++) model.coeffs[ch * 6] = explicit[ch]
    model.sigma = 0
  } else if (model.confidence < (bg.minConfidence ?? 0.5)) return image
  const perPixel = Math.max(image.width, image.height) / Math.max(1, targetWidth)
  const peel = (recipe.peelFringe ?? 0) * Math.max(1, Math.min(4, Math.round(perPixel / 5)))
  const res = cutOutBackground(image, { model, tolerance: bg.tolerance, shadows: bg.removeShadows !== false, holes: bg.mode === 'flood-holes', peel })
  return getContentBounds(res.image) ? res.image : image
}

// ---------------------------------------------------------------------------
// Exporters
// ---------------------------------------------------------------------------

/** TexturePacker "JSON (Hash)" — loads as-is in Phaser (`load.atlas`) and PixiJS (`Assets.load`). */
export function toJsonHash(atlas: Atlas): string {
  const frames: Record<string, unknown> = {}
  for (const f of atlas.frames) {
    frames[f.name] = {
      frame: { x: f.x, y: f.y, w: f.width, h: f.height },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: f.width, h: f.height },
      sourceSize: { w: f.width, h: f.height },
      pivot: { x: 0.5, y: 0.5 },
    }
  }
  const animations: Record<string, string[]> = {}
  for (const a of atlas.animations) animations[a.name] = atlas.frames.slice(a.from, a.to + 1).map(f => f.name)
  return JSON.stringify(
    {
      frames,
      animations,
      meta: { app: 'ForgeUI Game Asset Studio', version: '1.0', image: atlas.image, format: 'RGBA8888', size: { w: atlas.width, h: atlas.height }, scale: '1' },
    },
    null,
    2,
  )
}

/** Aseprite-style JSON (array form) with per-frame durations in ms and meta.frameTags. */
export function toAsepriteJson(atlas: Atlas): string {
  return JSON.stringify(
    {
      frames: atlas.frames.map(f => ({
        filename: f.name,
        frame: { x: f.x, y: f.y, w: f.width, h: f.height },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: f.width, h: f.height },
        sourceSize: { w: f.width, h: f.height },
        duration: f.duration,
      })),
      meta: {
        app: 'ForgeUI Game Asset Studio',
        version: '1.0',
        image: atlas.image,
        format: 'RGBA8888',
        size: { w: atlas.width, h: atlas.height },
        scale: '1',
        frameTags: atlas.animations.map(a => ({ name: a.name, from: a.from, to: a.to, direction: 'forward' })),
        layers: [],
        slices: [],
      },
    },
    null,
    2,
  )
}

/**
 * Godot 4 SpriteFrames resource (.tres text). Save next to the PNG and assign to an
 * AnimatedSprite2D. `resPath` is the texture's project path (default "res://<atlas.image>").
 * Godot assigns a uid on first import; none is written here.
 */
export function toGodotSpriteFrames(atlas: Atlas, options: { resPath?: string } = {}): string {
  const resPath = options.resPath ?? `res://${atlas.image}`
  const lines: string[] = []
  lines.push(`[gd_resource type="SpriteFrames" load_steps=${atlas.frames.length + 2} format=3]`, '')
  lines.push(`[ext_resource type="Texture2D" path="${resPath}" id="1_sheet"]`, '')
  atlas.frames.forEach((f, i) => {
    lines.push(`[sub_resource type="AtlasTexture" id="AtlasTexture_${i}"]`)
    lines.push('atlas = ExtResource("1_sheet")')
    lines.push(`region = Rect2(${f.x}, ${f.y}, ${f.width}, ${f.height})`, '')
  })
  const anims = atlas.animations.map(a => {
    const fr = atlas.frames.slice(a.from, a.to + 1)
    const speed = fr.length > 0 && fr[0].duration > 0 ? 1000 / fr[0].duration : 10
    const frames = fr
      .map((_, k) => `{\n"duration": 1.0,\n"texture": SubResource("AtlasTexture_${a.from + k}")\n}`)
      .join(', ')
    return `{\n"frames": [${frames}],\n"loop": ${a.loop ? 'true' : 'false'},\n"name": &"${a.name.replace(/"/g, '')}",\n"speed": ${Number(speed.toFixed(2)).toFixed(1)}\n}`
  })
  lines.push('[resource]', `animations = [${anims.join(', ')}]`, '')
  return lines.join('\n')
}

/**
 * JSON for a Unity editor script (Unity has no built-in JSON atlas importer): feed `sprites`
 * to TextureImporter.spritesheet as SpriteMetaData. Rect origin is BOTTOM-LEFT, as Unity expects.
 * pivot is normalised (0..1) within the sprite; default bottom-centre for characters.
 */
export function toUnityJson(atlas: Atlas, options: { pixelsPerUnit?: number; pivot?: { x: number; y: number } } = {}): string {
  const pivot = options.pivot ?? { x: 0.5, y: 0 }
  return JSON.stringify(
    {
      texture: atlas.image,
      width: atlas.width,
      height: atlas.height,
      pixelsPerUnit: options.pixelsPerUnit ?? 16,
      filterMode: 'Point',
      spriteMode: 'Multiple',
      sprites: atlas.frames.map(f => ({
        name: f.name,
        rect: { x: f.x, y: atlas.height - f.y - f.height, width: f.width, height: f.height },
        pivot,
        alignment: 'Custom',
      })),
      animations: atlas.animations.map(a => ({
        name: a.name,
        loop: a.loop,
        frameRate: atlas.frames[a.from] && atlas.frames[a.from].duration > 0 ? Math.round(1000 / atlas.frames[a.from].duration) : 10,
        sprites: atlas.frames.slice(a.from, a.to + 1).map(f => f.name),
      })),
    },
    null,
    2,
  )
}

const cssIdent = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '-')

/** CSS sprite classes (.prefix-name) plus a steps() animation per single-row animation tag. */
export function toCssSprites(atlas: Atlas, options: { prefix?: string } = {}): string {
  const prefix = cssIdent(options.prefix ?? 'sprite')
  const out: string[] = []
  out.push(`.${prefix} {`, `  background-image: url('${atlas.image}');`, '  background-repeat: no-repeat;', '  image-rendering: pixelated;', '  display: inline-block;', '}')
  for (const f of atlas.frames) {
    out.push(`.${prefix}-${cssIdent(f.name)} { width: ${f.width}px; height: ${f.height}px; background-position: -${f.x}px -${f.y}px; }`)
  }
  for (const a of atlas.animations) {
    const fr = atlas.frames.slice(a.from, a.to + 1)
    if (fr.length < 2 || !fr.every(f => f.y === fr[0].y && f.width === fr[0].width)) continue
    const step = fr[1].x - fr[0].x
    const total = fr.reduce((t, f) => t + f.duration, 0)
    const name = `${prefix}-${cssIdent(a.name)}`
    out.push(
      `@keyframes ${name} { from { background-position: -${fr[0].x}px -${fr[0].y}px; } to { background-position: -${fr[0].x + step * fr.length}px -${fr[0].y}px; } }`,
      `.${name}-anim { width: ${fr[0].width}px; height: ${fr[0].height}px; animation: ${name} ${total}ms steps(${fr.length}) ${a.loop ? 'infinite' : '1 forwards'}; }`,
    )
  }
  return out.join('\n') + '\n'
}

// ---------------------------------------------------------------------------
// Preview timing
// ---------------------------------------------------------------------------

/**
 * Frame to show at `timeMs` for an animation of `frameCount` frames at `fps`.
 * loop (default true) wraps; otherwise it holds the last frame. pingPong plays forward then back
 * without repeating the end frames (0 1 2 3 2 1 0 1 ...).
 */
export function frameIndexAt(timeMs: number, fps: number, frameCount: number, options: { loop?: boolean; pingPong?: boolean } = {}): number {
  if (frameCount <= 1 || fps <= 0 || !(timeMs > 0)) return 0
  const step = Math.floor((timeMs * fps) / 1000 + 1e-9)
  const loop = options.loop !== false
  if (options.pingPong) {
    const period = frameCount * 2 - 2
    const p = loop ? step % period : Math.min(step, period)
    return p < frameCount ? p : period - p
  }
  return loop ? step % frameCount : Math.min(step, frameCount - 1)
}
