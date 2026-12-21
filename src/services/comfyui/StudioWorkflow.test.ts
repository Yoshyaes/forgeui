import { describe, it, expect } from 'vitest'
import {
  buildStudioWorkflow,
  computeStudioOutputSize,
  computeStudioSampleSize,
  computeTileSeamGeometry,
  STUDIO_SAVE_NODE_ID,
  studioSizeMultiple,
  type StudioWorkflowSpec,
} from './StudioWorkflow'

const sdxl = (over: Partial<StudioWorkflowSpec> = {}): StudioWorkflowSpec => ({
  family: 'sdxl',
  checkpoint: 'Juggernaut_X_RunDiffusion.safetensors',
  positive: 'a lighthouse at dusk',
  negative: 'blurry',
  width: 1024,
  height: 1024,
  seed: 42,
  steps: 30,
  cfg: 5,
  sampler: 'dpmpp_2m_sde',
  scheduler: 'karras',
  ...over,
})

const flux = (over: Partial<StudioWorkflowSpec> = {}): StudioWorkflowSpec => ({
  family: 'flux',
  checkpoint: 'flux1-dev-fp8.safetensors',
  flux: { clipL: 'clip_l.safetensors', t5: 't5xxl_fp8_e4m3fn.safetensors', vae: 'ae.safetensors' },
  positive: 'a lighthouse at dusk',
  negative: '',
  width: 1024,
  height: 1024,
  seed: 7,
  steps: 24,
  cfg: 1,
  guidance: 3.5,
  sampler: 'euler',
  scheduler: 'simple',
  ...over,
})

const types = (prompt: Record<string, { class_type: string }>) => Object.values(prompt).map((n) => n.class_type)
const count = (prompt: Record<string, { class_type: string }>, type: string) => types(prompt).filter((t) => t === type).length

/** Every [nodeId, slot] link must point at a node that exists. */
function expectLinksResolve(prompt: Record<string, { inputs: Record<string, unknown> }>) {
  for (const [id, node] of Object.entries(prompt)) {
    for (const [key, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'number') {
        expect(prompt[value[0]], `${id}.${key} -> ${value[0]}`).toBeDefined()
      }
    }
  }
}

describe('buildStudioWorkflow — SDXL families', () => {
  it('builds a minimal txt2img graph with one SaveImage at the known id', () => {
    const { prompt, saveNodeId, outputWidth, outputHeight } = buildStudioWorkflow(sdxl())
    expect(saveNodeId).toBe(STUDIO_SAVE_NODE_ID)
    expect(count(prompt, 'SaveImage')).toBe(1)
    expect(prompt[STUDIO_SAVE_NODE_ID].class_type).toBe('SaveImage')
    expect(types(prompt).sort()).toEqual(
      ['CLIPTextEncode', 'CLIPTextEncode', 'CheckpointLoaderSimple', 'EmptyLatentImage', 'KSampler', 'SaveImage', 'VAEDecode'].sort()
    )
    expect(prompt.ckpt.inputs.ckpt_name).toBe('Juggernaut_X_RunDiffusion.safetensors')
    expect(prompt.positive.inputs.text).toBe('a lighthouse at dusk')
    expect(prompt.negative.inputs.text).toBe('blurry')
    expect(prompt.sample.inputs).toMatchObject({
      seed: 42, steps: 30, cfg: 5, sampler_name: 'dpmpp_2m_sde', scheduler: 'karras', denoise: 1,
      model: ['ckpt', 0], positive: ['positive', 0], negative: ['negative', 0],
    })
    expect(prompt.latent.inputs).toEqual({ width: 1024, height: 1024, batch_size: 1 })
    expect([outputWidth, outputHeight]).toEqual([1024, 1024])
    expectLinksResolve(prompt)
  })

  it('is pure: the same spec gives the same graph and the input is not mutated', () => {
    const spec = sdxl({ loras: [{ name: 'a.safetensors', strength: 0.8 }] })
    const snapshot = JSON.stringify(spec)
    expect(buildStudioWorkflow(spec)).toEqual(buildStudioWorkflow(spec))
    expect(JSON.stringify(spec)).toBe(snapshot)
  })

  it('chains LoRAs in order through model and clip', () => {
    const { prompt } = buildStudioWorkflow(
      sdxl({ loras: [{ name: 'one.safetensors', strength: 0.8 }, { name: 'two.safetensors', strength: 0.5 }] })
    )
    expect(prompt.lora1.inputs).toMatchObject({ model: ['ckpt', 0], clip: ['ckpt', 1], lora_name: 'one.safetensors', strength_model: 0.8, strength_clip: 0.8 })
    expect(prompt.lora2.inputs).toMatchObject({ model: ['lora1', 0], clip: ['lora1', 1], lora_name: 'two.safetensors' })
    expect(prompt.sample.inputs.model).toEqual(['lora2', 0])
    expect(prompt.positive.inputs.clip).toEqual(['lora2', 1])
    expect(prompt.decode.inputs.vae).toEqual(['ckpt', 2])
  })

  it('works with no LoRAs (empty array)', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ loras: [] }))
    expect(count(prompt, 'LoraLoader')).toBe(0)
  })

  it('applies clip skip after the LoRA chain (illustrious)', () => {
    const { prompt } = buildStudioWorkflow(
      sdxl({ family: 'illustrious', checkpoint: 'illustriousXL_v01.safetensors', clipSkip: 2, loras: [{ name: 'l.safetensors', strength: 1 }] })
    )
    expect(prompt.clip_skip.inputs).toEqual({ clip: ['lora1', 1], stop_at_clip_layer: -2 })
    expect(prompt.positive.inputs.clip).toEqual(['clip_skip', 0])
    expect(prompt.negative.inputs.clip).toEqual(['clip_skip', 0])
  })

  it('does not add a clip-skip node for clipSkip 1 or undefined', () => {
    expect(count(buildStudioWorkflow(sdxl({ clipSkip: 1 })).prompt, 'CLIPSetLastLayer')).toBe(0)
    expect(count(buildStudioWorkflow(sdxl()).prompt, 'CLIPSetLastLayer')).toBe(0)
  })

  it('puts the batch size on the latent', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ batchSize: 4 }))
    expect(prompt.latent.inputs.batch_size).toBe(4)
  })

  it('routes the base pass through PAG, and only the base pass', () => {
    const { prompt } = buildStudioWorkflow(
      sdxl({ pagScale: 3, hires: { scale: 1.5, denoise: 0.45, steps: 14, method: 'pixel' } })
    )
    expect(prompt.pag).toEqual({ class_type: 'PerturbedAttentionGuidance', inputs: { model: ['ckpt', 0], scale: 3 } })
    expect(prompt.sample.inputs.model).toEqual(['pag', 0])
    expect(prompt.hires_sample.inputs.model).toEqual(['ckpt', 0])
  })

  it('builds a few-step lightning graph with the same node set', () => {
    const { prompt } = buildStudioWorkflow(
      sdxl({ family: 'sdxl-lightning', checkpoint: 'sdxl_lightning_8step.safetensors', steps: 8, cfg: 1, sampler: 'euler', scheduler: 'sgm_uniform' })
    )
    expect(prompt.sample.inputs).toMatchObject({ steps: 8, cfg: 1, sampler_name: 'euler', scheduler: 'sgm_uniform' })
    expect(count(prompt, 'CheckpointLoaderSimple')).toBe(1)
  })
})

describe('buildStudioWorkflow — FLUX', () => {
  it('uses separate loaders, FluxGuidance, ModelSamplingFlux and a 16-channel latent', () => {
    const { prompt } = buildStudioWorkflow(flux())
    expect(prompt.unet).toEqual({ class_type: 'UNETLoader', inputs: { unet_name: 'flux1-dev-fp8.safetensors', weight_dtype: 'default' } })
    expect(prompt.clip.inputs).toEqual({ clip_name1: 't5xxl_fp8_e4m3fn.safetensors', clip_name2: 'clip_l.safetensors', type: 'flux' })
    expect(prompt.vae.inputs).toEqual({ vae_name: 'ae.safetensors' })
    expect(prompt.guidance).toEqual({ class_type: 'FluxGuidance', inputs: { conditioning: ['positive', 0], guidance: 3.5 } })
    expect(prompt.sampling.inputs).toMatchObject({ model: ['unet', 0], width: 1024, height: 1024 })
    expect(prompt.latent.class_type).toBe('EmptySD3LatentImage')
    expect(prompt.sample.inputs).toMatchObject({ model: ['sampling', 0], positive: ['guidance', 0], negative: ['negative', 0], cfg: 1 })
    expect(count(prompt, 'CheckpointLoaderSimple')).toBe(0)
    expect(count(prompt, 'SaveImage')).toBe(1)
    expectLinksResolve(prompt)
  })

  it('never loads an SDXL checkpoint alongside FLUX, whatever options are on', () => {
    const { prompt } = buildStudioWorkflow(
      flux({
        hires: { scale: 1.5, denoise: 0.3, steps: 12, method: 'model', upscaleModel: '4x-UltraSharp.pth' },
        upscale: { model: '4x-UltraSharp.pth', factor: 2 },
        tileable: { denoise: 0.75, steps: 14 },
      })
    )
    expect(count(prompt, 'CheckpointLoaderSimple')).toBe(0)
    expect(count(prompt, 'UNETLoader')).toBe(1)
    expectLinksResolve(prompt)
  })

  it('ignores PAG and clip skip (they do nothing on FLUX)', () => {
    const { prompt } = buildStudioWorkflow(flux({ pagScale: 3, clipSkip: 2 }))
    expect(count(prompt, 'PerturbedAttentionGuidance')).toBe(0)
    expect(count(prompt, 'CLIPSetLastLayer')).toBe(0)
  })

  it('chains LoRAs from the unet and dual clip loaders', () => {
    const { prompt } = buildStudioWorkflow(flux({ loras: [{ name: 'f.safetensors', strength: 0.9 }] }))
    expect(prompt.lora1.inputs).toMatchObject({ model: ['unet', 0], clip: ['clip', 0] })
    expect(prompt.sampling.inputs.model).toEqual(['lora1', 0])
  })

  it('re-shifts the schedule for the hires resolution', () => {
    const { prompt } = buildStudioWorkflow(flux({ hires: { scale: 1.5, denoise: 0.3, steps: 12, method: 'pixel' } }))
    expect(prompt.hires_sampling.inputs).toMatchObject({ model: ['unet', 0], width: 1536, height: 1536 })
    expect(prompt.hires_sample.inputs.model).toEqual(['hires_sampling', 0])
  })

  it('throws a clear error when the flux files are missing from the spec', () => {
    expect(() => buildStudioWorkflow(flux({ flux: undefined }))).toThrow(/clipL, t5 and vae/)
  })
})

describe('buildStudioWorkflow — img2img', () => {
  it('loads, fits and encodes the init image and samples at the given denoise', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ width: 832, height: 1216, initImage: { filename: 'src.png', denoise: 0.55 } }))
    expect(prompt.init_load.inputs.image).toBe('src.png')
    expect(prompt.init_fit.inputs).toMatchObject({ width: 832, height: 1216, crop: 'center' })
    expect(prompt.init_encode.inputs).toEqual({ pixels: ['init_fit', 0], vae: ['ckpt', 2] })
    expect(prompt.sample.inputs).toMatchObject({ latent_image: ['init_encode', 0], denoise: 0.55 })
    expect(count(prompt, 'EmptyLatentImage')).toBe(0)
  })

  it('repeats the encoded latent for batches', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ batchSize: 3, initImage: { filename: 'src.png', denoise: 0.5 } }))
    expect(prompt.init_batch.inputs).toEqual({ samples: ['init_encode', 0], amount: 3 })
    expect(prompt.sample.inputs.latent_image).toEqual(['init_batch', 0])
  })

  it('uses the flux VAE for flux img2img', () => {
    const { prompt } = buildStudioWorkflow(flux({ initImage: { filename: 'src.png', denoise: 0.6 } }))
    expect(prompt.init_encode.inputs.vae).toEqual(['vae', 0])
  })
})

describe('buildStudioWorkflow — hires fix', () => {
  it('model method: decode -> upscale model -> resize -> encode -> low-denoise resample', () => {
    const { prompt, outputWidth, outputHeight } = buildStudioWorkflow(
      sdxl({ hires: { scale: 1.5, denoise: 0.45, steps: 14, method: 'model', upscaleModel: '4x-UltraSharp.pth' } })
    )
    expect(prompt.base_decode.inputs.samples).toEqual(['sample', 0])
    expect(prompt.hires_upscaler.inputs.model_name).toBe('4x-UltraSharp.pth')
    expect(prompt.hires_upscale.inputs.image).toEqual(['base_decode', 0])
    expect(prompt.hires_resize.inputs).toMatchObject({ image: ['hires_upscale', 0], width: 1536, height: 1536, upscale_method: 'lanczos' })
    expect(prompt.hires_sample.inputs).toMatchObject({ latent_image: ['hires_encode', 0], denoise: 0.45, steps: 14, seed: 42 })
    expect(prompt.decode.inputs.samples).toEqual(['hires_sample', 0])
    expect([outputWidth, outputHeight]).toEqual([1536, 1536])
    expectLinksResolve(prompt)
  })

  it('pixel method skips the upscale model', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ hires: { scale: 1.5, denoise: 0.45, steps: 14, method: 'pixel' } }))
    expect(count(prompt, 'UpscaleModelLoader')).toBe(0)
    expect(prompt.hires_resize.inputs.image).toEqual(['base_decode', 0])
  })

  it('latent method upscales the latent directly, with no intermediate decode', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ hires: { scale: 1.5, denoise: 0.55, steps: 16, method: 'latent' } }))
    expect(prompt.hires_latent.inputs).toMatchObject({ samples: ['sample', 0], width: 1536, height: 1536 })
    expect(prompt.hires_sample.inputs.latent_image).toEqual(['hires_latent', 0])
    expect(count(prompt, 'VAEDecode')).toBe(1)
  })

  it('snaps the hires size to the family multiple', () => {
    expect(computeStudioSampleSize({ family: 'sdxl', width: 832, height: 1216, hires: { scale: 1.3, denoise: 0.4, steps: 10, method: 'pixel' } }))
      .toEqual({ width: 1080, height: 1584 })
    expect(computeStudioSampleSize({ family: 'flux', width: 832, height: 1216, hires: { scale: 1.3, denoise: 0.4, steps: 10, method: 'pixel' } }))
      .toEqual({ width: 1088, height: 1584 })
  })

  it("requires an upscale model for the 'model' method", () => {
    expect(() => buildStudioWorkflow(sdxl({ hires: { scale: 1.5, denoise: 0.4, steps: 10, method: 'model' } }))).toThrow(/upscaleModel/)
  })
})

describe('buildStudioWorkflow — upscale and output size', () => {
  it('2x: 4x model then lanczos down to exactly 2x', () => {
    const { prompt, outputWidth, outputHeight } = buildStudioWorkflow(sdxl({ upscale: { model: '4x-UltraSharp.pth', factor: 2 } }))
    expect(prompt.upscale.inputs).toEqual({ upscale_model: ['upscaler', 0], image: ['decode', 0] })
    expect(prompt.upscale_resize.inputs).toMatchObject({ width: 2048, height: 2048 })
    expect(prompt[STUDIO_SAVE_NODE_ID].inputs.images).toEqual(['upscale_resize', 0])
    expect([outputWidth, outputHeight]).toEqual([2048, 2048])
  })

  it('4x after hires multiplies both', () => {
    const spec = sdxl({
      hires: { scale: 1.5, denoise: 0.45, steps: 14, method: 'model', upscaleModel: '4x-UltraSharp.pth' },
      upscale: { model: '4x-UltraSharp.pth', factor: 4 },
    })
    const { prompt, outputWidth } = buildStudioWorkflow(spec)
    expect(outputWidth).toBe(6144)
    expect(computeStudioOutputSize(spec)).toEqual({ width: 6144, height: 6144 })
    // The upscale model is loaded once and shared by both stages.
    expect(count(prompt, 'UpscaleModelLoader')).toBe(1)
    expect(prompt.upscale.inputs.upscale_model).toEqual(['hires_upscaler', 0])
  })

  it('adds a final resize only when outputSize differs from the natural size', () => {
    const resized = buildStudioWorkflow(sdxl({ outputSize: { width: 512, height: 512 } }))
    expect(resized.prompt.output_resize.inputs).toMatchObject({ image: ['decode', 0], width: 512, height: 512 })
    expect([resized.outputWidth, resized.outputHeight]).toEqual([512, 512])

    const same = buildStudioWorkflow(sdxl({ outputSize: { width: 1024, height: 1024 } }))
    expect(same.prompt.output_resize).toBeUndefined()
  })

  it('uses the filename prefix on the save node', () => {
    expect(buildStudioWorkflow(sdxl()).prompt[STUDIO_SAVE_NODE_ID].inputs.filename_prefix).toBe('ForgeUI_studio')
    expect(buildStudioWorkflow(sdxl({ filenamePrefix: 'x/y' })).prompt[STUDIO_SAVE_NODE_ID].inputs.filename_prefix).toBe('x/y')
  })
})

describe('buildStudioWorkflow — tileable (seam healing)', () => {
  const tile = sdxl({ tileable: { denoise: 0.7, steps: 16 } })

  it('runs two masked passes that paste back over the untouched image', () => {
    const { prompt } = buildStudioWorkflow(tile)
    expect(count(prompt, 'SetLatentNoiseMask')).toBe(2)
    expect(count(prompt, 'ImageCompositeMasked')).toBe(2)
    expect(prompt.tile_p1_sample.inputs).toMatchObject({ denoise: 0.7, steps: 16, latent_image: ['tile_p1_latent', 0] })
    expect(prompt.tile_p1_paste.inputs.destination).toEqual(prompt.tile_p1_encode.inputs.pixels)
    expect(prompt.tile_p2_sample.inputs.seed).not.toBe(prompt.tile_p1_sample.inputs.seed)
    expectLinksResolve(prompt)
  })

  it('rolls by half, then a quarter, then the remainder — a full wrap in total', () => {
    const { prompt } = buildStudioWorkflow(tile)
    const dx = (id: string) => prompt[`${id}_xl`].inputs.width as number
    const dy = (id: string) => prompt[`${id}_yt`].inputs.height as number
    expect([dx('tile_roll1'), dy('tile_roll1')]).toEqual([512, 512])
    expect([dx('tile_roll2'), dy('tile_roll2')]).toEqual([256, 256])
    expect((dx('tile_roll1') + dx('tile_roll2') + dx('tile_roll3')) % 1024).toBe(0)
    expect((dy('tile_roll1') + dy('tile_roll2') + dy('tile_roll3')) % 1024).toBe(0)
    expect(prompt[STUDIO_SAVE_NODE_ID].inputs.images).toEqual(['tile_roll3_y', 0])
  })

  it('keeps every mask shape (plus blur) clear of the image borders', () => {
    for (const [w, h] of [[1024, 1024], [512, 512], [1216, 832], [768, 1344]]) {
      const { prompt } = buildStudioWorkflow(sdxl({ width: w, height: h, tileable: { denoise: 0.7, steps: 16 } }))
      const geo = computeTileSeamGeometry(w, h)
      const shapes: Array<[string, string]> = [
        ['tile_m1_v', 'tile_m1_vbar'], ['tile_m1_h', 'tile_m1_hbar'], ['tile_m2_v', 'tile_m2_vstub'], ['tile_m2_h', 'tile_m2_hstub'],
      ]
      for (const [placeId, rectId] of shapes) {
        const { x, y } = prompt[placeId].inputs as { x: number; y: number }
        const { width, height } = prompt[rectId].inputs as { width: number; height: number }
        expect(x - geo.blur, `${w}x${h} ${placeId} left`).toBeGreaterThan(0)
        expect(y - geo.blur, `${w}x${h} ${placeId} top`).toBeGreaterThan(0)
        expect(x + width + geo.blur, `${w}x${h} ${placeId} right`).toBeLessThan(w)
        expect(y + height + geo.blur, `${w}x${h} ${placeId} bottom`).toBeLessThan(h)
      }
    }
  })

  it('centres the first-pass cross on the rolled seam', () => {
    const { prompt } = buildStudioWorkflow(tile)
    const geo = computeTileSeamGeometry(1024, 1024)
    expect(prompt.tile_m1_v.inputs.x).toBe(512 - geo.band / 2)
    expect(prompt.tile_m1_h.inputs.y).toBe(512 - geo.band / 2)
  })

  it('heals after hires, at the hires resolution, with the un-PAGed model', () => {
    const { prompt } = buildStudioWorkflow(
      sdxl({ pagScale: 3, tileable: { denoise: 0.7, steps: 16 }, hires: { scale: 1.5, denoise: 0.45, steps: 14, method: 'pixel' } })
    )
    expect(prompt.tile_m1_base.inputs).toMatchObject({ width: 1536, height: 1536 })
    expect(prompt.tile_roll1_xl.inputs.image).toEqual(['decode', 0])
    expect(prompt.tile_p1_sample.inputs.model).toEqual(['ckpt', 0])
  })

  it('wrap-pads before a model upscale and crops the padding off afterwards', () => {
    const { prompt, outputWidth } = buildStudioWorkflow(
      sdxl({ tileable: { denoise: 0.7, steps: 16 }, upscale: { model: '4x-UltraSharp.pth', factor: 2 } })
    )
    expect(prompt.upscale.inputs.image).toEqual(['upscale_pad_v2', 0])
    expect(prompt.upscale_resize.inputs).toMatchObject({ width: (1024 + 64) * 2, height: (1024 + 64) * 2 })
    expect(prompt.upscale_crop.inputs).toMatchObject({ width: 2048, height: 2048, x: 64, y: 64 })
    expect(outputWidth).toBe(2048)
    expectLinksResolve(prompt)
  })

  it('does not pad a non-tileable upscale', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ upscale: { model: '4x-UltraSharp.pth', factor: 2 } }))
    expect(prompt.upscale_crop).toBeUndefined()
    expect(count(prompt, 'ImageStitch')).toBe(0)
  })
})

describe('size helpers', () => {
  it('reports the latent multiple per family', () => {
    expect(studioSizeMultiple('flux')).toBe(16)
    expect(studioSizeMultiple('sdxl')).toBe(8)
    expect(studioSizeMultiple('illustrious')).toBe(8)
    expect(studioSizeMultiple('sdxl-lightning')).toBe(8)
  })

  it('computeStudioOutputSize matches what the builder reports', () => {
    const specs = [
      sdxl(),
      sdxl({ hires: { scale: 1.5, denoise: 0.4, steps: 10, method: 'pixel' } }),
      sdxl({ upscale: { model: 'm.pth', factor: 4 } }),
      sdxl({ width: 1024, height: 576, outputSize: { width: 640, height: 360 } }),
      flux({ width: 1344, height: 768, hires: { scale: 1.25, denoise: 0.3, steps: 8, method: 'pixel' } }),
    ]
    for (const spec of specs) {
      const built = buildStudioWorkflow(spec)
      expect(computeStudioOutputSize(spec)).toEqual({ width: built.outputWidth, height: built.outputHeight })
    }
  })
})

describe('buildStudioWorkflow — IP-Adapter reference', () => {
  const reference = {
    filename: 'studio_ref_1.png',
    ipadapter: 'ip-adapter-plus-face_sdxl_vit-h.safetensors',
    clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    weight: 0.75,
    weightType: 'linear',
    startAt: 0,
    endAt: 1,
  }

  it('loads, preps and applies the reference with every input IPAdapterAdvanced requires', () => {
    const { prompt } = buildStudioWorkflow(sdxl({ reference }))
    expect(prompt.ref_load.inputs.image).toBe('studio_ref_1.png')
    expect(prompt.ref_prep).toMatchObject({ class_type: 'PrepImageForClipVision', inputs: { image: ['ref_load', 0], crop_position: 'center' } })
    expect(prompt.ref_ipadapter.inputs.ipadapter_file).toBe(reference.ipadapter)
    expect(prompt.ref_clip_vision.inputs.clip_name).toBe(reference.clipVision)
    expect(prompt.ref_apply).toEqual({
      class_type: 'IPAdapterAdvanced',
      inputs: {
        model: ['ckpt', 0],
        ipadapter: ['ref_ipadapter', 0],
        image: ['ref_prep', 0],
        clip_vision: ['ref_clip_vision', 0],
        weight: 0.75,
        weight_type: 'linear',
        combine_embeds: 'concat',
        start_at: 0,
        end_at: 1,
        embeds_scaling: 'V only',
      },
    })
    expect(prompt.sample.inputs.model).toEqual(['ref_apply', 0])
  })

  it('patches the model after the LoRAs and before PAG, so PAG and hires both keep the likeness', () => {
    const { prompt } = buildStudioWorkflow(
      sdxl({
        reference,
        loras: [{ name: 'a.safetensors', strength: 1 }],
        pagScale: 3,
        hires: { scale: 1.5, denoise: 0.4, steps: 12, method: 'pixel' },
      })
    )
    expect(prompt.ref_apply.inputs.model).toEqual(['lora1', 0])
    expect(prompt.pag.inputs.model).toEqual(['ref_apply', 0])
    expect(prompt.sample.inputs.model).toEqual(['pag', 0])
    expect(prompt.hires_sample.inputs.model).toEqual(['ref_apply', 0])
  })

  it('adds no reference nodes without a reference', () => {
    const { prompt } = buildStudioWorkflow(sdxl())
    expect(Object.keys(prompt).some((id) => id.startsWith('ref_'))).toBe(false)
  })

  it('refuses a reference on FLUX (the IP-Adapters are SDXL models)', () => {
    expect(() => buildStudioWorkflow(flux({ reference }))).toThrow(/SDXL/)
  })
})
