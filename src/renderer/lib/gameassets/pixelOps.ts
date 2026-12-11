/**
 * Game Asset Studio — pixel operations.
 *
 * Pure functions on PixelImage ({ data: Uint8ClampedArray, width, height } — an ImageData works).
 * No DOM. Nothing mutates its input; every op returns a new image. All ops are deterministic.
 *
 * Basics       createImage, cloneImage, getPixel, setPixel, crop
 * Background   estimateBackground, cutOutBackground (model-based; what recipes use), detectBackgroundColor, removeBackgroundFlood, removeBackgroundChroma,
 *              removeEnclosedBackground, blackToAlpha, peelFringe, alphaThreshold, despeckle, defringe, erodeAlpha
 * Pixelate     pixelate (dominant / center / average sampling), detectPixelGrid (best effort)
 * Colour       extractPalette, quantize (median cut + k-means refine), mapToPalette,
 *              reduceBitDepth, countColors — dithering: Bayer 2/4/8 and Floyd–Steinberg
 * Shape        outline, getContentBounds, trim, padToSize, padToPowerOfTwo, upscaleNearest,
 *              flipHorizontal, flipVertical
 * Tiling       makeTileable (border crop + vignette flatten + cross-fade; what recipes use), makeSeamless,
 *              detectBorderInset, flattenLighting, resizeBilinear, seamError, tilePreview
 * Pipeline     applyRecipe(image, recipe) -> PixelImage
 *              applyRecipeDetailed(image, recipe) -> { image, nativeWidth, nativeHeight, palette, backgroundColor, warnings }
 *
 * "Opaque" everywhere means alpha >= 128 unless a threshold parameter says otherwise.
 * Colour tolerances are RGB euclidean distances (0 - 441).
 */
import { createNearestMatcher, getPalette, paletteToRGB, parseHex, rgbToOklab, snapBitDepth } from './palettes'
import type {
  ApplyRecipeResult,
  DitherMode,
  PixelImage,
  PixelSampleMode,
  PostProcessRecipe,
  Rect,
  RGB,
} from './types'

const OPAQUE = 128

// ---------------------------------------------------------------------------
// Basics
// ---------------------------------------------------------------------------

/** New image, transparent black unless `fill` [r,g,b,a] is given. */
export function createImage(width: number, height: number, fill?: [number, number, number, number]): PixelImage {
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))
  const data = new Uint8ClampedArray(w * h * 4)
  if (fill) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0]
      data[i + 1] = fill[1]
      data[i + 2] = fill[2]
      data[i + 3] = fill[3]
    }
  }
  return { data, width: w, height: h }
}

export function cloneImage(img: PixelImage): PixelImage {
  return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height }
}

/** [r,g,b,a] at (x,y). Out of bounds returns transparent black. */
export function getPixel(img: PixelImage, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return [0, 0, 0, 0]
  const i = (y * img.width + x) * 4
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]
}

/** In-place helper for building test images / drawing. Out of bounds is ignored. */
export function setPixel(img: PixelImage, x: number, y: number, rgba: [number, number, number, number]): void {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return
  const i = (y * img.width + x) * 4
  img.data[i] = rgba[0]
  img.data[i + 1] = rgba[1]
  img.data[i + 2] = rgba[2]
  img.data[i + 3] = rgba[3]
}

/** Copy a sub-rectangle. Areas outside the source are transparent. */
export function crop(img: PixelImage, rect: Rect): PixelImage {
  const out = createImage(rect.width, rect.height)
  blit(img, out, rect.x, rect.y, 0, 0, rect.width, rect.height)
  return out
}

/** Copy a w×h block from src(sx,sy) to dst(dx,dy), clipping to both images. Overwrites (no blending). Mutates dst. */
export function blit(
  src: PixelImage,
  dst: PixelImage,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  w: number,
  h: number,
): void {
  for (let y = 0; y < h; y++) {
    const yy = sy + y
    const ty = dy + y
    if (yy < 0 || yy >= src.height || ty < 0 || ty >= dst.height) continue
    let x0 = 0
    let x1 = w
    if (sx < 0) x0 = Math.max(x0, -sx)
    if (dx < 0) x0 = Math.max(x0, -dx)
    x1 = Math.min(x1, src.width - sx, dst.width - dx)
    if (x1 <= x0) continue
    const s = (yy * src.width + sx + x0) * 4
    dst.data.set(src.data.subarray(s, s + (x1 - x0) * 4), (ty * dst.width + dx + x0) * 4)
  }
}

// ---------------------------------------------------------------------------
// Background removal
// ---------------------------------------------------------------------------

export interface BackgroundDetection {
  color: RGB
  /** Fraction (0..1) of border pixels within `tolerance` of `color`. */
  confidence: number
  /** True when the border is already mostly transparent. */
  transparent: boolean
}

/**
 * Find the background colour from the outer border ring: the most common colour bucket
 * (4 bits/channel), averaged. `confidence` tells how much of the border actually matches.
 */
export function detectBackgroundColor(img: PixelImage, tolerance = 48): BackgroundDetection {
  const { data, width: w, height: h } = img
  const counts = new Uint32Array(4096)
  const sums = new Float64Array(4096 * 3)
  let total = 0
  let transparent = 0
  const border: number[] = []
  const visit = (x: number, y: number) => {
    const i = (y * w + x) * 4
    total++
    if (data[i + 3] < OPAQUE) {
      transparent++
      return
    }
    border.push(i)
    const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4)
    counts[k]++
    sums[k * 3] += data[i]
    sums[k * 3 + 1] += data[i + 1]
    sums[k * 3 + 2] += data[i + 2]
  }
  const ring = Math.max(1, Math.min(4, Math.floor(Math.min(w, h) / 64)))
  for (let r = 0; r < ring; r++) {
    for (let x = r; x < w - r; x++) {
      visit(x, r)
      if (h - 1 - r !== r) visit(x, h - 1 - r)
    }
    for (let y = r + 1; y < h - 1 - r; y++) {
      visit(r, y)
      if (w - 1 - r !== r) visit(w - 1 - r, y)
    }
  }
  if (border.length === 0) return { color: [0, 0, 0], confidence: 1, transparent: true }
  let best = 0
  for (let k = 1; k < 4096; k++) if (counts[k] > counts[best]) best = k
  // Refine: mean of all border pixels near the top bucket's mean (buckets split flat colours that straddle a boundary).
  let cr = sums[best * 3] / counts[best]
  let cg = sums[best * 3 + 1] / counts[best]
  let cb = sums[best * 3 + 2] / counts[best]
  const tol2 = tolerance * tolerance
  let match = 0
  for (let pass = 0; pass < 2; pass++) {
    let sr = 0
    let sg = 0
    let sb = 0
    match = 0
    for (const i of border) {
      const dr = data[i] - cr
      const dg = data[i + 1] - cg
      const db = data[i + 2] - cb
      if (dr * dr + dg * dg + db * db <= tol2) {
        sr += data[i]
        sg += data[i + 1]
        sb += data[i + 2]
        match++
      }
    }
    if (match > 0 && pass === 0) {
      cr = sr / match
      cg = sg / match
      cb = sb / match
    }
  }
  return {
    color: [Math.round(cr), Math.round(cg), Math.round(cb)],
    confidence: match / Math.max(1, total - transparent),
    transparent: transparent > total / 2,
  }
}

/**
 * Squared RGB distance from a pixel to the background colour. With `shadow` > 0 the background is
 * the whole segment from `bg` down to `bg * (1 - shadow)`, so darker versions of the same hue
 * (cast shadows on a saturated key colour) also count as background.
 */
function backgroundDistance(bg: RGB, shadow: number): (r: number, g: number, b: number) => number {
  const [br, bgG, bb] = bg
  const len2 = br * br + bgG * bgG + bb * bb
  if (shadow <= 0 || len2 < 1) {
    return (r, g, b) => (r - br) * (r - br) + (g - bgG) * (g - bgG) + (b - bb) * (b - bb)
  }
  const tMin = 1 - Math.min(1, shadow)
  return (r, g, b) => {
    let t = (r * br + g * bgG + b * bb) / len2
    t = t < tMin ? tMin : t > 1 ? 1 : t
    const dr = r - t * br
    const dg = g - t * bgG
    const db = b - t * bb
    return dr * dr + dg * dg + db * db
  }
}

/** True when a colour is saturated enough to be used as a chroma key with shadow removal. */
export function isSaturatedKey(color: RGB): boolean {
  return Math.max(color[0], color[1], color[2]) - Math.min(color[0], color[1], color[2]) >= 90
}

export interface FloodOptions {
  /** Background colour; detected from the border when omitted. */
  color?: RGB
  /** RGB distance to `color` treated as background. Default 48. */
  tolerance?: number
  /**
   * Follow soft gradients/vignettes: a pixel further than `tolerance` (but within 2.5x) is still
   * background if it differs from the already-removed neighbour by at most this much. 0 = off (default).
   */
  gradientTolerance?: number
  /**
   * 0..1. Also treat darker shades of the background hue as background, down to (1 - value) of its
   * brightness. Removes soft cast shadows on a saturated key colour. Leave 0 for white/grey/black
   * backgrounds, where "darker background" is indistinguishable from a grey subject. Default 0.
   */
  shadowTolerance?: number
}

/**
 * Remove background connected to the image border (4-connected flood from every border pixel).
 * Interior regions of the same colour that are enclosed by the subject are kept.
 */
export function removeBackgroundFlood(img: PixelImage, options: FloodOptions = {}): PixelImage {
  const { width: w, height: h } = img
  const out = cloneImage(img)
  const data = out.data
  const src = img.data
  const bg = options.color ?? detectBackgroundColor(img, options.tolerance ?? 48).color
  const tol = options.tolerance ?? 48
  const tol2 = tol * tol
  const grad = options.gradientTolerance ?? 0
  const grad2 = grad * grad
  const far2 = tol * 2.5 * (tol * 2.5)
  const visited = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let sp = 0

  const bgDist = backgroundDistance(bg, options.shadowTolerance ?? 0)
  const dist2bg = (p: number) => {
    const i = p * 4
    return bgDist(src[i], src[i + 1], src[i + 2])
  }
  const tryPush = (p: number, from: number) => {
    if (visited[p]) return
    const i = p * 4
    let ok = src[i + 3] < OPAQUE
    if (!ok) {
      const d = dist2bg(p)
      ok = d <= tol2
      if (!ok && grad > 0 && from >= 0 && d <= far2 && src[from * 4 + 3] >= OPAQUE) {
        const j = from * 4
        const dr = src[i] - src[j]
        const dg = src[i + 1] - src[j + 1]
        const db = src[i + 2] - src[j + 2]
        ok = dr * dr + dg * dg + db * db <= grad2
      }
    }
    if (!ok) return
    visited[p] = 1
    stack[sp++] = p
  }

  for (let x = 0; x < w; x++) {
    tryPush(x, -1)
    tryPush((h - 1) * w + x, -1)
  }
  for (let y = 0; y < h; y++) {
    tryPush(y * w, -1)
    tryPush(y * w + w - 1, -1)
  }
  while (sp > 0) {
    const p = stack[--sp]
    const i = p * 4
    data[i] = 0
    data[i + 1] = 0
    data[i + 2] = 0
    data[i + 3] = 0
    const x = p % w
    if (x > 0) tryPush(p - 1, p)
    if (x < w - 1) tryPush(p + 1, p)
    if (p >= w) tryPush(p - w, p)
    if (p < w * (h - 1)) tryPush(p + w, p)
  }
  return out
}

/** Global chroma key: every pixel within `tolerance` of the colour becomes transparent, enclosed or not. */
export function removeBackgroundChroma(
  img: PixelImage,
  options: { color?: RGB; tolerance?: number; shadowTolerance?: number } = {},
): PixelImage {
  const out = cloneImage(img)
  const data = out.data
  const tol = options.tolerance ?? 48
  const bg = options.color ?? detectBackgroundColor(img, tol).color
  const tol2 = tol * tol
  const bgDist = backgroundDistance(bg, options.shadowTolerance ?? 0)
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= OPAQUE && bgDist(data[i], data[i + 1], data[i + 2]) <= tol2) {
      data[i] = 0
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 0
    }
  }
  return out
}

/**
 * After a flood removal: also clear enclosed regions that match the background colour and are
 * at least `minArea` pixels (gaps between limbs). Smaller matches (eye whites, highlights) are kept.
 */
export function removeEnclosedBackground(
  img: PixelImage,
  color: RGB,
  options: { tolerance?: number; minArea?: number; shadowTolerance?: number } = {},
): PixelImage {
  const { width: w, height: h } = img
  const out = cloneImage(img)
  const data = out.data
  const tol = options.tolerance ?? 24
  const tol2 = tol * tol
  const minArea = options.minArea ?? Math.max(16, Math.round(w * h * 0.0004))
  const visited = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  const bgDist = backgroundDistance(color, options.shadowTolerance ?? 0)
  const matches = (p: number) => {
    const i = p * 4
    return data[i + 3] >= OPAQUE && bgDist(data[i], data[i + 1], data[i + 2]) <= tol2
  }
  for (let start = 0; start < w * h; start++) {
    if (visited[start] || !matches(start)) continue
    let sp = 0
    stack[sp++] = start
    visited[start] = 1
    const comp: number[] = []
    while (sp > 0) {
      const p = stack[--sp]
      comp.push(p)
      const x = p % w
      if (x > 0 && !visited[p - 1] && matches(p - 1)) {
        visited[p - 1] = 1
        stack[sp++] = p - 1
      }
      if (x < w - 1 && !visited[p + 1] && matches(p + 1)) {
        visited[p + 1] = 1
        stack[sp++] = p + 1
      }
      if (p >= w && !visited[p - w] && matches(p - w)) {
        visited[p - w] = 1
        stack[sp++] = p - w
      }
      if (p < w * (h - 1) && !visited[p + w] && matches(p + w)) {
        visited[p + w] = 1
        stack[sp++] = p + w
      }
    }
    if (comp.length >= minArea) {
      for (const p of comp) {
        const i = p * 4
        data[i] = 0
        data[i + 1] = 0
        data[i + 2] = 0
        data[i + 3] = 0
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Model-based cut-out (what applyRecipe uses for 'flood' / 'flood-holes')
// ---------------------------------------------------------------------------

/**
 * A backdrop described as a smooth colour field rather than one colour: a quadratic surface per
 * channel fitted to the image border. Real model backdrops have gradients and vignettes, so a
 * single key colour either misses half of the backdrop or needs a tolerance that eats the subject.
 */
export interface BackgroundModel {
  /** Mean backdrop colour (for display and for callers that need one colour). */
  color: RGB
  /** 3 × 6 coefficients over [1, u, v, u², uv, v²] with u, v in [-1, 1]. */
  coeffs: Float64Array
  /** RMS distance of the border pixels from the model — the noise level of the backdrop. */
  sigma: number
  /** Fraction of border pixels the model explains. Low = busy backdrop or subject on the border. */
  confidence: number
  /** True when the border is already mostly transparent. */
  transparent: boolean
  width: number
  height: number
}

function solve6(a: Float64Array, b: Float64Array): Float64Array | null {
  const n = 6
  const m = new Float64Array(a)
  const x = new Float64Array(b)
  for (let c = 0; c < n; c++) {
    let piv = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r * n + c]) > Math.abs(m[piv * n + c])) piv = r
    if (Math.abs(m[piv * n + c]) < 1e-9) return null
    if (piv !== c) {
      for (let k = 0; k < n; k++) {
        const t = m[c * n + k]
        m[c * n + k] = m[piv * n + k]
        m[piv * n + k] = t
      }
      const t = x[c]
      x[c] = x[piv]
      x[piv] = t
    }
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r * n + c] / m[c * n + c]
      if (f === 0) continue
      for (let k = c; k < n; k++) m[r * n + k] -= f * m[c * n + k]
      x[r] -= f * x[c]
    }
  }
  for (let c = 0; c < n; c++) x[c] /= m[c * n + c]
  return x
}

/** Backdrop colour predicted by the model at pixel (x, y), written into out[0..2] (unclamped). */
export function backgroundColorAt(model: BackgroundModel, x: number, y: number, out: number[] = [0, 0, 0]): number[] {
  const u = model.width > 1 ? (x / (model.width - 1)) * 2 - 1 : 0
  const v = model.height > 1 ? (y / (model.height - 1)) * 2 - 1 : 0
  const c = model.coeffs
  for (let ch = 0; ch < 3; ch++) {
    const o = ch * 6
    out[ch] = c[o] + c[o + 1] * u + c[o + 2] * v + c[o + 3] * u * u + c[o + 4] * u * v + c[o + 5] * v * v
  }
  return out
}

/**
 * Fit a BackgroundModel to the border ring of the image (robust: pixels that do not belong to
 * the backdrop — a subject touching the frame, a floor shadow running off the edge — are
 * rejected over a few re-fits).
 */
export function estimateBackground(img: PixelImage): BackgroundModel {
  const { data, width: w, height: h } = img
  const ring = Math.max(1, Math.min(Math.round(Math.min(w, h) * 0.02), Math.floor(Math.min(w, h) / 3)))
  const xs: number[] = []
  const ys: number[] = []
  let total = 0
  let transparent = 0
  const stride = Math.max(1, Math.floor(((w + h) * 2 * ring) / 12000))
  let counter = 0
  const visit = (x: number, y: number) => {
    total++
    if (data[(y * w + x) * 4 + 3] < OPAQUE) {
      transparent++
      return
    }
    if (counter++ % stride === 0) {
      xs.push(x)
      ys.push(y)
    }
  }
  for (let r = 0; r < ring; r++) {
    for (let x = r; x < w - r; x++) {
      visit(x, r)
      if (h - 1 - r !== r) visit(x, h - 1 - r)
    }
    for (let y = r + 1; y < h - 1 - r; y++) {
      visit(r, y)
      if (w - 1 - r !== r) visit(w - 1 - r, y)
    }
  }
  const n = xs.length
  const flat = detectBackgroundColor(img)
  const model: BackgroundModel = {
    color: flat.color,
    coeffs: new Float64Array(18),
    sigma: 0,
    confidence: flat.confidence,
    transparent: transparent > total / 2,
    width: w,
    height: h,
  }
  for (let ch = 0; ch < 3; ch++) model.coeffs[ch * 6] = flat.color[ch]
  if (n < 24) return model

  const basis = new Float64Array(n * 6)
  for (let i = 0; i < n; i++) {
    const u = w > 1 ? (xs[i] / (w - 1)) * 2 - 1 : 0
    const v = h > 1 ? (ys[i] / (h - 1)) * 2 - 1 : 0
    basis.set([1, u, v, u * u, u * v, v * v], i * 6)
  }
  const keep = new Uint8Array(n)
  // Start from the pixels near the dominant border colour so a subject on the border cannot drag the fit.
  let kept = 0
  for (let i = 0; i < n; i++) {
    const p = (ys[i] * w + xs[i]) * 4
    const d = Math.hypot(data[p] - flat.color[0], data[p + 1] - flat.color[1], data[p + 2] - flat.color[2])
    if (d <= 90) {
      keep[i] = 1
      kept++
    }
  }
  if (kept < n * 0.3) keep.fill(1)
  const resid = new Float64Array(n)
  const tmp = [0, 0, 0]
  for (let iter = 0; iter < 5; iter++) {
    const ata = new Float64Array(36)
    const atb = [new Float64Array(6), new Float64Array(6), new Float64Array(6)]
    let m = 0
    for (let i = 0; i < n; i++) {
      if (!keep[i]) continue
      m++
      const p = (ys[i] * w + xs[i]) * 4
      for (let a = 0; a < 6; a++) {
        const ba = basis[i * 6 + a]
        for (let b = 0; b < 6; b++) ata[a * 6 + b] += ba * basis[i * 6 + b]
        atb[0][a] += ba * data[p]
        atb[1][a] += ba * data[p + 1]
        atb[2][a] += ba * data[p + 2]
      }
    }
    if (m < 12) break
    // Light ridge on the non-constant terms keeps tiny / degenerate borders well-posed (-> flat colour).
    for (let a = 1; a < 6; a++) ata[a * 6 + a] += 1e-4 * m
    const sol = [solve6(ata, atb[0]), solve6(ata, atb[1]), solve6(ata, atb[2])]
    if (!sol[0] || !sol[1] || !sol[2]) break
    for (let ch = 0; ch < 3; ch++) model.coeffs.set(sol[ch]!, ch * 6)
    const sorted: number[] = []
    for (let i = 0; i < n; i++) {
      backgroundColorAt(model, xs[i], ys[i], tmp)
      const p = (ys[i] * w + xs[i]) * 4
      resid[i] = Math.hypot(data[p] - tmp[0], data[p + 1] - tmp[1], data[p + 2] - tmp[2])
      sorted.push(resid[i])
    }
    sorted.sort((a, b) => a - b)
    // Capped: a busy border (noise, scenery) must come out as low confidence, not as a very tolerant model.
    const cut = Math.min(60, Math.max(10, sorted[Math.floor(n / 2)] * 3.5))
    let sum = 0
    let inl = 0
    for (let i = 0; i < n; i++) {
      keep[i] = resid[i] <= cut ? 1 : 0
      if (keep[i]) {
        sum += resid[i] * resid[i]
        inl++
      }
    }
    model.sigma = inl > 0 ? Math.sqrt(sum / inl) : 0
    model.confidence = inl / n
  }
  let sr = 0
  let sg = 0
  let sb = 0
  let cnt = 0
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue
    const p = (ys[i] * w + xs[i]) * 4
    sr += data[p]
    sg += data[p + 1]
    sb += data[p + 2]
    cnt++
  }
  if (cnt > 0) model.color = [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)]
  return model
}

export interface CutOutOptions {
  /** Pre-computed model; estimated from the border when omitted. */
  model?: BackgroundModel
  /** RGB distance from the backdrop model treated as backdrop. Default: derived from the noise of the backdrop (about 22-56). */
  tolerance?: number
  /**
   * Leak guard in pixels: backdrop-coloured channels narrower than about twice this are not
   * flooded through, so a subject that shares colours with the backdrop is not hollowed out
   * through a gap in its outline. Default scales with image size (0 below 128px).
   */
  guard?: number
  /** Remove cast shadows connected to the backdrop (see cutOutBackground). Default true. */
  shadows?: boolean
  /** Also clear enclosed backdrop regions (between limbs). Conservative: tight colour match, minimum area. Default false. */
  holes?: boolean
  /** Minimum enclosed area in pixels for `holes`. Default 0.04% of the image. */
  holeMinArea?: number
  /** Rings of backdrop-tinted edge pixels to peel after the cut (soft halo). Default 0. */
  peel?: number
  /** Maximum model passes (a second / third pass handles two-zone backdrops). Default 3. */
  passes?: number
  /**
   * Drop leftover backdrop scraps: opaque pieces that touch the image border and are under 10% of
   * the largest piece, and specks under 0.03% of the image. Default true.
   */
  dropScraps?: boolean
}

export interface CutOutResult {
  image: PixelImage
  model: BackgroundModel
  /** Tolerance actually used. */
  tolerance: number
  /** Fraction of the image that was removed. */
  removedFraction: number
}

/**
 * Cut a subject out of a model-generated backdrop. Designed around what real backdrops look like:
 * not one flat colour but a noisy gradient with a floor shadow, often tinted like the subject.
 *
 *  1. The backdrop is a fitted colour field (estimateBackground), so gradients and vignettes cost nothing.
 *  2. Only backdrop CONNECTED TO THE BORDER is removed, and the flood runs on an eroded mask
 *     (`guard`), so it cannot squeeze through a thin gap and empty a subject that shares the
 *     colours of the backdrop. An opaque subject is never hollowed out.
 *  3. Shadows: a pixel that is a darker shade of the local backdrop is removed when it is either a
 *     clean darker tint of a saturated key (flat pixel-art shadow blobs) or reached from the
 *     backdrop without crossing an edge (soft contact shadows on any backdrop colour).
 *  4. Optional `holes` clears enclosed backdrop regions with a tighter match and a minimum area.
 */
export function cutOutBackground(img: PixelImage, options: CutOutOptions = {}): CutOutResult {
  const first = cutOutPass(img, options)
  let res = first
  // Backdrops are often two-zone (a lit floor and a darker corner, a horizon band): whatever
  // backdrop-like colour still covers part of the border gets its own model and another pass.
  for (let pass = 1; pass < (options.passes ?? 3); pass++) {
    const { data, width: w, height: h } = res.image
    let opaque = 0
    for (let x = 0; x < w; x++) {
      if (data[x * 4 + 3] >= OPAQUE) opaque++
      if (data[((h - 1) * w + x) * 4 + 3] >= OPAQUE) opaque++
    }
    for (let y = 0; y < h; y++) {
      if (data[y * w * 4 + 3] >= OPAQUE) opaque++
      if (data[(y * w + w - 1) * 4 + 3] >= OPAQUE) opaque++
    }
    if (opaque < (w + h) * 2 * 0.02) break
    const next = estimateBackground(res.image)
    const dc = Math.hypot(next.color[0] - first.model.color[0], next.color[1] - first.model.color[1], next.color[2] - first.model.color[2])
    // A different colour on the border is the subject running off the frame, not more backdrop.
    if (dc > 90 || next.confidence < 0.5) break
    const again = cutOutPass(res.image, { ...options, model: next, tolerance: options.tolerance })
    if (again.removedFraction <= res.removedFraction) break
    res = { ...again, model: first.model, tolerance: first.tolerance }
  }
  return res
}

function cutOutPass(img: PixelImage, options: CutOutOptions): CutOutResult {
  const { width: w, height: h } = img
  const n = w * h
  const src = img.data
  const model = options.model ?? estimateBackground(img)
  const tol = options.tolerance ?? Math.max(26, Math.min(56, model.sigma * 3.5 + 18))
  const guard = Math.max(0, Math.floor(options.guard ?? (Math.min(w, h) < 128 ? 0 : Math.max(1, Math.round(Math.min(w, h) / 400)))))
  const shadows = options.shadows !== false
  const c = model.coeffs

  // --- classify every pixel against the local backdrop colour
  // cls: 0 subject, 1 backdrop, 2 clean darker tint of a saturated backdrop, 3 darker shade (needs a smooth path)
  const cls = new Uint8Array(n)
  const resid = new Float32Array(n)
  const tightShadow = Math.max(12, tol * 0.55)
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? (y / (h - 1)) * 2 - 1 : 0
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      const i = p * 4
      if (src[i + 3] < OPAQUE) {
        cls[p] = 1
        continue
      }
      const u = w > 1 ? (x / (w - 1)) * 2 - 1 : 0
      const uu = u * u
      const uv = u * v
      const vv = v * v
      const mr = c[0] + c[1] * u + c[2] * v + c[3] * uu + c[4] * uv + c[5] * vv
      const mg = c[6] + c[7] * u + c[8] * v + c[9] * uu + c[10] * uv + c[11] * vv
      const mb = c[12] + c[13] * u + c[14] * v + c[15] * uu + c[16] * uv + c[17] * vv
      const dr = src[i] - mr
      const dg = src[i + 1] - mg
      const db = src[i + 2] - mb
      const d = Math.sqrt(dr * dr + dg * dg + db * db)
      resid[p] = d
      if (d <= tol) {
        cls[p] = 1
        continue
      }
      if (!shadows) continue
      const mm = mr * mr + mg * mg + mb * mb
      if (mm < 900) continue
      const k = (src[i] * mr + src[i + 1] * mg + src[i + 2] * mb) / mm
      if (k >= 1.03 || k < 0.45) continue
      const er = src[i] - k * mr
      const eg = src[i + 1] - k * mg
      const eb = src[i + 2] - k * mb
      const e = Math.sqrt(er * er + eg * eg + eb * eb)
      const sat = Math.max(mr, mg, mb) - Math.min(mr, mg, mb)
      // The more saturated the key, the further its darker tints are from any neutral subject colour.
      if (sat >= 70 && k >= 0.5 && e <= Math.max(tightShadow, Math.min(26, sat * 0.12))) cls[p] = 2
      else if (e <= tol) cls[p] = 3
    }
  }

  // --- eroded flood mask (leak guard)
  let mask = new Uint8Array(n)
  for (let p = 0; p < n; p++) mask[p] = cls[p] === 1 || cls[p] === 2 ? 1 : 0
  const open = mask
  for (let g = 0; g < guard; g++) {
    const next = new Uint8Array(n)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x
        if (!mask[p]) continue
        if ((x > 0 && !mask[p - 1]) || (x < w - 1 && !mask[p + 1]) || (y > 0 && !mask[p - w]) || (y < h - 1 && !mask[p + w])) continue
        next[p] = 1
      }
    }
    mask = next
  }

  // --- flood from the border through the eroded mask
  const removed = new Uint8Array(n)
  const stack = new Int32Array(n)
  let sp = 0
  const seed = (p: number) => {
    if (mask[p] && !removed[p]) {
      removed[p] = 1
      stack[sp++] = p
    }
  }
  // After a ground shadow is lifted: continue through plain backdrop (class 1) on the un-eroded mask.
  const seedOpen = (p: number) => {
    if (cls[p] === 1 && !removed[p]) {
      removed[p] = 1
      stack[sp++] = p
    }
  }
  for (let x = 0; x < w; x++) {
    seed(x)
    seed((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    seed(y * w)
    seed(y * w + w - 1)
  }
  while (sp > 0) {
    const p = stack[--sp]
    const x = p % w
    if (x > 0) seed(p - 1)
    if (x < w - 1) seed(p + 1)
    if (p >= w) seed(p - w)
    if (p < n - w) seed(p + w)
  }

  // --- optional enclosed regions: tight match, minimum area, measured on the eroded mask
  if (options.holes) {
    const minArea = options.holeMinArea ?? Math.max(12, Math.round(n * 0.0004))
    const tight = tol * 0.7
    const seen = new Uint8Array(n)
    for (let start = 0; start < n; start++) {
      if (seen[start] || removed[start] || !mask[start] || cls[start] !== 1 || resid[start] > tight) continue
      const comp: number[] = [start]
      let q = 0
      seen[start] = 1
      while (q < comp.length) {
        const p = comp[q++]
        const x = p % w
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]
        for (const t of nb) {
          if (t >= 0 && !seen[t] && !removed[t] && mask[t] && cls[t] === 1 && resid[t] <= tight) {
            seen[t] = 1
            comp.push(t)
          }
        }
      }
      if (comp.length >= minArea) for (const p of comp) removed[p] = 1
    }
  }

  // --- grow back by the guard width, staying inside the un-eroded mask
  for (let g = 0; g < guard; g++) {
    const add: number[] = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x
        if (removed[p] || !open[p]) continue
        if ((x > 0 && removed[p - 1]) || (x < w - 1 && removed[p + 1]) || (y > 0 && removed[p - w]) || (y < h - 1 && removed[p + w])) add.push(p)
      }
    }
    if (add.length === 0) break
    for (const p of add) removed[p] = 1
  }

  // --- flat ground shadows (pixel art / cel styles draw the floor shadow as one flat darker blob
  // with a hard edge, so the smooth rule below cannot follow it, and on a neutral backdrop its
  // colour alone is indistinguishable from grey subject parts). A blob is taken as a shadow only
  // when it is a darker tint of the backdrop, uniform, touches the backdrop, is wide and low, and
  // lies at the bottom of what is left.
  if (shadows) {
    let top = h
    let bottom = -1
    for (let p = 0; p < n; p++) {
      if (removed[p]) continue
      const y = (p / w) | 0
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
    const floorLine = top + (bottom - top) * 0.72
    const seen = new Uint8Array(n)
    const minArea = Math.max(6, n * 0.0002)
    const flat = 6 + Math.min(4, model.sigma)
    const flat2 = flat * flat
    let reflood = false
    for (let start = 0; start < n; start++) {
      if (seen[start] || removed[start] || cls[start] < 2) continue
      const comp: number[] = [start]
      seen[start] = 1
      let q = 0
      let minX = w
      let maxX = -1
      let minY = h
      let maxY = -1
      let touches = false
      const i0 = start * 4
      while (q < comp.length) {
        const p = comp[q++]
        const x = p % w
        const y = (p - x) / w
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]
        for (const t of nb) {
          if (t < 0) continue
          if (removed[t]) {
            touches = true
            continue
          }
          if (seen[t] || cls[t] < 2) continue
          // uniform: every pixel stays close to the blob's first pixel
          const j = t * 4
          const dr = src[j] - src[i0]
          const dg = src[j + 1] - src[i0 + 1]
          const db = src[j + 2] - src[i0 + 2]
          if (dr * dr + dg * dg + db * db > flat2 * 4) continue
          seen[t] = 1
          comp.push(t)
        }
      }
      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      if (touches && comp.length >= minArea && bw >= bh * 2.2 && minY >= floorLine && comp.length >= bw * bh * 0.45) {
        for (const p of comp) {
          removed[p] = 1
          mask[p] = 1
          open[p] = 1
          stack[sp++] = p
        }
        reflood = true
      }
    }
    // The shadow often sealed a pocket of backdrop (between the feet): let the flood continue from it.
    if (reflood) {
      while (sp > 0) {
        const p = stack[--sp]
        const x = p % w
        if (x > 0) seedOpen(p - 1)
        if (x < w - 1) seedOpen(p + 1)
        if (p >= w) seedOpen(p - w)
        if (p < n - w) seedOpen(p + w)
      }
    }
  }

  // --- smooth continuation: keep going while the path has no edge, into (a) darker shades of the
  // backdrop (soft contact shadows) and (b) pixels a little beyond the tolerance (gradients, blotches
  // and vignettes the quadratic model does not capture). An edge — any subject outline — stops it.
  {
    const wide = Math.min(tol * 2.5, tol + 30)
    const step = 4 + Math.min(4, model.sigma)
    const step2 = step * step
    // On a neutral (grey/white) backdrop, a pixel beyond the tolerance is only taken when it differs
    // in brightness alone. A colour cast means subject: without this the walk crept across soft,
    // light-coloured edges (an orange robot's highlit head lost a bite, 2026-11-21 live test). On a
    // saturated key the cast of a glow or spill is the key's own hue, so the old rule stays there.
    const [kr, kg, kb] = model.color
    const neutralBackdrop = Math.max(kr, kg, kb) - Math.min(kr, kg, kb) < 40
    const MAX_CAST = 12
    sp = 0
    const trySmooth = (p: number, from: number) => {
      if (removed[p] || (cls[p] < 2 && resid[p] > wide)) return
      const i = p * 4
      const j = from * 4
      if (neutralBackdrop && cls[p] < 2) {
        const u = w > 1 ? ((p % w) / (w - 1)) * 2 - 1 : 0
        const v = h > 1 ? (((p / w) | 0) / (h - 1)) * 2 - 1 : 0
        const mr = c[0] + c[1] * u + c[2] * v + c[3] * u * u + c[4] * u * v + c[5] * v * v
        const mg = c[6] + c[7] * u + c[8] * v + c[9] * u * u + c[10] * u * v + c[11] * v * v
        const mb = c[12] + c[13] * u + c[14] * v + c[15] * u * u + c[16] * u * v + c[17] * v * v
        const rr = src[i] - mr
        const rg = src[i + 1] - mg
        const rb = src[i + 2] - mb
        const mean = (rr + rg + rb) / 3
        if (Math.hypot(rr - mean, rg - mean, rb - mean) > MAX_CAST) return
      }
      const dr = src[i] - src[j]
      const dg = src[i + 1] - src[j + 1]
      const db = src[i + 2] - src[j + 2]
      if (dr * dr + dg * dg + db * db > step2) return
      removed[p] = 1
      stack[sp++] = p
    }
    const expand = (p: number) => {
      const x = p % w
      if (x > 0) trySmooth(p - 1, p)
      if (x < w - 1) trySmooth(p + 1, p)
      if (p >= w) trySmooth(p - w, p)
      if (p < n - w) trySmooth(p + w, p)
    }
    for (let p = 0; p < n; p++) if (removed[p]) expand(p)
    while (sp > 0) expand(stack[--sp])
  }

  // --- peel backdrop-tinted halo rings
  const peelTol = tol * 2
  for (let pass = 0; pass < (options.peel ?? 0); pass++) {
    const kill: number[] = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x
        if (removed[p] || resid[p] > peelTol) continue
        if ((x > 0 && removed[p - 1]) || (x < w - 1 && removed[p + 1]) || (y > 0 && removed[p - w]) || (y < h - 1 && removed[p + w])) kill.push(p)
      }
    }
    if (kill.length === 0) break
    for (const p of kill) removed[p] = 1
  }

  // --- leftover scraps of backdrop
  if (options.dropScraps !== false && Math.min(w, h) >= 64) {
    const label = new Int32Array(n)
    const comps: Array<{ size: number; border: boolean; first: number }> = []
    for (let start = 0; start < n; start++) {
      if (removed[start] || label[start]) continue
      const id = comps.length + 1
      const info = { size: 0, border: false, first: start }
      sp = 0
      stack[sp++] = start
      label[start] = id
      while (sp > 0) {
        const p = stack[--sp]
        info.size++
        const x = p % w
        const y = (p - x) / w
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) info.border = true
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy
          if (ny < 0 || ny >= h) continue
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            if (nx < 0 || nx >= w) continue
            const t = ny * w + nx
            if (!removed[t] && !label[t]) {
              label[t] = id
              stack[sp++] = t
            }
          }
        }
      }
      comps.push(info)
    }
    let largest = 0
    for (const cp of comps) largest = Math.max(largest, cp.size)
    const speck = n * 0.0003
    const drop = comps.map(cp => cp.size < largest && (cp.size < speck || (cp.border && cp.size < largest * 0.1)))
    if (drop.some(Boolean)) for (let p = 0; p < n; p++) if (label[p] && drop[label[p] - 1]) removed[p] = 1
  }

  const out = cloneImage(img)
  const d = out.data
  let count = 0
  for (let p = 0; p < n; p++) {
    if (!removed[p]) continue
    count++
    const i = p * 4
    d[i] = 0
    d[i + 1] = 0
    d[i + 2] = 0
    d[i + 3] = 0
  }
  return { image: out, model, tolerance: tol, removedFraction: count / n }
}

/**
 * For glows and VFX rendered on black: brightness becomes alpha and the colour is un-premultiplied,
 * so the effect composites correctly over anything (alpha = max(r,g,b)). Pixels darker than `floor` vanish.
 */
export function blackToAlpha(img: PixelImage, floor = 8): PixelImage {
  const out = cloneImage(img)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    const m = Math.max(d[i], d[i + 1], d[i + 2])
    if (m <= floor || d[i + 3] === 0) {
      d[i] = 0
      d[i + 1] = 0
      d[i + 2] = 0
      d[i + 3] = 0
      continue
    }
    const k = 255 / m
    d[i] = Math.round(d[i] * k)
    d[i + 1] = Math.round(d[i + 1] * k)
    d[i + 2] = Math.round(d[i + 2] * k)
    d[i + 3] = Math.round((d[i + 3] * m) / 255)
  }
  return out
}

/** Binarise alpha: >= threshold -> 255, else fully transparent (RGB zeroed). */
export function alphaThreshold(img: PixelImage, threshold = OPAQUE): PixelImage {
  const out = cloneImage(img)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] >= threshold) d[i + 3] = 255
    else {
      d[i] = 0
      d[i + 1] = 0
      d[i + 2] = 0
      d[i + 3] = 0
    }
  }
  return out
}

/**
 * Remove opaque islands (8-connected) smaller than `minSize` pixels. With `fillHoles`, also fill
 * transparent pinholes (4-connected, not touching the border) smaller than `minSize` using a neighbouring colour.
 */
export function despeckle(img: PixelImage, minSize = 4, options: { fillHoles?: boolean } = {}): PixelImage {
  const { width: w, height: h } = img
  const out = cloneImage(img)
  const d = out.data
  const n = w * h
  const visited = new Uint8Array(n)
  const stack = new Int32Array(n)
  const isOpaque = (p: number) => d[p * 4 + 3] >= OPAQUE

  for (let start = 0; start < n; start++) {
    if (visited[start] || !isOpaque(start)) continue
    const comp: number[] = []
    let sp = 0
    stack[sp++] = start
    visited[start] = 1
    while (sp > 0) {
      const p = stack[--sp]
      comp.push(p)
      const x = p % w
      const y = (p - x) / w
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const q = ny * w + nx
          if (!visited[q] && isOpaque(q)) {
            visited[q] = 1
            stack[sp++] = q
          }
        }
      }
    }
    if (comp.length < minSize) {
      for (const p of comp) {
        const i = p * 4
        d[i] = 0
        d[i + 1] = 0
        d[i + 2] = 0
        d[i + 3] = 0
      }
    }
  }

  if (options.fillHoles) {
    visited.fill(0)
    for (let start = 0; start < n; start++) {
      if (visited[start] || isOpaque(start)) continue
      const comp: number[] = []
      let touchesBorder = false
      let sp = 0
      stack[sp++] = start
      visited[start] = 1
      while (sp > 0) {
        const p = stack[--sp]
        comp.push(p)
        const x = p % w
        const y = (p - x) / w
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesBorder = true
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]
        for (const q of nb) {
          if (q >= 0 && !visited[q] && !isOpaque(q)) {
            visited[q] = 1
            stack[sp++] = q
          }
        }
      }
      if (!touchesBorder && comp.length < minSize) {
        // Fill from the first opaque 4-neighbour found; repeat until the hole is closed.
        let pending = comp
        let guard = 0
        while (pending.length > 0 && guard++ < minSize + 2) {
          const next: number[] = []
          const fills: Array<[number, number]> = []
          for (const p of pending) {
            const x = p % w
            const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]
            const from = nb.find(q => q >= 0 && isOpaque(q))
            if (from === undefined) next.push(p)
            else fills.push([p, from])
          }
          for (const [p, from] of fills) {
            d[p * 4] = d[from * 4]
            d[p * 4 + 1] = d[from * 4 + 1]
            d[p * 4 + 2] = d[from * 4 + 2]
            d[p * 4 + 3] = 255
          }
          pending = next
        }
      }
    }
  }
  return out
}

/**
 * Halo removal for anti-aliased (non-pixel) art after background removal.
 * Each opaque pixel touching transparency is treated as a blend of the background colour and the
 * neighbouring colour furthest from the background; its alpha becomes the blend factor and its
 * colour is un-mixed, so no background-coloured fringe survives on any new backdrop.
 */
export function defringe(img: PixelImage, background: RGB | BackgroundModel): PixelImage {
  const { width: w, height: h } = img
  const out = cloneImage(img)
  const src = img.data
  const d = out.data
  const model = Array.isArray(background) ? null : background
  let [br, bgG, bb] = model ? model.color : (background as RGB)
  const local = [0, 0, 0]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      const i = p * 4
      if (src[i + 3] < OPAQUE) continue
      if (model) {
        // only edge candidates need the local backdrop colour
        const nearEdge =
          (x > 0 && src[i - 1] < OPAQUE) || (x < w - 1 && src[i + 7] < OPAQUE) || (y > 0 && src[i - w * 4 + 3] < OPAQUE) || (y < h - 1 && src[i + w * 4 + 3] < OPAQUE) ||
          (x > 0 && y > 0 && src[i - w * 4 - 1] < OPAQUE) || (x < w - 1 && y > 0 && src[i - w * 4 + 7] < OPAQUE) ||
          (x > 0 && y < h - 1 && src[i + w * 4 - 1] < OPAQUE) || (x < w - 1 && y < h - 1 && src[i + w * 4 + 7] < OPAQUE)
        if (!nearEdge) continue
        backgroundColorAt(model, x, y, local)
        br = local[0]
        bgG = local[1]
        bb = local[2]
      }
      let edge = false
      let maxD = -1
      let fr = 0
      let fg = 0
      let fb = 0
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const j = (ny * w + nx) * 4
          if (src[j + 3] < OPAQUE) {
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) edge = true
            continue
          }
          const dr = src[j] - br
          const dg = src[j + 1] - bgG
          const db = src[j + 2] - bb
          const dist = dr * dr + dg * dg + db * db
          if (dist > maxD) {
            maxD = dist
            fr = dr
            fg = dg
            fb = db
          }
        }
      }
      if (!edge || maxD < 64) continue
      const pr = src[i] - br
      const pg = src[i + 1] - bgG
      const pb = src[i + 2] - bb
      let a = (pr * fr + pg * fg + pb * fb) / maxD
      if (a >= 0.98) continue
      if (a < 0.04) {
        d[i] = 0
        d[i + 1] = 0
        d[i + 2] = 0
        d[i + 3] = 0
        continue
      }
      a = Math.max(a, 0.04)
      d[i] = br + pr / a
      d[i + 1] = bgG + pg / a
      d[i + 2] = bb + pb / a
      d[i + 3] = Math.round((src[i + 3] * a))
    }
  }
  return out
}

/**
 * Peel background-tinted edge pixels: an opaque pixel touching transparency (4-neighbour) whose
 * colour is within `tolerance` of the background is removed. Repeats `passes` times, so at most
 * `passes` pixels are taken off any edge. This is the halo fix for pixel art, where blurry source
 * edges turn into a ring of pale pixels after downscaling.
 */
export function peelFringe(
  img: PixelImage,
  background: RGB,
  options: { tolerance?: number; passes?: number; shadowTolerance?: number } = {},
): PixelImage {
  const { width: w, height: h } = img
  const tol = options.tolerance ?? 96
  const tol2 = tol * tol
  const dist = backgroundDistance(background, options.shadowTolerance ?? 0)
  let cur = cloneImage(img)
  for (let pass = 0; pass < (options.passes ?? 1); pass++) {
    const s = cur.data
    const kill: number[] = []
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        if (s[i + 3] < OPAQUE) continue
        const edge =
          x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
          s[i - 4 + 3] < OPAQUE || s[i + 4 + 3] < OPAQUE || s[i - w * 4 + 3] < OPAQUE || s[i + w * 4 + 3] < OPAQUE
        if (edge && dist(s[i], s[i + 1], s[i + 2]) <= tol2) kill.push(i)
      }
    }
    if (kill.length === 0) break
    for (const i of kill) {
      s[i] = 0
      s[i + 1] = 0
      s[i + 2] = 0
      s[i + 3] = 0
    }
  }
  return cur
}

/** Shrink the opaque area by `pixels` (4-neighbour erosion). A blunt but reliable halo remover. */
export function erodeAlpha(img: PixelImage, pixels = 1): PixelImage {
  let cur = cloneImage(img)
  const { width: w, height: h } = img
  for (let n = 0; n < pixels; n++) {
    const next = cloneImage(cur)
    const s = cur.data
    const d = next.data
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        if (s[i + 3] < OPAQUE) continue
        const clear =
          (x > 0 && s[i - 4 + 3] < OPAQUE) ||
          (x < w - 1 && s[i + 4 + 3] < OPAQUE) ||
          (y > 0 && s[i - w * 4 + 3] < OPAQUE) ||
          (y < h - 1 && s[i + w * 4 + 3] < OPAQUE)
        if (clear) {
          d[i] = 0
          d[i + 1] = 0
          d[i + 2] = 0
          d[i + 3] = 0
        }
      }
    }
    cur = next
  }
  return cur
}

// ---------------------------------------------------------------------------
// Pixelate
// ---------------------------------------------------------------------------

/**
 * Downscale to exactly targetWidth × targetHeight by block sampling.
 *  - dominant: most common colour among the block's opaque pixels (crisp; default)
 *  - center:   the block's centre pixel
 *  - average:  box filter (soft)
 * A block that is more than half transparent becomes fully transparent; otherwise alpha is 255
 * (average keeps the mean alpha).
 */
export function pixelate(
  img: PixelImage,
  targetWidth: number,
  targetHeight: number,
  mode: PixelSampleMode = 'dominant',
): PixelImage {
  const { data: s, width: w, height: h } = img
  const tw = Math.max(1, Math.round(targetWidth))
  const th = Math.max(1, Math.round(targetHeight))
  const out = createImage(tw, th)
  const d = out.data
  const counts = new Uint32Array(4096)
  const sumR = new Uint32Array(4096)
  const sumG = new Uint32Array(4096)
  const sumB = new Uint32Array(4096)
  const touched = new Uint16Array(4096)

  for (let ty = 0; ty < th; ty++) {
    const y0 = Math.min(h - 1, Math.floor((ty * h) / th))
    const y1 = Math.min(h, Math.max(y0 + 1, Math.floor(((ty + 1) * h) / th)))
    for (let tx = 0; tx < tw; tx++) {
      const x0 = Math.min(w - 1, Math.floor((tx * w) / tw))
      const x1 = Math.min(w, Math.max(x0 + 1, Math.floor(((tx + 1) * w) / tw)))
      const o = (ty * tw + tx) * 4

      if (mode === 'center') {
        const i = (((y0 + y1) >> 1) * w + ((x0 + x1) >> 1)) * 4
        if (s[i + 3] >= OPAQUE) {
          d[o] = s[i]
          d[o + 1] = s[i + 1]
          d[o + 2] = s[i + 2]
          d[o + 3] = 255
        }
        continue
      }

      const total = (x1 - x0) * (y1 - y0)
      let opaque = 0
      if (mode === 'average') {
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        for (let y = y0; y < y1; y++) {
          let i = (y * w + x0) * 4
          for (let x = x0; x < x1; x++, i += 4) {
            const al = s[i + 3]
            a += al
            if (al > 0) {
              r += s[i] * al
              g += s[i + 1] * al
              b += s[i + 2] * al
              opaque++
            }
          }
        }
        if (a > 0) {
          d[o] = Math.round(r / a)
          d[o + 1] = Math.round(g / a)
          d[o + 2] = Math.round(b / a)
          d[o + 3] = Math.round(a / total)
        }
        continue
      }

      // dominant
      let nt = 0
      for (let y = y0; y < y1; y++) {
        let i = (y * w + x0) * 4
        for (let x = x0; x < x1; x++, i += 4) {
          if (s[i + 3] < OPAQUE) continue
          opaque++
          const k = ((s[i] >> 4) << 8) | ((s[i + 1] >> 4) << 4) | (s[i + 2] >> 4)
          if (counts[k]++ === 0) touched[nt++] = k
          sumR[k] += s[i]
          sumG[k] += s[i + 1]
          sumB[k] += s[i + 2]
        }
      }
      let best = -1
      let bestCount = 0
      for (let t = 0; t < nt; t++) {
        const k = touched[t]
        // Ties resolve to the lowest bucket key so the result does not depend on scan order.
        if (counts[k] > bestCount || (counts[k] === bestCount && k < best)) {
          bestCount = counts[k]
          best = k
        }
      }
      if (best >= 0 && opaque * 2 >= total) {
        d[o] = Math.round(sumR[best] / bestCount)
        d[o + 1] = Math.round(sumG[best] / bestCount)
        d[o + 2] = Math.round(sumB[best] / bestCount)
        d[o + 3] = 255
      }
      for (let t = 0; t < nt; t++) {
        const k = touched[t]
        counts[k] = 0
        sumR[k] = 0
        sumG[k] = 0
        sumB[k] = 0
      }
    }
  }
  return out
}

export interface PixelGridDetection {
  /** Estimated size in source pixels of one art pixel. */
  cellWidth: number
  cellHeight: number
  /** Estimated grid resolution of the whole image. */
  cols: number
  rows: number
  /** 0..1. Below ~0.35 treat the result as a guess. */
  confidence: number
}

function edgeProfile(img: PixelImage, horizontal: boolean): Float64Array {
  const { data: s, width: w, height: h } = img
  const len = horizontal ? w : h
  const other = horizontal ? h : w
  const prof = new Float64Array(len)
  const step = Math.max(1, Math.floor(other / 256))
  for (let o = 0; o < other; o += step) {
    for (let p = 1; p < len; p++) {
      const i = horizontal ? (o * w + p) * 4 : (p * w + o) * 4
      const j = horizontal ? i - 4 : i - w * 4
      const da = Math.abs(s[i + 3] - s[j + 3])
      prof[p] += Math.abs(s[i] - s[j]) + Math.abs(s[i + 1] - s[j + 1]) + Math.abs(s[i + 2] - s[j + 2]) + da
    }
  }
  return prof
}

function bestPeriod(prof: Float64Array, minCells: number, maxCells: number): { period: number; score: number } {
  const len = prof.length
  let mean = 0
  for (let i = 1; i < len; i++) mean += prof[i]
  mean /= Math.max(1, len - 1)
  if (mean <= 0) return { period: 0, score: 0 }
  const results: Array<{ period: number; score: number }> = []
  let maxScore = 0
  for (let n4 = minCells * 4; n4 <= maxCells * 4; n4++) {
    const period = (len * 4) / n4
    if (period < 2) break
    let best = 0
    const offsets = Math.ceil(period)
    for (let off = 0; off < offsets; off++) {
      let sum = 0
      let cnt = 0
      for (let pos = off; pos < len; pos += period) {
        const p = Math.round(pos)
        if (p < 1 || p >= len) continue
        sum += prof[p]
        cnt++
      }
      if (cnt > 2) {
        const sc = sum / cnt / mean
        if (sc > best) best = sc
      }
    }
    results.push({ period, score: best })
    if (best > maxScore) maxScore = best
  }
  // Multiples of the true period score just as high; take the smallest period close to the best.
  let pick = { period: 0, score: 0 }
  for (const r of results) {
    if (r.score >= maxScore * 0.85 && (pick.period === 0 || r.period < pick.period)) pick = r
  }
  // Refine to the best score in the neighbourhood of the pick.
  for (const r of results) {
    if (Math.abs(r.period - pick.period) <= pick.period * 0.06 && r.score > pick.score) pick = r
  }
  return pick
}

/**
 * Best-effort estimate of the art-pixel grid in an upscaled / AI-generated pixel art image, by
 * finding the period at which colour edges line up. AI "pixel art" rarely has a consistent grid,
 * so check `confidence` and fall back to a fixed target size.
 */
export function detectPixelGrid(img: PixelImage, options: { minCells?: number; maxCells?: number } = {}): PixelGridDetection {
  const minCells = options.minCells ?? 8
  const maxCells = options.maxCells ?? 256
  const px = bestPeriod(edgeProfile(img, true), minCells, Math.min(maxCells, img.width / 2))
  const py = bestPeriod(edgeProfile(img, false), minCells, Math.min(maxCells, img.height / 2))
  if (px.period === 0 || py.period === 0) {
    return { cellWidth: 1, cellHeight: 1, cols: img.width, rows: img.height, confidence: 0 }
  }
  const agree = Math.min(px.period, py.period) / Math.max(px.period, py.period)
  const score = Math.min(px.score, py.score)
  let confidence = Math.max(0, Math.min(1, 1 - 1.5 / Math.max(1.5, score)))
  if (agree < 0.9) confidence *= agree * 0.5
  return {
    cellWidth: px.period,
    cellHeight: py.period,
    cols: Math.max(1, Math.round(img.width / px.period)),
    rows: Math.max(1, Math.round(img.height / py.period)),
    confidence,
  }
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

/** Number of distinct colours among opaque pixels. */
export function countColors(img: PixelImage): number {
  const seen = new Set<number>()
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] >= OPAQUE) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])
  }
  return seen.size
}

/** Exact distinct opaque colours, most used first; null when there are more than `limit`. */
function exactColors(img: PixelImage, limit: number): RGB[] | null {
  const counts = new Map<number, number>()
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < OPAQUE) continue
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
    const c = counts.get(k)
    if (c === undefined) {
      if (counts.size >= limit) return null
      counts.set(k, 1)
    } else counts.set(k, c + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([k]) => [(k >> 16) & 255, (k >> 8) & 255, k & 255] as RGB)
}

interface Bin {
  r: number
  g: number
  b: number
  n: number
}

function histogram(img: PixelImage): Bin[] {
  const d = img.data
  const n = new Uint32Array(32768)
  const r = new Float64Array(32768)
  const g = new Float64Array(32768)
  const b = new Float64Array(32768)
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < OPAQUE) continue
    const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)
    n[k]++
    r[k] += d[i]
    g[k] += d[i + 1]
    b[k] += d[i + 2]
  }
  const bins: Bin[] = []
  for (let k = 0; k < 32768; k++) {
    // Weight by count^0.6 rather than count: small but distinct colours (skin, eyes, a gem) must not be
    // out-voted by many near-identical shades of the dominant material.
    if (n[k] > 0) bins.push({ r: r[k] / n[k], g: g[k] / n[k], b: b[k] / n[k], n: Math.pow(n[k], 0.6) })
  }
  return bins
}

function medianCut(bins: Bin[], maxColors: number): RGB[] {
  interface Box {
    bins: Bin[]
    axis: 0 | 1 | 2
    spread: number
  }
  const measure = (list: Bin[]): Box => {
    let n = 0
    const mean = [0, 0, 0]
    for (const q of list) {
      n += q.n
      mean[0] += q.r * q.n
      mean[1] += q.g * q.n
      mean[2] += q.b * q.n
    }
    mean[0] /= n
    mean[1] /= n
    mean[2] /= n
    const v = [0, 0, 0]
    for (const q of list) {
      v[0] += (q.r - mean[0]) ** 2 * q.n
      v[1] += (q.g - mean[1]) ** 2 * q.n
      v[2] += (q.b - mean[2]) ** 2 * q.n
    }
    // Green weighted slightly higher, blue lower — rough luminance sensitivity.
    v[0] *= 0.9
    v[1] *= 1.2
    v[2] *= 0.7
    const axis = v[0] >= v[1] && v[0] >= v[2] ? 0 : v[1] >= v[2] ? 1 : 2
    return { bins: list, axis, spread: list.length > 1 ? v[axis] : 0 }
  }
  const boxes: Box[] = [measure(bins)]
  while (boxes.length < maxColors) {
    let bi = -1
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].spread > 0 && (bi < 0 || boxes[i].spread > boxes[bi].spread)) bi = i
    }
    if (bi < 0) break
    const box = boxes[bi]
    const key = box.axis === 0 ? (q: Bin) => q.r : box.axis === 1 ? (q: Bin) => q.g : (q: Bin) => q.b
    const sorted = box.bins.slice().sort((a, c) => key(a) - key(c) || a.r - c.r || a.g - c.g || a.b - c.b)
    // Split at the weighted mean along the axis (keeps small distinct colour groups better than the median).
    let n = 0
    let m = 0
    for (const q of sorted) {
      n += q.n
      m += key(q) * q.n
    }
    m /= n
    let cut = sorted.findIndex(q => key(q) > m)
    if (cut <= 0) cut = 1
    if (cut >= sorted.length) cut = sorted.length - 1
    boxes.splice(bi, 1, measure(sorted.slice(0, cut)), measure(sorted.slice(cut)))
  }
  return boxes.map(box => {
    let n = 0
    let r = 0
    let g = 0
    let b = 0
    for (const q of box.bins) {
      n += q.n
      r += q.r * q.n
      g += q.g * q.n
      b += q.b * q.n
    }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)] as RGB
  })
}

function kMeansRefine(bins: Bin[], palette: RGB[], iterations: number): RGB[] {
  const k = palette.length
  if (k === 0 || bins.length <= k) return palette
  const binLab = new Float64Array(bins.length * 3)
  for (let i = 0; i < bins.length; i++) {
    rgbToOklab(Math.round(bins[i].r), Math.round(bins[i].g), Math.round(bins[i].b), binLab, i * 3)
  }
  let cur = palette.map(c => [c[0], c[1], c[2]] as RGB)
  const lab = new Float64Array(k * 3)
  for (let it = 0; it < iterations; it++) {
    for (let c = 0; c < k; c++) rgbToOklab(cur[c][0], cur[c][1], cur[c][2], lab, c * 3)
    const sum = new Float64Array(k * 4)
    for (let i = 0; i < bins.length; i++) {
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < k; c++) {
        const dl = lab[c * 3] - binLab[i * 3]
        const da = lab[c * 3 + 1] - binLab[i * 3 + 1]
        const db = lab[c * 3 + 2] - binLab[i * 3 + 2]
        const dist = dl * dl + da * da + db * db
        if (dist < bestD) {
          bestD = dist
          best = c
        }
      }
      const q = bins[i]
      sum[best * 4] += q.r * q.n
      sum[best * 4 + 1] += q.g * q.n
      sum[best * 4 + 2] += q.b * q.n
      sum[best * 4 + 3] += q.n
    }
    let moved = false
    cur = cur.map((c, ci) => {
      const n = sum[ci * 4 + 3]
      if (n === 0) return c
      const next: RGB = [Math.round(sum[ci * 4] / n), Math.round(sum[ci * 4 + 1] / n), Math.round(sum[ci * 4 + 2] / n)]
      if (next[0] !== c[0] || next[1] !== c[1] || next[2] !== c[2]) moved = true
      return next
    })
    if (!moved) break
  }
  return cur
}

const luma = (c: RGB) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]

function dedupe(palette: RGB[]): RGB[] {
  const seen = new Set<number>()
  const out: RGB[] = []
  for (const c of palette) {
    const k = (c[0] << 16) | (c[1] << 8) | c[2]
    if (!seen.has(k)) {
      seen.add(k)
      out.push(c)
    }
  }
  return out
}

/**
 * The image's palette: its exact distinct opaque colours when there are at most `maxColors`
 * (most used first), otherwise the best `maxColors` (median cut + k-means refine, dark to light).
 */
export function extractPalette(img: PixelImage, maxColors = 16): RGB[] {
  const n = Math.max(1, Math.floor(maxColors))
  const exact = exactColors(img, n)
  if (exact) return exact
  const bins = histogram(img)
  if (bins.length === 0) return []
  const refined = kMeansRefine(bins, medianCut(bins, n), 8)
  return dedupe(refined).sort((a, b) => luma(a) - luma(b) || a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
}

const BAYER2 = [0, 2, 3, 1]
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30,
  54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23,
  61, 29, 53, 21,
]

export interface MapOptions {
  dither?: DitherMode
  /** 0..1. Scales the dither amplitude / diffused error. Default 0.5. */
  strength?: number
}

/**
 * Replace every opaque pixel with its nearest palette colour (Oklab distance), optionally dithered.
 * Transparent pixels are untouched; alpha is preserved.
 */
export function mapToPalette(img: PixelImage, palette: RGB[], options: MapOptions = {}): PixelImage {
  const out = cloneImage(img)
  if (palette.length === 0) return out
  const { width: w, height: h } = img
  const d = out.data
  const dither = options.dither ?? 'none'
  const strength = Math.max(0, Math.min(1, options.strength ?? 0.5))
  const nearest = createNearestMatcher(palette, w * h)

  if (dither === 'floyd-steinberg' && strength > 0) {
    const err = new Float32Array(w * h * 3)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x
        const i = p * 4
        if (d[i + 3] < OPAQUE) continue
        const r = clamp255(d[i] + err[p * 3])
        const g = clamp255(d[i + 1] + err[p * 3 + 1])
        const b = clamp255(d[i + 2] + err[p * 3 + 2])
        const c = palette[nearest(r, g, b)]
        d[i] = c[0]
        d[i + 1] = c[1]
        d[i + 2] = c[2]
        const er = (r - c[0]) * strength
        const eg = (g - c[1]) * strength
        const eb = (b - c[2]) * strength
        const spread = (q: number, f: number) => {
          err[q * 3] += er * f
          err[q * 3 + 1] += eg * f
          err[q * 3 + 2] += eb * f
        }
        if (x < w - 1) spread(p + 1, 7 / 16)
        if (y < h - 1) {
          if (x > 0) spread(p + w - 1, 3 / 16)
          spread(p + w, 5 / 16)
          if (x < w - 1) spread(p + w + 1, 1 / 16)
        }
      }
    }
    return out
  }

  let matrix: number[] | null = null
  let size = 1
  if (strength > 0) {
    if (dither === 'bayer2') [matrix, size] = [BAYER2, 2]
    else if (dither === 'bayer4') [matrix, size] = [BAYER4, 4]
    else if (dither === 'bayer8') [matrix, size] = [BAYER8, 8]
  }
  // Amplitude ~ the typical gap between palette colours along one channel.
  const amp = matrix ? (255 / Math.max(1, Math.cbrt(palette.length))) * strength : 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (d[i + 3] < OPAQUE) continue
      let r = d[i]
      let g = d[i + 1]
      let b = d[i + 2]
      if (matrix) {
        const t = ((matrix[(y % size) * size + (x % size)] + 0.5) / (size * size) - 0.5) * amp
        r = clamp255(r + t)
        g = clamp255(g + t)
        b = clamp255(b + t)
      }
      const c = palette[nearest(r, g, b)]
      d[i] = c[0]
      d[i + 1] = c[1]
      d[i + 2] = c[2]
    }
  }
  return out
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
}

/** Reduce to at most `maxColors` colours chosen from the image itself. Returns the image and the palette used. */
export function quantize(img: PixelImage, maxColors: number, options: MapOptions = {}): { image: PixelImage; palette: RGB[] } {
  const palette = extractPalette(img, maxColors)
  return { image: mapToPalette(img, palette, options), palette }
}

/** Snap every channel to `bits` bits (5 = 15-bit colour). Alpha untouched. */
export function reduceBitDepth(img: PixelImage, bits: number): PixelImage {
  const out = cloneImage(img)
  const lut = new Uint8Array(256)
  for (let i = 0; i < 256; i++) lut[i] = snapBitDepth(i, bits)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]]
    d[i + 1] = lut[d[i + 1]]
    d[i + 2] = lut[d[i + 2]]
  }
  return out
}

// ---------------------------------------------------------------------------
// Shape
// ---------------------------------------------------------------------------

/**
 * 1px outline in `color`.
 *  - outer: transparent pixels 4-adjacent to the sprite are filled. The canvas grows by 1px on
 *           every side so the outline is never clipped (pass expand:false to keep the size).
 *  - inner: the sprite's own edge pixels (4-adjacent to transparency or the image border) are recoloured.
 */
export function outline(
  img: PixelImage,
  options: { mode?: 'outer' | 'inner'; color?: RGB; expand?: boolean } = {},
): PixelImage {
  const mode = options.mode ?? 'outer'
  const color = options.color ?? [0, 0, 0]
  const expand = mode === 'outer' && options.expand !== false
  const src = expand ? padToSize(img, img.width + 2, img.height + 2) : img
  const { width: w, height: h } = src
  const s = src.data
  const out = cloneImage(src)
  const d = out.data
  const opaqueAt = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && s[(y * w + x) * 4 + 3] >= OPAQUE
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const self = s[i + 3] >= OPAQUE
      const n = opaqueAt(x - 1, y) || opaqueAt(x + 1, y) || opaqueAt(x, y - 1) || opaqueAt(x, y + 1)
      const all = opaqueAt(x - 1, y) && opaqueAt(x + 1, y) && opaqueAt(x, y - 1) && opaqueAt(x, y + 1)
      if ((mode === 'outer' && !self && n) || (mode === 'inner' && self && !all)) {
        d[i] = color[0]
        d[i + 1] = color[1]
        d[i + 2] = color[2]
        d[i + 3] = 255
      }
    }
  }
  return out
}

/** Bounding box of pixels with alpha >= threshold; null when the image is empty. */
export function getContentBounds(img: PixelImage, threshold = OPAQUE): Rect | null {
  const { data: d, width: w, height: h } = img
  let minX = w
  let minY = h
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] >= threshold) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

/** Crop to the content bounds plus `padding` transparent pixels on every side. An empty image is returned unchanged. */
export function trim(img: PixelImage, padding = 0, threshold = OPAQUE): PixelImage {
  const b = getContentBounds(img, threshold)
  if (!b) return cloneImage(img)
  return crop(img, { x: b.x - padding, y: b.y - padding, width: b.width + padding * 2, height: b.height + padding * 2 })
}

export type Anchor = 'center' | 'top-left' | 'bottom'

/** Place the image on a transparent width×height canvas. Larger sources are clipped. */
export function padToSize(img: PixelImage, width: number, height: number, anchor: Anchor = 'center'): PixelImage {
  const out = createImage(width, height)
  const dx = anchor === 'top-left' ? 0 : Math.floor((out.width - img.width) / 2)
  const dy = anchor === 'top-left' ? 0 : anchor === 'bottom' ? out.height - img.height : Math.floor((out.height - img.height) / 2)
  blit(img, out, 0, 0, dx, dy, img.width, img.height)
  return out
}

export function nextPowerOfTwo(n: number): number {
  let p = 1
  while (p < n) p *= 2
  return p
}

/** Pad to the next power of two on each axis (`square` forces width === height). */
export function padToPowerOfTwo(img: PixelImage, options: { square?: boolean; anchor?: Anchor } = {}): PixelImage {
  let w = nextPowerOfTwo(img.width)
  let h = nextPowerOfTwo(img.height)
  if (options.square) w = h = Math.max(w, h)
  if (w === img.width && h === img.height) return cloneImage(img)
  return padToSize(img, w, h, options.anchor ?? 'center')
}

/** Integer nearest-neighbour upscale. Factors < 1 or non-integers are floored to at least 1. */
export function upscaleNearest(img: PixelImage, factor: number): PixelImage {
  const f = Math.max(1, Math.floor(factor))
  if (f === 1) return cloneImage(img)
  const { width: w, height: h } = img
  const out = createImage(w * f, h * f)
  // A Uint32 view needs 4-byte alignment; copy when the source is an unaligned subarray.
  const aligned = img.data.byteOffset % 4 === 0 ? img.data : new Uint8ClampedArray(img.data)
  const s32 = new Uint32Array(aligned.buffer, aligned.byteOffset, w * h)
  const d32 = new Uint32Array(out.data.buffer)
  const ow = w * f
  for (let y = 0; y < h; y++) {
    const rowStart = y * f * ow
    for (let x = 0; x < w; x++) {
      const v = s32[y * w + x]
      const o = rowStart + x * f
      for (let k = 0; k < f; k++) d32[o + k] = v
    }
    for (let k = 1; k < f; k++) d32.copyWithin(rowStart + k * ow, rowStart, rowStart + ow)
  }
  return out
}

export function flipHorizontal(img: PixelImage): PixelImage {
  const { width: w, height: h } = img
  const out = createImage(w, h)
  const s = img.data
  const d = out.data
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const o = (y * w + (w - 1 - x)) * 4
      d[o] = s[i]
      d[o + 1] = s[i + 1]
      d[o + 2] = s[i + 2]
      d[o + 3] = s[i + 3]
    }
  }
  return out
}

export function flipVertical(img: PixelImage): PixelImage {
  const { width: w, height: h } = img
  const out = createImage(w, h)
  for (let y = 0; y < h; y++) {
    out.data.set(img.data.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4)
  }
  return out
}

// ---------------------------------------------------------------------------
// Tiling
// ---------------------------------------------------------------------------

export interface SeamError {
  /** Mean per-channel difference across the left/right wrap. */
  horizontal: number
  /** Mean per-channel difference across the top/bottom wrap. */
  vertical: number
  /** Mean per-channel difference between neighbouring pixels inside the image (the "normal" amount of change). */
  baseline: number
  /** max(horizontal, vertical) / baseline. ~1 = tiles seamlessly; > 2 = visible seam. */
  score: number
}

/** How visible the seam is when the image is tiled. */
export function seamError(img: PixelImage): SeamError {
  const { data: d, width: w, height: h } = img
  const diff = (i: number, j: number) =>
    (Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) + Math.abs(d[i + 3] - d[j + 3])) / 4
  let hz = 0
  for (let y = 0; y < h; y++) hz += diff((y * w + w - 1) * 4, y * w * 4)
  hz /= h
  let vt = 0
  for (let x = 0; x < w; x++) vt += diff(((h - 1) * w + x) * 4, x * 4)
  vt /= w
  let base = 0
  let n = 0
  const step = Math.max(1, Math.floor(Math.min(w, h) / 64))
  for (let y = 0; y < h; y += 1) {
    for (let x = step; x < w; x += step) {
      base += diff((y * w + x) * 4, (y * w + x - 1) * 4)
      n++
    }
  }
  for (let x = 0; x < w; x += 1) {
    for (let y = step; y < h; y += step) {
      base += diff((y * w + x) * 4, ((y - 1) * w + x) * 4)
      n++
    }
  }
  base = n > 0 ? base / n : 0
  return { horizontal: hz, vertical: vt, baseline: base, score: Math.max(hz, vt) / Math.max(base, 0.5) }
}

function seamlessAxis(img: PixelImage, horizontal: boolean, blend: number): PixelImage {
  const { width: w, height: h } = img
  const out = createImage(w, h)
  const s = img.data
  const d = out.data
  const len = horizontal ? w : h
  const half = Math.floor(len / 2)
  const band = Math.max(1, blend * half)
  const weights = new Float64Array(len)
  for (let p = 0; p < len; p++) {
    // Distance (in pixels) to the nearest tile edge, measured from the pixel centre.
    const dist = Math.min(p, len - 1 - p) + 0.5
    const t = Math.min(1, dist / band)
    weights[p] = len < 2 ? 1 : t * t * (3 - 2 * t)
  }
  // The outermost pixels come entirely from the shifted copy so the wrap is exact.
  if (len >= 2) {
    weights[0] = 0
    weights[len - 1] = 0
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = horizontal ? x : y
      const wt = weights[p]
      const i = (y * w + x) * 4
      const sx = horizontal ? (x + half) % w : x
      const sy = horizontal ? y : (y + half) % h
      const j = (sy * w + sx) * 4
      for (let c = 0; c < 4; c++) d[i + c] = s[i + c] * wt + s[j + c] * (1 - wt)
    }
  }
  return out
}

/**
 * Make an image tile seamlessly without a model: for each axis, cross-fade the original with a
 * half-offset copy so the tile's edges come from the (continuous) middle of the source.
 * `blend` 0..1 is the width of the fade as a fraction of the half-size (default 0.35). Larger =
 * smoother but more ghosting. Best on noisy/organic textures; structured patterns (bricks) will smear.
 */
export function makeSeamless(img: PixelImage, options: { blend?: number } = {}): PixelImage {
  const blend = Math.max(0.01, Math.min(1, options.blend ?? 0.35))
  return seamlessAxis(seamlessAxis(img, true, blend), false, blend)
}

/** Bilinear resample to an exact size (for painted textures; pixel art should use pixelate / upscaleNearest). */
export function resizeBilinear(img: PixelImage, width: number, height: number): PixelImage {
  const tw = Math.max(1, Math.round(width))
  const th = Math.max(1, Math.round(height))
  const { data: s, width: w, height: h } = img
  const out = createImage(tw, th)
  const d = out.data
  for (let y = 0; y < th; y++) {
    const fy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / th - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(h - 1, y0 + 1)
    const wy = fy - y0
    for (let x = 0; x < tw; x++) {
      const fx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / tw - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(w - 1, x0 + 1)
      const wx = fx - x0
      const a = (y0 * w + x0) * 4
      const b = (y0 * w + x1) * 4
      const c = (y1 * w + x0) * 4
      const e = (y1 * w + x1) * 4
      const o = (y * tw + x) * 4
      for (let ch = 0; ch < 4; ch++) {
        d[o + ch] = (s[a + ch] * (1 - wx) + s[b + ch] * wx) * (1 - wy) + (s[c + ch] * (1 - wx) + s[e + ch] * wx) * wy
      }
    }
  }
  return out
}

/**
 * Width in pixels of a drawn frame / dark edge band around a texture: how far in from the edge
 * the average colour of a ring still differs from the interior. 0 when the edges look like the
 * middle. Capped at 15% of the smaller side.
 */
export function detectBorderInset(img: PixelImage): number {
  const { data: d, width: w, height: h } = img
  const maxD = Math.floor(Math.min(w, h) * 0.15)
  if (maxD < 2) return 0
  const ringMean = (r: number): [number, number, number] => {
    let sr = 0
    let sg = 0
    let sb = 0
    let n = 0
    const step = Math.max(1, Math.floor(Math.max(w, h) / 256))
    const add = (x: number, y: number) => {
      const i = (y * w + x) * 4
      sr += d[i]
      sg += d[i + 1]
      sb += d[i + 2]
      n++
    }
    for (let x = r; x < w - r; x += step) {
      add(x, r)
      add(x, h - 1 - r)
    }
    for (let y = r; y < h - r; y += step) {
      add(r, y)
      add(w - 1 - r, y)
    }
    return [sr / n, sg / n, sb / n]
  }
  // Interior reference: the ring band between 25% and 35% in.
  const ref = [0, 0, 0]
  const r0 = Math.floor(Math.min(w, h) * 0.25)
  const r1 = Math.max(r0 + 1, Math.floor(Math.min(w, h) * 0.35))
  const refStep = Math.max(1, Math.floor((r1 - r0) / 8))
  let refN = 0
  for (let r = r0; r < r1; r += refStep) {
    const m = ringMean(r)
    ref[0] += m[0]
    ref[1] += m[1]
    ref[2] += m[2]
    refN++
  }
  const dist = (r: number) => {
    const m = ringMean(r)
    return Math.hypot(m[0] - ref[0] / refN, m[1] - ref[1] / refN, m[2] - ref[2] / refN)
  }
  const d0 = Math.max(dist(0), dist(1))
  if (d0 < 18) return 0
  const limit = Math.max(8, d0 * 0.3)
  for (let r = 1; r <= maxD; r++) {
    if (dist(r) <= limit && dist(Math.min(maxD, r + 1)) <= limit) return Math.min(maxD, r + 1)
  }
  return maxD
}

/**
 * Remove a vignette / uneven lighting from a texture: brightness is measured on a coarse grid and
 * every pixel is rescaled so the large-scale brightness is even. Fine detail is untouched.
 * `strength` 0..1 (default 1). Returns the image unchanged when it is already even (< 8% variation).
 */
export function flattenLighting(img: PixelImage, options: { strength?: number; grid?: number } = {}): PixelImage {
  const { data: s, width: w, height: h } = img
  const g = Math.max(2, Math.min(options.grid ?? 8, Math.floor(Math.min(w, h) / 4)))
  if (Math.min(w, h) < 8) return cloneImage(img)
  const strength = Math.max(0, Math.min(1, options.strength ?? 1))
  const sum = new Float64Array(g * g)
  const cnt = new Float64Array(g * g)
  for (let y = 0; y < h; y++) {
    const gy = Math.min(g - 1, Math.floor((y * g) / h))
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const k = gy * g + Math.min(g - 1, Math.floor((x * g) / w))
      sum[k] += 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2]
      cnt[k]++
    }
  }
  let mean = 0
  let lo = Infinity
  let hi = -Infinity
  for (let k = 0; k < g * g; k++) {
    sum[k] /= Math.max(1, cnt[k])
    mean += sum[k]
    lo = Math.min(lo, sum[k])
    hi = Math.max(hi, sum[k])
  }
  mean /= g * g
  if (mean < 1 || (hi - lo) / mean < 0.08 || strength === 0) return cloneImage(img)
  const out = cloneImage(img)
  const d = out.data
  const cell = (gx: number, gy: number) => sum[Math.max(0, Math.min(g - 1, gy)) * g + Math.max(0, Math.min(g - 1, gx))]
  for (let y = 0; y < h; y++) {
    const fy = ((y + 0.5) * g) / h - 0.5
    const y0 = Math.floor(fy)
    const wy = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = ((x + 0.5) * g) / w - 0.5
      const x0 = Math.floor(fx)
      const wx = fx - x0
      const local =
        (cell(x0, y0) * (1 - wx) + cell(x0 + 1, y0) * wx) * (1 - wy) + (cell(x0, y0 + 1) * (1 - wx) + cell(x0 + 1, y0 + 1) * wx) * wy
      let gain = mean / Math.max(1, local)
      gain = 1 + (Math.max(0.6, Math.min(1.8, gain)) - 1) * strength
      const i = (y * w + x) * 4
      d[i] = s[i] * gain
      d[i + 1] = s[i + 1] * gain
      d[i + 2] = s[i + 2] * gain
    }
  }
  return out
}

export interface TileableOptions {
  blend?: number
  /** Crop a drawn frame / dark edge band before blending (detectBorderInset). Default true. */
  trimBorder?: boolean
  /** Even out vignettes / lighting falloff (flattenLighting). Default true. */
  flatten?: boolean
  /** Resample back to the source size after a border crop. Default true. */
  keepSize?: boolean
  /** Cross-fade even when no seam is measured. Default false. */
  force?: boolean
}

/**
 * Everything needed to turn a generated "seamless" texture into one that really tiles:
 * crop a drawn border, flatten the vignette, then cross-fade the edges if a seam remains.
 * Models draw frames and vignettes around textures even when sampling is circular, and those
 * tile as a visible grid although the pixel seam itself is small.
 */
export function makeTileable(img: PixelImage, options: TileableOptions = {}): { image: PixelImage; inset: number; flattened: boolean; blended: boolean } {
  let out = img
  let inset = 0
  if (options.trimBorder !== false) {
    inset = detectBorderInset(img)
    if (inset > 0) out = crop(img, { x: inset, y: inset, width: img.width - inset * 2, height: img.height - inset * 2 })
  }
  let flattened = false
  if (options.flatten !== false) {
    const flat = flattenLighting(out)
    for (let i = 0; i < flat.data.length; i += 97) {
      if (flat.data[i] !== out.data[i]) {
        flattened = true
        break
      }
    }
    out = flat
  }
  const blended = !!options.force || inset > 0 || seamError(out).score > 1.5
  if (blended) out = makeSeamless(out, { blend: options.blend })
  if (inset > 0 && options.keepSize !== false) out = resizeBilinear(out, img.width, img.height)
  if (out === img) out = cloneImage(img)
  return { image: out, inset, flattened, blended }
}

/** cols × rows repeats of the image, for checking how a tile repeats. Default 3×3. */
export function tilePreview(img: PixelImage, cols = 3, rows = 3): PixelImage {
  const out = createImage(img.width * cols, img.height * rows)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) blit(img, out, 0, 0, c * img.width, r * img.height, img.width, img.height)
  }
  return out
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

function applyPaletteStep(img: PixelImage, p: NonNullable<PostProcessRecipe['palette']>): PixelImage {
  const map: MapOptions = { dither: p.dither ?? 'none', strength: p.ditherStrength }
  const def = getPalette(p.id)
  const fixed = p.colors && p.colors.length > 0 ? paletteToRGB(p.colors) : def?.kind === 'fixed' ? paletteToRGB(def.colors) : null
  const max = p.maxColors && p.maxColors > 0 ? Math.floor(p.maxColors) : 0

  if (fixed && fixed.length > 0) {
    let subset = fixed
    if (max > 0 && max < fixed.length) {
      // Pick the image's best `max` colours, snap each to the fixed palette, then top up with the
      // most used remaining palette colours if snapping merged some.
      const nearest = createNearestMatcher(fixed)
      const chosen: number[] = []
      for (const c of extractPalette(img, max)) {
        const idx = nearest(c[0], c[1], c[2])
        if (!chosen.includes(idx)) chosen.push(idx)
      }
      if (chosen.length < max) {
        const usage = new Uint32Array(fixed.length)
        const d = img.data
        const match = createNearestMatcher(fixed, d.length / 4)
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= OPAQUE) usage[match(d[i], d[i + 1], d[i + 2])]++
        const rest = [...usage.keys()].filter(i => usage[i] > 0 && !chosen.includes(i)).sort((a, b) => usage[b] - usage[a] || a - b)
        for (const i of rest) {
          if (chosen.length >= max) break
          chosen.push(i)
        }
      }
      subset = chosen.sort((a, b) => a - b).map(i => fixed[i])
    }
    return mapToPalette(img, subset, map)
  }

  if (def?.kind === 'bitdepth' && def.bitsPerChannel) {
    const bits = def.bitsPerChannel
    if (max > 0) {
      const pal = dedupe(extractPalette(img, max).map(c => [snapBitDepth(c[0], bits), snapBitDepth(c[1], bits), snapBitDepth(c[2], bits)] as RGB))
      return mapToPalette(img, pal, map)
    }
    return reduceBitDepth(img, bits)
  }

  if (max > 0) return quantize(img, max, map).image
  return img
}

/** Run a recipe end to end and report what happened. See PostProcessRecipe for the step order. */
export function applyRecipeDetailed(source: PixelImage, recipe: PostProcessRecipe): ApplyRecipeResult {
  const warnings: string[] = []
  let img: PixelImage = source
  let backgroundColor: RGB | undefined
  let backgroundConfidence: number | undefined
  let removed = false
  let softAlpha = false
  let backgroundModel: BackgroundModel | undefined

  if (recipe.seamless) {
    const tile = makeTileable(img, recipe.seamless)
    img = tile.image
    if (tile.inset > 0) warnings.push(`A drawn border about ${tile.inset}px wide was cropped off before making the texture seamless.`)
  }

  if (recipe.background) {
    const bg = recipe.background
    const explicit = bg.color && bg.color !== 'auto' ? parseHex(bg.color) : null
    if (bg.mode === 'black-to-alpha') {
      img = blackToAlpha(img)
      softAlpha = true
      backgroundColor = [0, 0, 0]
    } else {
      const model = estimateBackground(img)
      if (explicit) {
        model.color = explicit
        model.coeffs.fill(0)
        for (let ch = 0; ch < 3; ch++) model.coeffs[ch * 6] = explicit[ch]
        model.sigma = 0
      }
      backgroundColor = model.color
      backgroundConfidence = model.confidence
      if (model.transparent) {
        removed = true // already has alpha; nothing to do
        backgroundColor = undefined
      } else if (!explicit && model.confidence < (bg.minConfidence ?? 0.5)) {
        warnings.push(
          `Background is not a flat colour (only ${Math.round(model.confidence * 100)}% of the border matches); background removal was skipped.`,
        )
      } else {
        let cut: PixelImage
        if (bg.mode === 'chroma') cut = removeBackgroundChroma(img, { color: model.color, tolerance: bg.tolerance ?? 48 })
        else {
          // Soft source edges become a ring of backdrop-tinted pixels; peel it at source resolution.
          let peel = 0
          if (recipe.pixelate && recipe.peelFringe) {
            const size = typeof recipe.pixelate.size === 'number' ? recipe.pixelate.size : (recipe.pixelate.fallbackSize ?? 64)
            const perPixel = Math.max(img.width, img.height) / Math.max(1, size)
            peel = recipe.peelFringe * Math.max(1, Math.min(4, Math.round(perPixel / 5)))
          } else if (recipe.defringe) peel = 1
          cut = cutOutBackground(img, {
            model,
            tolerance: bg.tolerance,
            shadows: bg.removeShadows !== false,
            holes: bg.mode === 'flood-holes',
            peel,
          }).image
          backgroundModel = model
        }
        if (!getContentBounds(cut)) {
          warnings.push('Background removal would have removed everything (the subject matches the backdrop); the image was left as it is.')
        } else {
          img = cut
          removed = true
        }
      }
    }
  }

  if (recipe.defringe && removed && backgroundColor && !recipe.pixelate) img = defringe(img, backgroundModel ?? backgroundColor)

  if (recipe.pixelate) {
    const px = recipe.pixelate
    if ((px.fit ?? 'frame') === 'content') {
      const b = getContentBounds(img)
      if (b && (b.width < img.width || b.height < img.height)) img = crop(img, b)
    }
    let target: number
    if (px.size === 'auto') {
      const grid = detectPixelGrid(img)
      if (grid.confidence >= 0.35) target = Math.max(grid.cols, grid.rows)
      else {
        target = px.fallbackSize ?? 64
        warnings.push(`No consistent pixel grid detected; used ${target}px.`)
      }
    } else target = px.size
    // Leave room for an outer outline so the final sprite still fits the requested grid.
    if (recipe.outline?.mode === 'outer') target -= 2
    target = Math.max(1, Math.min(target, Math.max(img.width, img.height)))
    const scale = target / Math.max(img.width, img.height)
    img = pixelate(img, Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)), px.sample ?? 'dominant')
  }

  if (recipe.alphaThreshold !== undefined && !softAlpha) img = alphaThreshold(img, recipe.alphaThreshold)
  if (recipe.despeckle && recipe.despeckle > 1) img = despeckle(img, recipe.despeckle, { fillHoles: true })
  if (recipe.palette) img = applyPaletteStep(img, recipe.palette)
  if (recipe.trim) img = trim(img, recipe.trim.padding ?? 0)
  if (recipe.outline) {
    img = outline(img, { mode: recipe.outline.mode, color: parseHex(recipe.outline.color) ?? [0, 0, 0] })
  }
  if (recipe.frame) img = padToSize(img, recipe.frame.width, recipe.frame.height, recipe.frame.anchor ?? 'center')
  if (recipe.padPowerOfTwo) img = padToPowerOfTwo(img)

  const nativeWidth = img.width
  const nativeHeight = img.height
  // Always reported: the exact colours when there are few, otherwise the 16 most representative.
  const palette = exactColors(img, 256) ?? extractPalette(img, 16)
  if (recipe.upscale && recipe.upscale > 1) img = upscaleNearest(img, recipe.upscale)
  if (img === source) img = cloneImage(source)

  return { image: img, nativeWidth, nativeHeight, palette, backgroundColor, backgroundConfidence, warnings }
}

/** Run a recipe end to end. Use applyRecipeDetailed for the palette, native size and warnings. */
export function applyRecipe(source: PixelImage, recipe: PostProcessRecipe): PixelImage {
  return applyRecipeDetailed(source, recipe).image
}
