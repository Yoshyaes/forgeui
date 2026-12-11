import { describe, it, expect } from 'vitest'
import {
  STUDIO_STYLES,
  STUDIO_STYLE_CATEGORIES,
  STUDIO_ASPECT_RATIOS,
  getStudioStyle,
  getStudioStyles,
  getStudioAspectRatio,
} from './StudioStyles'
import { compileStudioPrompt } from './StudioPrompt'
import type { StudioModelFamily } from '../../shared/studio'

const FAMILIES: StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']

// Brands, studios, products and artists that must never appear inside prompt text.
const BANNED =
  /\b(ghibli|pixar|disney|dreamworks|marvel|kodak|portra|fuji|fujifilm|leica|hasselblad|canon|nikon|sony|polaroid|unreal|octane|blender|artstation|dribbble|behance|figma|lego|minecraft|pinterest|miyazaki|shinkai|rutkowski|mucha|moebius|banksy)\b/i

describe('STUDIO_STYLES library', () => {
  it('has a curated set of roughly 40-65 styles with unique ids', () => {
    expect(STUDIO_STYLES.length).toBeGreaterThanOrEqual(40)
    expect(STUDIO_STYLES.length).toBeLessThanOrEqual(65)
    const ids = STUDIO_STYLES.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    const names = STUDIO_STYLES.map(s => s.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('every category is populated and every style belongs to a known category', () => {
    const known = STUDIO_STYLE_CATEGORIES.map(c => c.id)
    for (const c of known) expect(getStudioStyles(c).length).toBeGreaterThan(3)
    for (const s of STUDIO_STYLES) expect(known).toContain(s.category)
    expect(getStudioStyles()).toBe(STUDIO_STYLES)
  })

  it.each(STUDIO_STYLES.map(s => [s.id, s] as const))('%s is well-formed', (_id, s) => {
    expect(s.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect(s.name.length).toBeGreaterThan(2)
    expect(s.description.length).toBeGreaterThan(10)
    expect(s.description).not.toContain('\n')
    expect(FAMILIES).toContain(s.preferredFamily)

    for (const family of FAMILIES) {
      const p = s.prompts[family]
      expect(p, `${s.id}/${family}`).toBeDefined()
      expect(p.suffix.trim().length, `${s.id}/${family} suffix`).toBeGreaterThan(0)
      // No dangling separators or doubled commas in authored text.
      for (const text of [p.suffix, p.negative]) {
        expect(text).not.toMatch(/,\s*,|^\s*,|,\s*$/)
      }
      // Unescaped parentheses would be parsed by ComfyUI as prompt weighting.
      for (const text of [p.prefix, p.suffix, p.negative]) {
        expect(text.replace(/\\[()]/g, ''), `${s.id}/${family} unescaped parens`).not.toMatch(/[()]/)
        expect(text, `${s.id}/${family} brand/artist name`).not.toMatch(BANNED)
      }
    }
    expect(s.prompts.flux.negative).toBe('')
    expect(s.prompts.sdxl.negative.length).toBeGreaterThan(0)
    expect(s.prompts.illustrious.negative.length).toBeGreaterThan(0)
    // Distilled model: short negative.
    expect(s.prompts['sdxl-lightning'].negative.split(',').length).toBeLessThanOrEqual(6)

    for (const label of s.recommended?.aspectRatios ?? []) {
      expect(getStudioAspectRatio(label), `${s.id} aspect ${label}`).toBeDefined()
    }
  })

  it('does not contain game-asset styles (owned by the game asset studio)', () => {
    for (const s of STUDIO_STYLES) {
      expect(`${s.id} ${s.name}`.toLowerCase()).not.toMatch(/pixel|sprite|tileset/)
    }
  })

  it('getStudioStyle resolves ids and tolerates unknown / empty input', () => {
    expect(getStudioStyle('watercolor')?.name).toBe('Watercolor')
    expect(getStudioStyle('nope')).toBeUndefined()
    expect(getStudioStyle('')).toBeUndefined()
    expect(getStudioStyle(undefined)).toBeUndefined()
  })

  it('every style compiles for every family in both modes', () => {
    const prompt = 'a lighthouse on a cliff'
    for (const s of STUDIO_STYLES) {
      for (const family of FAMILIES) {
        for (const promptMode of ['literal', 'enhanced'] as const) {
          const out = compileStudioPrompt({ prompt, styleId: s.id, promptMode, family })
          const where = `${s.id}/${family}/${promptMode}`
          expect(out.positive, where).toContain(prompt)
          expect(out.positive.length, where).toBeGreaterThan(prompt.length)
          expect(out.positive, where).not.toMatch(/,\s*,|\.\s*\.|\s{2,}|^[\s,.]|,\s*$/)
          expect(out.negative, where).not.toMatch(/,\s*,|\s{2,}|^[\s,]|,\s*$/)
          expect(out.preferredFamily, where).toBe(s.preferredFamily)
          if (family === 'flux') expect(out.negative, where).toBe('')
          else expect(out.negative.length, where).toBeGreaterThan(0)
        }
      }
    }
  })
})

describe('STUDIO_ASPECT_RATIOS', () => {
  it('covers the standard ratios', () => {
    expect(STUDIO_ASPECT_RATIOS.map(r => r.label)).toEqual(['1:1', '4:5', '3:4', '2:3', '9:16', '5:4', '4:3', '3:2', '16:9', '21:9'])
  })

  it('sizes are multiples of 64, about one megapixel, and close to the nominal ratio', () => {
    for (const r of STUDIO_ASPECT_RATIOS) {
      for (const family of FAMILIES) {
        const { width, height } = r.sizes[family]
        expect(width % 64, `${r.label} width`).toBe(0)
        expect(height % 64, `${r.label} height`).toBe(0)
        const mp = (width * height) / 1_000_000
        expect(mp, `${r.label} megapixels`).toBeGreaterThan(0.9)
        expect(mp, `${r.label} megapixels`).toBeLessThan(1.1)
        expect(Math.abs(width / height - r.ratio) / r.ratio, `${r.label} ratio error`).toBeLessThan(0.05)
        expect(r.orientation).toBe(width === height ? 'square' : width < height ? 'portrait' : 'landscape')
      }
    }
  })
})
