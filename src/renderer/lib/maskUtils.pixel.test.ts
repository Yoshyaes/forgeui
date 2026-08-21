import { describe, it, expect } from 'vitest'
import {
  createEmptyMask,
  canvasToMask,
  strokesToMask,
  invertMask,
  dilateMask,
  getMaskBounds,
  featherMask,
  loadImageToCanvas,
  getImageDimensions,
} from './maskUtils'

// These exercise the real pixel paths via node-canvas (jsdom 2D context) and
// jsdom data:-URL image loading (resources:'usable'). Mask convention:
// white = edit, black = preserve.

function maskDataUrl(width: number, height: number, white?: { x: number; y: number; w: number; h: number }): string {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  if (white) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(white.x, white.y, white.w, white.h)
  }
  return c.toDataURL('image/png')
}

function strokeCanvas(width: number, height: number, white: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(white.x, white.y, white.w, white.h) // rest stays transparent
  return c
}

describe('createEmptyMask', () => {
  it('produces an all-black canvas of the given size', () => {
    const canvas = createEmptyMask(20, 10)
    expect(canvas.width).toBe(20)
    expect(canvas.height).toBe(10)
    const px = canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data
    expect([px[0], px[1], px[2], px[3]]).toEqual([0, 0, 0, 255])
  })
})

describe('canvasToMask', () => {
  it('returns a PNG data URL at the requested output size', () => {
    const src = strokeCanvas(10, 10, { x: 0, y: 0, w: 10, h: 10 })
    const url = canvasToMask(src, 8, 8)
    expect(url.startsWith('data:image/png;base64,')).toBe(true)
  })
})

describe('strokesToMask + getMaskBounds', () => {
  it('binarizes strokes to a white region whose bounds match the drawn rect', async () => {
    const strokes = strokeCanvas(20, 20, { x: 5, y: 5, w: 10, h: 10 })
    const maskUrl = strokesToMask(strokes, 20, 20, 50)
    const bounds = await getMaskBounds(maskUrl)
    expect(bounds).toEqual({ x: 5, y: 5, width: 10, height: 10 })
  })

  it('returns null bounds for an all-black mask', async () => {
    expect(await getMaskBounds(maskDataUrl(16, 16))).toBeNull()
  })
})

describe('invertMask', () => {
  it('turns black into white', async () => {
    const inverted = await invertMask(maskDataUrl(10, 10)) // all black -> all white
    const canvas = await loadImageToCanvas(inverted)
    const px = canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data
    expect(px[0]).toBe(255)
    expect(px[1]).toBe(255)
    expect(px[2]).toBe(255)
  })
})

describe('dilateMask', () => {
  it('expands the white region outward', async () => {
    const src = maskDataUrl(24, 24, { x: 10, y: 10, w: 4, h: 4 })
    const before = await getMaskBounds(src)
    const after = await getMaskBounds(await dilateMask(src, 2))
    expect(before).toEqual({ x: 10, y: 10, width: 4, height: 4 })
    expect(after!.width).toBeGreaterThan(before!.width)
    expect(after!.height).toBeGreaterThan(before!.height)
  })
})

describe('featherMask', () => {
  it('resolves to a PNG data URL', async () => {
    const url = await featherMask(maskDataUrl(16, 16, { x: 4, y: 4, w: 8, h: 8 }), 3)
    expect(url.startsWith('data:image/png;base64,')).toBe(true)
  })
})

describe('image loading helpers', () => {
  it('loadImageToCanvas returns a canvas sized to the image', async () => {
    const canvas = await loadImageToCanvas(maskDataUrl(12, 9))
    expect(canvas.width).toBe(12)
    expect(canvas.height).toBe(9)
  })

  it('getImageDimensions reads width/height from a data URL', async () => {
    expect(await getImageDimensions(maskDataUrl(33, 21))).toEqual({ width: 33, height: 21 })
  })
})
