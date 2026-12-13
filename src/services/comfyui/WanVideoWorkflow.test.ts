import { describe, it, expect } from 'vitest'
import {
  WAN_NODES,
  WAN_T2V_SAVE_NODE_ID,
  WAN_I2V_SAVE_NODE_ID,
  createWanT2VWorkflow,
  createWanI2VWorkflow,
  WAN_DEFAULT_CLIP_VISION,
} from './WanVideoWorkflow'

describe('createWanT2VWorkflow', () => {
  it('encodes both prompts, propagates the seed, and ends in VHS_VideoCombine', () => {
    const wf = createWanT2VWorkflow('a sunset', 'low quality', { seed: 7, fps: 24 }, 'c')
    expect(wf.client_id).toBe('c')
    expect(wf.prompt['1'].class_type).toBe(WAN_NODES.t5Loader)
    expect(wf.prompt['2'].inputs.positive_prompt).toBe('a sunset')
    expect(wf.prompt['2'].inputs.negative_prompt).toBe('low quality')
    expect(wf.prompt['7'].class_type).toBe(WAN_NODES.sampler)
    expect(wf.prompt['7'].inputs.seed).toBe(7)
    expect(wf.prompt[WAN_T2V_SAVE_NODE_ID].class_type).toBe(WAN_NODES.videoOutput)
    expect(wf.prompt[WAN_T2V_SAVE_NODE_ID].inputs.frame_rate).toBe(24)
  })

  it('derives fp8 quantization from the default model/t5 names', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(wf.prompt['1'].inputs.quantization).toBe('fp8_e4m3fn')
    expect(wf.prompt['4'].inputs.quantization).toBe('fp8_e4m3fn')
  })

  it('has no init-image branch (text-to-video)', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1 }, 'c')
    const classes = Object.values(wf.prompt).map((n: any) => n.class_type)
    expect(classes).not.toContain('LoadImage')
    expect(classes).toContain(WAN_NODES.emptyEmbeds)
  })

  it('produces a stable graph for a fixed seed', () => {
    expect(createWanT2VWorkflow('snap', 'neg', { seed: 99 }, 'snap-c')).toMatchSnapshot()
  })

  it('has no lora input on the model loader and no extra nodes when no LoRAs are given', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(wf.prompt['4'].inputs.lora).toBeUndefined()
    expect(wf.prompt['7'].inputs.model).toEqual(['4', 0])
    expect(Object.keys(wf.prompt)).toHaveLength(9)
  })

  it('appends a WANVIDLORA stack (chained via prev_lora) into the model loader', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      loras: [{ name: 'zoom-in.safetensors', strength: 0.8 }, { name: 'cinematic.safetensors', strength: 0.5 }],
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe(WAN_NODES.loraSelect)
    expect(wf.prompt['10'].inputs).toEqual({ lora: 'zoom-in.safetensors', strength: 0.8 })
    expect(wf.prompt['11'].class_type).toBe(WAN_NODES.loraSelect)
    expect(wf.prompt['11'].inputs).toMatchObject({ lora: 'cinematic.safetensors', strength: 0.5, prev_lora: ['10', 0] })
    // Sampler still reads the model loader's own output — the LoRA stack merges inside it.
    expect(wf.prompt['7'].inputs.model).toEqual(['4', 0])
    expect(wf.prompt['4'].inputs.lora).toEqual(['11', 0])
  })

  it('defaults enable_vae_tiling to false and honors an explicit true', () => {
    const off = createWanT2VWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(off.prompt['8'].inputs.enable_vae_tiling).toBe(false)
    const on = createWanT2VWorkflow('p', 'n', { seed: 1, enableVaeTiling: true }, 'c')
    expect(on.prompt['8'].inputs.enable_vae_tiling).toBe(true)
  })

  it('wires camera control into the sampler at the default 81-frame numFrames', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1, cameraMoves: ['pan-left'] }, 'c')
    expect(wf.prompt['10'].class_type).toBe('WanVideoATITracks')
    expect(wf.prompt['10'].inputs.model).toEqual(['4', 0])
    expect(wf.prompt['7'].inputs.model).toEqual(['10', 0])
  })

  it('ignores camera moves at a numFrames other than 81 (ATI is only calibrated for 81)', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1, numFrames: 25, cameraMoves: ['pan-left'] }, 'c')
    const classes = Object.values(wf.prompt).map((n: any) => n.class_type)
    expect(classes).not.toContain('WanVideoATITracks')
    expect(wf.prompt['7'].inputs.model).toEqual(['4', 0])
  })

  it('appends the camera node after the LoRA chain when both are requested', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      loras: [{ name: 'a.safetensors', strength: 1 }],
      cameraMoves: ['zoom-in'],
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe(WAN_NODES.loraSelect)
    expect(wf.prompt['11'].class_type).toBe('WanVideoATITracks')
    expect(wf.prompt['11'].inputs.model).toEqual(['4', 0]) // reads the already-LoRA'd model loader output
    expect(wf.prompt['7'].inputs.model).toEqual(['11', 0])
  })

  it('leaves image_embeds pointed at the empty-embeds node when no reference image is given', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(wf.prompt['7'].inputs.image_embeds).toEqual(['6', 0])
    expect(Object.values(wf.prompt).some((n: any) => n.class_type === WAN_NODES.vaceEncode)).toBe(false)
  })

  it('replaces image_embeds with a WanVideoVACEEncode subgraph when a reference image is given', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      width: 640, height: 384, numFrames: 49,
      referenceImageFilename: 'anchor.png',
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe('LoadImage')
    expect(wf.prompt['10'].inputs.image).toBe('anchor.png')
    expect(wf.prompt['11'].class_type).toBe(WAN_NODES.vaceEncode)
    expect(wf.prompt['11'].inputs).toMatchObject({
      vae: ['5', 0],
      width: 640,
      height: 384,
      num_frames: 49,
      ref_images: ['10', 0],
    })
    expect(wf.prompt['7'].inputs.image_embeds).toEqual(['11', 0])
    // The now-unused empty-embeds node stays in the graph but nothing points to it.
    expect(wf.prompt['6'].class_type).toBe(WAN_NODES.emptyEmbeds)
  })

  it('replaces image_embeds with a WanVideoVACEEncode subgraph when a source video is given (video-to-video)', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      width: 640, height: 384, numFrames: 49,
      sourceVideoFilename: 'source.mp4',
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe(WAN_NODES.loadVideo)
    expect(wf.prompt['10'].inputs).toMatchObject({ video: 'source.mp4', format: 'Wan', frame_load_cap: 49 })
    expect(wf.prompt['11'].class_type).toBe(WAN_NODES.vaceEncode)
    expect(wf.prompt['11'].inputs).toMatchObject({ input_frames: ['10', 0] })
    expect(wf.prompt['7'].inputs.image_embeds).toEqual(['11', 0])
  })

  it('composes reference image and source video onto the same VACEEncode call', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      referenceImageFilename: 'anchor.png',
      sourceVideoFilename: 'source.mp4',
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe('LoadImage')
    expect(wf.prompt['11'].class_type).toBe(WAN_NODES.loadVideo)
    expect(wf.prompt['12'].class_type).toBe(WAN_NODES.vaceEncode)
    expect(wf.prompt['12'].inputs).toMatchObject({ ref_images: ['10', 0], input_frames: ['11', 0] })
    expect(wf.prompt['7'].inputs.image_embeds).toEqual(['12', 0])
  })

  it('appends the reference-image subgraph after both LoRA and camera nodes', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      loras: [{ name: 'a.safetensors', strength: 1 }],
      cameraMoves: ['zoom-in'],
      referenceImageFilename: 'anchor.png',
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe(WAN_NODES.loraSelect)
    expect(wf.prompt['11'].class_type).toBe('WanVideoATITracks')
    expect(wf.prompt['12'].class_type).toBe('LoadImage')
    expect(wf.prompt['13'].class_type).toBe(WAN_NODES.vaceEncode)
    expect(wf.prompt['7'].inputs.image_embeds).toEqual(['13', 0])
    // Camera control still patches the model input independently of image_embeds.
    expect(wf.prompt['7'].inputs.model).toEqual(['11', 0])
  })
})

describe('createWanI2VWorkflow', () => {
  it('loads CLIP vision and the init image, and encodes the image with its own node', () => {
    const wf = createWanI2VWorkflow('move', 'bad', { seed: 3, initImageFilename: 'start.png' }, 'c')
    expect(wf.prompt['6']).toEqual({ class_type: 'CLIPVisionLoader', inputs: { clip_name: WAN_DEFAULT_CLIP_VISION } })
    expect(wf.prompt['7'].class_type).toBe('LoadImage')
    expect(wf.prompt['7'].inputs.image).toBe('start.png')
    expect(wf.prompt['12'].class_type).toBe(WAN_NODES.clipVisionEncode)
    expect(wf.prompt['12'].inputs).toMatchObject({ clip_vision: ['6', 0], image_1: ['7', 0] })
    expect(wf.prompt[WAN_I2V_SAVE_NODE_ID].class_type).toBe(WAN_NODES.videoOutput)
  })

  it('wires WanVideoImageToVideoEncode the way the current wrapper expects (no model, clip_vision or image input)', () => {
    const wf = createWanI2VWorkflow('move', 'bad', { seed: 3, initImageFilename: 'start.png', numFrames: 49 }, 'c')
    const encode = wf.prompt['8']
    expect(encode.class_type).toBe(WAN_NODES.i2vEncode)
    expect(encode.inputs).not.toHaveProperty('model')
    expect(encode.inputs).not.toHaveProperty('clip_vision')
    expect(encode.inputs).not.toHaveProperty('image')
    expect(encode.inputs).toMatchObject({ vae: ['5', 0], clip_embeds: ['12', 0], start_image: ['7', 0], num_frames: 49, fun_or_fl2v_model: false })
    expect(wf.prompt['9'].inputs.image_embeds).toEqual(['8', 0])
  })

  it('tiles the VAE encode as well as the decode when VAE tiling is on', () => {
    const wf = createWanI2VWorkflow('move', 'bad', { seed: 3, initImageFilename: 'start.png', enableVaeTiling: true }, 'c')
    expect(wf.prompt['8'].inputs.tiled_vae).toBe(true)
    expect(wf.prompt['10'].inputs.enable_vae_tiling).toBe(true)
  })

  it('plugs a single-LoRA stack into the model loader, leaving the sampler model ref untouched', () => {
    const wf = createWanI2VWorkflow('move', 'bad', {
      seed: 3,
      initImageFilename: 'start.png',
      loras: [{ name: 'orbit.safetensors', strength: 0.7 }],
    }, 'c')
    expect(wf.prompt['13'].class_type).toBe(WAN_NODES.loraSelect)
    expect(wf.prompt['13'].inputs).toEqual({ lora: 'orbit.safetensors', strength: 0.7 })
    expect(wf.prompt['4'].inputs.lora).toEqual(['13', 0])
    expect(wf.prompt['9'].inputs.model).toEqual(['4', 0])
  })

  it('patches only the sampler with camera control', () => {
    const wf = createWanI2VWorkflow('move', 'bad', {
      seed: 3,
      initImageFilename: 'start.png',
      cameraMoves: ['orbit-left'],
    }, 'c')
    expect(wf.prompt['13'].class_type).toBe('WanVideoATITracks')
    expect(wf.prompt['8'].inputs).not.toHaveProperty('model')
    expect(wf.prompt['9'].inputs.model).toEqual(['13', 0])
  })
})

describe('Ovi audio (T2V only, unverified)', () => {
  it('adds no Ovi nodes and leaves audio unset when disabled', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1 }, 'c')
    expect(Object.values(wf.prompt).some((n: any) => n.class_type === WAN_NODES.oviCFG)).toBe(false)
    expect(wf.prompt['9'].inputs.audio).toBeUndefined()
  })

  it('wires the VAE loader, empty audio latents, and OviCFG, patching the sampler and VHS_VideoCombine', () => {
    const wf = createWanT2VWorkflow('p', 'n', { seed: 1, enableOviAudio: true }, 'c')
    expect(wf.prompt['10'].class_type).toBe(WAN_NODES.oviMMAudioVaeLoader)
    expect(wf.prompt['10'].inputs).toEqual({
      vae: 'mmaudio_vae_16k_fp32.safetensors',
      vocoder: 'mmaudio_vocoder_bigvgan_best_netG_fp32.safetensors',
      precision: 'fp32',
    })
    expect(wf.prompt['11'].class_type).toBe(WAN_NODES.oviEmptyAudioLatents)
    expect(wf.prompt['11'].inputs).toEqual({ length: 157 })
    expect(wf.prompt['12'].class_type).toBe(WAN_NODES.oviCFG)
    expect(wf.prompt['12'].inputs).toEqual({ original_text_embeds: ['2', 0], ovi_audio_cfg: 3.0 })
    expect(wf.prompt['7'].inputs.text_embeds).toEqual(['12', 0])
    expect(wf.prompt['7'].inputs.samples).toEqual(['11', 0])
    expect(wf.prompt['13'].class_type).toBe(WAN_NODES.oviDecodeAudio)
    expect(wf.prompt['13'].inputs).toEqual({ mmaudio_vae: ['10', 0], samples: ['7', 0] })
    expect(wf.prompt['9'].inputs.audio).toEqual(['13', 0])
  })

  it('respects custom mmaudio filenames and cfg', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      enableOviAudio: true,
      mmAudioVaeName: 'custom_vae.safetensors',
      mmAudioVocoderName: 'custom_vocoder.pt',
      oviAudioCfg: 5.5,
    }, 'c')
    expect(wf.prompt['10'].inputs).toMatchObject({ vae: 'custom_vae.safetensors', vocoder: 'custom_vocoder.pt' })
    expect(wf.prompt['12'].inputs).toMatchObject({ ovi_audio_cfg: 5.5 })
  })

  it('adds a second text-encode call for an Ovi-specific negative prompt when given', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      enableOviAudio: true,
      oviNegativePrompt: 'robotic, muffled, echo, distorted',
    }, 'c')
    expect(wf.prompt['12'].class_type).toBe(WAN_NODES.textEncode)
    expect(wf.prompt['12'].inputs).toMatchObject({
      positive_prompt: '',
      negative_prompt: 'robotic, muffled, echo, distorted',
      t5: ['1', 0],
    })
    expect(wf.prompt['13'].class_type).toBe(WAN_NODES.oviCFG)
    expect(wf.prompt['13'].inputs).toEqual({
      original_text_embeds: ['2', 0],
      ovi_audio_cfg: 3.0,
      ovi_negative_text_embeds: ['12', 0],
    })
    // The decode-audio node's id shifts by one to account for the extra text-encode node.
    expect(wf.prompt['14'].class_type).toBe(WAN_NODES.oviDecodeAudio)
  })

  it('appends Ovi audio after LoRA, camera, and reference-image nodes without colliding ids', () => {
    const wf = createWanT2VWorkflow('p', 'n', {
      seed: 1,
      loras: [{ name: 'a.safetensors', strength: 1 }],
      cameraMoves: ['zoom-in'],
      referenceImageFilename: 'anchor.png',
      enableOviAudio: true,
    }, 'c')
    expect(wf.prompt['10'].class_type).toBe(WAN_NODES.loraSelect)
    expect(wf.prompt['11'].class_type).toBe('WanVideoATITracks')
    expect(wf.prompt['12'].class_type).toBe('LoadImage')
    expect(wf.prompt['13'].class_type).toBe(WAN_NODES.vaceEncode)
    expect(wf.prompt['14'].class_type).toBe(WAN_NODES.oviMMAudioVaeLoader)
    expect(wf.prompt['15'].class_type).toBe(WAN_NODES.oviEmptyAudioLatents)
    expect(wf.prompt['16'].class_type).toBe(WAN_NODES.oviCFG)
    expect(wf.prompt['17'].class_type).toBe(WAN_NODES.oviDecodeAudio)
    // image_embeds still comes from the reference/VACE path, independent of Ovi.
    expect(wf.prompt['7'].inputs.image_embeds).toEqual(['13', 0])
    expect(wf.prompt['7'].inputs.text_embeds).toEqual(['16', 0])
    expect(wf.prompt['7'].inputs.samples).toEqual(['15', 0])
  })
})
