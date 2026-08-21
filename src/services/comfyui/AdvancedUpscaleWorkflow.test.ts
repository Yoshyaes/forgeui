import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  UPSCALE_MODELS,
  createSimpleUpscaleWorkflow,
  createTiledUpscaleWorkflow,
  createUpscaleRefineSimpleWorkflow,
  getUpscaleRecommendation,
} from './AdvancedUpscaleWorkflow'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createSimpleUpscaleWorkflow', () => {
  it('chains LoadImage → UpscaleModelLoader → ImageUpscaleWithModel → SaveImage', () => {
    const wf = createSimpleUpscaleWorkflow('input.png', { model: '4x-UltraSharp.pth', scale: 4 }, 'c')
    expect(wf.prompt['1'].class_type).toBe('LoadImage')
    expect(wf.prompt['1'].inputs.image).toBe('input.png')
    expect(wf.prompt['2'].inputs.model_name).toBe('4x-UltraSharp.pth')
    expect(wf.prompt['3'].class_type).toBe('ImageUpscaleWithModel')
    expect(wf.prompt['4'].inputs.filename_prefix).toBe('ForgeUI_upscaled_4x')
    expect(wf.prompt._saveNodeId).toBe('4')
    expect(wf.client_id).toBe('c')
  })
})

describe('createTiledUpscaleWorkflow', () => {
  it('maps the cosine seams mode to "Band pass" and forwards tile size', () => {
    const wf = createTiledUpscaleWorkflow(
      'input.png',
      { model: 'RealESRGAN_x4plus.pth', scale: 2, tileSize: 768, tileOverlap: 96, seamsMode: 'cosine' },
      'c'
    )
    expect(wf.prompt['3'].class_type).toBe('UltimateSDUpscale')
    expect(wf.prompt['3'].inputs.tile_width).toBe(768)
    expect(wf.prompt['3'].inputs.seam_fix_mode).toBe('Band pass')
  })

  it('maps "none" seams mode to "None" and "sharp" to "Half tile"', () => {
    const opts = { model: 'm', scale: 2 as const, tileSize: 512, tileOverlap: 64 }
    expect(
      createTiledUpscaleWorkflow('i.png', { ...opts, seamsMode: 'none' }, 'c').prompt['3'].inputs.seam_fix_mode
    ).toBe('None')
    expect(
      createTiledUpscaleWorkflow('i.png', { ...opts, seamsMode: 'sharp' }, 'c').prompt['3'].inputs.seam_fix_mode
    ).toBe('Half tile')
  })
})

describe('createUpscaleRefineSimpleWorkflow', () => {
  it('builds a single UltimateSDUpscale refine pass with a pinned seed', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const wf = createUpscaleRefineSimpleWorkflow(
      'input.png',
      'sharp ui',
      'blurry',
      { model: 'ESRGAN_4x.pth', scale: 4, refineEnabled: true, refineDenoise: 0.12, refineSteps: 18, refineSampler: { sampler: 'dpmpp_2m_sde', scheduler: 'karras' } },
      'c'
    )
    expect(wf.prompt['6'].class_type).toBe('UltimateSDUpscale')
    expect(wf.prompt['6'].inputs.upscale_by).toBe(4)
    expect(wf.prompt['6'].inputs.seed).toBe(0)
    expect(wf.prompt['6'].inputs.denoise).toBe(0.12)
    expect(wf.prompt['4'].inputs.text).toBe('sharp ui')
    expect(wf.prompt._saveNodeId).toBe('7')
  })
})

describe('getUpscaleRecommendation', () => {
  it('recommends UltraSharp + light refine for UI design', () => {
    const rec = getUpscaleRecommendation('ui-design')
    expect(rec.model).toBe(UPSCALE_MODELS.ultraSharp)
    expect(rec.settings.refineEnabled).toBe(true)
    expect(rec.settings.refineDenoise).toBe(0.2)
  })

  it('disables refinement for the fast preset', () => {
    const rec = getUpscaleRecommendation('fast')
    expect(rec.model).toBe(UPSCALE_MODELS.fast)
    expect(rec.settings.refineEnabled).toBe(false)
  })
})
