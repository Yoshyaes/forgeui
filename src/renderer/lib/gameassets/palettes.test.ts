import { describe, it, expect } from 'vitest'
import {
  PALETTES,
  colorDistance,
  createNearestMatcher,
  getPalette,
  nearestColorIndex,
  paletteToRGB,
  parseHex,
  rgbToOklab,
  searchPalettes,
  snapBitDepth,
  toHex,
} from './palettes'
import type { RGB } from './types'

describe('palette catalog', () => {
  it('has unique ids and well-formed, duplicate-free hex colours', () => {
    const ids = PALETTES.map(p => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const p of PALETTES) {
      expect(p.name.length).toBeGreaterThan(0)
      expect(p.description.length).toBeGreaterThan(0)
      if (p.kind === 'fixed') {
        expect(p.colors.length).toBeGreaterThanOrEqual(2)
        for (const c of p.colors) expect(c).toMatch(/^#[0-9a-f]{6}$/)
        expect(new Set(p.colors).size).toBe(p.colors.length)
      } else expect(p.colors).toEqual([])
    }
  })

  it('has the expected sizes for the well-known palettes', () => {
    const size = (id: string) => getPalette(id)!.colors.length
    expect(size('1bit')).toBe(2)
    expect(size('gameboy')).toBe(4)
    expect(size('cga')).toBe(16)
    expect(size('cga4')).toBe(4)
    expect(size('zx')).toBe(15)
    expect(size('c64')).toBe(16)
    expect(size('pico8')).toBe(16)
    expect(size('sweetie16')).toBe(16)
    expect(size('db16')).toBe(16)
    expect(size('db32')).toBe(32)
    expect(size('endesga32')).toBe(32)
    expect(size('nes')).toBeGreaterThanOrEqual(52)
  })

  it('spot-checks canonical values', () => {
    expect(getPalette('gameboy')!.colors).toEqual(['#0f380f', '#306230', '#8bac0f', '#9bbc0f'])
    expect(getPalette('pico8')!.colors.slice(0, 3)).toEqual(['#000000', '#1d2b53', '#7e2553'])
    expect(getPalette('pico8')!.colors[8]).toBe('#ff004d')
    expect(getPalette('sweetie16')!.colors[0]).toBe('#1a1c2c')
    expect(getPalette('db16')!.colors[15]).toBe('#deeed6')
    expect(getPalette('cga')!.colors[6]).toBe('#aa5500')
  })

  it('exposes the non-fixed options', () => {
    expect(getPalette('adaptive')!.kind).toBe('adaptive')
    expect(getPalette('rgb555')).toMatchObject({ kind: 'bitdepth', bitsPerChannel: 5 })
    expect(getPalette('nope')).toBeUndefined()
    expect(getPalette(undefined)).toBeUndefined()
  })

  it('searches by name and id', () => {
    expect(searchPalettes('pico').map(p => p.id)).toEqual(['pico8'])
    expect(searchPalettes('dawnbringer').map(p => p.id)).toEqual(['db16', 'db32'])
    expect(searchPalettes('')).toHaveLength(PALETTES.length)
  })
})

describe('hex helpers', () => {
  it('parses 3 and 6 digit hex with or without #', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0])
    expect(parseHex('FF8000')).toEqual([255, 128, 0])
    expect(parseHex('#f80')).toEqual([255, 136, 0])
    expect(parseHex(' #000 ')).toEqual([0, 0, 0])
    expect(parseHex('#ggg')).toBeNull()
    expect(parseHex('#12345')).toBeNull()
    expect(parseHex('')).toBeNull()
  })

  it('round-trips through toHex and clamps', () => {
    expect(toHex([255, 128, 0])).toBe('#ff8000')
    expect(toHex([300, -5, 15.6])).toBe('#ff0010')
    for (const c of getPalette('endesga32')!.colors) expect(toHex(parseHex(c)!)).toBe(c)
  })

  it('paletteToRGB drops invalid entries', () => {
    expect(paletteToRGB(['#fff', 'bogus', '#000000'])).toEqual([
      [255, 255, 255],
      [0, 0, 0],
    ])
  })
})

describe('colour matching', () => {
  it('Oklab of black, white and grey is neutral', () => {
    const out = [0, 0, 0]
    rgbToOklab(255, 255, 255, out)
    expect(out[0]).toBeCloseTo(1, 3)
    expect(Math.abs(out[1])).toBeLessThan(1e-3)
    expect(Math.abs(out[2])).toBeLessThan(1e-3)
    rgbToOklab(0, 0, 0, out)
    expect(out[0]).toBeCloseTo(0, 6)
  })

  it('colorDistance is zero for identical colours, symmetric, and ~1 for black vs white', () => {
    expect(colorDistance([10, 20, 30], [10, 20, 30])).toBe(0)
    expect(colorDistance([255, 0, 0], [0, 0, 255])).toBeCloseTo(colorDistance([0, 0, 255], [255, 0, 0]), 10)
    expect(colorDistance([0, 0, 0], [255, 255, 255])).toBeCloseTo(1, 2)
  })

  it('is perceptual: dark blue is closer to black than to mid grey, unlike naive luma-less RGB', () => {
    const pal: RGB[] = [
      [0, 0, 0],
      [128, 128, 128],
      [255, 255, 255],
    ]
    expect(nearestColorIndex([0, 0, 90], pal)).toBe(0)
    expect(nearestColorIndex([250, 250, 240], pal)).toBe(2)
    expect(nearestColorIndex([120, 130, 125], pal)).toBe(1)
  })

  it('maps every palette colour to itself', () => {
    for (const p of PALETTES.filter(q => q.kind === 'fixed')) {
      const rgb = paletteToRGB(p.colors)
      rgb.forEach((c, i) => expect(nearestColorIndex(c, rgb)).toBe(i))
    }
  })

  it('nearestColorIndex handles an empty palette and resolves ties to the lowest index', () => {
    expect(nearestColorIndex([1, 2, 3], [])).toBe(-1)
    expect(
      nearestColorIndex(
        [5, 5, 5],
        [
          [9, 9, 9],
          [9, 9, 9],
        ],
      ),
    ).toBe(0)
  })

  it('createNearestMatcher agrees with nearestColorIndex in both cache modes', () => {
    const pal = paletteToRGB(getPalette('db32')!.colors)
    const small = createNearestMatcher(pal)
    const big = createNearestMatcher(pal, 1_000_000)
    for (let i = 0; i < 400; i++) {
      const c: RGB = [(i * 37) % 256, (i * 91) % 256, (i * 53) % 256]
      const want = nearestColorIndex(c, pal)
      expect(small(c[0], c[1], c[2])).toBe(want)
      expect(big(c[0], c[1], c[2])).toBe(want)
      // second lookup hits the cache
      expect(big(c[0], c[1], c[2])).toBe(want)
    }
    expect(createNearestMatcher([])(1, 2, 3)).toBe(-1)
  })

  it('snapBitDepth', () => {
    expect(snapBitDepth(0, 5)).toBe(0)
    expect(snapBitDepth(255, 5)).toBe(255)
    expect(snapBitDepth(100, 5)).toBe(99)
    expect(snapBitDepth(127, 1)).toBe(0)
    expect(snapBitDepth(128, 1)).toBe(255)
    expect(snapBitDepth(77, 8)).toBe(77)
  })
})
