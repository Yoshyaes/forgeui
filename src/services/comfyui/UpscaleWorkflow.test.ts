import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  UPSCALE_MODELS,
  createUpscaleWorkflow,
  createUpscaleFromBase64Workflow,
  createTiledUpscaleWorkflow,
  createUpscaleEnhanceWorkflow,
  recommendUpscaleModel,
} from './UpscaleWorkflow'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createUpscaleWorkflow', () => {
  it('chains LoadImage → model → upscale → save with a scale-tagged prefix', () => {
    const wf = createUpscaleWorkflow('input.png', { scale: 2 }, 'c')
    expect(wf.prompt['1'].inputs.image).toBe('input.png')
    expect(wf.prompt['2'].inputs.model_name).toBe('4x-UltraSharp.pth') // default model
    expect(wf.prompt['3'].class_type).toBe('ImageUpscaleWithModel')
    expect(wf.prompt['4'].inputs.filename_prefix).toBe('ForgeUI_upscaled_2x')
    expect(wf.prompt._saveNodeId).toBe('4')
  })
})

describe('createUpscaleFromBase64Workflow', () => {
  it('loads the image from a base64 node', () => {
    const wf = createUpscaleFromBase64Workflow('BASE64DATA', { scale: 4 }, 'c')
    expect(wf.prompt['1'].class_type).toBe('LoadImageBase64')
    expect(wf.prompt['1'].inputs.image).toBe('BASE64DATA')
    expect(wf.prompt._saveNodeId).toBe('4')
  })
})

describe('createTiledUpscaleWorkflow', () => {
  it('uses UltimateSDUpscale with the configured tile size', () => {
    const wf = createTiledUpscaleWorkflow('input.png', { tileSize: 768, overlap: 48 }, 'c')
    expect(wf.prompt['3'].class_type).toBe('UltimateSDUpscale')
    expect(wf.prompt['3'].inputs.tile_width).toBe(768)
    expect(wf.prompt['3'].inputs.overlap).toBe(48)
  })

  it('defaults the tile size to 512', () => {
    const wf = createTiledUpscaleWorkflow('input.png', {}, 'c')
    expect(wf.prompt['3'].inputs.tile_width).toBe(512)
  })
})

describe('createUpscaleEnhanceWorkflow', () => {
  it('upscales then refines through img2img at a low denoise', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const wf = createUpscaleEnhanceWorkflow('input.png', 'a clean ui', { denoise: 0.3 }, 'c')
    expect(wf.prompt['3'].class_type).toBe('ImageUpscaleWithModel')
    expect(wf.prompt['4'].class_type).toBe('CheckpointLoaderSimple')
    expect(wf.prompt['6'].inputs.text).toContain('a clean ui')
    expect(wf.prompt['8'].inputs.denoise).toBe(0.3)
    expect(wf.prompt['8'].inputs.seed).toBe(0)
    expect(wf.prompt._saveNodeId).toBe('10')
  })
})

describe('recommendUpscaleModel', () => {
  it('maps content types to catalog model keys', () => {
    expect(recommendUpscaleModel('ui')).toBe('4x-UltraSharp')
    expect(recommendUpscaleModel('anime')).toBe('RealESRGAN_x4plus_anime_6B')
    expect(recommendUpscaleModel('art')).toBe('4x-FoolhardyRemacri')
    expect(recommendUpscaleModel('photo')).toBe('RealESRGAN_x4plus')
    expect(UPSCALE_MODELS[recommendUpscaleModel('ui')].name).toBe('4x-UltraSharp.pth')
  })
})
