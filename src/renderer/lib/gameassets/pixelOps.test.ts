import { describe, it, expect } from 'vitest'
import {
  alphaThreshold,
  applyRecipe,
  applyRecipeDetailed,
  blackToAlpha,
  blit,
  cloneImage,
  countColors,
  cutOutBackground,
  createImage,
  crop,
  defringe,
  despeckle,
  detectBackgroundColor,
  detectPixelGrid,
  erodeAlpha,
  extractPalette,
  flipHorizontal,
  flipVertical,
  getContentBounds,
  getPixel,
  isSaturatedKey,
  makeSeamless,
  mapToPalette,
  nextPowerOfTwo,
  outline,
  padToPowerOfTwo,
  padToSize,
  peelFringe,
  pixelate,
  quantize,
  reduceBitDepth,
  removeBackgroundChroma,
  removeBackgroundFlood,
  removeEnclosedBackground,
  seamError,
  setPixel,
  tilePreview,
  trim,
  upscaleNearest,
} from './pixelOps'
import { PALETTES, paletteToRGB, toHex } from './palettes'
import { img, px, rng, rows } from './testUtils'
import type { PixelImage, RGB } from './types'

const RED: RGB = [255, 0, 0]
const WHITE: RGB = [255, 255, 255]

describe('basics', () => {
  it('createImage makes a transparent or filled image', () => {
    const a = createImage(3, 2)
    expect(a.data.length).toBe(24)
    expect(Array.from(a.data).every(v => v === 0)).toBe(true)
    expect(px(createImage(2, 2, [1, 2, 3, 4]), 1, 1)).toEqual([1, 2, 3, 4])
  })

  it('getPixel / setPixel are bounds-safe', () => {
    const a = createImage(2, 2)
    setPixel(a, 1, 0, [9, 8, 7, 6])
    setPixel(a, 5, 5, [1, 1, 1, 1])
    expect(getPixel(a, 1, 0)).toEqual([9, 8, 7, 6])
    expect(getPixel(a, -1, 0)).toEqual([0, 0, 0, 0])
  })

  it('crop copies a sub-rect and leaves out-of-range areas transparent', () => {
    const a = img(['RG', 'BW'])
    expect(rows(crop(a, { x: 1, y: 0, width: 1, height: 2 }))).toEqual(['G', 'W'])
    expect(rows(crop(a, { x: -1, y: -1, width: 3, height: 3 }))).toEqual(['...', '.RG', '.BW'])
  })

  it('blit clips on both images', () => {
    const dst = createImage(3, 3)
    blit(img(['RG', 'BW']), dst, 0, 0, 2, 2, 2, 2)
    expect(rows(dst)).toEqual(['...', '...', '..R'])
  })

  it('never mutates the input', () => {
    const a = img(['WWW', 'WRW', 'WWW'])
    const before = Array.from(a.data)
    removeBackgroundFlood(a)
    pixelate(a, 1, 1)
    mapToPalette(a, [[0, 0, 0]])
    outline(a)
    applyRecipe(a, { background: { mode: 'flood' }, upscale: 2 })
    expect(Array.from(a.data)).toEqual(before)
  })
})

describe('detectBackgroundColor', () => {
  it('finds the flat border colour with full confidence', () => {
    const a = img(['WWWW', 'WRRW', 'WRRW', 'WWWW'])
    const det = detectBackgroundColor(a)
    expect(det.color).toEqual([255, 255, 255])
    expect(det.confidence).toBe(1)
    expect(det.transparent).toBe(false)
  })

  it('averages a slightly noisy border and reports partial confidence for a mixed one', () => {
    const noisy = img(['aba', 'bRa', 'aba'], { a: [250, 250, 250, 255], b: [254, 254, 254, 255] })
    const det = detectBackgroundColor(noisy)
    expect(det.color).toEqual([252, 252, 252])
    expect(det.confidence).toBe(1)
    const mixed = img(['WWW', 'WRK', 'KKK'])
    expect(detectBackgroundColor(mixed).confidence).toBeCloseTo(4 / 8, 5)
  })

  it('reports an already transparent border', () => {
    expect(detectBackgroundColor(img(['...', '.R.', '...'])).transparent).toBe(true)
  })
})

describe('removeBackgroundFlood', () => {
  it('removes border-connected background but never punches interior holes', () => {
    const a = img(['WWWWWWW', 'WKKKKKW', 'WKWWWKW', 'WKWRWKW', 'WKWWWKW', 'WKKKKKW', 'WWWWWWW'])
    expect(rows(removeBackgroundFlood(a))).toEqual(['.......', '.KKKKK.', '.KWWWK.', '.KWRWK.', '.KWWWK.', '.KKKKK.', '.......'])
  })

  it('respects the tolerance', () => {
    const a = img(['aaa', 'aRa', 'aaa'], { a: [240, 240, 240, 255] })
    expect(rows(removeBackgroundFlood(a, { color: WHITE, tolerance: 48 }))).toEqual(['...', '.R.', '...'])
    expect(removeBackgroundFlood(a, { color: WHITE, tolerance: 10 }).data).toEqual(a.data)
  })

  it('follows gradients only when gradientTolerance is set', () => {
    const a = img(['WWWWW', 'WaaaW', 'WaKaW', 'WaaaW', 'WWWWW'], { a: [200, 200, 200, 255] })
    expect(rows(removeBackgroundFlood(a, { color: WHITE, tolerance: 48 }), { a: [200, 200, 200, 255] })).toEqual([
      '.....',
      '.aaa.',
      '.aKa.',
      '.aaa.',
      '.....',
    ])
    expect(rows(removeBackgroundFlood(a, { color: WHITE, tolerance: 48, gradientTolerance: 100 }))).toEqual([
      '.....',
      '.....',
      '..K..',
      '.....',
      '.....',
    ])
  })

  it('removes darker shades of a saturated key colour (cast shadows) with shadowTolerance', () => {
    const legend = { s: [128, 0, 128, 255] as [number, number, number, number] }
    const a = img(['MMMMM', 'MMgMM', 'MsssM', 'MMMMM'], legend)
    expect(rows(removeBackgroundFlood(a, { tolerance: 60 }), legend)).toEqual(['.....', '..g..', '.sss.', '.....'])
    expect(rows(removeBackgroundFlood(a, { tolerance: 60, shadowTolerance: 0.7 }), legend)).toEqual(['.....', '..g..', '.....', '.....'])
  })

  it('isSaturatedKey separates key colours from neutral backgrounds', () => {
    expect(isSaturatedKey([255, 0, 255])).toBe(true)
    expect(isSaturatedKey([0, 200, 30])).toBe(true)
    expect(isSaturatedKey([255, 255, 255])).toBe(false)
    expect(isSaturatedKey([120, 120, 130])).toBe(false)
  })
})

describe('removeBackgroundChroma / removeEnclosedBackground', () => {
  it('chroma removes the key colour everywhere, including enclosed areas', () => {
    const a = img(['MMMMM', 'MKKKM', 'MKMKM', 'MKKKM', 'MMMMM'])
    expect(rows(removeBackgroundChroma(a))).toEqual(['.....', '.KKK.', '.K.K.', '.KKK.', '.....'])
  })

  it('removeEnclosedBackground clears only enclosed regions of at least minArea', () => {
    const a = img(['KKKKKKK', 'KWWKKKK', 'KWWKKWK', 'KKKKKKK'])
    expect(rows(removeEnclosedBackground(a, WHITE, { minArea: 4 }))).toEqual(['KKKKKKK', 'K..KKKK', 'K..KKWK', 'KKKKKKK'])
    expect(rows(removeEnclosedBackground(a, WHITE, { minArea: 5 }))).toEqual(rows(a))
  })
})

describe('alpha cleanup', () => {
  it('blackToAlpha turns brightness into alpha and un-premultiplies', () => {
    const a = img(['aK'], { a: [128, 0, 0, 255] })
    const out = blackToAlpha(a)
    expect(px(out, 0, 0)).toEqual([255, 0, 0, 128])
    expect(px(out, 1, 0)).toEqual([0, 0, 0, 0])
  })

  it('alphaThreshold binarises alpha', () => {
    const a = img(['ab'], { a: [10, 20, 30, 127], b: [10, 20, 30, 128] })
    const out = alphaThreshold(a, 128)
    expect(px(out, 0, 0)).toEqual([0, 0, 0, 0])
    expect(px(out, 1, 0)).toEqual([10, 20, 30, 255])
  })

  it('despeckle removes small islands (8-connected) and keeps larger ones', () => {
    const a = img(['R....', '.....', '..RR.', '..RR.', '.....'])
    expect(rows(despeckle(a, 4))).toEqual(['.....', '.....', '..RR.', '..RR.', '.....'])
    const diag = img(['R..', '.R.', '...'])
    expect(rows(despeckle(diag, 2))).toEqual(rows(diag))
    expect(rows(despeckle(diag, 3))).toEqual(['...', '...', '...'])
  })

  it('despeckle fillHoles closes enclosed pinholes but not border notches', () => {
    const a = img(['RRR.', 'R.R.', 'RRR.', '....'])
    expect(rows(despeckle(a, 2, { fillHoles: true }))).toEqual(['RRR.', 'RRR.', 'RRR.', '....'])
    expect(rows(despeckle(a, 2))).toEqual(rows(a))
  })

  it('defringe turns a blended edge pixel into un-mixed colour with partial alpha', () => {
    const a = img(['..hRRR'], { h: [255, 128, 128, 255] })
    const out = defringe(a, WHITE)
    const edge = px(out, 2, 0)
    expect(edge[0]).toBe(255)
    expect(edge[1]).toBeLessThanOrEqual(2)
    expect(edge[2]).toBeLessThanOrEqual(2)
    expect(edge[3]).toBeGreaterThanOrEqual(125)
    expect(edge[3]).toBeLessThanOrEqual(130)
    expect(px(out, 3, 0)).toEqual([255, 0, 0, 255])
    expect(px(out, 0, 0)).toEqual([0, 0, 0, 0])
  })

  it('defringe leaves pure edge pixels and dark outlines alone', () => {
    const a = img(['.KRRRK.'])
    expect(rows(defringe(a, WHITE))).toEqual(['.KRRRK.'])
  })

  it('erodeAlpha shrinks the silhouette by one pixel per pass', () => {
    const a = img(['.....', '.RRR.', '.RRR.', '.RRR.', '.....'])
    expect(rows(erodeAlpha(a, 1))).toEqual(['.....', '.....', '..R..', '.....', '.....'])
    expect(rows(erodeAlpha(a, 2))).toEqual(['.....', '.....', '.....', '.....', '.....'])
  })

  it('peelFringe removes background-tinted edge pixels, one ring per pass', () => {
    const legend = { w: [240, 240, 240, 255] as [number, number, number, number] }
    const a = img(['.......', '.wwwww.', '.wwKww.', '.wwwww.', '.......'], legend)
    expect(rows(peelFringe(a, WHITE, { tolerance: 60, passes: 1 }), legend)).toEqual(['.......', '.......', '..wKw..', '.......', '.......'])
    expect(rows(peelFringe(a, WHITE, { tolerance: 60, passes: 3 }), legend)).toEqual(['.......', '.......', '...K...', '.......', '.......'])
    // a dark pixel on the edge is never peeled, whatever the pass count
    expect(rows(peelFringe(img(['KK', 'KK']), WHITE, { passes: 5 }))).toEqual(['KK', 'KK'])
  })
})

describe('pixelate', () => {
  it('dominant picks the most common colour of each block, not the average', () => {
    const a = img(['RRGG', 'RBGG', 'BBWK', 'BBKK'])
    expect(rows(pixelate(a, 2, 2, 'dominant'))).toEqual(['RG', 'BK'])
  })

  it('makes a block transparent when more than half of it is transparent', () => {
    const a = img(['R...', '..GG', 'RRBB', 'RRBB'])
    expect(rows(pixelate(a, 2, 2))).toEqual(['.G', 'RB'])
  })

  it('center samples one pixel and average blends', () => {
    const a = img(['KWRR', 'WKRR'])
    expect(rows(pixelate(a, 2, 1, 'center'))).toEqual(['KR'])
    expect(px(pixelate(a, 2, 1, 'average'), 0, 0)).toEqual([128, 128, 128, 255])
  })

  it('hits the exact target size for non-integer ratios', () => {
    const a = createImage(10, 7, [5, 5, 5, 255])
    const out = pixelate(a, 3, 2)
    expect([out.width, out.height]).toEqual([3, 2])
    expect(px(out, 2, 1)).toEqual([5, 5, 5, 255])
  })

  it('ignores minority noise inside a block', () => {
    const a = createImage(8, 8, [200, 10, 10, 255])
    const rand = rng(1)
    for (let i = 0; i < 20; i++) setPixel(a, Math.floor(rand() * 8), Math.floor(rand() * 8), [0, 0, 255, 255])
    expect(px(pixelate(a, 1, 1), 0, 0)).toEqual([200, 10, 10, 255])
  })

  it('round-trips an integer nearest-neighbour upscale exactly', () => {
    const a = img(['RG.', 'BWK', '.YM'])
    expect(rows(pixelate(upscaleNearest(a, 7), 3, 3))).toEqual(rows(a))
  })
})

describe('detectPixelGrid', () => {
  it('recovers the grid of upscaled pixel art', () => {
    const rand = rng(7)
    const small = createImage(16, 16)
    for (let i = 0; i < small.data.length; i += 4) {
      small.data[i] = rand() * 255
      small.data[i + 1] = rand() * 255
      small.data[i + 2] = rand() * 255
      small.data[i + 3] = 255
    }
    const grid = detectPixelGrid(upscaleNearest(small, 8))
    expect(grid.cols).toBe(16)
    expect(grid.rows).toBe(16)
    expect(grid.cellWidth).toBeCloseTo(8, 5)
    expect(grid.confidence).toBeGreaterThan(0.5)
  })

  it('has zero confidence on a flat image', () => {
    expect(detectPixelGrid(createImage(64, 64, [9, 9, 9, 255])).confidence).toBe(0)
  })
})

describe('colour', () => {
  it('countColors counts distinct opaque colours', () => {
    expect(countColors(img(['RRG', 'B..']))).toBe(3)
  })

  it('extractPalette returns exact colours, most used first, when they fit', () => {
    expect(extractPalette(img(['RRR', 'GGB']), 8)).toEqual([
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ])
    expect(extractPalette(createImage(2, 2), 8)).toEqual([])
  })

  it('quantize merges near colours and keeps distinct ones apart', () => {
    const legend = {
      a: [250, 10, 10, 255],
      b: [240, 20, 5, 255],
      c: [10, 10, 250, 255],
      d: [20, 5, 240, 255],
    } as Record<string, [number, number, number, number]>
    const a = img(['aabb', 'ccdd', 'abab', 'cdcd'], legend)
    const { image, palette } = quantize(a, 2)
    expect(palette).toHaveLength(2)
    expect(countColors(image)).toBe(2)
    expect(px(image, 0, 0)).toEqual(px(image, 3, 0))
    expect(px(image, 0, 1)).toEqual(px(image, 3, 1))
    expect(px(image, 0, 0)).not.toEqual(px(image, 0, 1))
    expect(px(image, 0, 0)[0]).toBeGreaterThan(200)
    expect(px(image, 0, 1)[2]).toBeGreaterThan(200)
  })

  it('quantize keeps a small but distinct colour instead of spending everything on the dominant ramp', () => {
    const a = createImage(32, 32)
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const v = 60 + ((x * 6) % 190)
        setPixel(a, x, y, [v, v, v, 255])
      }
    }
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) setPixel(a, 10 + x, 10 + y, [230, 40, 40, 255])
    const { palette } = quantize(a, 6)
    expect(palette.some(c => c[0] > 180 && c[1] < 90 && c[2] < 90)).toBe(true)
  })

  it('quantize is deterministic and leaves images that already fit untouched', () => {
    const rand = rng(3)
    const a = createImage(24, 24)
    for (let i = 0; i < a.data.length; i += 4) {
      a.data[i] = rand() * 255
      a.data[i + 1] = rand() * 255
      a.data[i + 2] = rand() * 255
      a.data[i + 3] = 255
    }
    const one = quantize(a, 8)
    const two = quantize(a, 8)
    expect(one.palette).toEqual(two.palette)
    expect(Array.from(one.image.data)).toEqual(Array.from(two.image.data))
    expect(countColors(one.image)).toBeLessThanOrEqual(8)
    const small = img(['RGB', 'WK.'])
    expect(Array.from(quantize(small, 16).image.data)).toEqual(Array.from(small.data))
  })

  it('mapToPalette snaps to the nearest colour, keeps alpha and skips transparent pixels', () => {
    const a = img(['abc.'], { a: [250, 10, 10, 255], b: [10, 30, 200, 200], c: [240, 240, 240, 255] })
    const out = mapToPalette(a, [
      [255, 0, 0],
      [0, 0, 255],
      [255, 255, 255],
      [0, 0, 0],
    ])
    expect(px(out, 0, 0)).toEqual([255, 0, 0, 255])
    expect(px(out, 1, 0)).toEqual([0, 0, 255, 200])
    expect(px(out, 2, 0)).toEqual([255, 255, 255, 255])
    expect(px(out, 3, 0)).toEqual([0, 0, 0, 0])
  })

  it('mapToPalette with an empty palette is a no-op', () => {
    const a = img(['RG'])
    expect(Array.from(mapToPalette(a, []).data)).toEqual(Array.from(a.data))
  })

  const whiteFraction = (im: PixelImage) => {
    let w = 0
    for (let i = 0; i < im.data.length; i += 4) if (im.data[i] === 255) w++
    return w / (im.data.length / 4)
  }
  const BW: RGB[] = [
    [0, 0, 0],
    [255, 255, 255],
  ]

  it('ordered dithering mixes two colours on a flat mid tone; no dithering does not', () => {
    const grey = createImage(16, 16, [100, 100, 100, 255])
    expect(countColors(mapToPalette(grey, BW))).toBe(1)
    for (const mode of ['bayer2', 'bayer4', 'bayer8'] as const) {
      const out = mapToPalette(grey, BW, { dither: mode, strength: 1 })
      expect(countColors(out)).toBe(2)
      const f = whiteFraction(out)
      expect(f).toBeGreaterThan(0.2)
      expect(f).toBeLessThan(0.8)
    }
    // Ordered dithering is position-only: the same pattern every time.
    const a = mapToPalette(grey, BW, { dither: 'bayer4', strength: 1 })
    expect(px(a, 0, 0)).toEqual(px(a, 4, 4))
    expect(px(a, 1, 2)).toEqual(px(a, 5, 6))
  })

  it('Floyd–Steinberg preserves average brightness and strength 0 disables it', () => {
    const grey = createImage(32, 32, [128, 128, 128, 255])
    const out = mapToPalette(grey, BW, { dither: 'floyd-steinberg', strength: 1 })
    expect(countColors(out)).toBe(2)
    expect(whiteFraction(out)).toBeGreaterThan(0.42)
    expect(whiteFraction(out)).toBeLessThan(0.58)
    const off = mapToPalette(grey, BW, { dither: 'floyd-steinberg', strength: 0 })
    expect(countColors(off)).toBe(1)
  })

  it('reduceBitDepth snaps channels to N bits', () => {
    const out = reduceBitDepth(img(['a'], { a: [255, 100, 0, 77] }), 5)
    expect(px(out, 0, 0)).toEqual([255, 99, 0, 77])
    expect(px(reduceBitDepth(img(['a'], { a: [100, 200, 30, 255] }), 1), 0, 0)).toEqual([0, 255, 0, 255])
  })
})

describe('shape', () => {
  it('outer outline grows the canvas by 1px and draws a 4-neighbour ring', () => {
    expect(rows(outline(img(['R'])))).toEqual(['.K.', 'KRK', '.K.'])
    expect(rows(outline(img(['...', '.R.', '...']), { expand: false, color: [0, 0, 255] }))).toEqual(['.B.', 'BRB', '.B.'])
  })

  it('inner outline recolours the silhouette edge only', () => {
    const a = img(['.....', '.RRR.', '.RRR.', '.RRR.', '.....'])
    expect(rows(outline(a, { mode: 'inner' }))).toEqual(['.....', '.KKK.', '.KRK.', '.KKK.', '.....'])
    expect(rows(outline(img(['RRR', 'RRR', 'RRR']), { mode: 'inner' }))).toEqual(['KKK', 'KRK', 'KKK'])
  })

  it('getContentBounds / trim', () => {
    const a = img(['.....', '..RG.', '..B..', '.....'])
    expect(getContentBounds(a)).toEqual({ x: 2, y: 1, width: 2, height: 2 })
    expect(getContentBounds(createImage(3, 3))).toBeNull()
    expect(rows(trim(a))).toEqual(['RG', 'B.'])
    expect(rows(trim(a, 1))).toEqual(['....', '.RG.', '.B..', '....'])
    expect(rows(trim(createImage(2, 2)))).toEqual(['..', '..'])
  })

  it('padToSize anchors centre, bottom and top-left', () => {
    const a = img(['R'])
    expect(rows(padToSize(a, 3, 3))).toEqual(['...', '.R.', '...'])
    expect(rows(padToSize(a, 3, 3, 'bottom'))).toEqual(['...', '...', '.R.'])
    expect(rows(padToSize(a, 3, 3, 'top-left'))).toEqual(['R..', '...', '...'])
  })

  it('padToPowerOfTwo', () => {
    expect([1, 2, 3, 5, 64, 65].map(nextPowerOfTwo)).toEqual([1, 2, 4, 8, 64, 128])
    const out = padToPowerOfTwo(createImage(5, 3, [1, 2, 3, 255]))
    expect([out.width, out.height]).toEqual([8, 4])
    expect(px(out, 1, 0)).toEqual([1, 2, 3, 255])
    expect(px(out, 0, 0)).toEqual([0, 0, 0, 0])
    expect(px(out, 6, 0)).toEqual([0, 0, 0, 0])
    const sq = padToPowerOfTwo(createImage(5, 3), { square: true })
    expect([sq.width, sq.height]).toEqual([8, 8])
    const same = padToPowerOfTwo(createImage(8, 4))
    expect([same.width, same.height]).toEqual([8, 4])
  })

  it('upscaleNearest repeats pixels exactly', () => {
    expect(rows(upscaleNearest(img(['RG', '.B']), 2))).toEqual(['RRGG', 'RRGG', '..BB', '..BB'])
    expect(rows(upscaleNearest(img(['RG']), 1))).toEqual(['RG'])
    expect(rows(upscaleNearest(img(['RG']), 0.4))).toEqual(['RG'])
  })

  it('upscaleNearest handles an unaligned subarray source', () => {
    const backing = new Uint8ClampedArray(1 + 8)
    backing.set([255, 0, 0, 255, 0, 255, 0, 255], 1)
    const out = upscaleNearest({ data: backing.subarray(1), width: 2, height: 1 }, 2)
    expect(rows(out)).toEqual(['RRGG', 'RRGG'])
  })

  it('flips', () => {
    const a = img(['RG', 'BW'])
    expect(rows(flipHorizontal(a))).toEqual(['GR', 'WB'])
    expect(rows(flipVertical(a))).toEqual(['BW', 'RG'])
  })
})

describe('tiling', () => {
  const ramp = (): PixelImage => {
    const a = createImage(64, 64)
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) setPixel(a, x, y, [x * 4, y * 4, 128, 255])
    return a
  }

  it('seamError is ~1 for a periodic image and large for a ramp', () => {
    const periodic = createImage(64, 64)
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const v = Math.round(128 + 100 * Math.sin((x / 64) * Math.PI * 2) * Math.cos((y / 64) * Math.PI * 4))
        setPixel(periodic, x, y, [v, v, v, 255])
      }
    }
    expect(seamError(periodic).score).toBeLessThan(2)
    expect(seamError(ramp()).score).toBeGreaterThan(10)
  })

  it('makeSeamless removes the seam and keeps the centre of the image', () => {
    const a = ramp()
    const out = makeSeamless(a, { blend: 0.5 })
    expect([out.width, out.height]).toEqual([64, 64])
    const err = seamError(out)
    expect(err.horizontal).toBeLessThanOrEqual(2)
    expect(err.vertical).toBeLessThanOrEqual(2)
    expect(px(out, 32, 32)).toEqual(px(a, 32, 32))
    // Edge pixels wrap onto neighbours from the middle of the source.
    expect(px(out, 0, 32)[0]).toBe(px(a, 32, 32)[0])
    expect(px(out, 63, 32)[0]).toBe(px(a, 31, 32)[0])
  })

  it('tilePreview repeats the tile', () => {
    const out = tilePreview(img(['RG']), 3, 2)
    expect(rows(out)).toEqual(['RGRGRG', 'RGRGRG'])
    const def = tilePreview(img(['RG', 'BW']))
    expect([def.width, def.height]).toEqual([6, 6])
  })
})

describe('applyRecipe', () => {
  /** 64×64 white canvas with a 4×4-art-pixel sprite drawn at 8× in the middle. */
  const scene = (bg: [number, number, number, number] = [255, 255, 255, 255]) => {
    const art = img(['.RR.', 'RBBR', 'RBBR', 'R..R'])
    const big = upscaleNearest(art, 8)
    const canvas = createImage(64, 64, bg)
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const p = px(big, x, y)
        if (p[3] > 0) setPixel(canvas, 16 + x, 16 + y, p)
      }
    }
    return canvas
  }

  it('an empty recipe returns an identical copy', () => {
    const a = img(['RG', 'BW'])
    const out = applyRecipe(a, {})
    expect(out).not.toBe(a)
    expect(out.data).not.toBe(a.data)
    expect(Array.from(out.data)).toEqual(Array.from(a.data))
  })

  it('runs background -> content-fit pixelate -> palette -> frame -> upscale', () => {
    const res = applyRecipeDetailed(scene(), {
      background: { mode: 'flood', tolerance: 40 },
      pixelate: { size: 4, fit: 'content' },
      alphaThreshold: 128,
      palette: { colors: ['#ff0000', '#0000ff'] },
      frame: { width: 6, height: 6, anchor: 'bottom' },
      upscale: 2,
    })
    expect([res.nativeWidth, res.nativeHeight]).toEqual([6, 6])
    expect([res.image.width, res.image.height]).toEqual([12, 12])
    expect(res.backgroundColor).toEqual([255, 255, 255])
    expect(res.backgroundConfidence).toBe(1)
    expect(res.warnings).toEqual([])
    expect(res.palette).toHaveLength(2)
    expect(rows(pixelate(res.image, 6, 6))).toEqual(['......', '......', '..RR..', '.RBBR.', '.RBBR.', '.R..R.'])
  })

  it('frame fit keeps the whole canvas', () => {
    const out = applyRecipe(scene(), { background: { mode: 'flood' }, pixelate: { size: 8, fit: 'frame' }, alphaThreshold: 128 })
    expect([out.width, out.height]).toEqual([8, 8])
    expect(rows(out)[2]).toBe('...RR...')
  })

  it('reserves room for an outer outline so the sprite still fits the grid', () => {
    const res = applyRecipeDetailed(scene(), {
      background: { mode: 'flood' },
      pixelate: { size: 6, fit: 'content' },
      alphaThreshold: 128,
      outline: { mode: 'outer', color: '#000000' },
    })
    expect([res.nativeWidth, res.nativeHeight]).toEqual([6, 6])
    expect(rows(res.image)).toEqual(['..KK..', '.KRRK.', 'KRBBRK', 'KRBBRK', 'KRKKRK', '.K..K.'])
  })

  it('flood-holes also clears enclosed background on a key colour, flood does not', () => {
    const magenta = scene([255, 0, 255, 255])
    // close the gap between the legs so the notch becomes an enclosed hole
    for (let x = 16; x < 48; x++) for (let y = 44; y < 48; y++) setPixel(magenta, x, y, [255, 0, 0, 255])
    const base = { pixelate: { size: 8, fit: 'content' as const }, alphaThreshold: 128 }
    const kept = applyRecipe(magenta, { background: { mode: 'flood', tolerance: 90 }, ...base })
    const cleared = applyRecipe(magenta, { background: { mode: 'flood-holes', tolerance: 90 }, ...base })
    expect(px(kept, 3, 6)).toEqual([255, 0, 255, 255])
    expect(px(cleared, 3, 6)).toEqual([0, 0, 0, 0])
  })

  it('skips removal and warns when the border is not a flat colour', () => {
    const rand = rng(11)
    const noise = createImage(32, 32)
    for (let i = 0; i < noise.data.length; i += 4) {
      noise.data[i] = rand() * 255
      noise.data[i + 1] = rand() * 255
      noise.data[i + 2] = rand() * 255
      noise.data[i + 3] = 255
    }
    const res = applyRecipeDetailed(noise, { background: { mode: 'flood' } })
    expect(res.warnings.join(' ')).toMatch(/not a flat colour/)
    expect(Array.from(res.image.data)).toEqual(Array.from(noise.data))
  })

  it('maps onto a fixed palette by id and respects maxColors', () => {
    const rand = rng(5)
    const a = createImage(32, 32)
    for (let i = 0; i < a.data.length; i += 4) {
      a.data[i] = rand() * 255
      a.data[i + 1] = rand() * 255
      a.data[i + 2] = rand() * 255
      a.data[i + 3] = 255
    }
    const gb = applyRecipeDetailed(a, { palette: { id: 'gameboy' } })
    const gbHex = PALETTES.find(p => p.id === 'gameboy')!.colors
    expect(gb.palette!.every(c => gbHex.includes(toHex(c)))).toBe(true)
    expect(gb.palette!.length).toBe(4)

    const nes = applyRecipeDetailed(a, { palette: { id: 'nes', maxColors: 3 } })
    const nesHex = PALETTES.find(p => p.id === 'nes')!.colors
    expect(nes.palette!.length).toBe(3)
    expect(nes.palette!.every(c => nesHex.includes(toHex(c)))).toBe(true)

    const snes = applyRecipeDetailed(a, { palette: { id: 'rgb555', maxColors: 8 } })
    expect(snes.palette!.length).toBeLessThanOrEqual(8)
    const levels = new Set(Array.from({ length: 32 }, (_, i) => Math.round((i / 31) * 255)))
    expect(snes.palette!.every(c => c.every(v => levels.has(v)))).toBe(true)

    const adaptive = applyRecipeDetailed(a, { palette: { maxColors: 5 } })
    expect(adaptive.palette!.length).toBeLessThanOrEqual(5)
    expect(countColors(adaptive.image)).toBe(adaptive.palette!.length)
  })

  it('black-to-alpha keeps soft alpha through a pixel recipe', () => {
    const a = createImage(8, 8, [0, 0, 0, 255])
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) setPixel(a, x, y, [128, 64, 0, 255])
    const out = applyRecipe(a, { background: { mode: 'black-to-alpha' }, alphaThreshold: 128 })
    expect(px(out, 0, 0)).toEqual([0, 0, 0, 0])
    expect(px(out, 3, 3)).toEqual([255, 128, 0, 128])
  })

  it('applies seamless only when a seam is present', () => {
    const flat = createImage(16, 16, [40, 80, 120, 255])
    expect(Array.from(applyRecipe(flat, { seamless: {} }).data)).toEqual(Array.from(flat.data))
    const ramp = createImage(32, 32)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) setPixel(ramp, x, y, [x * 8, 0, 0, 255])
    const out = applyRecipe(ramp, { seamless: { blend: 0.5 } })
    expect(seamError(out).horizontal).toBeLessThan(seamError(ramp).horizontal / 5)
  })

  it('trim, padPowerOfTwo and defringe compose for a non-pixel recipe', () => {
    const res = applyRecipeDetailed(scene(), { background: { mode: 'flood' }, defringe: true, trim: { padding: 2 }, padPowerOfTwo: true })
    expect([res.nativeWidth, res.nativeHeight]).toEqual([64, 64])
    const b = getContentBounds(res.image)!
    expect([b.width, b.height]).toEqual([32, 32])
    expect([b.x, b.y]).toEqual([16, 16])
  })

  it('auto pixel size falls back with a warning when no grid is found', () => {
    const flat = createImage(64, 64, [10, 20, 30, 255])
    const res = applyRecipeDetailed(flat, { pixelate: { size: 'auto', fallbackSize: 16 } })
    expect([res.image.width, res.image.height]).toEqual([16, 16])
    expect(res.warnings.join(' ')).toMatch(/pixel grid/)
    const res2 = applyRecipeDetailed(upscaleNearest(scene(), 1), { pixelate: { size: 'auto', fallbackSize: 16 } })
    expect(res2.image.width).toBe(8)
  })
})

describe('performance', () => {
  it('runs full recipes on a 1024×1024 image well inside the budget', () => {
    const rand = rng(42)
    const big = createImage(1024, 1024, [255, 0, 255, 255])
    // A noisy, many-coloured blob in the middle: worst case for palette caches.
    for (let y = 200; y < 824; y++) {
      for (let x = 200; x < 824; x++) {
        const i = (y * 1024 + x) * 4
        big.data[i] = (x * 3 + rand() * 60) & 255
        big.data[i + 1] = (y * 2 + rand() * 60) & 255
        big.data[i + 2] = ((x + y) / 2 + rand() * 60) & 255
      }
    }
    const time = (label: string, fn: () => PixelImage): number => {
      const t0 = performance.now()
      const out = fn()
      const ms = performance.now() - t0
      // eslint-disable-next-line no-console
      console.log(`[gameassets perf] ${label}: ${ms.toFixed(0)} ms -> ${out.width}x${out.height}`)
      return ms
    }
    const pixelMs = time('pixel recipe (flood-holes, pixelate 64, 16 colours, upscale 8)', () =>
      applyRecipe(big, {
        background: { mode: 'flood-holes', tolerance: 90 },
        pixelate: { size: 64, fit: 'content' },
        alphaThreshold: 128,
        peelFringe: 1,
        despeckle: 3,
        palette: { id: 'rgb555', maxColors: 16 },
        frame: { width: 64, height: 64, anchor: 'bottom' },
        upscale: 8,
      }),
    )
    const paintedMs = time('painted recipe (flood, defringe, trim)', () =>
      applyRecipe(big, { background: { mode: 'flood', tolerance: 60 }, defringe: true, trim: { padding: 8 } }),
    )
    const paletteMs = time('full-res palette map (Endesga 32, Floyd–Steinberg)', () =>
      applyRecipe(big, { palette: { id: 'endesga32', dither: 'floyd-steinberg' } }),
    )
    const quantMs = time('full-res adaptive 32 colours + seamless', () =>
      applyRecipe(big, { seamless: { blend: 0.35 }, palette: { maxColors: 32 } }),
    )
    for (const ms of [pixelMs, paintedMs, paletteMs, quantMs]) expect(ms).toBeLessThan(2000)
  })
})

describe('palette data sanity used by recipes', () => {
  it('every fixed palette parses completely', () => {
    for (const p of PALETTES.filter(q => q.kind === 'fixed')) {
      expect(paletteToRGB(p.colors)).toHaveLength(p.colors.length)
    }
    expect(cloneImage(img(['R'])).data).toEqual(img(['R']).data)
    expect(RED).toEqual([255, 0, 0])
  })
})

describe('cutOutBackground on a neutral backdrop', () => {
  // Reproduces the 2026-11-21 live failure: an orange robot on light grey whose head carries a
  // broad, warm near-white highlight that fades gently into the backdrop. The edge-free walk used
  // to follow that fade and remove the highlight, biting a hole out of the head.
  const size = 96
  const cx = 48
  const cy = 52
  const r = 30
  const backdrop: RGB = [205, 208, 210]
  const orange: RGB = [220, 120, 70]
  const highlight: RGB = [236, 222, 206]
  const inHighlight = (x: number, y: number) => Math.hypot(x - (cx + 14), y - (cy - 14)) <= 14
  function robotHead(): PixelImage {
    const image = createImage(size, size, [...backdrop, 255])
    const mix = (a: RGB, b: RGB, t: number): [number, number, number, number] => [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
      255,
    ]
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - cx, y - cy)
        if (d <= r) setPixel(image, x, y, inHighlight(x, y) ? [...highlight, 255] : [...orange, 255])
        // where the highlight meets the rim there is no outline: a soft 8px fade into the backdrop
        else if (d <= r + 8 && inHighlight(Math.round(cx + ((x - cx) * r) / d), Math.round(cy + ((y - cy) * r) / d)))
          setPixel(image, x, y, mix(highlight, backdrop, (d - r) / 8))
      }
    }
    return image
  }

  it('keeps a soft, warm highlight on a coloured subject', () => {
    const src = robotHead()
    const out = cutOutBackground(src).image
    let subject = 0
    let lost = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (Math.hypot(x - cx, y - cy) > r - 1) continue
        subject++
        if (out.data[(y * size + x) * 4 + 3] === 0) lost++
      }
    }
    expect(subject).toBeGreaterThan(2500)
    expect(lost / subject).toBeLessThan(0.01)
    expect(out.data[3]).toBe(0) // the backdrop itself is still removed
  })
})
