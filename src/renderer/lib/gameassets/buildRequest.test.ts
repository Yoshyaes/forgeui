import { describe, it, expect } from 'vitest'
import type { StudioModelFamily } from '../../../shared/studio'
import { ANIMATION_ACTIONS, ASSET_CATEGORIES, BACKGROUND_KEYS, GAME_ASSET_TYPES, VIEW_PHRASES, getAssetType, searchAssetTypes } from './assetTypes'
import { ASPECT_SIZES, FAMILY_PROFILES, buildGameAssetRequest, compileGameAssetPrompt, getAuthenticPixelSize, pickBackgroundKey } from './buildRequest'
import { getPalette } from './palettes'
import { GAME_ART_STYLES, STYLE_CATEGORIES, getStyle, getStylePrompt, isPixelStyle, searchStyles } from './styles'

const FAMILIES: StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']

describe('style catalog', () => {
  it('has unique ids and complete entries', () => {
    const ids = GAME_ART_STYLES.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThanOrEqual(25)
    for (const s of GAME_ART_STYLES) {
      expect(s.name, s.id).toBeTruthy()
      expect(s.description.length, s.id).toBeGreaterThan(20)
      expect(s.aliases.length, s.id).toBeGreaterThan(0)
      expect(STYLE_CATEGORIES[s.category], s.id).toBeTruthy()
      expect(FAMILIES, s.id).toContain(s.preferredFamily)
      expect(s.baseSize % 64, s.id).toBe(0)
      for (const fam of FAMILIES) {
        const t = getStylePrompt(s, fam)
        expect(t.medium.length, `${s.id}/${fam}`).toBeGreaterThan(3)
        expect(t.details.length, `${s.id}/${fam}`).toBeGreaterThan(10)
      }
      expect(s.prompts.flux.negative, s.id).toBe('')
      expect(s.prompts.sdxl.negative.length, s.id).toBeGreaterThan(10)
      if (s.post.paletteId) expect(getPalette(s.post.paletteId), s.id).toBeDefined()
      if (s.recommendedLoras) expect(s.recommendedLoras.length, s.id).toBeGreaterThan(0)
    }
  })

  it('covers every required look', () => {
    const need = [
      'pixel-8bit', 'pixel-gameboy', 'pixel-1bit', 'pixel-16bit', 'pixel-32bit', 'lowpoly-32bit', 'lowpoly-64bit', 'pixel-hd',
      'iso-pixel', 'iso-painted', 'pixel-topdown-rpg', 'pixel-platformer', 'anime-film', 'anime-cel', 'chibi', 'cartoon-flat',
      'handpainted-stylized', 'stylized-lowpoly', 'realistic-pbr', 'scifi-hardsurface', 'dark-fantasy', 'voxel', 'clay',
      'paper-cutout', 'comic-ink', 'watercolor-storybook', 'crpg-painted', 'lineart-blueprint', 'render-3d',
    ]
    for (const id of need) expect(getStyle(id), id).toBeDefined()
  })

  it('finds styles by the names people actually type', () => {
    const first = (q: string) => searchStyles(q).map(s => s.id)
    expect(first('8 bit')).toContain('pixel-8bit')
    expect(first('8-bit')).toContain('pixel-8bit')
    expect(first('16bit')).toContain('pixel-16bit')
    expect(first('snes')).toEqual(['pixel-16bit'])
    expect(first('ghibli')).toEqual(['anime-film'])
    expect(first('Ghibli style')).toEqual(['anime-film'])
    expect(first('unreal')).toEqual(['realistic-pbr'])
    expect(first('unity')).toEqual(['stylized-lowpoly'])
    expect(first('n64')).toEqual(['lowpoly-64bit'])
    expect(first('ps1')).toContain('lowpoly-32bit')
    expect(first('isometric').sort()).toEqual(['iso-painted', 'iso-pixel'])
    expect(first('voxel')).toEqual(['voxel'])
    expect(first('zzzz')).toEqual([])
    expect(first('')).toHaveLength(GAME_ART_STYLES.length)
  })

  it('never puts studio or artist names into prompt text', () => {
    const banned = /ghibli|miyazaki|pixar|disney|nintendo|blizzard|warcraft|zelda|mario|minecraft|baldur|borderlands|fortnite|overwatch|kenney|synty/i
    for (const s of GAME_ART_STYLES) {
      for (const t of [s.prompts.flux, s.prompts.sdxl, s.prompts.illustrious]) {
        if (!t) continue
        expect(`${t.medium} ${t.details}`, s.id).not.toMatch(banned)
      }
    }
    expect(getStyle('anime-film')!.name).toMatch(/Ghibli/)
  })

  it('style templates leave backgrounds to the asset type', () => {
    for (const s of GAME_ART_STYLES) {
      for (const t of [s.prompts.flux, s.prompts.sdxl, s.prompts.illustrious]) {
        if (!t) continue
        expect(`${t.medium}, ${t.details}`.toLowerCase(), s.id).not.toMatch(/\bbackground\b(?<!watercolor background)/)
      }
    }
  })

  it('pixel styles carry a full pixel recipe', () => {
    const pixel = GAME_ART_STYLES.filter(isPixelStyle)
    expect(pixel.length).toBeGreaterThanOrEqual(9)
    for (const s of pixel) {
      expect(s.post.pixelGrid, s.id).toBeGreaterThanOrEqual(16)
      expect(s.post.maxColors, s.id).toBeGreaterThanOrEqual(2)
      expect(s.post.paletteId, s.id).toBeTruthy()
    }
    expect(isPixelStyle(getStyle('realistic-pbr')!)).toBe(false)
  })
})

describe('asset type catalog', () => {
  it('has unique ids and complete entries', () => {
    const ids = GAME_ASSET_TYPES.map(a => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const a of GAME_ASSET_TYPES) {
      expect(a.name, a.id).toBeTruthy()
      expect(a.description.length, a.id).toBeGreaterThan(20)
      expect(ASSET_CATEGORIES[a.category], a.id).toBeTruthy()
      expect(ASPECT_SIZES[a.aspect], a.id).toBeDefined()
      expect(a.gridUnits, a.id).toBeGreaterThan(0)
      expect(a.prompts.natural.noun && a.prompts.natural.framing, a.id).toBeTruthy()
      expect(a.prompts.tags.noun && a.prompts.tags.framing, a.id).toBeTruthy()
      if (a.experimental) expect(a.caveat?.length ?? 0, a.id).toBeGreaterThan(40)
      if (a.grid) expect(a.grid.rows * a.grid.cols, a.id).toBeGreaterThan(1)
      // asset framing never names a background colour
      expect(a.prompts.natural.framing.toLowerCase(), a.id).not.toMatch(/(white|black|green|magenta|transparent) background/)
    }
  })

  it('covers every required type and flags the unreliable ones', () => {
    const need = [
      'character-sprite', 'character-turnaround', 'sprite-sheet', 'enemy', 'npc-portrait', 'item-icon', 'icon-set', 'weapon', 'prop',
      'tileset', 'seamless-texture', 'environment-background', 'parallax-layer', 'iso-building', 'ui-element', 'vfx-strip', 'card-art',
      'concept-art', 'pbr-basecolor',
    ]
    for (const id of need) expect(getAssetType(id), id).toBeDefined()
    const experimental = GAME_ASSET_TYPES.filter(a => a.experimental).map(a => a.id).sort()
    expect(experimental).toEqual(['character-turnaround', 'parallax-layer', 'sprite-sheet', 'tileset', 'vfx-strip'])
    expect(getAssetType('seamless-texture')!.tileable).toBe(true)
    expect(getAssetType('pbr-basecolor')!.tileable).toBe(true)
    expect(getAssetType('character-sprite')!.tileable).toBeUndefined()
  })

  it('searches and exposes supporting data', () => {
    expect(searchAssetTypes('icon').map(a => a.id)).toEqual(expect.arrayContaining(['item-icon', 'icon-set']))
    expect(searchAssetTypes('')).toHaveLength(GAME_ASSET_TYPES.length)
    expect(ANIMATION_ACTIONS.map(a => a.id)).toEqual(['idle', 'walk', 'run', 'attack', 'jump'])
    expect(Object.keys(VIEW_PHRASES)).toHaveLength(6)
    expect(Object.keys(BACKGROUND_KEYS)).toHaveLength(7)
  })
})

describe('pickBackgroundKey', () => {
  it('defaults to light grey, which does not tint the subject', () => {
    expect(pickBackgroundKey('a knight with a blue cape')).toBe('light-gray')
    expect(pickBackgroundKey('a pink slime')).toBe('light-gray')
    expect(pickBackgroundKey('a red health potion')).toBe('light-gray')
  })

  it('uses a saturated key the subject does not contain when the subject is grey or white', () => {
    expect(pickBackgroundKey('a silver robot')).toBe('green')
    expect(pickBackgroundKey('a white ghost in a green forest')).toBe('magenta')
    expect(pickBackgroundKey('a grey wolf on green grass with pink flowers')).toBe('blue')
    expect(pickBackgroundKey('a white flower, pink petals, green leaves, blue sky')).toBe('white')
  })
})

describe('buildGameAssetRequest — every style × asset type × family', () => {
  it('builds a valid request for all combinations', () => {
    let count = 0
    for (const style of GAME_ART_STYLES) {
      for (const asset of GAME_ASSET_TYPES) {
        for (const family of FAMILIES) {
          const label = `${style.id} / ${asset.id} / ${family}`
          const r = buildGameAssetRequest({ prompt: 'an old lighthouse keeper', styleId: style.id, assetTypeId: asset.id, family })
          count++
          const req = r.request
          expect(req.prompt.length, label).toBeGreaterThan(40)
          expect(req.prompt, label).toContain('an old lighthouse keeper')
          expect(req.prompt, label).not.toMatch(/\{\w+\}/)
          expect(req.prompt, label).not.toMatch(/undefined|null|NaN/)
          expect(req.prompt, label).not.toMatch(/,\s*,|\.\.|\s{2,}/)
          expect(req.promptMode, label).toBe('literal')
          expect(req.model, label).toBe(family)
          expect(req.styleId, label).toBeUndefined()
          expect(req.width! % 8, label).toBe(0)
          expect(req.height! % 8, label).toBe(0)
          expect(req.width!, label).toBeGreaterThanOrEqual(512)
          expect(req.width!, label).toBeLessThanOrEqual(2048)
          expect(req.height!, label).toBeGreaterThanOrEqual(512)
          expect(req.width! * req.height!, label).toBeLessThanOrEqual(1100 * 1100)
          if (family === 'flux') expect(req.negativePrompt, label).toBe('')
          else {
            expect(req.negativePrompt!.length, label).toBeGreaterThan(10)
            expect(req.negativePrompt, label).not.toMatch(/,\s*,/)
          }
          expect(!!req.tileable, label).toBe(!!asset.tileable)
          expect(Array.isArray(r.notes), label).toBe(true)
          expect(r.family, label).toBe(family)

          // exactly one background instruction for isolated assets, none otherwise
          const bgMentions = (req.prompt.match(/background/gi) ?? []).length
          if (asset.background === 'isolated') {
            expect(r.backgroundKey, label).toBeDefined()
            expect(bgMentions, label).toBeGreaterThanOrEqual(1)
            expect(r.postProcess.background, label).toBeDefined()
          } else {
            expect(r.backgroundKey, label).toBeUndefined()
            expect(r.postProcess.background, label).toBeUndefined()
          }

          // recipe coherence
          const p = r.postProcess
          if (isPixelStyle(style)) {
            expect(p.pixelate, label).toBeDefined()
            expect(typeof p.pixelate!.size, label).toBe('number')
            expect(p.pixelate!.size as number, label).toBeLessThanOrEqual(Math.max(req.width!, req.height!) / 2)
            expect(p.palette, label).toBeDefined()
            expect(p.upscale, label).toBeGreaterThanOrEqual(1)
            expect((p.pixelate!.size as number) * p.upscale!, label).toBeLessThanOrEqual(2048)
            expect(req.upscale, label).toBe('none')
            expect(req.hiresFix, label).toBe(false)
            expect(p.defringe, label).toBeUndefined()
          } else {
            expect(p.pixelate, label).toBeUndefined()
          }
          if (asset.grid) expect(r.sheet, label).toMatchObject({ rows: expect.any(Number), cols: expect.any(Number) })
          else expect(r.sheet, label).toBeUndefined()
          if (asset.tileable) expect(p.seamless, label).toBeDefined()
          if (asset.experimental) expect(r.notes.join(' '), label).toMatch(/Experimental/)
        }
      }
    }
    expect(count).toBe(GAME_ART_STYLES.length * GAME_ASSET_TYPES.length * FAMILIES.length)
  })

  it('has no duplicated tags and no tag that is both positive and negative', () => {
    for (const style of GAME_ART_STYLES) {
      for (const asset of GAME_ASSET_TYPES) {
        for (const family of ['sdxl', 'illustrious'] as const) {
          const { request } = buildGameAssetRequest({ prompt: 'a brass lantern', styleId: style.id, assetTypeId: asset.id, family })
          const pos = request.prompt.split(',').map(t => t.trim().toLowerCase())
          const neg = request.negativePrompt!.split(',').map(t => t.trim().toLowerCase())
          expect(new Set(pos).size, `${style.id}/${asset.id}/${family} positive`).toBe(pos.length)
          expect(new Set(neg).size, `${style.id}/${asset.id}/${family} negative`).toBe(neg.length)
          expect(neg.filter(t => pos.includes(t)), `${style.id}/${asset.id}/${family}`).toEqual([])
        }
      }
    }
  })
})

describe('buildGameAssetRequest — behaviour', () => {
  it('defaults to the style family and standard quality, and passes seed/batch through', () => {
    const r = buildGameAssetRequest({ prompt: 'a knight', styleId: 'anime-cel', assetTypeId: 'character-sprite', seed: 7, batchSize: 9 })
    expect(r.family).toBe('illustrious')
    expect(r.request.model).toBe('illustrious')
    expect(r.request.quality).toBe('standard')
    expect(r.request.seed).toBe(7)
    expect(r.request.batchSize).toBe(4)
    expect(r.request.prompt.startsWith('masterpiece, best quality')).toBe(true)
    const d = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'character-sprite', quality: 'draft' })
    expect(d.request.quality).toBe('draft')
    expect(d.request.seed).toBeUndefined()
    expect(d.request.batchSize).toBeUndefined()
  })

  it('writes a natural-language FLUX prompt in a sensible order', () => {
    const { request } = buildGameAssetRequest({ prompt: '  a knight with a blue cape. ', styleId: 'pixel-16bit', assetTypeId: 'character-sprite' })
    expect(request.prompt.startsWith('16-bit pixel art game character sprite of a knight with a blue cape.')).toBe(true)
    expect(request.prompt).toMatch(/Isolated on a plain flat solid light gray background/)
    expect(request.prompt.endsWith('.')).toBe(true)
    expect(request.negativePrompt).toBe('')
  })

  it('still builds with an empty subject', () => {
    const { request } = buildGameAssetRequest({ prompt: '   ', styleId: 'voxel', assetTypeId: 'prop' })
    expect(request.prompt.startsWith('Voxel art game prop asset.')).toBe(true)
  })

  it('throws for unknown ids', () => {
    expect(() => buildGameAssetRequest({ prompt: 'x', styleId: 'nope', assetTypeId: 'prop' })).toThrow(/Unknown game art style/)
    expect(() => buildGameAssetRequest({ prompt: 'x', styleId: 'voxel', assetTypeId: 'nope' })).toThrow(/Unknown game asset type/)
  })

  it('lets the style view override the asset default, and an override beat both', () => {
    const style = getStyle('pixel-topdown-rpg')!
    const asset = getAssetType('character-sprite')!
    expect(compileGameAssetPrompt('a hero', style, asset, 'flux').view).toBe('top-down')
    expect(compileGameAssetPrompt('a hero', getStyle('pixel-16bit')!, asset, 'flux').view).toBe('three-quarter')
    const forced = compileGameAssetPrompt('a hero', style, asset, 'flux', { view: 'back' })
    expect(forced.positive).toContain('back view')
    expect(forced.positive).not.toContain('top-down view')
  })

  it('picks the key colour: asset > style > subject heuristic, and matches the recipe to it', () => {
    const grey = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'character-sprite' })
    expect(grey.backgroundKey).toBe('light-gray')
    expect(grey.postProcess.background).toMatchObject({ mode: 'flood-holes', removeShadows: true })
    const green = buildGameAssetRequest({ prompt: 'a silver knight', styleId: 'pixel-16bit', assetTypeId: 'character-sprite' })
    expect(green.backgroundKey).toBe('green')
    const white = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-1bit', assetTypeId: 'character-sprite' })
    expect(white.backgroundKey).toBe('white')
    expect(white.postProcess.background).toMatchObject({ mode: 'flood-holes' })
    expect(white.notes.join(' ')).toMatch(/White key background/)
    const vfx = buildGameAssetRequest({ prompt: 'a fire explosion', styleId: 'pixel-16bit', assetTypeId: 'vfx-strip' })
    expect(vfx.backgroundKey).toBe('black')
    expect(vfx.postProcess.background).toEqual({ mode: 'black-to-alpha' })
    expect(vfx.postProcess.alphaThreshold).toBeUndefined()
    const forced = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'character-sprite', overrides: { backgroundKey: 'green' } })
    expect(forced.request.prompt).toContain('bright green background')
  })

  it('builds the 16-bit character recipe: 96px cell, 24 colours, 5x', () => {
    const r = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'character-sprite' })
    expect(r.nativeSize).toBe(96)
    expect(r.postProcess).toMatchObject({
      pixelate: { size: 96, fit: 'content', sample: 'dominant' },
      alphaThreshold: 128,
      peelFringe: 1,
      palette: { id: 'rgb555', maxColors: 24, dither: 'none' },
      frame: { width: 96, height: 96, anchor: 'bottom' },
      upscale: 5,
    })
    expect(r.request).toMatchObject({ width: 1024, height: 1024, hiresFix: false, upscale: 'none' })
  })

  it('scales the grid by asset type and uses scene colour budgets for scenes', () => {
    const icon = buildGameAssetRequest({ prompt: 'a potion', styleId: 'pixel-16bit', assetTypeId: 'item-icon' })
    expect(icon.nativeSize).toBe(48)
    expect(icon.postProcess.frame).toEqual({ width: 48, height: 48, anchor: 'center' })
    const bg = buildGameAssetRequest({ prompt: 'a forest', styleId: 'pixel-16bit', assetTypeId: 'environment-background' })
    expect(bg.nativeSize).toBe(480)
    expect(bg.request).toMatchObject({ width: 1344, height: 768 })
    expect(bg.postProcess.pixelate).toMatchObject({ fit: 'frame' })
    expect(bg.postProcess.palette!.maxColors).toBe(64)
    expect(bg.postProcess.background).toBeUndefined()
    expect(bg.postProcess.frame).toBeUndefined()
    expect(bg.postProcess.upscale).toBeLessThanOrEqual(6)
  })

  it('non-pixel isolated assets get defringe + trim and no palette', () => {
    const r = buildGameAssetRequest({ prompt: 'a chest', styleId: 'handpainted-stylized', assetTypeId: 'prop' })
    expect(r.postProcess).toMatchObject({ defringe: true, trim: { padding: 8 } })
    expect(r.postProcess.palette).toBeUndefined()
    expect(r.postProcess.pixelate).toBeUndefined()
    expect(r.request.hiresFix).toBeUndefined()
    expect(r.nativeSize).toBeUndefined()
  })

  it('seamless textures set tileable and the seamless step', () => {
    const r = buildGameAssetRequest({ prompt: 'mossy cobblestone', styleId: 'handpainted-stylized', assetTypeId: 'seamless-texture' })
    expect(r.request.tileable).toBe(true)
    expect(r.postProcess.seamless).toEqual({ blend: 0.35 })
    expect(r.postProcess.background).toBeUndefined()
    expect(r.request.prompt).not.toMatch(/Isolated on/)
  })

  it('sprite sheets fill frame count and action, and describe the sheet', () => {
    const def = buildGameAssetRequest({ prompt: 'a ninja', styleId: 'pixel-16bit', assetTypeId: 'sprite-sheet' })
    expect(def.sheet).toEqual({ rows: 1, cols: 6, anchor: 'bottom', cellSize: 96 })
    expect(def.request.prompt).toMatch(/walk cycle animation shown as 6 sequential frames/)
    expect(def.request).toMatchObject({ width: 1536, height: 640 })
    const atk = buildGameAssetRequest({ prompt: 'a ninja', styleId: 'pixel-16bit', assetTypeId: 'sprite-sheet', overrides: { action: 'attack' } })
    expect(atk.sheet!.cols).toBe(4)
    expect(atk.request.prompt).toMatch(/sword attack swing animation shown as 4 sequential frames/)
    const eight = buildGameAssetRequest({ prompt: 'a ninja', styleId: 'pixel-16bit', assetTypeId: 'sprite-sheet', overrides: { action: 'run', frames: 8 } })
    expect(eight.sheet!.cols).toBe(8)
    const icons = buildGameAssetRequest({ prompt: 'potions', styleId: 'pixel-16bit', assetTypeId: 'icon-set', overrides: { rows: 3, cols: 5 } })
    expect(icons.sheet).toMatchObject({ rows: 3, cols: 5, cellSize: 48 })
    expect(icons.request.prompt).toMatch(/15 different separate objects/)
    expect(icons.request.prompt).toMatch(/3 rows and 5 columns/)
  })

  it('applies overrides for size, palette, grid, outline and extras', () => {
    const r = buildGameAssetRequest({
      prompt: 'a knight',
      styleId: 'pixel-16bit',
      assetTypeId: 'character-sprite',
      family: 'sdxl',
      overrides: {
        width: 770,
        height: 1000,
        pixelGrid: 48,
        paletteId: 'pico8',
        maxColors: 8,
        dither: 'bayer4',
        outline: { mode: 'outer', color: '#000000' },
        upscale: 4,
        padPowerOfTwo: true,
        extraPositive: 'glowing eyes',
        extraNegative: 'helmet',
      },
    })
    expect(r.request).toMatchObject({ width: 768, height: 1000 })
    expect(r.nativeSize).toBe(48)
    expect(r.postProcess.palette).toEqual({ id: 'pico8', maxColors: 8, dither: 'bayer4' })
    expect(r.postProcess.outline).toEqual({ mode: 'outer', color: '#000000' })
    expect(r.postProcess.upscale).toBe(4)
    expect(r.postProcess.padPowerOfTwo).toBe(true)
    expect(r.request.prompt).toContain('glowing eyes')
    expect(r.request.negativePrompt).toContain('helmet')
    expect(r.notes.join(' ')).toMatch(/pixel-art LoRA/)
  })

  it('can turn pixelation and background removal off', () => {
    const r = buildGameAssetRequest({
      prompt: 'a knight',
      styleId: 'pixel-16bit',
      assetTypeId: 'character-sprite',
      overrides: { pixelGrid: 0, removeBackground: false },
    })
    expect(r.postProcess.pixelate).toBeUndefined()
    expect(r.postProcess.background).toBeUndefined()
    expect(r.notes.join(' ')).toMatch(/Background removal is off/)
  })

  it('notes model caveats', () => {
    const flux = buildGameAssetRequest({ prompt: 'x', styleId: 'voxel', assetTypeId: 'prop', overrides: { extraNegative: 'blurry' } })
    expect(flux.request.negativePrompt).toBe('')
    expect(flux.notes.join(' ')).toMatch(/FLUX ignores negative prompts/)
    const lightning = buildGameAssetRequest({ prompt: 'x', styleId: 'voxel', assetTypeId: 'prop', family: 'sdxl-lightning' })
    expect(lightning.notes.join(' ')).toMatch(/fast draft model/)
    const ill = buildGameAssetRequest({ prompt: 'x', styleId: 'realistic-pbr', assetTypeId: 'prop', family: 'illustrious' })
    expect(ill.notes.join(' ')).toMatch(/anime model/)
    const iso = buildGameAssetRequest({ prompt: 'a tower', styleId: 'pixel-platformer', assetTypeId: 'iso-building' })
    expect(iso.notes.join(' ')).toMatch(/always drawn isometric/)
    expect(FAMILY_PROFILES.flux.usesNegative).toBe(false)
  })
})

describe('getAuthenticPixelSize', () => {
  it('maps the larger default back to the era-authentic grid and colour cap', () => {
    const r = buildGameAssetRequest({ prompt: 'a slime', styleId: 'pixel-8bit', assetTypeId: 'enemy' })
    expect(r.nativeSize).toBe(96)
    expect(r.postProcess.palette!.maxColors).toBe(10)
    expect(getAuthenticPixelSize('pixel-8bit', { pixelGrid: 96, maxColors: 10 })).toEqual({ pixelGrid: 48, maxColors: 6 })
  })

  it('scales with the asset type (an icon is half a sprite) and keeps fixed-palette colour counts', () => {
    expect(getAuthenticPixelSize('pixel-16bit', { pixelGrid: 48, maxColors: 24 })).toEqual({ pixelGrid: 32, maxColors: 16 })
    expect(getAuthenticPixelSize('pixel-gameboy', { pixelGrid: 64, maxColors: 4 })).toEqual({ pixelGrid: 32, maxColors: 4 })
  })

  it('is undefined for styles without a separate authentic size, and for off / auto grids', () => {
    expect(getAuthenticPixelSize('pixel-hd', { pixelGrid: 128, maxColors: 48 })).toBeUndefined()
    expect(getAuthenticPixelSize('render-3d', { pixelGrid: 64, maxColors: 0 })).toBeUndefined()
    expect(getAuthenticPixelSize('pixel-8bit', { pixelGrid: 'auto', maxColors: 10 })).toBeUndefined()
  })
})
