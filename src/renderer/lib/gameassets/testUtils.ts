/**
 * Test helpers for the gameassets suite: build tiny images from ASCII art and read them back.
 * Not part of the public API (not re-exported from index.ts).
 */
import type { PixelImage } from './types'

export type RGBA = [number, number, number, number]

export const LEGEND: Record<string, RGBA> = {
  '.': [0, 0, 0, 0],
  W: [255, 255, 255, 255],
  K: [0, 0, 0, 255],
  R: [255, 0, 0, 255],
  G: [0, 255, 0, 255],
  B: [0, 0, 255, 255],
  M: [255, 0, 255, 255],
  Y: [255, 255, 0, 255],
  r: [128, 0, 0, 255],
  g: [128, 128, 128, 255],
}

/** Build an image from rows of single-character pixels. */
export function img(rows: string[], legend: Record<string, RGBA> = {}): PixelImage {
  const map = { ...LEGEND, ...legend }
  const height = rows.length
  const width = rows[0].length
  const data = new Uint8ClampedArray(width * height * 4)
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`row ${y} has length ${row.length}, expected ${width}`)
    for (let x = 0; x < width; x++) {
      const c = map[row[x]]
      if (!c) throw new Error(`unknown pixel '${row[x]}'`)
      data.set(c, (y * width + x) * 4)
    }
  })
  return { data, width, height }
}

/** Render an image back to rows; pixels not in the legend become '?'. Transparent is always '.'. */
export function rows(image: PixelImage, legend: Record<string, RGBA> = {}): string[] {
  const map = { ...LEGEND, ...legend }
  const out: string[] = []
  for (let y = 0; y < image.height; y++) {
    let row = ''
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4
      const d = image.data
      if (d[i + 3] === 0) {
        row += '.'
        continue
      }
      const hit = Object.keys(map).find(k => map[k][0] === d[i] && map[k][1] === d[i + 1] && map[k][2] === d[i + 2] && map[k][3] === d[i + 3])
      row += hit ?? '?'
    }
    out.push(row)
  }
  return out
}

export function px(image: PixelImage, x: number, y: number): RGBA {
  const i = (y * image.width + x) * 4
  return [image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]]
}

/** Deterministic pseudo-random generator (mulberry32) for synthetic noise images. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
