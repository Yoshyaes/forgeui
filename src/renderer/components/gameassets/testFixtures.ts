/**
 * Test-only fixtures for the Game Asset Studio UI: synthetic "generated" images and a store reset.
 * (Not imported by production code.)
 */
import { createImage, pixelImageToDataUrl, type PixelImage } from '@/lib/gameassets'
import { DEFAULT_SETTINGS, useGameAssetStore } from '../../stores/gameAssetStore'

const MAGENTA: [number, number, number, number] = [255, 0, 255, 255]

function fillRect(img: PixelImage, x0: number, y0: number, w: number, h: number, rgba: [number, number, number, number]): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) img.data.set(rgba, (y * img.width + x) * 4)
}

/** One sprite on a flat magenta key background: a blue body with a red head and a yellow dot. */
export function spriteImage(size = 96): PixelImage {
  const img = createImage(size, size, MAGENTA)
  const u = Math.floor(size / 8)
  fillRect(img, 3 * u, 3 * u, 2 * u, 4 * u, [40, 80, 200, 255])
  fillRect(img, 3 * u, 1 * u, 2 * u, 2 * u, [200, 40, 40, 255])
  fillRect(img, 4 * u, 4 * u, Math.max(1, u >> 1), Math.max(1, u >> 1), [240, 220, 60, 255])
  return img
}

/** `frames` sprites side by side on magenta, each a slightly different height (an "animation"). */
export function sheetImage(frames = 4, cell = 64): PixelImage {
  const img = createImage(cell * frames, cell, MAGENTA)
  const u = Math.floor(cell / 8)
  for (let i = 0; i < frames; i++) {
    fillRect(img, i * cell + 3 * u, (2 + (i % 2)) * u, 2 * u, (5 - (i % 2)) * u, [40, 80 + i * 30, 200, 255])
    fillRect(img, i * cell + 3 * u, (1 + (i % 2)) * u, 2 * u, u, [200, 40, 40, 255])
  }
  return img
}

/** Opaque two-tone stripes with a hard edge mismatch (does not tile). */
export function textureImage(size = 64): PixelImage {
  const img = createImage(size, size, [90, 60, 30, 255])
  fillRect(img, 0, 0, size >> 1, size, [30, 120, 60, 255])
  return img
}

export const dataUrlOf = (img: PixelImage): string => pixelImageToDataUrl(img)

export function resetGameAssetStore(overrides: Partial<typeof DEFAULT_SETTINGS> = {}): void {
  try {
    globalThis.localStorage?.clear()
  } catch {
    // ignore
  }
  useGameAssetStore.setState({
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    assets: [],
    selectedId: null,
    capabilities: null,
    capabilitiesLoading: false,
    isGenerating: false,
    progress: null,
    error: null,
    lastRun: null,
  })
}

/** A successful generateStudio result pointing at fake ComfyUI URLs. */
export function studioResult(count = 1, extra: Record<string, unknown> = {}) {
  return {
    success: true,
    images: Array.from({ length: count }, (_, i) => ({ url: `http://127.0.0.1:8000/view?filename=out_${i}.png`, seed: 1000 + i, width: 1024, height: 1024 })),
    model: 'flux',
    checkpoint: 'flux1-dev-fp8.safetensors',
    positive: 'POSITIVE SENT',
    negative: '',
    warnings: [],
    ...extra,
  }
}
