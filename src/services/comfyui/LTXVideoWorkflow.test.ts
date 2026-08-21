import { describe, it, expect } from 'vitest'
import { LTX_NODES, LTX_SAVE_NODE_ID, createLTXVideoWorkflow, createLTXImageToVideoWorkflow } from './LTXVideoWorkflow'

describe('createLTXVideoWorkflow', () => {
  it('loads native checkpoint/CLIP and routes through ModelSamplingLTXV + native KSampler', () => {
    const wf = createLTXVideoWorkflow('a river', 'static', { seed: 5, fps: 30, numFrames: 49 }, 'c')
    expect(wf.client_id).toBe('c')
    expect(wf.prompt['1'].class_type).toBe(LTX_NODES.checkpointLoader)
    expect(wf.prompt['4'].inputs.text).toBe('a river')
    expect(wf.prompt['5'].inputs.text).toBe('static')
    expect(wf.prompt['6'].class_type).toBe(LTX_NODES.conditioning)
    expect(wf.prompt['6'].inputs.frame_rate).toBe(30)
    expect(wf.prompt['7'].class_type).toBe(LTX_NODES.modelSampling)
    expect(wf.prompt['7'].inputs.model).toEqual(['1', 0])
    expect(wf.prompt['8'].class_type).toBe(LTX_NODES.emptyLatent)
    expect(wf.prompt['8'].inputs.length).toBe(49)
    expect(wf.prompt['9'].class_type).toBe(LTX_NODES.sampler)
    expect(wf.prompt['9'].inputs.seed).toBe(5)
    expect(wf.prompt['9'].inputs.model).toEqual(['7', 0])
    expect(wf.prompt['9'].inputs.latent_image).toEqual(['8', 0])
    expect(wf.prompt['10'].class_type).toBe(LTX_NODES.vaeDecode)
    expect(wf.prompt['10'].inputs.vae).toEqual(['1', 2])
  })

  it('terminates in a VHS_VideoCombine save node at the documented id', () => {
    const wf = createLTXVideoWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(LTX_SAVE_NODE_ID).toBe('11')
    expect(wf.prompt[LTX_SAVE_NODE_ID].class_type).toBe(LTX_NODES.videoOutput)
    expect(wf.prompt[LTX_SAVE_NODE_ID].inputs.images).toEqual(['10', 0])
  })

  it('uses default dimensions and model when unspecified', () => {
    const wf = createLTXVideoWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(wf.prompt['1'].inputs.ckpt_name).toBe('ltx-video-2b-v0.9.5.safetensors')
    expect(wf.prompt['8'].inputs.width).toBe(768)
    expect(wf.prompt['8'].inputs.height).toBe(512)
  })

  it('uses plain VAEDecode by default, and VAEDecodeTiled when enableVaeTiling is set', () => {
    const plain = createLTXVideoWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(plain.prompt['10'].class_type).toBe(LTX_NODES.vaeDecode)

    const tiled = createLTXVideoWorkflow('p', 'n', { seed: 1, enableVaeTiling: true }, 'c')
    expect(tiled.prompt['10'].class_type).toBe(LTX_NODES.vaeDecodeTiled)
    expect(tiled.prompt['10'].inputs.samples).toEqual(['9', 0])
    expect(tiled.prompt['10'].inputs.vae).toEqual(['1', 2])
  })
})

describe('createLTXImageToVideoWorkflow', () => {
  it('routes the init image and text conditioning through LTXVImgToVideo', () => {
    const wf = createLTXImageToVideoWorkflow(
      'a river',
      'static',
      { seed: 5, fps: 30, numFrames: 49, initImageFilename: 'init.png' },
      'c'
    )
    expect(wf.client_id).toBe('c')
    expect(wf.prompt['1'].class_type).toBe(LTX_NODES.checkpointLoader)
    expect(wf.prompt['3'].class_type).toBe(LTX_NODES.loadImage)
    expect(wf.prompt['3'].inputs.image).toBe('init.png')
    expect(wf.prompt['6'].class_type).toBe(LTX_NODES.conditioning)
    expect(wf.prompt['6'].inputs.frame_rate).toBe(30)
    expect(wf.prompt['8'].class_type).toBe(LTX_NODES.imgToVideo)
    expect(wf.prompt['8'].inputs.positive).toEqual(['6', 0])
    expect(wf.prompt['8'].inputs.negative).toEqual(['6', 1])
    expect(wf.prompt['8'].inputs.vae).toEqual(['1', 2])
    expect(wf.prompt['8'].inputs.image).toEqual(['3', 0])
    expect(wf.prompt['8'].inputs.length).toBe(49)
    expect(wf.prompt['8'].inputs.strength).toBe(1.0)
  })

  it('feeds the img2video conditioning and latent into KSampler', () => {
    const wf = createLTXImageToVideoWorkflow('p', 'n', { seed: 1, initImageFilename: 'init.png' }, 'c')
    expect(wf.prompt['9'].class_type).toBe(LTX_NODES.sampler)
    expect(wf.prompt['9'].inputs.positive).toEqual(['8', 0])
    expect(wf.prompt['9'].inputs.negative).toEqual(['8', 1])
    expect(wf.prompt['9'].inputs.latent_image).toEqual(['8', 2])
    expect(wf.prompt['10'].class_type).toBe(LTX_NODES.vaeDecode)
    expect(wf.prompt['10'].inputs.vae).toEqual(['1', 2])
  })

  it('respects a custom strength value', () => {
    const wf = createLTXImageToVideoWorkflow('p', 'n', { seed: 1, initImageFilename: 'init.png', strength: 0.6 }, 'c')
    expect(wf.prompt['8'].inputs.strength).toBe(0.6)
  })

  it('terminates in a VHS_VideoCombine save node at the documented id', () => {
    const wf = createLTXImageToVideoWorkflow('p', 'n', { seed: 1, initImageFilename: 'init.png' }, 'c')
    expect(LTX_SAVE_NODE_ID).toBe('11')
    expect(wf.prompt[LTX_SAVE_NODE_ID].class_type).toBe(LTX_NODES.videoOutput)
    expect(wf.prompt[LTX_SAVE_NODE_ID].inputs.images).toEqual(['10', 0])
  })

  it('uses VAEDecodeTiled when enableVaeTiling is set', () => {
    const wf = createLTXImageToVideoWorkflow(
      'p', 'n', { seed: 1, initImageFilename: 'init.png', enableVaeTiling: true }, 'c'
    )
    expect(wf.prompt['10'].class_type).toBe(LTX_NODES.vaeDecodeTiled)
  })
})

describe('LoRA chaining', () => {
  it('chains LoraLoaderModelOnly nodes onto the checkpoint MODEL output for T2V', () => {
    const wf = createLTXVideoWorkflow('p', 'n', {
      seed: 1,
      loras: [{ name: 'zoom-in.safetensors', strength: 0.8 }, { name: 'cinematic.safetensors', strength: 0.5 }],
    }, 'c')
    expect(wf.prompt['12'].class_type).toBe(LTX_NODES.loraLoader)
    expect(wf.prompt['12'].inputs).toEqual({ model: ['1', 0], lora_name: 'zoom-in.safetensors', strength_model: 0.8 })
    expect(wf.prompt['13'].class_type).toBe(LTX_NODES.loraLoader)
    expect(wf.prompt['13'].inputs).toEqual({ model: ['12', 0], lora_name: 'cinematic.safetensors', strength_model: 0.5 })
    // ModelSamplingLTXV now reads the end of the LoRA chain instead of the checkpoint directly.
    expect(wf.prompt['7'].inputs.model).toEqual(['13', 0])
  })

  it('chains LoraLoaderModelOnly nodes for I2V too', () => {
    const wf = createLTXImageToVideoWorkflow('p', 'n', {
      seed: 1,
      initImageFilename: 'init.png',
      loras: [{ name: 'a.safetensors', strength: 1 }],
    }, 'c')
    expect(wf.prompt['12'].class_type).toBe(LTX_NODES.loraLoader)
    expect(wf.prompt['7'].inputs.model).toEqual(['12', 0])
  })

  it('leaves the graph untouched when no LoRAs are requested', () => {
    const wf = createLTXVideoWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(wf.prompt['7'].inputs.model).toEqual(['1', 0])
    expect(wf.prompt['12']).toBeUndefined()
  })
})

describe('reference image ("character lock", T2V only)', () => {
  it('appends a LoadImage + LTXVAddGuide chain and redirects the sampler to it', () => {
    const wf = createLTXVideoWorkflow('p', 'n', { seed: 1, referenceImageFilename: 'ref.png' }, 'c')
    expect(wf.prompt['12'].class_type).toBe(LTX_NODES.loadImage)
    expect(wf.prompt['12'].inputs.image).toBe('ref.png')
    expect(wf.prompt['13'].class_type).toBe(LTX_NODES.addGuide)
    expect(wf.prompt['13'].inputs).toEqual({
      positive: ['6', 0],
      negative: ['6', 1],
      vae: ['1', 2],
      latent: ['8', 0],
      image: ['12', 0],
      frame_idx: 0,
      strength: 1.0,
    })
    expect(wf.prompt['9'].inputs.positive).toEqual(['13', 0])
    expect(wf.prompt['9'].inputs.negative).toEqual(['13', 1])
    expect(wf.prompt['9'].inputs.latent_image).toEqual(['13', 2])
  })

  it('respects a custom reference strength', () => {
    const wf = createLTXVideoWorkflow(
      'p', 'n', { seed: 1, referenceImageFilename: 'ref.png', referenceStrength: 0.4 }, 'c'
    )
    expect(wf.prompt['13'].inputs.strength).toBe(0.4)
  })

  it('leaves the sampler untouched when no reference image is given', () => {
    const wf = createLTXVideoWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(wf.prompt['9'].inputs.positive).toEqual(['6', 0])
    expect(wf.prompt['9'].inputs.negative).toEqual(['6', 1])
    expect(wf.prompt['9'].inputs.latent_image).toEqual(['8', 0])
  })

  it('appends the reference guide after the LoRA chain, using non-colliding node ids', () => {
    const wf = createLTXVideoWorkflow('p', 'n', {
      seed: 1,
      loras: [{ name: 'a.safetensors', strength: 1 }],
      referenceImageFilename: 'ref.png',
    }, 'c')
    expect(wf.prompt['12'].class_type).toBe(LTX_NODES.loraLoader)
    expect(wf.prompt['13'].class_type).toBe(LTX_NODES.loadImage)
    expect(wf.prompt['14'].class_type).toBe(LTX_NODES.addGuide)
    expect(wf.prompt['9'].inputs.positive).toEqual(['14', 0])
  })
})
