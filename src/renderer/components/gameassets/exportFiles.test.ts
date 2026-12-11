import { describe, it, expect } from 'vitest'
import { buildGameAssetRequest, loadPixelImage } from '@/lib/gameassets'
import { ATLAS_FORMATS, assetBaseName, buildExportFiles, getAtlasFormat, kebab } from './exportFiles'
import { controlsFromRecipe, processAsset } from './studioRecipe'
import { dataUrlOf, sheetImage, spriteImage } from './testFixtures'

describe('names', () => {
  it('kebab-cases subjects', () => {
    expect(kebab("A Knight's  Blue Cape!")).toBe('a-knights-blue-cape')
    expect(kebab('Épée élégante')).toBe('epee-elegante')
    expect(kebab('   ')).toBe('')
    expect(kebab('one two three four five six seven eight nine ten eleven', 20).length).toBeLessThanOrEqual(20)
  })

  it('builds subject + style + size', () => {
    expect(assetBaseName('A knight', 'pixel-16bit', 256, 256)).toBe('a-knight-pixel-16bit-256x256')
    expect(assetBaseName('', 'pixel-16bit', 64, 32)).toBe('asset-pixel-16bit-64x32')
  })
})

describe('buildExportFiles', () => {
  it('single asset: one PNG at the export scale, in a folder named from the subject', async () => {
    const b = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-8bit', assetTypeId: 'character-sprite' })
    const processed = processAsset(spriteImage(96), b.postProcess, controlsFromRecipe(b.postProcess))
    const bundle = buildExportFiles({ subject: 'A Knight', styleId: 'pixel-8bit', image: processed.image, scale: 4, rawDataUrl: 'data:image/png;base64,RAW', includeRaw: false })
    expect(bundle.folderName).toBe('a-knight')
    expect(bundle.files.map(f => f.name)).toEqual(['a-knight-pixel-8bit-384x384.png'])
    expect(bundle.files[0].dataUrl).toMatch(/^data:image\/png;base64,/)
    const written = await loadPixelImage(bundle.files[0].dataUrl!)
    expect([written.width, written.height]).toEqual([384, 384])
    expect(written.data[3]).toBe(0) // transparency survives the PNG
  })

  it('optionally adds the untouched original in a source/ subfolder', () => {
    const raw = dataUrlOf(spriteImage(16))
    const bundle = buildExportFiles({ subject: 'gem', styleId: 'pixel-8bit', image: spriteImage(16), scale: 1, rawDataUrl: raw, includeRaw: true })
    expect(bundle.files.map(f => f.name)).toEqual(['gem-pixel-8bit-16x16.png', 'source/gem-pixel-8bit-16x16-original.png'])
    expect(bundle.files[1].dataUrl).toBe(raw)
  })

  it('sheet: PNG + atlas whose rects are scaled and whose image field is the PNG name', () => {
    const b = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'sprite-sheet', overrides: { action: 'idle' } })
    const processed = processAsset(sheetImage(4, 64), b.postProcess, controlsFromRecipe(b.postProcess, b.sheet), { sheet: b.sheet, name: 'knight' })
    const cell = processed.atlas!.frames[0].width
    const bundle = buildExportFiles({ subject: 'a knight', styleId: 'pixel-16bit', image: processed.image, scale: 2, atlas: processed.atlas, atlasFormat: 'json-hash' })
    const png = `a-knight-pixel-16bit-${processed.width * 2}x${processed.height * 2}.png`
    expect(bundle.files.map(f => f.name)).toEqual([png, png.replace(/\.png$/, '.json')])
    const json = JSON.parse(bundle.files[1].text!)
    expect(json.meta.image).toBe(png)
    expect(json.meta.size).toEqual({ w: processed.width * 2, h: processed.height * 2 })
    expect(Object.keys(json.frames)).toHaveLength(4)
    expect(json.frames.knight_1.frame).toEqual({ x: cell * 2, y: 0, w: cell * 2, h: cell * 2 })
  })

  it('writes each atlas format with its own extension and references the PNG', () => {
    const b = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'sprite-sheet' })
    const processed = processAsset(sheetImage(4, 64), b.postProcess, { ...controlsFromRecipe(b.postProcess, b.sheet), cols: 4 }, { sheet: b.sheet })
    for (const format of ATLAS_FORMATS) {
      const bundle = buildExportFiles({ subject: 'knight', styleId: 'pixel-16bit', image: processed.image, scale: 1, atlas: processed.atlas, atlasFormat: format.id })
      expect(bundle.files).toHaveLength(2)
      expect(bundle.files[1].name.endsWith(format.suffix), format.id).toBe(true)
      expect(bundle.files[1].text, format.id).toContain(bundle.files[0].name)
    }
  })

  it('marks exactly the Godot and Unity formats as untested in engine', () => {
    expect(ATLAS_FORMATS.filter(f => f.untested).map(f => f.id)).toEqual(['godot', 'unity'])
    expect(getAtlasFormat('godot').hint).toMatch(/untested in engine/i)
    expect(getAtlasFormat('unity').hint).toMatch(/untested in engine/i)
  })

  it('writes no atlas file when no format is chosen', () => {
    const b = buildGameAssetRequest({ prompt: 'a knight', styleId: 'pixel-16bit', assetTypeId: 'sprite-sheet' })
    const processed = processAsset(sheetImage(4, 64), b.postProcess, controlsFromRecipe(b.postProcess, b.sheet), { sheet: b.sheet })
    expect(buildExportFiles({ subject: 'k', styleId: 's', image: processed.image, scale: 1, atlas: processed.atlas }).files).toHaveLength(1)
  })
})
