import { describe, it, expect } from 'vitest'
import {
  DENOISE_PRESETS,
  createInpaintWorkflow,
  createImg2ImgWorkflow,
  createFluxInpaintWorkflow,
} from './InpaintWorkflow'

describe('createInpaintWorkflow', () => {
  it('masks the encoded latent and samples with the given denoise', () => {
    const wf = createInpaintWorkflow('p', 'n', 'src.png', 'mask.png', { seed: 1, denoise: 0.85 }, 'c')
    expect(wf.prompt['2'].inputs.image).toBe('src.png')
    expect(wf.prompt['3'].inputs.image).toBe('mask.png')
    expect(wf.prompt['4'].class_type).toBe('VAEEncode')
    expect(wf.prompt['5'].class_type).toBe('ImageToMask')
    expect(wf.prompt['5'].inputs.channel).toBe('red')
    expect(wf.prompt['6'].class_type).toBe('SetLatentNoiseMask')
    expect(wf.prompt['9'].inputs.denoise).toBe(0.85)
    expect(wf.prompt['9'].inputs.latent_image).toEqual(['6', 0]) // masked latent
    expect(wf.prompt._saveNodeId).toBe('11')
  })

  it('defaults denoise to 0.85', () => {
    const wf = createInpaintWorkflow('p', 'n', 's.png', 'm.png', { seed: 1 }, 'c')
    expect(wf.prompt['9'].inputs.denoise).toBe(0.85)
  })
})

describe('createImg2ImgWorkflow', () => {
  it('encodes the whole image and samples at the default 0.75 denoise', () => {
    const wf = createImg2ImgWorkflow('p', 'n', 'src.png', { seed: 1 }, 'c')
    expect(wf.prompt['3'].class_type).toBe('VAEEncode')
    expect(wf.prompt['6'].inputs.denoise).toBe(0.75)
    expect(wf.prompt['6'].inputs.latent_image).toEqual(['3', 0])
    expect(wf.prompt._saveNodeId).toBe('8')
  })
})

describe('createFluxInpaintWorkflow', () => {
  it('uses the FLUX UNET/guidance pipeline with cfg pinned to 1.0', () => {
    const wf = createFluxInpaintWorkflow('p', 'n', 'src.png', 'mask.png', { seed: 1, guidance: 3.5 }, 'c')
    expect(wf.prompt['1'].class_type).toBe('UNETLoader')
    expect(wf.prompt['8'].class_type).toBe('SetLatentNoiseMask')
    expect(wf.prompt['10'].class_type).toBe('FluxGuidance')
    expect(wf.prompt['10'].inputs.guidance).toBe(3.5)
    expect(wf.prompt['12'].inputs.cfg).toBe(1.0)
    expect(wf.prompt._saveNodeId).toBe('14')
  })
})

describe('DENOISE_PRESETS', () => {
  it('ranges from subtle (0.3) to full regeneration (1.0)', () => {
    expect(DENOISE_PRESETS.subtle).toBe(0.3)
    expect(DENOISE_PRESETS.full).toBe(1.0)
    expect(DENOISE_PRESETS.subtle).toBeLessThan(DENOISE_PRESETS.strong)
  })
})
