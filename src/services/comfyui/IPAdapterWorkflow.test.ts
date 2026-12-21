import { describe, it, expect } from 'vitest'
import {
  IPADAPTER_MODELS,
  createIPAdapterWorkflow,
  createIPAdapterControlNetWorkflow,
  recommendIPAdapter,
} from './IPAdapterWorkflow'

describe('createIPAdapterWorkflow', () => {
  it('encodes the style image via CLIP vision and applies IP-Adapter to the model', () => {
    const wf = createIPAdapterWorkflow(
      'a ui', 'blurry', 'style.png',
      { seed: 1, ipadapter: { model: 'ip-adapter-plus_sdxl.safetensors', weight: 0.6 } },
      'c'
    )
    expect(wf.prompt['2'].inputs.image).toBe('style.png')
    expect(wf.prompt['3'].class_type).toBe('CLIPVisionLoader')
    expect(wf.prompt['4'].inputs.ipadapter_file).toBe('ip-adapter-plus_sdxl.safetensors')
    expect(wf.prompt['6'].class_type).toBe('IPAdapterAdvanced')
    expect(wf.prompt['6'].inputs.weight).toBe(0.6)
    expect(wf.prompt['10'].inputs.model).toEqual(['6', 0]) // KSampler uses IP-Adapter model
    expect(wf.prompt._saveNodeId).toBe('12')
  })

  it('defaults the weight to 0.7 with standard weight type (IPAdapterAdvanced calls it linear)', () => {
    const wf = createIPAdapterWorkflow('p', 'n', 's.png', { seed: 1, ipadapter: { model: 'm', weight: undefined as never } }, 'c')
    expect(wf.prompt['6'].inputs.weight).toBe(0.7)
    expect(wf.prompt['6'].inputs.weight_type).toBe('linear')
  })

  it('sends the inputs IPAdapterAdvanced requires, with weight types in its own names', () => {
    const wf = createIPAdapterWorkflow('p', 'n', 's.png', { seed: 1, ipadapter: { model: 'm', weight: 0.5, weightType: 'strong_style' } }, 'c')
    expect(wf.prompt['6'].inputs).toMatchObject({
      weight_type: 'strong style transfer',
      combine_embeds: 'concat',
      embeds_scaling: 'V only',
      start_at: 0,
      end_at: 1,
    })
  })
})

describe('createIPAdapterControlNetWorkflow', () => {
  it('combines IP-Adapter (style) with ControlNet (structure)', () => {
    const wf = createIPAdapterControlNetWorkflow(
      'p', 'n', 'style.png', 'structure.png',
      {
        seed: 1,
        ipadapter: { model: 'ip', weight: 0.7 },
        controlnetModel: 'cn',
        controlnetType: 'canny',
        controlnetStrength: 0.5,
      },
      'c'
    )
    expect(wf.prompt['2'].inputs.image).toBe('style.png')
    expect(wf.prompt['3'].inputs.image).toBe('structure.png')
    expect(wf.prompt['7'].class_type).toBe('CannyEdgePreprocessor')
    expect(wf.prompt['8'].class_type).toBe('IPAdapterAdvanced')
    expect(wf.prompt['11'].class_type).toBe('ControlNetApplyAdvanced')
    expect(wf.prompt['11'].inputs.strength).toBe(0.5)
    expect(wf.prompt['13'].inputs.model).toEqual(['8', 0]) // IP-Adapter model
    expect(wf.prompt['13'].inputs.positive).toEqual(['11', 0]) // ControlNet conditioning
    expect(wf.prompt._saveNodeId).toBe('15')
  })

  it('falls back to a canny preprocessor for an unknown controlnet type', () => {
    const wf = createIPAdapterControlNetWorkflow(
      'p', 'n', 's.png', 'st.png',
      { seed: 1, ipadapter: { model: 'ip', weight: 0.7 }, controlnetModel: 'cn', controlnetType: 'mystery' },
      'c'
    )
    expect(wf.prompt['7'].class_type).toBe('CannyEdgePreprocessor')
  })
})

describe('recommendIPAdapter', () => {
  it('maps use cases to catalog model keys', () => {
    expect(recommendIPAdapter('style')).toBe('sdxl-plus')
    expect(recommendIPAdapter('face')).toBe('sdxl-plus-face')
    expect(recommendIPAdapter('character')).toBe('sdxl-plus')
    expect(IPADAPTER_MODELS[recommendIPAdapter('face')]).toBeDefined()
  })
})
