import { describe, it, expect } from 'vitest'
import {
  createFluxPAGWorkflow,
  createSDXLPAGWorkflow,
  createCheckpointPAGWorkflow,
} from './PAGWorkflow'

describe('createFluxPAGWorkflow', () => {
  it('wires a PAG-enhanced FLUX SamplerCustomAdvanced graph', () => {
    const wf = createFluxPAGWorkflow('a cat', '', { seed: 42, width: 512, height: 768, steps: 10 }, 'client-1')

    expect(wf.client_id).toBe('client-1')
    // PAG is applied to the UNET output and fed into the guider
    expect(wf.prompt['1'].class_type).toBe('UNETLoader')
    expect(wf.prompt['2'].class_type).toBe('PerturbedAttention')
    expect(wf.prompt['2'].inputs.scale).toBe(3.0) // default pagScale
    expect(wf.prompt['9'].inputs.model).toEqual(['2', 0]) // BasicGuider uses PAG model
    // Seed/dimensions/steps propagate to the right nodes
    expect(wf.prompt['8'].inputs.noise_seed).toBe(42)
    expect(wf.prompt['6'].inputs.width).toBe(512)
    expect(wf.prompt['6'].inputs.height).toBe(768)
    expect(wf.prompt['11'].inputs.steps).toBe(10)
    expect(wf.prompt._saveNodeId).toBe('14')
  })

  it('defaults to the flux-dev fp8 UNET with guidance 3.5', () => {
    const wf = createFluxPAGWorkflow('x', '', { seed: 1 }, 'c')
    expect(wf.prompt['1'].inputs.unet_name).toBe('flux1-dev-fp8.safetensors')
    expect(wf.prompt['7'].inputs.guidance).toBe(3.5)
  })

  it('uses the schnell UNET, clamps steps to 4, and zeroes guidance for flux-schnell', () => {
    const wf = createFluxPAGWorkflow('x', '', { seed: 1, model: 'flux-schnell', steps: 20 }, 'c')
    expect(wf.prompt['1'].inputs.unet_name).toBe('flux1-schnell-fp8.safetensors')
    expect(wf.prompt['11'].inputs.steps).toBe(4)
    expect(wf.prompt['7'].inputs.guidance).toBe(0)
  })

  it('honors a custom PAG scale', () => {
    const wf = createFluxPAGWorkflow('x', '', { seed: 1, pag: { pagScale: 2.5 } }, 'c')
    expect(wf.prompt['2'].inputs.scale).toBe(2.5)
  })

  it('produces a stable graph for a fixed seed', () => {
    const wf = createFluxPAGWorkflow('snapshot prompt', '', { seed: 123, width: 1024, height: 1024, steps: 20 }, 'snap-client')
    expect(wf).toMatchSnapshot()
  })
})

describe('createSDXLPAGWorkflow', () => {
  it('builds a KSampler graph with the PAG model and both prompts', () => {
    const wf = createSDXLPAGWorkflow('a dog', 'blurry', { seed: 7, steps: 8, cfg: 1.5 }, 'c')
    expect(wf.prompt['1'].class_type).toBe('CheckpointLoaderSimple')
    expect(wf.prompt['1'].inputs.ckpt_name).toBe('sdxl_lightning_8step.safetensors')
    expect(wf.prompt['2'].class_type).toBe('PerturbedAttention')
    expect(wf.prompt['4'].inputs.text).toBe('blurry') // negative prompt encoded
    expect(wf.prompt['6'].inputs.seed).toBe(7)
    expect(wf.prompt['6'].inputs.model).toEqual(['2', 0]) // KSampler uses PAG model
    expect(wf.prompt._saveNodeId).toBe('8')
  })

  it('accepts a custom checkpoint', () => {
    const wf = createSDXLPAGWorkflow('x', '', { seed: 1 }, 'c', 'my_checkpoint.safetensors')
    expect(wf.prompt['1'].inputs.ckpt_name).toBe('my_checkpoint.safetensors')
  })
})

describe('createCheckpointPAGWorkflow', () => {
  it('uses a bundled FLUX checkpoint with FluxGuidance feeding the sampler', () => {
    const wf = createCheckpointPAGWorkflow('ui', '', { seed: 9 }, 'c')
    expect(wf.prompt['1'].inputs.ckpt_name).toBe('flux1-dev-fp8.safetensors')
    expect(wf.prompt['6'].class_type).toBe('FluxGuidance')
    expect(wf.prompt['7'].inputs.positive).toEqual(['6', 0]) // KSampler gets guided conditioning
    expect(wf.prompt._saveNodeId).toBe('9')
  })
})
