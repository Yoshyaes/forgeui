import { describe, it, expect } from 'vitest'
import {
  CONTROLNET_MODELS,
  PREPROCESSORS,
  createControlNetWorkflow,
  createMultiControlNetWorkflow,
  recommendControlNet,
} from './ControlNetWorkflow'

describe('createControlNetWorkflow', () => {
  it('loads + preprocesses the reference image and applies ControlNet to the sampler', () => {
    const wf = createControlNetWorkflow(
      'a ui', 'blurry', 'ref.png',
      { seed: 1, controlnet: { type: 'canny', model: 'controlnet-canny.safetensors', strength: 0.8 } },
      'c'
    )
    expect(wf.client_id).toBe('c')
    expect(wf.prompt['2'].inputs.image).toBe('ref.png')
    expect(wf.prompt['3'].class_type).toBe(PREPROCESSORS.canny) // CannyEdgePreprocessor
    expect(wf.prompt['4'].inputs.control_net_name).toBe('controlnet-canny.safetensors')
    expect(wf.prompt['7'].class_type).toBe('ControlNetApplyAdvanced')
    expect(wf.prompt['7'].inputs.strength).toBe(0.8)
    expect(wf.prompt['9'].inputs.positive).toEqual(['7', 0]) // KSampler gets ControlNet conditioning
    expect(wf.prompt['9'].inputs.negative).toEqual(['7', 1])
    expect(wf.prompt['9'].inputs.seed).toBe(1)
    expect(wf.prompt['11'].inputs.filename_prefix).toBe('ForgeUI_ControlNet_canny')
    expect(wf.prompt._saveNodeId).toBe('11')
  })

  it('selects the preprocessor matching the controlnet type', () => {
    const wf = createControlNetWorkflow(
      'p', 'n', 'r.png',
      { seed: 1, controlnet: { type: 'depth', model: 'm', strength: 0.5 } },
      'c'
    )
    expect(wf.prompt['3'].class_type).toBe(PREPROCESSORS.depth) // DepthAnythingPreprocessor
  })
})

describe('createMultiControlNetWorkflow', () => {
  it('chains an ApplyAdvanced node per control and feeds the last into the sampler', () => {
    const wf = createMultiControlNetWorkflow(
      'p', 'n',
      [
        { imageFilename: 'a.png', config: { type: 'canny', model: 'c1', strength: 0.6 } },
        { imageFilename: 'b.png', config: { type: 'depth', model: 'c2', strength: 0.4 } },
      ],
      { seed: 1 },
      'c'
    )
    const nodes = Object.values(wf.prompt) as Array<{ class_type?: string; inputs?: any }>
    const applies = nodes.filter((n) => n.class_type === 'ControlNetApplyAdvanced')
    expect(applies).toHaveLength(2)
    expect(nodes.filter((n) => n.class_type === 'LoadImage')).toHaveLength(2)
    expect(typeof wf.prompt._saveNodeId).toBe('string')
  })
})

describe('recommendControlNet', () => {
  it('maps use cases to model keys', () => {
    expect(recommendControlNet('ui')).toBe('sdxl-canny')
    expect(recommendControlNet('portrait')).toBe('sdxl-openpose')
    expect(recommendControlNet('scene')).toBe('sdxl-depth')
    expect(recommendControlNet('sketch')).toBe('sd15-lineart')
    expect(recommendControlNet('upscale')).toBe('sd15-tile')
  })

  it('returns model entries that exist in the catalog', () => {
    expect(CONTROLNET_MODELS[recommendControlNet('ui')]).toBeDefined()
  })
})
