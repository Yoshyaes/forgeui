import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  createFluxMultiPassWorkflow,
  createSDXLMultiPassWorkflow,
  createTwoStageWorkflow,
  getMultiPassConfig,
} from './MultiPassWorkflow'

// These builders derive their seed from Math.random() internally (not injectable),
// so pin it for deterministic assertions/snapshots.
afterEach(() => {
  vi.restoreAllMocks()
})

function pinRandom(value = 0) {
  vi.spyOn(Math, 'random').mockReturnValue(value)
}

describe('getMultiPassConfig', () => {
  it('balanced: enables PAG (scale 2.0) without a final upscale', () => {
    const cfg = getMultiPassConfig('balanced', 1024, 1024)
    expect(cfg.pag).toEqual({ enabled: true, scale: 2.0 })
    expect(cfg.finalUpscale).toBeUndefined()
    // base resolution is 75% of target, snapped to a multiple of 64
    expect(cfg.baseWidth).toBe(768)
    expect(cfg.baseWidth % 64).toBe(0)
  })

  it('quality and maximum enable a final ESRGAN upscale at increasing scale', () => {
    expect(getMultiPassConfig('quality').finalUpscale).toEqual({ enabled: true, model: '4x-UltraSharp.pth', scale: 2 })
    expect(getMultiPassConfig('maximum').finalUpscale?.scale).toBe(4)
  })
})

describe('createFluxMultiPassWorkflow', () => {
  it('builds base + refine stages with offset seeds and PAG, plus final upscale', () => {
    pinRandom(0)
    const wf = createFluxMultiPassWorkflow('p', '', getMultiPassConfig('quality'), 'c')

    expect(wf.client_id).toBe('c')
    expect(wf.prompt['1'].class_type).toBe('UNETLoader')
    // PAG enabled in the 'quality' config → PerturbedAttention inserted at node 7
    expect(wf.prompt['7'].class_type).toBe('PerturbedAttention')

    const nodes = Object.values(wf.prompt) as Array<{ class_type?: string; inputs?: any }>
    const noiseSeeds = nodes
      .filter((n) => n.class_type === 'RandomNoise')
      .map((n) => n.inputs.noise_seed)
    // base seed = 0 (Math.random pinned), refine seed = base + 1
    expect(noiseSeeds).toEqual([0, 1])

    // Final upscale present
    expect(nodes.some((n) => n.class_type === 'ImageUpscaleWithModel')).toBe(true)
    expect(nodes.some((n) => n.class_type === 'SaveImage')).toBe(true)
    expect(typeof wf.prompt._saveNodeId).toBe('string')
  })

  it('omits the final upscale stage when not configured (balanced)', () => {
    pinRandom(0)
    const wf = createFluxMultiPassWorkflow('p', '', getMultiPassConfig('balanced'), 'c')
    const nodes = Object.values(wf.prompt) as Array<{ class_type?: string }>
    expect(nodes.some((n) => n.class_type === 'ImageUpscaleWithModel')).toBe(false)
  })
})

describe('createSDXLMultiPassWorkflow', () => {
  it('encodes both prompts and refines at lower CFG', () => {
    pinRandom(0)
    const wf = createSDXLMultiPassWorkflow('p', 'neg', getMultiPassConfig('quality'), 'c')
    expect(wf.prompt['1'].class_type).toBe('CheckpointLoaderSimple')
    expect(wf.prompt['3'].inputs.text).toBe('neg')
    const ksamplers = (Object.values(wf.prompt) as Array<{ class_type?: string; inputs?: any }>).filter(
      (n) => n.class_type === 'KSampler'
    )
    // two passes: base cfg 7.0, refine cfg 5.0
    expect(ksamplers.map((k) => k.inputs.cfg)).toEqual([7.0, 5.0])
  })
})

describe('createTwoStageWorkflow', () => {
  it('delegates to the FLUX multi-pass builder by default', () => {
    pinRandom(0)
    const wf = createTwoStageWorkflow('p', '', { width: 1024, height: 1024, steps: 20 }, 'c')
    expect(wf.client_id).toBe('c')
    expect(wf.prompt['1'].class_type).toBe('UNETLoader') // FLUX path
    expect(typeof wf.prompt._saveNodeId).toBe('string')
  })

  it('uses the SDXL path when isFlux is false', () => {
    pinRandom(0)
    const wf = createTwoStageWorkflow('p', '', { width: 1024, height: 1024 }, 'c', false)
    expect(wf.prompt['1'].class_type).toBe('CheckpointLoaderSimple')
  })
})
