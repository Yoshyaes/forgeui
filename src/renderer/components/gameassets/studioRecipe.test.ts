import { describe, it, expect } from 'vitest'
import { GAME_ART_STYLES, GAME_ASSET_TYPES, applyRecipeDetailed, buildGameAssetRequest, type PostProcessRecipe } from '@/lib/gameassets'
import { controlsFromRecipe, effectiveExportScale, maxExportScale, processAsset, recipeFromControls, seamLabel, sheetFromControls } from './studioRecipe'
import { sheetImage, spriteImage, textureImage } from './testFixtures'

const build = (styleId: string, assetTypeId: string, prompt = 'a knight') => buildGameAssetRequest({ prompt, styleId, assetTypeId })
const nonPixelStyle = GAME_ART_STYLES.find(s => s.post.pixelGrid === undefined)!.id

/** What the UI is expected to reproduce: the library recipe without the export upscale and without a no-op palette step. */
function normalise(recipe: PostProcessRecipe): PostProcessRecipe {
  const r: PostProcessRecipe = { ...recipe }
  delete r.upscale
  if (r.palette && (r.palette.id ?? 'adaptive') === 'adaptive' && !r.palette.maxColors && !r.palette.colors?.length) delete r.palette
  return r
}

describe('controls <-> recipe', () => {
  it('reproduces the library recipe for every style x asset type when no control is touched', () => {
    let checked = 0
    for (const style of GAME_ART_STYLES) {
      for (const type of GAME_ASSET_TYPES) {
        const b = build(style.id, type.id)
        const controls = controlsFromRecipe(b.postProcess, b.sheet)
        expect(recipeFromControls(b.postProcess, controls, !!b.sheet), `${style.id} / ${type.id}`).toEqual(normalise(b.postProcess))
        if (b.sheet) expect(sheetFromControls(b.sheet, controls)).toMatchObject(b.sheet)
        checked++
      }
    }
    expect(checked).toBe(GAME_ART_STYLES.length * GAME_ASSET_TYPES.length)
  })

  it('reads the style defaults into controls (8-bit character sprite)', () => {
    const b = build('pixel-8bit', 'character-sprite')
    const c = controlsFromRecipe(b.postProcess, b.sheet)
    expect(c).toMatchObject({ removeBackground: true, tolerance: 0, pixelGrid: 96, paletteId: 'nes', maxColors: 10, dither: 'none', outline: 'none', trim: false, padPowerOfTwo: false })
    expect(c.exportScale).toBe(5)
  })

  it('turning the pixel grid off drops the pixel-only steps and defringes instead', () => {
    const b = build('pixel-8bit', 'character-sprite')
    const r = recipeFromControls(b.postProcess, { ...controlsFromRecipe(b.postProcess), pixelGrid: 'off' })
    expect(r.pixelate).toBeUndefined()
    expect(r.frame).toBeUndefined()
    expect(r.peelFringe).toBeUndefined()
    expect(r.defringe).toBe(true)
  })

  it('auto grid asks the library to detect the grid, falling back to the style size', () => {
    const b = build('pixel-8bit', 'character-sprite')
    const r = recipeFromControls(b.postProcess, { ...controlsFromRecipe(b.postProcess), pixelGrid: 'auto' })
    expect(r.pixelate).toMatchObject({ size: 'auto', fallbackSize: 96 })
    expect(r.frame).toBeUndefined()
  })

  it('background off removes every background-dependent step; tolerance is passed through when on', () => {
    const b = build('pixel-16bit', 'item-icon')
    const base = controlsFromRecipe(b.postProcess)
    const off = recipeFromControls(b.postProcess, { ...base, removeBackground: false })
    expect(off.background).toBeUndefined()
    expect(off.alphaThreshold).toBeUndefined()
    expect(off.frame).toBeUndefined()
    expect(off.pixelate?.fit).toBe('frame')
    const on = recipeFromControls(b.postProcess, { ...base, tolerance: 120 })
    expect(on.background).toMatchObject({ mode: b.postProcess.background!.mode, tolerance: 120 })
    // Auto (0) sends no tolerance, so the library measures it from the backdrop
    const auto = recipeFromControls(b.postProcess, { ...base, tolerance: 0 })
    expect(auto.background).toEqual(b.postProcess.background)
    expect(auto.background).not.toHaveProperty('tolerance')
  })

  it('adds background removal, palette, outline, trim and padding to a recipe that has none of them', () => {
    const b = build(nonPixelStyle, 'concept-art')
    const base = controlsFromRecipe(b.postProcess)
    expect(base.removeBackground).toBe(false)
    const r = recipeFromControls(b.postProcess, {
      ...base,
      removeBackground: true,
      tolerance: 30,
      paletteId: 'pico8',
      maxColors: 8,
      dither: 'bayer4',
      outline: 'outer',
      outlineColor: '#112233',
      trim: true,
      padPowerOfTwo: true,
    })
    expect(r.background).toEqual({ mode: 'flood-holes', color: 'auto', removeShadows: true, tolerance: 30 })
    expect(r.palette).toEqual({ id: 'pico8', maxColors: 8, dither: 'bayer4' })
    expect(r.outline).toEqual({ mode: 'outer', color: '#112233' })
    expect(r.trim).toEqual({ padding: 8 })
    expect(r.padPowerOfTwo).toBe(true)
  })

  it('trim replaces the uniform square frame for pixel sprites', () => {
    const b = build('pixel-16bit', 'character-sprite')
    const r = recipeFromControls(b.postProcess, { ...controlsFromRecipe(b.postProcess), trim: true })
    expect(r.frame).toBeUndefined()
    expect(r.trim).toEqual({ padding: 0 })
  })

  it('sheet controls map to rows / cols / cell size, clamped to 1-12', () => {
    const b = build('pixel-16bit', 'sprite-sheet')
    const c = controlsFromRecipe(b.postProcess, b.sheet)
    expect(c.pixelGrid).toBe(b.sheet!.cellSize)
    expect(sheetFromControls(b.sheet!, { ...c, cols: 40, rows: 0, pixelGrid: 48 })).toMatchObject({ cols: 12, rows: 1, cellSize: 48, anchor: b.sheet!.anchor })
    expect(sheetFromControls(b.sheet!, { ...c, pixelGrid: 'off' }).cellSize).toBeUndefined()
  })
})

describe('processAsset', () => {
  it('produces a native-grid transparent sprite and never applies the export scale itself', () => {
    const b = build('pixel-8bit', 'character-sprite')
    const controls = controlsFromRecipe(b.postProcess)
    const out = processAsset(spriteImage(96), b.postProcess, controls)
    expect([out.width, out.height]).toEqual([96, 96])
    expect(out.image.data[3]).toBe(0) // corner is transparent
    expect(out.colorCount).toBeGreaterThan(0)
    expect(out.colorCount).toBeLessThanOrEqual(10)
    expect(out.palette.length).toBe(out.colorCount)
    // same pixels as the library's own run at upscale 1
    const lib = applyRecipeDetailed(spriteImage(96), { ...b.postProcess, upscale: 1 })
    expect(Array.from(out.image.data)).toEqual(Array.from(lib.image.data))
  })

  it('changes the result when a control changes, from the same raw image', () => {
    const b = build('pixel-8bit', 'character-sprite')
    const raw = spriteImage(96)
    const controls = controlsFromRecipe(b.postProcess)
    expect(processAsset(raw, b.postProcess, controls).width).toBe(96)
    expect(processAsset(raw, b.postProcess, { ...controls, pixelGrid: 64 }).width).toBe(64)
    expect(processAsset(raw, b.postProcess, { ...controls, removeBackground: false }).image.data[3]).toBe(255)
  })

  it('slices sheets into an atlas with one frame per cell and keeps the sprites actually drawn', () => {
    const b = build('pixel-16bit', 'sprite-sheet')
    const controls = { ...controlsFromRecipe(b.postProcess, b.sheet), cols: 4, rows: 1 }
    const out = processAsset(sheetImage(4, 64), b.postProcess, controls, { sheet: b.sheet, name: 'knight' })
    expect(out.atlas?.frames).toHaveLength(4)
    expect(out.atlas?.frames[0].name).toBe('knight_0')
    expect(out.frames).toHaveLength(4)
    expect(out.usedGrid).toBe(false)
    expect(out.atlas!.width).toBe(out.width)
    // Asking for 3 when 4 clean sprites were drawn keeps all 4 rather than cutting them on a 3x1 grid
    const wrong = processAsset(sheetImage(4, 64), b.postProcess, { ...controls, cols: 3 }, { sheet: b.sheet })
    expect(wrong.usedGrid).toBe(false)
    expect(wrong.frames).toHaveLength(4)
    expect(wrong.warnings.join(' ')).toMatch(/drew 4 sprites where 3 were requested/)
  })

  it('reports a seam score before and after for tileable assets', () => {
    const b = build(nonPixelStyle, 'seamless-texture')
    const out = processAsset(textureImage(64), b.postProcess, controlsFromRecipe(b.postProcess), { tileable: true })
    expect(out.seam).toBeDefined()
    expect(out.seam!.before).toBeGreaterThan(2)
    expect(out.seam!.after).toBeLessThan(out.seam!.before)
  })
})

describe('export scale + seam label', () => {
  it('caps the export scale so the PNG stays within 4096px', () => {
    expect(maxExportScale(32, 32)).toBe(128)
    expect(maxExportScale(1024, 512)).toBe(4)
    const c = { ...controlsFromRecipe({}), exportScale: 8 }
    expect(effectiveExportScale(c, 1024, 1024)).toBe(4)
    expect(effectiveExportScale(c, 64, 64)).toBe(8)
  })

  it('labels seam scores', () => {
    expect(seamLabel(1.1).tone).toBe('good')
    expect(seamLabel(1.8).tone).toBe('warn')
    expect(seamLabel(4).tone).toBe('bad')
    expect(seamLabel(NaN).text).toBe('not measurable')
  })
})
