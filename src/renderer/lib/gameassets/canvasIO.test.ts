import { describe, it, expect } from 'vitest'
import { canvasToPixelImage, drawPixelImage, loadPixelImage, pixelImageToCanvas, pixelImageToDataUrl } from './canvasIO'
import { applyRecipe } from './pixelOps'
import { img, px, rows } from './testUtils'

// Real canvas paths via node-canvas under jsdom (same setup as maskUtils.pixel.test.ts).

describe('canvasIO', () => {
  it('round-trips PixelImage -> canvas -> PixelImage exactly for opaque and fully transparent pixels', () => {
    const a = img(['RG.', 'BWK'])
    const canvas = pixelImageToCanvas(a)
    expect([canvas.width, canvas.height]).toEqual([3, 2])
    const back = canvasToPixelImage(canvas)
    expect(rows(back)).toEqual(['RG.', 'BWK'])
    expect(back.data).not.toBe(a.data)
  })

  it('encodes to a PNG data URL that loads back to the same pixels', async () => {
    const a = img(['RG', 'B.'])
    const url = pixelImageToDataUrl(a)
    expect(url.startsWith('data:image/png;base64,')).toBe(true)
    const back = await loadPixelImage(url)
    expect(rows(back)).toEqual(['RG', 'B.'])
  })

  it('rejects when the image cannot be loaded', async () => {
    await expect(loadPixelImage('data:image/png;base64,AAAA')).rejects.toThrow()
  })

  it('drawPixelImage scales with nearest-neighbour', () => {
    const canvas = document.createElement('canvas')
    canvas.width = 4
    canvas.height = 2
    drawPixelImage(canvas.getContext('2d')!, img(['RG']), 0, 0, 2)
    expect(rows(canvasToPixelImage(canvas))).toEqual(['RRGG', 'RRGG'])
  })

  it('works end to end with a recipe on canvas-sourced pixels', () => {
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 16
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 16, 16)
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(4, 4, 8, 8)
    const out = applyRecipe(canvasToPixelImage(canvas), { background: { mode: 'flood' }, pixelate: { size: 2, fit: 'content' }, alphaThreshold: 128 })
    expect(rows(out)).toEqual(['RR', 'RR'])
    expect(px(out, 0, 0)).toEqual([255, 0, 0, 255])
  })
})
