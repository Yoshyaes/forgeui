/**
 * Game Asset Studio — palettes.
 *
 * PALETTES            well-known public palettes as '#rrggbb' arrays, plus two non-fixed options:
 *                     'adaptive' (derive N colours from the image) and 'rgb555' (15-bit colour).
 * getPalette(id)      lookup, undefined when unknown.
 * searchPalettes(q)   name/id substring search.
 * parseHex / toHex    '#rgb' | '#rrggbb' | 'rrggbb'  <->  [r,g,b]
 * paletteToRGB(p)     hex[] -> RGB[] (invalid entries dropped)
 * colorDistance(a,b)  perceptual-ish distance (Oklab euclidean; 0 = identical, ~1 = black vs white)
 * nearestColorIndex   index of the closest palette colour
 * createNearestMatcher(palette) -> (r,g,b) => index   cached; use this in per-pixel loops
 * snapBitDepth(v,bits)  quantise one channel to N bits, expanded back to 0-255
 *
 * Only palettes whose values are well established are included. The NES had no fixed RGB
 * output, so 'nes' is the commonly used approximation, not a hardware truth.
 */
import type { GamePalette, RGB } from './types'

const hexList = (s: string): string[] =>
  s
    .trim()
    .split(/\s+/)
    .map(h => '#' + h.toLowerCase())

export const PALETTES: GamePalette[] = [
  {
    id: 'adaptive',
    name: 'Adaptive (limit to N colours)',
    kind: 'adaptive',
    description: 'No fixed palette. The image is reduced to its own best N colours.',
    colors: [],
  },
  {
    id: 'rgb555',
    name: '15-bit colour (SNES-like)',
    kind: 'bitdepth',
    description: '5 bits per channel, as on 16-bit consoles. Combine with a colour limit (e.g. 16 per sprite).',
    colors: [],
    bitsPerChannel: 5,
  },
  {
    id: '1bit',
    name: '1-bit black & white',
    kind: 'fixed',
    description: 'Two colours. Early Macintosh / handheld LCD look.',
    colors: hexList('000000 ffffff'),
  },
  {
    id: 'gameboy',
    name: 'Handheld 4-shade green',
    kind: 'fixed',
    description: 'The original 4-shade green LCD handheld palette.',
    colors: hexList('0f380f 306230 8bac0f 9bbc0f'),
  },
  {
    id: 'cga',
    name: 'CGA 16',
    kind: 'fixed',
    description: 'IBM CGA/EGA 16-colour RGBI palette.',
    colors: hexList(
      '000000 0000aa 00aa00 00aaaa aa0000 aa00aa aa5500 aaaaaa 555555 5555ff 55ff55 55ffff ff5555 ff55ff ffff55 ffffff',
    ),
  },
  {
    id: 'cga4',
    name: 'CGA 4 (cyan/magenta)',
    kind: 'fixed',
    description: 'CGA mode 4, palette 1 high intensity: black, cyan, magenta, white.',
    colors: hexList('000000 55ffff ff55ff ffffff'),
  },
  {
    id: 'zx',
    name: 'ZX Spectrum',
    kind: 'fixed',
    description: 'ZX Spectrum 15 colours (8 normal + bright variants).',
    colors: hexList(
      '000000 0000d7 d70000 d700d7 00d700 00d7d7 d7d700 d7d7d7 0000ff ff0000 ff00ff 00ff00 00ffff ffff00 ffffff',
    ),
  },
  {
    id: 'c64',
    name: 'C64 (Pepto)',
    kind: 'fixed',
    description: 'Commodore 64 16 colours, "Pepto" measurement.',
    colors: hexList(
      '000000 ffffff 68372b 70a4b2 6f3d86 588d43 352879 b8c76f 6f4f25 433900 9a6759 444444 6c6c6c 9ad284 6c5eb5 959595',
    ),
  },
  {
    id: 'nes',
    name: 'NES-like (54 colours)',
    kind: 'fixed',
    description:
      'Commonly used approximation of the NES master palette. Real hardware limited each sprite to 3 colours + transparent — set a colour limit to match.',
    colors: hexList(`
      7c7c7c 0000fc 0000bc 4428bc 940084 a80020 a81000 881400 503000 007800 006800 005800 004058 000000
      bcbcbc 0078f8 0058f8 6844fc d800cc e40058 f83800 e45c10 ac7c00 00b800 00a800 00a844 008888
      f8f8f8 3cbcfc 6888fc 9878f8 f878f8 f85898 f87858 fca044 f8b800 b8f818 58d854 58f898 00e8d8 787878
      fcfcfc a4e4fc b8b8f8 d8b8f8 f8b8f8 f8a4c0 f0d0b0 fce0a8 f8d878 d8f878 b8f8b8 b8f8d8 00fcfc f8d8f8
    `),
  },
  {
    id: 'pico8',
    name: 'PICO-8',
    kind: 'fixed',
    description: 'PICO-8 fantasy console 16 colours.',
    colors: hexList(
      '000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa',
    ),
  },
  {
    id: 'sweetie16',
    name: 'Sweetie 16',
    kind: 'fixed',
    description: 'Sweetie 16 by GrafxKid (TIC-80 default).',
    colors: hexList(
      '1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179 29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57',
    ),
  },
  {
    id: 'db16',
    name: 'DawnBringer 16',
    kind: 'fixed',
    description: 'DawnBringer 16-colour general purpose palette.',
    colors: hexList(
      '140c1c 442434 30346d 4e4a4e 854c30 346524 d04648 757161 597dce d27d2c 8595a1 6daa2c d2aa99 6dc2ca dad45e deeed6',
    ),
  },
  {
    id: 'db32',
    name: 'DawnBringer 32',
    kind: 'fixed',
    description: 'DawnBringer 32-colour palette (Aseprite default).',
    colors: hexList(`
      000000 222034 45283c 663931 8f563b df7126 d9a066 eec39a fbf236 99e550 6abe30 37946e 4b692f 524b24 323c39 3f3f74
      306082 5b6ee1 639bff 5fcde4 cbdbfc ffffff 9badb7 847e87 696a6a 595652 76428a ac3232 d95763 d77bba 8f974a 8a6f30
    `),
  },
  {
    id: 'endesga32',
    name: 'Endesga 32',
    kind: 'fixed',
    description: 'ENDESGA 32 — saturated modern pixel art palette.',
    colors: hexList(`
      be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633 e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e
      124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466 262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569
    `),
  },
]

const PALETTE_BY_ID = new Map(PALETTES.map(p => [p.id, p]))

export function getPalette(id: string | undefined): GamePalette | undefined {
  return id ? PALETTE_BY_ID.get(id) : undefined
}

export function searchPalettes(query: string): GamePalette[] {
  const q = query.trim().toLowerCase()
  if (!q) return PALETTES.slice()
  return PALETTES.filter(p => p.id.includes(q) || p.name.toLowerCase().includes(q))
}

/** Parse '#rgb', '#rrggbb' or the same without '#'. Returns null when invalid. */
export function parseHex(hex: string): RGB | null {
  let h = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null
  const n = parseInt(h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function toHex(rgb: RGB): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return '#' + c(rgb[0]) + c(rgb[1]) + c(rgb[2])
}

export function paletteToRGB(colors: string[]): RGB[] {
  const out: RGB[] = []
  for (const c of colors) {
    const rgb = parseHex(c)
    if (rgb) out.push(rgb)
  }
  return out
}

// --- Oklab ------------------------------------------------------------------

const SRGB_TO_LINEAR = new Float64Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

/** sRGB bytes -> Oklab, written into out[o..o+2]. */
export function rgbToOklab(r: number, g: number, b: number, out: Float64Array | number[], o = 0): void {
  const R = SRGB_TO_LINEAR[r]
  const G = SRGB_TO_LINEAR[g]
  const B = SRGB_TO_LINEAR[b]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
}

/** Perceptual-ish distance between two sRGB colours (Oklab euclidean). */
export function colorDistance(a: RGB, b: RGB): number {
  const la = [0, 0, 0]
  const lb = [0, 0, 0]
  rgbToOklab(a[0], a[1], a[2], la)
  rgbToOklab(b[0], b[1], b[2], lb)
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2])
}

function paletteLab(palette: RGB[]): Float64Array {
  const lab = new Float64Array(palette.length * 3)
  for (let i = 0; i < palette.length; i++) rgbToOklab(palette[i][0], palette[i][1], palette[i][2], lab, i * 3)
  return lab
}

function nearestInLab(lab: Float64Array, n: number, r: number, g: number, b: number, tmp: Float64Array): number {
  rgbToOklab(r, g, b, tmp)
  let best = 0
  let bestD = Infinity
  for (let i = 0; i < n; i++) {
    const dl = lab[i * 3] - tmp[0]
    const da = lab[i * 3 + 1] - tmp[1]
    const db = lab[i * 3 + 2] - tmp[2]
    const d = dl * dl + da * da + db * db
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

/** Index of the palette colour closest to `color`. -1 for an empty palette. Ties resolve to the lowest index. */
export function nearestColorIndex(color: RGB, palette: RGB[]): number {
  if (palette.length === 0) return -1
  return nearestInLab(paletteLab(palette), palette.length, color[0], color[1], color[2], new Float64Array(3))
}

/**
 * Cached nearest-colour lookup for per-pixel loops. `expectedLookups` picks the cache:
 * a flat 16 MB table for big images (exact, O(1)), a Map for small ones.
 */
export function createNearestMatcher(palette: RGB[], expectedLookups = 0): (r: number, g: number, b: number) => number {
  const n = palette.length
  const lab = paletteLab(palette)
  const tmp = new Float64Array(3)
  if (n === 0) return () => -1
  if (expectedLookups >= 100_000 && n < 255) {
    const lut = new Uint8Array(1 << 24)
    return (r, g, b) => {
      const key = (r << 16) | (g << 8) | b
      const hit = lut[key]
      if (hit !== 0) return hit - 1
      const idx = nearestInLab(lab, n, r, g, b, tmp)
      lut[key] = idx + 1
      return idx
    }
  }
  const cache = new Map<number, number>()
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    const idx = nearestInLab(lab, n, r, g, b, tmp)
    cache.set(key, idx)
    return idx
  }
}

/** Quantise one 0-255 channel to `bits` bits and expand back to 0-255 (5 bits: 0, 8, 16 ... 255). */
export function snapBitDepth(value: number, bits: number): number {
  const levels = (1 << bits) - 1
  return Math.round((Math.round((value / 255) * levels) / levels) * 255)
}
