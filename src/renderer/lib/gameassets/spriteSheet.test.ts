import { describe, it, expect } from 'vitest'
import { countColors, createImage, setPixel, upscaleNearest } from './pixelOps'
import {
  detectCells,
  frameIndexAt,
  gridRects,
  normalizeFrames,
  packFrames,
  processSpriteSheet,
  scaleAtlas,
  sliceAuto,
  sliceGrid,
  toAsepriteJson,
  toCssSprites,
  toGodotSpriteFrames,
  toJsonHash,
  toUnityJson,
} from './spriteSheet'
import { img, px, rows } from './testUtils'

describe('sliceGrid', () => {
  it('cuts a sheet row-major', () => {
    const sheet = img(['RRGG', 'RRGG', 'BBWW', 'BBWW'])
    const frames = sliceGrid(sheet, { rows: 2, cols: 2 })
    expect(frames.map(f => rows(f.image))).toEqual([
      ['RR', 'RR'],
      ['GG', 'GG'],
      ['BB', 'BB'],
      ['WW', 'WW'],
    ])
    expect(frames[3].source).toEqual({ x: 2, y: 2, width: 2, height: 2 })
    expect(frames.map(f => f.index)).toEqual([0, 1, 2, 3])
  })

  it('honours margin and spacing', () => {
    expect(gridRects(11, 6, { rows: 1, cols: 2, margin: 1, spacing: 1 })).toEqual([
      { x: 1, y: 1, width: 4, height: 4 },
      { x: 6, y: 1, width: 4, height: 4 },
    ])
    const sheet = img(['......', '.R.G..', '......'])
    const frames = sliceGrid(sheet, { rows: 1, cols: 2, margin: 1, spacing: 1 })
    expect(frames.map(f => rows(f.image))).toEqual([['R'], ['G']])
  })
})

describe('detectCells / sliceAuto', () => {
  const sheet = img([
    '..........',
    '.RR...GGG.',
    '.RR...GGG.',
    '..........',
    '..........',
    '.B.....W..',
    '.B........',
    '..........',
  ])

  it('finds tight cell rects from transparent gutters, row-major', () => {
    expect(detectCells(sheet, { minGap: 1, minSize: 1 })).toEqual([
      { x: 1, y: 1, width: 2, height: 2 },
      { x: 6, y: 1, width: 3, height: 2 },
      { x: 1, y: 5, width: 1, height: 2 },
      { x: 7, y: 5, width: 1, height: 1 },
    ])
  })

  it('merges across gaps smaller than minGap and drops cells below minSize', () => {
    const a = img(['R.R....G', 'R.R....G'])
    expect(detectCells(a, { minGap: 2, minSize: 1 })).toEqual([
      { x: 0, y: 0, width: 3, height: 2 },
      { x: 7, y: 0, width: 1, height: 2 },
    ])
    expect(detectCells(a, { minGap: 2, minSize: 2 })).toEqual([{ x: 0, y: 0, width: 3, height: 2 }])
    expect(detectCells(createImage(4, 4))).toEqual([])
  })

  it('sliceAuto uses detected cells when the count matches and the grid otherwise', () => {
    const big = upscaleNearest(sheet, 8)
    const ok = sliceAuto(big, { rows: 2, cols: 2 })
    expect(ok.usedGrid).toBe(false)
    expect(ok.frames).toHaveLength(4)
    expect([ok.frames[1].image.width, ok.frames[1].image.height]).toEqual([24, 16])
    const wrong = sliceAuto(big, { rows: 1, cols: 3 })
    expect(wrong.usedGrid).toBe(true)
    expect(wrong.frames).toHaveLength(3)
    expect(sliceAuto(createImage(8, 8)).frames).toEqual([])
  })
})

describe('normalizeFrames', () => {
  const frames = sliceGrid(img(['R....GG.', '.....GG.', '.....GG.', '........']), { rows: 1, cols: 2 })

  it('re-centres frames on uniform cells with a shared baseline', () => {
    const out = normalizeFrames(frames, { cellWidth: 4, cellHeight: 4, anchor: 'bottom' })
    expect(rows(out[0].image)).toEqual(['....', '....', '....', '.R..'])
    expect(rows(out[1].image)).toEqual(['....', '.GG.', '.GG.', '.GG.'])
  })

  it('centre anchor and derived cell size', () => {
    const out = normalizeFrames(frames, { anchor: 'center' })
    expect(rows(out[0].image)).toEqual(['..', 'R.', '..'])
    expect(rows(out[1].image)).toEqual(['GG', 'GG', 'GG'])
    const padded = normalizeFrames(frames, { anchor: 'bottom', padding: 1 })
    expect(rows(padded[0].image)).toEqual(['....', '....', '....', '.R..', '....'])
  })

  it('keeps empty frames empty', () => {
    const out = normalizeFrames([{ image: createImage(3, 3), index: 0, source: { x: 0, y: 0, width: 3, height: 3 } }], { cellWidth: 2, cellHeight: 2 })
    expect(rows(out[0].image)).toEqual(['..', '..'])
  })
})

describe('packFrames', () => {
  const a = img(['RR', 'RR'])
  const b = img(['GG', 'GG'])
  const c = img(['B'])

  it('packs on a grid and describes it in the atlas', () => {
    const { image, atlas } = packFrames([a, b, c], { columns: 2, name: 'hero', fps: 10 })
    expect(rows(image)).toEqual(['RRGG', 'RRGG', 'B...', '....'])
    expect(atlas).toMatchObject({ image: 'hero.png', width: 4, height: 4 })
    expect(atlas.frames).toEqual([
      { name: 'hero_0', x: 0, y: 0, width: 2, height: 2, duration: 100 },
      { name: 'hero_1', x: 2, y: 0, width: 2, height: 2, duration: 100 },
      { name: 'hero_2', x: 0, y: 2, width: 2, height: 2, duration: 100 },
    ])
    expect(atlas.animations).toEqual([{ name: 'hero', from: 0, to: 2, loop: true }])
  })

  it('supports padding, power-of-two and custom names', () => {
    const { image, atlas } = packFrames([a, b, c], { padding: 1, powerOfTwo: true, names: ['idle', 'walk', 'jump'] })
    expect([image.width, image.height]).toEqual([16, 4])
    expect(atlas.frames.map(f => [f.name, f.x, f.y])).toEqual([
      ['idle', 1, 1],
      ['walk', 4, 1],
      ['jump', 7, 1],
    ])
    expect(px(image, 4, 1)).toEqual([0, 255, 0, 255])
    expect(px(image, 3, 1)).toEqual([0, 0, 0, 0])
  })

  it('round-trips: slice -> pack -> slice gives the same frames', () => {
    const sheet = img(['RRGGBB', 'RKGKBK', 'WWYYMM', 'W.Y.M.'])
    const frames = sliceGrid(sheet, { rows: 2, cols: 3 })
    const { image, atlas } = packFrames(frames, { columns: 3 })
    expect(rows(image)).toEqual(rows(sheet))
    const again = sliceGrid(image, { rows: 2, cols: 3 })
    expect(again.map(f => rows(f.image))).toEqual(frames.map(f => rows(f.image)))
    expect(atlas.frames.map(f => ({ x: f.x, y: f.y, width: f.width, height: f.height }))).toEqual(frames.map(f => f.source))
  })

  it('handles an empty list and accepts SpriteFrame or PixelImage', () => {
    const empty = packFrames([])
    expect(empty.atlas.frames).toEqual([])
    expect(empty.atlas.animations).toEqual([])
    expect(packFrames([{ image: a, index: 0, source: { x: 0, y: 0, width: 2, height: 2 } }]).atlas.frames).toHaveLength(1)
  })

  it('scaleAtlas multiplies every rect', () => {
    const { atlas } = packFrames([a, b])
    const s = scaleAtlas(atlas, 4)
    expect([s.width, s.height]).toEqual([16, 8])
    expect(s.frames[1]).toMatchObject({ x: 8, y: 0, width: 8, height: 8 })
    expect(atlas.frames[1].x).toBe(2)
  })
})

describe('exporters', () => {
  const { atlas } = packFrames([img(['RR', 'RR']), img(['GG', 'GG']), img(['BB', 'BB']), img(['WW', 'WW'])], {
    columns: 2,
    name: 'hero',
    fps: 8,
    animations: [
      { name: 'idle', from: 0, to: 1, loop: true },
      { name: 'hit', from: 2, to: 3, loop: false },
    ],
  })

  it('JSON hash (TexturePacker / Phaser / Pixi)', () => {
    const j = JSON.parse(toJsonHash(atlas))
    expect(Object.keys(j.frames)).toEqual(['hero_0', 'hero_1', 'hero_2', 'hero_3'])
    expect(j.frames.hero_3).toEqual({
      frame: { x: 2, y: 2, w: 2, h: 2 },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: 2, h: 2 },
      sourceSize: { w: 2, h: 2 },
      pivot: { x: 0.5, y: 0.5 },
    })
    expect(j.animations).toEqual({ idle: ['hero_0', 'hero_1'], hit: ['hero_2', 'hero_3'] })
    expect(j.meta).toMatchObject({ image: 'hero.png', size: { w: 4, h: 4 }, scale: '1' })
  })

  it('Aseprite-style JSON', () => {
    const j = JSON.parse(toAsepriteJson(atlas))
    expect(j.frames).toHaveLength(4)
    expect(j.frames[1]).toMatchObject({ filename: 'hero_1', frame: { x: 2, y: 0, w: 2, h: 2 }, duration: 125 })
    expect(j.meta.frameTags).toEqual([
      { name: 'idle', from: 0, to: 1, direction: 'forward' },
      { name: 'hit', from: 2, to: 3, direction: 'forward' },
    ])
    expect(j.meta.size).toEqual({ w: 4, h: 4 })
  })

  it('Godot SpriteFrames .tres', () => {
    const t = toGodotSpriteFrames(atlas)
    const lines = t.split('\n')
    expect(lines[0]).toBe('[gd_resource type="SpriteFrames" load_steps=6 format=3]')
    expect(t).toContain('[ext_resource type="Texture2D" path="res://hero.png" id="1_sheet"]')
    expect((t.match(/\[sub_resource type="AtlasTexture"/g) ?? []).length).toBe(4)
    expect(t).toContain('[sub_resource type="AtlasTexture" id="AtlasTexture_3"]\natlas = ExtResource("1_sheet")\nregion = Rect2(2, 2, 2, 2)')
    expect(t).toContain('"name": &"idle"')
    expect(t).toContain('"loop": false,\n"name": &"hit",\n"speed": 8.0')
    expect(t).toContain('"texture": SubResource("AtlasTexture_2")')
    expect(t.indexOf('[resource]')).toBeGreaterThan(t.lastIndexOf('[sub_resource'))
    expect(toGodotSpriteFrames(atlas, { resPath: 'res://art/h.png' })).toContain('path="res://art/h.png"')
  })

  it('Unity JSON flips Y to a bottom-left origin', () => {
    const j = JSON.parse(toUnityJson(atlas, { pixelsPerUnit: 32 }))
    expect(j.pixelsPerUnit).toBe(32)
    expect(j.filterMode).toBe('Point')
    expect(j.sprites[0]).toEqual({ name: 'hero_0', rect: { x: 0, y: 2, width: 2, height: 2 }, pivot: { x: 0.5, y: 0 }, alignment: 'Custom' })
    expect(j.sprites[3].rect).toEqual({ x: 2, y: 0, width: 2, height: 2 })
    expect(j.animations[0]).toEqual({ name: 'idle', loop: true, frameRate: 8, sprites: ['hero_0', 'hero_1'] })
    expect(JSON.parse(toUnityJson(atlas)).pixelsPerUnit).toBe(16)
  })

  it('CSS sprites', () => {
    const css = toCssSprites(atlas, { prefix: 'hero' })
    expect(css).toContain(".hero {\n  background-image: url('hero.png');")
    expect(css).toContain('image-rendering: pixelated;')
    expect(css).toContain('.hero-hero_3 { width: 2px; height: 2px; background-position: -2px -2px; }')
    expect(css).toContain('@keyframes hero-idle { from { background-position: -0px -0px; } to { background-position: -4px -0px; } }')
    expect(css).toContain('animation: hero-idle 250ms steps(2) infinite;')
    expect(css).toContain('animation: hero-hit 250ms steps(2) 1 forwards;')
  })
})

describe('frameIndexAt', () => {
  it('advances with time and loops', () => {
    expect(frameIndexAt(0, 10, 4)).toBe(0)
    expect(frameIndexAt(99, 10, 4)).toBe(0)
    expect(frameIndexAt(100, 10, 4)).toBe(1)
    expect(frameIndexAt(399, 10, 4)).toBe(3)
    expect(frameIndexAt(400, 10, 4)).toBe(0)
    expect(frameIndexAt(950, 10, 4)).toBe(1)
  })

  it('holds the last frame when not looping', () => {
    expect(frameIndexAt(5000, 10, 4, { loop: false })).toBe(3)
  })

  it('ping-pongs without repeating the ends', () => {
    const seq = Array.from({ length: 8 }, (_, i) => frameIndexAt(i * 100, 10, 4, { pingPong: true }))
    expect(seq).toEqual([0, 1, 2, 3, 2, 1, 0, 1])
    expect(frameIndexAt(99999, 10, 4, { pingPong: true, loop: false })).toBe(0)
  })

  it('is safe for degenerate input', () => {
    expect(frameIndexAt(500, 10, 1)).toBe(0)
    expect(frameIndexAt(500, 0, 4)).toBe(0)
    expect(frameIndexAt(-5, 10, 4)).toBe(0)
    expect(frameIndexAt(NaN, 10, 4)).toBe(0)
  })
})

describe('processSpriteSheet', () => {
  /** 3 frames on magenta, drawn at 8x: different sizes and positions, like a generated strip. */
  const generated = () => {
    const sheet = createImage(240, 80, [255, 0, 255, 255])
    const block = (x0: number, y0: number, w: number, h: number, c: [number, number, number, number]) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setPixel(sheet, x, y, c)
    }
    block(16, 8, 32, 64, [200, 30, 30, 255]) // tall
    block(104, 40, 32, 32, [30, 30, 200, 255]) // short, lower
    block(176, 24, 48, 48, [30, 200, 30, 255]) // wide
    return sheet
  }

  it('produces uniform cells with one shared scale, baseline, palette and a matching atlas', () => {
    const res = processSpriteSheet(generated(), { rows: 1, cols: 3, cellSize: 8, anchor: 'bottom', name: 'walk', fps: 10 }, {
      background: { mode: 'flood', tolerance: 60 },
      pixelate: { size: 24, sample: 'dominant' },
      alphaThreshold: 128,
      palette: { colors: ['#ff0000', '#0000ff', '#00ff00'] },
      upscale: 2,
    })
    expect(res.usedGrid).toBe(false)
    expect(res.warnings).toEqual([])
    expect([res.image.width, res.image.height]).toEqual([48, 16])
    expect(res.atlas).toMatchObject({ image: 'walk.png', width: 48, height: 16 })
    expect(res.atlas.frames.map(f => [f.x, f.y, f.width, f.height])).toEqual([
      [0, 0, 16, 16],
      [16, 0, 16, 16],
      [32, 0, 16, 16],
    ])
    // native cells: the tallest sprite (64px) defines the scale (1/8), so 32px -> 4px and 48px -> 6px
    expect(res.frames.map(f => rows(f.image, { r: [200, 30, 30, 255], b: [30, 30, 200, 255], g: [30, 200, 30, 255] }))).toEqual([
      ['..rrrr..', '..rrrr..', '..rrrr..', '..rrrr..', '..rrrr..', '..rrrr..', '..rrrr..', '..rrrr..'],
      ['........', '........', '........', '........', '..bbbb..', '..bbbb..', '..bbbb..', '..bbbb..'],
      ['........', '........', '.gggggg.', '.gggggg.', '.gggggg.', '.gggggg.', '.gggggg.', '.gggggg.'],
    ])
    expect(countColors(res.image)).toBe(3)
    expect(px(res.image, 6, 2)).toEqual([255, 0, 0, 255])
    expect(px(res.image, 0, 0)).toEqual([0, 0, 0, 0])
  })

  it('keeps the sprites the model actually drew when their count differs from the request', () => {
    // generated() has 3 clean, separate sprites; 4 were asked for. Slicing a 4x1 grid would cut them in half.
    const res = processSpriteSheet(generated(), { rows: 1, cols: 4, cellSize: 8 }, { background: { mode: 'flood', tolerance: 60 }, alphaThreshold: 128 })
    expect(res.usedGrid).toBe(false)
    expect(res.warnings.join(' ')).toMatch(/drew 3 sprites where 4 were requested/)
    expect(res.atlas.frames).toHaveLength(3)
  })

  it('keeps resolution for non-pixel styles and pads the atlas to power of two on request', () => {
    const res = processSpriteSheet(generated(), { rows: 1, cols: 3, anchor: 'center' }, { background: { mode: 'flood', tolerance: 60 }, padPowerOfTwo: true })
    // largest trimmed frame is 48x64, +2px padding each side
    expect(res.atlas.frames[0]).toMatchObject({ width: 52, height: 68 })
    expect([res.image.width, res.image.height]).toEqual([256, 128])
  })
})
