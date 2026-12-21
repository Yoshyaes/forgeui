import { describe, it, expect, vi } from 'vitest'
import type { StudioCapabilities, StudioGenerateRequest } from '../../shared/studio'
import {
  buildStudioCapabilities,
  classifyCheckpoint,
  classifyStudioError,
  describeComfyError,
  isOutOfMemoryText,
  describeComfyValidationError,
  distilledStepCount,
  joinPromptParts,
  parseObjectInfo,
  pickReferenceFiles,
  planToSettings,
  planToWorkflowSpec,
  randomStudioSeed,
  resolveStudioPlan,
  resolveStudioPrompts,
  resolveStudioSeed,
  STUDIO_PIXEL_BUDGET,
  STUDIO_REFERENCE_DEFAULTS,
  STUDIO_TIERS,
  type StudioCapabilitiesDetail,
  type StudioInstallSnapshot,
  type StudioPlan,
} from './StudioEngine'
import { buildStudioWorkflow } from './StudioWorkflow'

// What the target machine actually reports (trimmed /object_info).
const ALL_NODES = [
  'CheckpointLoaderSimple', 'UNETLoader', 'DualCLIPLoader', 'VAELoader', 'FluxGuidance', 'ModelSamplingFlux', 'EmptySD3LatentImage',
  'LoraLoader', 'PerturbedAttentionGuidance', 'UpscaleModelLoader', 'ImageUpscaleWithModel', 'KSampler',
  'ImageCrop', 'ImageStitch', 'SolidMask', 'MaskComposite', 'MaskToImage', 'ImageToMask', 'ImageBlur', 'SetLatentNoiseMask', 'ImageCompositeMasked',
]

const machine = (over: Partial<StudioInstallSnapshot> = {}): StudioInstallSnapshot => ({
  checkpoints: ['Juggernaut_X_RunDiffusion.safetensors', 'illustriousXL_v01.safetensors', 'ltx-video-2b-v0.9.5.safetensors', 'sdxl_lightning_8step.safetensors'],
  unets: ['Wan2_1-I2V-14B-480P_fp8_e4m3fn.safetensors', 'Wan2_1-T2V-14B_fp8_e4m3fn.safetensors', 'flux1-dev-fp8.safetensors'],
  clips: ['clip_l.safetensors', 't5xxl_fp8_e4m3fn.safetensors', 'umt5-xxl-enc-bf16.safetensors', 'umt5-xxl-enc-fp8_e4m3fn.safetensors'],
  vaes: ['Wan2_1_VAE_bf16.safetensors', 'ae.safetensors', 'pixel_space'],
  loras: [],
  upscaleModels: ['4x-UltraSharp.pth'],
  samplers: ['euler', 'euler_ancestral', 'dpmpp_2m', 'dpmpp_2m_sde'],
  schedulers: ['simple', 'sgm_uniform', 'karras', 'normal'],
  ipadapters: [],
  clipVisions: [],
  nodes: ALL_NODES,
  ...over,
})

const caps = (over: Partial<StudioInstallSnapshot> = {}) => buildStudioCapabilities(machine(over))

const plan = (request: Partial<StudioGenerateRequest>, c: StudioCapabilities = caps(), hints = {}): StudioPlan => {
  const result = resolveStudioPlan({ prompt: 'a cat', ...request }, c, hints)
  if (!result.ok) throw new Error('expected a plan, got: ' + result.error)
  return result
}

describe('parseObjectInfo', () => {
  it('reads both combo formats and the node inventory', () => {
    const snapshot = parseObjectInfo({
      CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a.safetensors', 'b.safetensors'], { tooltip: 'x' }] } } },
      UpscaleModelLoader: { input: { required: { model_name: ['COMBO', { multiselect: false, options: ['4x-UltraSharp.pth'] }] } } },
      LoraLoader: { input: { required: { lora_name: [[], {}] } } },
      KSampler: { input: { required: { sampler_name: [['euler']], scheduler: [['simple']] } } },
    })
    expect(snapshot.checkpoints).toEqual(['a.safetensors', 'b.safetensors'])
    expect(snapshot.upscaleModels).toEqual(['4x-UltraSharp.pth'])
    expect(snapshot.loras).toEqual([])
    expect(snapshot.samplers).toEqual(['euler'])
    expect(snapshot.nodes).toContain('KSampler')
    expect(snapshot.unets).toEqual([])
  })

  it('tolerates null / garbage', () => {
    expect(parseObjectInfo(null).checkpoints).toEqual([])
    expect(parseObjectInfo({ CheckpointLoaderSimple: 'nope' } as any).checkpoints).toEqual([])
  })
})

describe('classifyCheckpoint', () => {
  it('sorts checkpoints into families and rejects non-SDXL image models', () => {
    expect(classifyCheckpoint('Juggernaut_X_RunDiffusion.safetensors')).toBe('sdxl')
    expect(classifyCheckpoint('illustriousXL_v01.safetensors')).toBe('illustrious')
    expect(classifyCheckpoint('noobaiXL_vpred.safetensors')).toBe('illustrious')
    expect(classifyCheckpoint('sdxl_lightning_8step.safetensors')).toBe('sdxl-lightning')
    expect(classifyCheckpoint('ltx-video-2b-v0.9.5.safetensors')).toBeNull()
    expect(classifyCheckpoint('v1-5-pruned-emaonly.safetensors')).toBeNull()
    expect(classifyCheckpoint('flux1-dev-fp8.safetensors')).toBeNull()
  })
})

describe('buildStudioCapabilities', () => {
  it('describes the target machine', () => {
    const c = caps()
    expect(c.connected).toBe(true)
    expect(c.families).toEqual({
      flux: { available: true, checkpoint: 'flux1-dev-fp8.safetensors' },
      sdxl: { available: true, checkpoint: 'Juggernaut_X_RunDiffusion.safetensors' },
      illustrious: { available: true, checkpoint: 'illustriousXL_v01.safetensors' },
      'sdxl-lightning': { available: true, checkpoint: 'sdxl_lightning_8step.safetensors' },
    })
    expect(c.flux).toEqual({ unet: 'flux1-dev-fp8.safetensors', clipL: 'clip_l.safetensors', t5: 't5xxl_fp8_e4m3fn.safetensors', vae: 'ae.safetensors', variant: 'dev' })
    expect(c.loras).toEqual([])
    expect(c.upscaleModels).toEqual(['4x-UltraSharp.pth'])
    expect(c.pag).toBe(true)
    expect(c.tileable).toBe(true)
    expect(c.ollama).toBe(false)
    // Video checkpoints are not offered as image models.
    expect(c.checkpoints).not.toContain('ltx-video-2b-v0.9.5.safetensors')
    expect(c.unets).toEqual(['flux1-dev-fp8.safetensors'])
  })

  it('reports disconnected with every family unavailable when there is no snapshot', () => {
    const c = buildStudioCapabilities(null, { available: true, loadedModels: ['qwen2.5:7b'] })
    expect(c.connected).toBe(false)
    expect(Object.values(c.families).every((f) => !f.available)).toBe(true)
    expect(c.ollama).toBe(true)
    expect(c.ollamaLoadedModels).toEqual(['qwen2.5:7b'])
  })

  it('needs the whole FLUX set: unet, clip_l, t5, vae and the nodes', () => {
    expect(caps({ clips: ['clip_l.safetensors'] }).families.flux.available).toBe(false)
    expect(caps({ vaes: ['sdxl_vae.safetensors'] }).families.flux.available).toBe(false)
    expect(caps({ nodes: ALL_NODES.filter((n) => n !== 'FluxGuidance') }).families.flux.available).toBe(false)
    expect(caps({ unets: ['Wan2_1-T2V-14B_fp8_e4m3fn.safetensors'] }).families.flux.available).toBe(false)
  })

  it('prefers flux dev over schnell and skips non-txt2img flux variants', () => {
    const c = caps({ unets: ['flux1-fill-dev.safetensors', 'flux1-schnell.safetensors', 'flux1-dev-fp8.safetensors'] })
    expect(c.flux?.unet).toBe('flux1-dev-fp8.safetensors')
    const onlySchnell = caps({ unets: ['flux1-schnell.safetensors'] })
    expect(onlySchnell.flux?.variant).toBe('schnell')
  })

  it('reflects missing PAG / tile nodes', () => {
    expect(caps({ nodes: ALL_NODES.filter((n) => n !== 'PerturbedAttentionGuidance') }).pag).toBe(false)
    expect(caps({ nodes: ALL_NODES.filter((n) => n !== 'ImageStitch') }).tileable).toBe(false)
  })
})

describe('resolveStudioPlan — routing', () => {
  it('fails cleanly when ComfyUI is not connected', () => {
    const result = resolveStudioPlan({ prompt: 'x' }, buildStudioCapabilities(null))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/not reachable/i)
  })

  it('fails cleanly when no image model is installed', () => {
    const result = resolveStudioPlan({ prompt: 'x' }, caps({ checkpoints: ['ltx-video-2b-v0.9.5.safetensors'], unets: [] }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/No usable image model/)
  })

  it("auto with no style picks FLUX; 'auto' and undefined behave the same", () => {
    expect(plan({}).family).toBe('flux')
    expect(plan({ model: 'auto' }).family).toBe('flux')
    expect(plan({}).warnings).toEqual([])
  })

  it('auto follows the style-preferred family', () => {
    const p = plan({ model: 'auto' }, caps(), { preferredFamily: 'illustrious' })
    expect(p.family).toBe('illustrious')
    expect(p.checkpoint).toBe('illustriousXL_v01.safetensors')
  })

  it('an explicit family beats the style preference', () => {
    expect(plan({ model: 'sdxl' }, caps(), { preferredFamily: 'illustrious' }).family).toBe('sdxl')
  })

  it.each([
    ['flux', 'flux1-dev-fp8.safetensors'],
    ['sdxl', 'Juggernaut_X_RunDiffusion.safetensors'],
    ['illustrious', 'illustriousXL_v01.safetensors'],
    ['sdxl-lightning', 'sdxl_lightning_8step.safetensors'],
  ] as const)('routes %s to %s', (model, checkpoint) => {
    const p = plan({ model })
    expect(p.family).toBe(model)
    expect(p.checkpoint).toBe(checkpoint)
  })

  it('falls back with a warning when the requested family is missing', () => {
    const noIllustrious = caps({ checkpoints: ['Juggernaut_X_RunDiffusion.safetensors', 'sdxl_lightning_8step.safetensors'] })
    const p = plan({ model: 'illustrious' }, noIllustrious)
    expect(p.family).toBe('sdxl')
    expect(p.warnings.join(' ')).toMatch(/Illustrious is not installed; used SDXL/)

    const noFlux = caps({ unets: [] })
    const q = plan({ model: 'flux' }, noFlux)
    expect(q.family).toBe('sdxl')
    expect(q.warnings.join(' ')).toMatch(/FLUX is not installed/)
  })

  it('auto falls back silently (nothing specific was asked for)', () => {
    const p = plan({}, caps({ unets: [] }))
    expect(p.family).toBe('sdxl')
    expect(p.warnings).toEqual([])
  })

  it('never routes to a hard-coded model that is not installed', () => {
    const onlyLightning = caps({ checkpoints: ['sdxl_lightning_8step.safetensors'], unets: [] })
    for (const model of ['flux', 'sdxl', 'illustrious', 'sdxl-lightning', 'auto'] as const) {
      expect(plan({ model }, onlyLightning).checkpoint).toBe('sdxl_lightning_8step.safetensors')
    }
  })

  it('an explicit installed checkpoint overrides family routing', () => {
    const c = caps({ checkpoints: ['Juggernaut_X_RunDiffusion.safetensors', 'dreamshaperXL_v2.safetensors', 'illustriousXL_v01.safetensors'] })
    const p = plan({ model: 'flux', checkpoint: 'dreamshaperXL_v2.safetensors' }, c)
    expect(p.family).toBe('sdxl')
    expect(p.checkpoint).toBe('dreamshaperXL_v2.safetensors')

    // Family settings can be forced for an unrecognised filename.
    expect(plan({ model: 'illustrious', checkpoint: 'dreamshaperXL_v2.safetensors' }, c).family).toBe('illustrious')
    expect(plan({ checkpoint: 'flux1-dev-fp8.safetensors' }, c).family).toBe('flux')
  })

  it('an explicit checkpoint that is not installed falls back with a warning', () => {
    const p = plan({ model: 'sdxl', checkpoint: 'missing.safetensors' })
    expect(p.checkpoint).toBe('Juggernaut_X_RunDiffusion.safetensors')
    expect(p.warnings.join(' ')).toMatch(/"missing.safetensors" is not installed/)
  })

  it('works from a bare StudioCapabilities (no engine detail) using standard FLUX filenames', () => {
    const bare: StudioCapabilities = {
      connected: true,
      families: {
        flux: { available: true, checkpoint: 'flux1-dev-fp8.safetensors' },
        sdxl: { available: false },
        illustrious: { available: false },
        'sdxl-lightning': { available: false },
      },
      loras: [],
      upscaleModels: [],
      pag: false,
      ollama: false,
    }
    const p = plan({}, bare)
    expect(p.flux).toEqual({ clipL: 'clip_l.safetensors', t5: 't5xxl_fp8_e4m3fn.safetensors', vae: 'ae.safetensors' })
  })
})

describe('resolveStudioPlan — tiers', () => {
  it('defaults to the standard tier', () => {
    expect(plan({ model: 'sdxl' }).quality).toBe('standard')
    expect(plan({ model: 'sdxl' }).steps).toBe(STUDIO_TIERS.sdxl.standard.steps)
  })

  it.each(['flux', 'sdxl', 'illustrious', 'sdxl-lightning'] as const)('%s: maps every tier to its table row', (model) => {
    for (const quality of ['draft', 'standard', 'high', 'ultra'] as const) {
      const tier = STUDIO_TIERS[model][quality]
      const p = plan({ model, quality })
      expect(p.cfg).toBe(tier.cfg)
      expect(p.sampler).toBe(tier.sampler)
      expect(p.scheduler).toBe(tier.scheduler)
      expect(!!p.hires).toBe(!!tier.hires)
      expect(p.upscale ? `${p.upscale.factor}x` : 'none').toBe(tier.upscale)
      expect(p.pagScale).toBe(tier.pagScale)
      if (model !== 'sdxl-lightning') expect(p.steps).toBe(tier.steps)
    }
  })

  it('tiers get monotonically more expensive', () => {
    for (const family of ['flux', 'sdxl', 'illustrious'] as const) {
      const t = STUDIO_TIERS[family]
      expect(t.draft.steps).toBeLessThan(t.standard.steps)
      expect(t.standard.steps).toBeLessThanOrEqual(t.high.steps)
      expect(t.high.steps).toBeLessThanOrEqual(t.ultra.steps)
      expect(t.draft.hires).toBeNull()
      expect(t.ultra.hires).not.toBeNull()
    }
  })

  it('FLUX: cfg 1, distilled guidance, no PAG, negative unused', () => {
    const p = plan({ model: 'flux', quality: 'high', pag: true })
    expect(p.cfg).toBe(1)
    expect(p.guidance).toBe(3.5)
    expect(p.pagScale).toBe(0)
    expect(p.usesNegative).toBe(false)
    expect(p.clipSkip).toBeUndefined()
    expect(p.warnings.join(' ')).toMatch(/no effect on FLUX/)
  })

  it('FLUX schnell is clamped to 4 steps', () => {
    expect(plan({ model: 'flux', quality: 'high' }, caps({ unets: ['flux1-schnell.safetensors'] })).steps).toBe(4)
  })

  it('lightning takes its step count from the checkpoint name', () => {
    expect(plan({ model: 'sdxl-lightning' }).steps).toBe(8)
    expect(plan({ model: 'sdxl-lightning' }, caps({ checkpoints: ['sdxl_lightning_4step.safetensors'] })).steps).toBe(4)
    expect(distilledStepCount('dreamshaperXL_turbo.safetensors', 8)).toBe(8)
    expect(plan({ model: 'sdxl-lightning' }).usesNegative).toBe(false)
  })

  it('illustrious uses clip skip 2; sdxl does not', () => {
    expect(plan({ model: 'illustrious' }).clipSkip).toBe(2)
    expect(plan({ model: 'sdxl' }).clipSkip).toBeUndefined()
  })

  it('per-field overrides win over the tier and are clamped', () => {
    const p = plan({ model: 'sdxl', steps: 40, cfg: 7.5, sampler: 'dpmpp_2m', scheduler: 'karras' })
    expect(p).toMatchObject({ steps: 40, cfg: 7.5, sampler: 'dpmpp_2m', scheduler: 'karras' })
    expect(plan({ model: 'sdxl', steps: 9999 }).steps).toBe(150)
    expect(plan({ model: 'sdxl', steps: 0 }).steps).toBe(1)
    expect(plan({ model: 'flux', guidance: 2.5 }).guidance).toBe(2.5)
  })

  it('FLUX with cfg above 1 uses the negative prompt', () => {
    expect(plan({ model: 'flux', cfg: 2 }).usesNegative).toBe(true)
  })

  it('rejects unknown samplers / schedulers with a warning and keeps the tier default', () => {
    const p = plan({ model: 'sdxl', sampler: 'made_up', scheduler: 'nope' })
    expect(p.sampler).toBe(STUDIO_TIERS.sdxl.standard.sampler)
    expect(p.scheduler).toBe(STUDIO_TIERS.sdxl.standard.scheduler)
    expect(p.warnings).toHaveLength(2)
  })

  it('style hints nudge guidance / cfg unless the request sets them', () => {
    expect(plan({ model: 'flux' }, caps(), { guidance: 2.5 }).guidance).toBe(2.5)
    expect(plan({ model: 'flux', guidance: 4 }, caps(), { guidance: 2.5 }).guidance).toBe(4)
    expect(plan({ model: 'sdxl' }, caps(), { cfgNudge: -1 }).cfg).toBe(STUDIO_TIERS.sdxl.standard.cfg - 1)
    expect(plan({ model: 'sdxl', cfg: 8 }, caps(), { cfgNudge: -1 }).cfg).toBe(8)
    expect(plan({ model: 'sdxl-lightning' }, caps(), { cfgNudge: 2 }).cfg).toBe(1)
  })

  it('warns when guidance is sent to an SDXL family', () => {
    expect(plan({ model: 'sdxl', guidance: 3 }).warnings.join(' ')).toMatch(/only applies to FLUX/)
  })
})

describe('resolveStudioPlan — PAG, hires, upscale', () => {
  it('pag: undefined follows the tier, false turns it off, true turns it on', () => {
    expect(plan({ model: 'sdxl', quality: 'draft' }).pagScale).toBe(0)
    expect(plan({ model: 'sdxl', quality: 'draft', pag: true }).pagScale).toBeGreaterThan(0)
    expect(plan({ model: 'sdxl', quality: 'standard' }).pagScale).toBe(3)
    expect(plan({ model: 'sdxl', quality: 'standard', pag: false }).pagScale).toBe(0)
  })

  it('PAG is dropped (with a warning only if asked for) when the node is missing', () => {
    const noPag = caps({ nodes: ALL_NODES.filter((n) => n !== 'PerturbedAttentionGuidance') })
    expect(plan({ model: 'sdxl' }, noPag)).toMatchObject({ pagScale: 0, warnings: [] })
    expect(plan({ model: 'sdxl', pag: true }, noPag).warnings.join(' ')).toMatch(/PAG was not applied/)
  })

  it('hiresFix: true uses family defaults, object overrides them, false removes the tier default', () => {
    const on = plan({ model: 'sdxl', quality: 'standard', hiresFix: true })
    expect(on.hires).toMatchObject({ scale: 1.5, denoise: 0.45, method: 'model', upscaleModel: '4x-UltraSharp.pth' })
    const custom = plan({ model: 'sdxl', hiresFix: { scale: 2, denoise: 0.3 } })
    expect(custom.hires).toMatchObject({ scale: 2, denoise: 0.3 })
    expect(plan({ model: 'sdxl', hiresFix: { scale: 9 } }).hires?.scale).toBe(2)
    expect(plan({ model: 'sdxl', quality: 'high', hiresFix: false }).hires).toBeUndefined()
  })

  it('hires falls back to a lanczos upscale when no upscale model is installed', () => {
    const p = plan({ model: 'sdxl', quality: 'high' }, caps({ upscaleModels: [] }))
    expect(p.hires).toMatchObject({ method: 'pixel', upscaleModel: undefined })
  })

  it('upscale: request overrides tier; missing model warns and skips', () => {
    expect(plan({ model: 'sdxl', upscale: '4x' }).upscale).toEqual({ model: '4x-UltraSharp.pth', factor: 4 })
    expect(plan({ model: 'sdxl', quality: 'ultra', upscale: 'none' }).upscale).toBeUndefined()
    const none = plan({ model: 'sdxl', upscale: '2x' }, caps({ upscaleModels: [] }))
    expect(none.upscale).toBeUndefined()
    expect(none.warnings.join(' ')).toMatch(/No upscale model/)
    // A tier-implied upscale is skipped quietly.
    expect(plan({ model: 'sdxl', quality: 'ultra' }, caps({ upscaleModels: [] })).warnings).toEqual([])
  })
})

describe('resolveStudioPlan — sizes', () => {
  it('defaults to 1024x1024', () => {
    expect(plan({ model: 'sdxl' })).toMatchObject({ width: 1024, height: 1024, outputSize: undefined })
  })

  it('snaps to 8 for SDXL families and 16 for FLUX', () => {
    expect(plan({ model: 'sdxl', width: 1021, height: 1027 })).toMatchObject({ width: 1024, height: 1024 })
    expect(plan({ model: 'flux', width: 1000, height: 1000 })).toMatchObject({ width: 1008, height: 1008 })
    expect(plan({ model: 'sdxl', width: 832, height: 1216 })).toMatchObject({ width: 832, height: 1216, outputSize: undefined })
  })

  it('renders small requests at the native budget and resizes down to the requested size', () => {
    const p = plan({ model: 'sdxl', width: 512, height: 512, quality: 'draft' })
    expect(p).toMatchObject({ width: 1024, height: 1024, outputSize: { width: 512, height: 512 } })
    expect(p.hires).toBeUndefined()
    const wide = plan({ model: 'sdxl', width: 640, height: 360, quality: 'draft' })
    expect(wide.width / wide.height).toBeCloseTo(16 / 9, 1)
    expect(wide.width * wide.height).toBeGreaterThan(STUDIO_PIXEL_BUDGET.sdxl.min)
    expect(wide.outputSize).toEqual({ width: 640, height: 360 })
  })

  it('small requests still scale with hires and upscale', () => {
    const p = plan({ model: 'sdxl', width: 512, height: 512, hiresFix: true, upscale: '2x' })
    expect(p.outputSize).toEqual({ width: 1536, height: 1536 })
  })

  it('renders oversize requests inside the budget and reaches the size with a hires pass', () => {
    const p = plan({ model: 'sdxl', width: 1920, height: 1080, quality: 'standard' })
    expect(p.width * p.height).toBeLessThanOrEqual(STUDIO_PIXEL_BUDGET.sdxl.max * 1.02)
    expect(p.width % 8).toBe(0)
    expect(p.hires?.scale).toBeGreaterThan(1.1)
    expect(p.outputSize).toEqual({ width: 1920, height: 1080 })
    expect(p.warnings.join(' ')).toMatch(/refined up with a hires pass/)
  })

  it('oversize at draft (or with hires off) resizes instead and says so', () => {
    const draft = plan({ model: 'sdxl', width: 1920, height: 1080, quality: 'draft' })
    expect(draft.hires).toBeUndefined()
    expect(draft.outputSize).toEqual({ width: 1920, height: 1080 })
    expect(draft.warnings.join(' ')).toMatch(/and resized/)
    expect(plan({ model: 'sdxl', width: 1920, height: 1080, quality: 'high', hiresFix: false }).hires).toBeUndefined()
  })

  it('FLUX renders 1920x1080 natively', () => {
    const p = plan({ model: 'flux', width: 1920, height: 1088 })
    expect(p).toMatchObject({ width: 1920, height: 1088, outputSize: undefined, warnings: [] })
  })

  it('the plan output size equals what the built workflow reports', () => {
    const requests: Partial<StudioGenerateRequest>[] = [
      { model: 'sdxl', width: 512, height: 512, hiresFix: true, upscale: '2x' },
      { model: 'sdxl', width: 1920, height: 1080, quality: 'high' },
      { model: 'flux', width: 1344, height: 768, quality: 'ultra' },
      { model: 'illustrious', width: 832, height: 1216, quality: 'ultra' },
    ]
    for (const request of requests) {
      const p = plan(request)
      const built = buildStudioWorkflow(planToWorkflowSpec(p, { positive: 'x', negative: '', seed: 1 }))
      if (p.outputSize) expect({ width: built.outputWidth, height: built.outputHeight }).toEqual(p.outputSize)
      expect(built.outputWidth).toBeGreaterThan(0)
    }
  })
})

describe('resolveStudioPlan — LoRAs, batch, tileable, img2img', () => {
  it('works with no LoRAs installed and none requested', () => {
    expect(plan({ model: 'sdxl' }).loras).toEqual([])
  })

  it('skips LoRAs that are not installed, with a warning', () => {
    const p = plan({ model: 'sdxl', loras: [{ name: 'ghost.safetensors', strength: 0.8 }] })
    expect(p.loras).toEqual([])
    expect(p.warnings.join(' ')).toMatch(/"ghost.safetensors" is not installed/)
  })

  it('keeps installed LoRAs in order and clamps strength', () => {
    const c = caps({ loras: ['a.safetensors', 'b.safetensors'] })
    const p = plan({ model: 'sdxl', loras: [{ name: 'b.safetensors', strength: 9 }, { name: 'a.safetensors', strength: 0.6 }] }, c)
    expect(p.loras).toEqual([{ name: 'b.safetensors', strength: 4 }, { name: 'a.safetensors', strength: 0.6 }])
  })

  it('clamps batch size to 1-4', () => {
    expect(plan({}).batchSize).toBe(1)
    expect(plan({ batchSize: 3 }).batchSize).toBe(3)
    expect(plan({ batchSize: 0 }).batchSize).toBe(1)
    const big = plan({ batchSize: 12 })
    expect(big.batchSize).toBe(4)
    expect(big.warnings.join(' ')).toMatch(/limited to 4/)
  })

  it('tileable is planned when the nodes exist and refused (not faked) when they do not', () => {
    expect(plan({ model: 'sdxl', tileable: true }).tileable).toEqual({ denoise: expect.any(Number), steps: expect.any(Number) })
    const without = plan({ model: 'sdxl', tileable: true }, caps({ nodes: ALL_NODES.filter((n) => n !== 'ImageStitch') }))
    expect(without.tileable).toBeUndefined()
    expect(without.warnings.join(' ')).toMatch(/NOT made tileable/)
  })

  it('img2img defaults denoise to 0.6 and clamps it', () => {
    expect(plan({ initImage: { image: 'a.png' } }).initDenoise).toBe(0.6)
    expect(plan({ initImage: { image: 'a.png', denoise: 5 } }).initDenoise).toBe(1)
    expect(plan({}).initDenoise).toBeUndefined()
  })
})

describe('planToWorkflowSpec / planToSettings', () => {
  it('produces a buildable spec for every family at every tier on the target machine', () => {
    for (const model of ['flux', 'sdxl', 'illustrious', 'sdxl-lightning'] as const) {
      for (const quality of ['draft', 'standard', 'high', 'ultra'] as const) {
        const p = plan({ model, quality, tileable: true, initImage: { image: 'src.png' } })
        const spec = planToWorkflowSpec(p, { positive: 'p', negative: 'n', seed: 5, initImageFilename: 'src.png' })
        const built = buildStudioWorkflow(spec)
        const loaders = Object.values(built.prompt).map((n) => n.class_type)
        // FLUX and an SDXL checkpoint are never loaded together.
        expect(loaders.includes('UNETLoader') && loaders.includes('CheckpointLoaderSimple')).toBe(false)
        expect(loaders.filter((t) => t === 'SaveImage')).toHaveLength(1)
      }
    }
  })

  it('always builds one image per workflow so each image owns its seed', () => {
    const spec = planToWorkflowSpec(plan({ batchSize: 4 }), { positive: 'p', negative: '', seed: 10 })
    expect(spec.batchSize).toBe(1)
    expect(spec.seed).toBe(10)
  })

  it('omits the init image when no filename was uploaded', () => {
    const spec = planToWorkflowSpec(plan({ initImage: { image: 'data:...' } }), { positive: 'p', negative: '', seed: 1 })
    expect(spec.initImage).toBeUndefined()
  })

  it('reports resolved settings', () => {
    expect(planToSettings(plan({ model: 'sdxl', quality: 'ultra' }))).toEqual({
      width: 1024, height: 1024, steps: 36, cfg: 5, guidance: undefined, sampler: 'dpmpp_2m_sde', scheduler: 'karras',
      hiresFix: true, upscale: '2x', pag: true,
    })
    expect(planToSettings(plan({ model: 'flux', quality: 'draft' }))).toMatchObject({ guidance: 3.5, hiresFix: false, upscale: 'none', pag: false })
  })
})

describe('seeds', () => {
  it('uses the requested seed, or a random safe integer for undefined / -1', () => {
    expect(resolveStudioSeed(123)).toBe(123)
    expect(resolveStudioSeed(0)).toBe(0)
    expect(resolveStudioSeed(-1, () => 0.5)).toBe(randomStudioSeed(() => 0.5))
    expect(resolveStudioSeed(undefined, () => 0.999999)).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER - 4)
    expect(Number.isInteger(resolveStudioSeed(undefined))).toBe(true)
  })
})

describe('joinPromptParts', () => {
  it('joins with commas, skips blanks, and glues fragments that end in whitespace', () => {
    expect(joinPromptParts(['pixel art', 'a knight', 'white background'])).toBe('pixel art, a knight, white background')
    expect(joinPromptParts([undefined, 'a knight', ''])).toBe('a knight')
    expect(joinPromptParts(['a sprite of ', 'a knight'])).toBe('a sprite of a knight')
    expect(joinPromptParts(['tags,', 'a knight', ', more'])).toBe('tags, a knight, more')
    expect(joinPromptParts([])).toBe('')
  })
})

describe('resolveStudioPrompts', () => {
  const compile = vi.fn((input: any) => ({ positive: `[${input.promptMode}:${input.family}] ${input.prompt}`, negative: input.negativePrompt ?? '' }))
  const deps = (expand: (p: string) => Promise<string | null> = async () => null) => ({
    compileStudioPrompt: compile,
    expandPromptWithLLM: vi.fn(expand),
  })
  const sdxlPlan = { family: 'sdxl', usesNegative: true } as const
  const fluxPlan = { family: 'flux', usesNegative: false } as const

  it('defaults to literal and passes style + family to the compiler', async () => {
    const d = deps()
    const out = await resolveStudioPrompts({ prompt: 'a cat', negativePrompt: 'dog', styleId: 'noir' }, sdxlPlan, d)
    expect(compile).toHaveBeenLastCalledWith({ prompt: 'a cat', negativePrompt: 'dog', styleId: 'noir', promptMode: 'literal', family: 'sdxl' })
    expect(out).toEqual({ positive: '[literal:sdxl] a cat', negative: 'dog', warnings: [] })
    expect(d.expandPromptWithLLM).not.toHaveBeenCalled()
  })

  it('applies affixes after compilation: prefix + compiled + suffix, compiled negative + affix negative', async () => {
    const out = await resolveStudioPrompts(
      { prompt: 'a cat', negativePrompt: 'dog', promptAffixes: { prefix: 'pixel art', suffix: 'white background', negative: 'blurry' } },
      sdxlPlan,
      deps()
    )
    expect(out.positive).toBe('pixel art, [literal:sdxl] a cat, white background')
    expect(out.negative).toBe('dog, blurry')
  })

  it('magic: expands through the LLM then compiles as enhanced', async () => {
    const d = deps(async (p) => p + ', sunlit')
    const out = await resolveStudioPrompts({ prompt: 'a cat', promptMode: 'magic', styleId: 's' }, sdxlPlan, d)
    expect(d.expandPromptWithLLM).toHaveBeenCalledWith('a cat', 'sdxl', 's')
    expect(out.positive).toBe('[enhanced:sdxl] a cat, sunlit')
    expect(out.warnings).toEqual([])
  })

  it('magic: falls back to enhanced with a warning when the LLM is down or throws', async () => {
    const down = await resolveStudioPrompts({ prompt: 'a cat', promptMode: 'magic' }, sdxlPlan, deps(async () => null))
    expect(down.positive).toBe('[enhanced:sdxl] a cat')
    expect(down.warnings.join(' ')).toMatch(/Ollama was not available/)
    const threw = await resolveStudioPrompts({ prompt: 'a cat', promptMode: 'magic' }, sdxlPlan, deps(async () => { throw new Error('boom') }))
    expect(threw.positive).toBe('[enhanced:sdxl] a cat')
    expect(threw.warnings).toHaveLength(1)
  })

  it('drops the negative (and says so) when the plan cannot use one', async () => {
    const out = await resolveStudioPrompts({ prompt: 'a cat', negativePrompt: 'dog' }, fluxPlan, deps())
    expect(out.negative).toBe('')
    expect(out.warnings.join(' ')).toMatch(/FLUX runs at cfg 1/)
    // No warning when the user never supplied a negative.
    const quiet = await resolveStudioPrompts({ prompt: 'a cat' }, fluxPlan, deps())
    expect(quiet).toMatchObject({ negative: '', warnings: [] })
  })
})

describe('error descriptions', () => {
  it('formats an execution error with node and exception type', () => {
    expect(describeComfyError({ node_type: 'KSampler', exception_type: 'ValueError', exception_message: 'bad shape\n' })).toBe('KSampler: ValueError bad shape')
  })

  it('adds an out-of-memory hint', () => {
    const text = describeComfyError({ node_type: 'KSampler', exception_type: 'torch.OutOfMemoryError', exception_message: 'Allocation on device' })
    expect(text).toMatch(/torch.OutOfMemoryError Allocation on device/)
    expect(text).toMatch(/ran out of memory/)
    expect(describeComfyError('CUDA error: out of memory')).toMatch(/Close other GPU apps/)
  })

  it('suggests Draft quality or a smaller size for out-of-memory errors', () => {
    expect(describeComfyError('torch.OutOfMemoryError: Allocation on device')).toMatch(/Try Draft quality or a smaller size/)
    expect(describeComfyError('KSampler: CUDA error: device-side assert triggered')).not.toMatch(/Draft/)
  })

  it('recognises out-of-memory messages, but not every CUDA error', () => {
    for (const t of ['CUDA out of memory. Tried to allocate 2.00 GiB', 'torch.OutOfMemoryError', 'Allocation on device', 'DefaultCPUAllocator: not enough memory', 'OOM while loading']) {
      expect(isOutOfMemoryText(t)).toBe(true)
    }
    for (const t of ['CUDA error: device-side assert triggered', 'room for improvement', 'Checkpoint not found']) {
      expect(isOutOfMemoryText(t)).toBe(false)
    }
  })

  it('classifies restarts, offline and out of memory for the UI and the job folder', () => {
    expect(classifyStudioError('ComfyUI restarted during this job.')).toBe('comfy-restarted')
    expect(classifyStudioError('ComfyUI is not reachable. Start ComfyUI and try again.')).toBe('comfy-offline')
    expect(classifyStudioError('Could not reach ComfyUI at http://127.0.0.1:8000: fetch failed')).toBe('comfy-offline')
    expect(classifyStudioError(describeComfyError('CUDA error: out of memory'))).toBe('out-of-memory')
    expect(classifyStudioError('The prompt is empty.')).toBeUndefined()
    expect(classifyStudioError(undefined)).toBeUndefined()
  })

  it('handles missing details', () => {
    expect(describeComfyError(null)).toMatch(/without details/)
    expect(describeComfyError({})).toMatch(/without details/)
  })

  it('flattens /prompt validation errors', () => {
    const body = {
      error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation', details: '' },
      node_errors: { ckpt: { class_type: 'CheckpointLoaderSimple', errors: [{ message: 'Value not in list', details: "ckpt_name: 'x.safetensors' not in [...]" }] } },
    }
    const text = describeComfyValidationError(body)
    expect(text).toMatch(/Prompt outputs failed validation/)
    expect(text).toMatch(/CheckpointLoaderSimple \[ckpt\]: Value not in list \(ckpt_name: 'x.safetensors' not in/)
    expect(describeComfyValidationError(undefined, 'fallback')).toBe('fallback')
    expect(describeComfyValidationError('plain text')).toBe('plain text')
  })
})

// The IP-Adapter part of the target machine: ComfyUI_IPAdapter_plus, both SDXL ViT-H adapters.
const REFERENCE_INSTALL: Partial<StudioInstallSnapshot> = {
  ipadapters: ['ip-adapter-plus-face_sdxl_vit-h.safetensors', 'ip-adapter-plus_sdxl_vit-h.safetensors', 'model.safetensors'],
  clipVisions: ['CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors', 'open-clip-xlm-roberta-large-vit-huge-14_visual_fp16.safetensors'],
  nodes: [...ALL_NODES, 'IPAdapterModelLoader', 'IPAdapterAdvanced', 'CLIPVisionLoader', 'PrepImageForClipVision', 'LoadImage'],
}
const REF = { image: 'data:image/png;base64,AAAA' }

describe('reference (IP-Adapter) — capabilities', () => {
  it('parseObjectInfo reads the IP-Adapter and CLIP vision lists', () => {
    const snapshot = parseObjectInfo({
      IPAdapterModelLoader: { input: { required: { ipadapter_file: [['ip-adapter-plus_sdxl_vit-h.safetensors']] } } },
      CLIPVisionLoader: { input: { required: { clip_name: [['CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors']] } } },
    })
    expect(snapshot.ipadapters).toEqual(['ip-adapter-plus_sdxl_vit-h.safetensors'])
    expect(snapshot.clipVisions).toEqual(['CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors'])
  })

  it('finds the face and general SDXL ViT-H adapters and the ViT-H encoder on the target machine', () => {
    expect(caps(REFERENCE_INSTALL).reference).toEqual({
      face: 'ip-adapter-plus-face_sdxl_vit-h.safetensors',
      subject: 'ip-adapter-plus_sdxl_vit-h.safetensors',
      clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    })
  })

  it('ignores adapters it cannot wire (SD1.5, ViT-bigG, FaceID) and needs the nodes and the encoder', () => {
    const only = (ipadapters: string[]) => pickReferenceFiles({ ...machine(REFERENCE_INSTALL), ipadapters })
    expect(only(['ip-adapter-plus_sd15.safetensors', 'ip-adapter_sdxl.safetensors', 'ip-adapter-faceid-plusv2_sdxl.bin'])).toBeUndefined()
    expect(only(['ip-adapter-plus-face_sdxl_vit-h.safetensors'])).toEqual({
      face: 'ip-adapter-plus-face_sdxl_vit-h.safetensors',
      clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    })
    expect(caps({ ...REFERENCE_INSTALL, clipVisions: ['clip_vision_g.safetensors'] }).reference).toBeUndefined()
    expect(caps({ ...REFERENCE_INSTALL, nodes: ALL_NODES }).reference).toBeUndefined()
    expect(caps().reference).toBeUndefined()
  })
})

describe('reference (IP-Adapter) — plan', () => {
  const withRef = () => caps(REFERENCE_INSTALL)

  it('on auto, routes to SDXL (the default route is FLUX) and uses the face adapter with the default weight and span', () => {
    const p = plan({ reference: REF }, withRef())
    expect(p.family).toBe('sdxl')
    expect(p.reference).toEqual({
      ipadapter: 'ip-adapter-plus-face_sdxl_vit-h.safetensors',
      clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
      weight: STUDIO_REFERENCE_DEFAULTS.weight,
      weightType: 'linear',
      startAt: STUDIO_REFERENCE_DEFAULTS.start,
      endAt: STUDIO_REFERENCE_DEFAULTS.end,
    })
    // The span leaves the last steps to the prompt, which is what lets an expression through.
    expect(STUDIO_REFERENCE_DEFAULTS.end).toBeLessThan(1)
  })

  it('takes start and end from the request, clamped, and falls back to the defaults for a span under 0.1', () => {
    expect(plan({ reference: { ...REF, start: 0, end: 1 } }, withRef()).reference).toMatchObject({ startAt: 0, endAt: 1 })
    expect(plan({ reference: { ...REF, start: -1, end: 3 } }, withRef()).reference).toMatchObject({ startAt: 0, endAt: 1 })
    const tight = plan({ reference: { ...REF, start: 0.5, end: 0.55 } }, withRef())
    expect(tight.reference).toMatchObject({ startAt: STUDIO_REFERENCE_DEFAULTS.start, endAt: STUDIO_REFERENCE_DEFAULTS.end })
    expect(tight.warnings.join(' ')).toMatch(/less than 0.1 of sampling/)
  })

  it('beats a FLUX style preference on auto, but keeps an SDXL-family preference', () => {
    expect(plan({ reference: REF }, withRef(), { preferredFamily: 'flux' }).family).toBe('sdxl')
    expect(plan({ reference: REF }, withRef(), { preferredFamily: 'illustrious' }).family).toBe('illustrious')
  })

  it('fails (not warns) for an explicit FLUX model or a FLUX checkpoint', () => {
    for (const request of [{ model: 'flux' as const }, { checkpoint: 'flux1-dev-fp8.safetensors' }]) {
      const result = resolveStudioPlan({ prompt: 'p', reference: REF, ...request }, withRef())
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error).toMatch(/SDXL-family model/)
    }
  })

  it('fails with what to install when the IP-Adapter nodes or models are missing', () => {
    const result = resolveStudioPlan({ prompt: 'p', reference: REF }, caps())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/ComfyUI_IPAdapter_plus/)
  })

  it('focus "subject" uses the general adapter; a missing adapter falls back with a warning', () => {
    expect(plan({ reference: { ...REF, focus: 'subject' } }, withRef()).reference?.ipadapter).toBe('ip-adapter-plus_sdxl_vit-h.safetensors')
    const noFace = caps({ ...REFERENCE_INSTALL, ipadapters: ['ip-adapter-plus_sdxl_vit-h.safetensors'] })
    const p = plan({ reference: REF }, noFace)
    expect(p.reference?.ipadapter).toBe('ip-adapter-plus_sdxl_vit-h.safetensors')
    expect(p.warnings.join(' ')).toMatch(/No face IP-Adapter/)
  })

  it('clamps the weight to 0.05..1.5', () => {
    expect(plan({ reference: { ...REF, weight: 0.4 } }, withRef()).reference?.weight).toBe(0.4)
    expect(plan({ reference: { ...REF, weight: 9 } }, withRef()).reference?.weight).toBe(1.5)
    expect(plan({ reference: { ...REF, weight: 0 } }, withRef()).reference?.weight).toBe(0.05)
  })

  it('has no reference without one, and an empty image is no reference', () => {
    expect(plan({}, withRef()).reference).toBeUndefined()
    expect(plan({ reference: { image: '' } }, withRef()).reference).toBeUndefined()
  })

  it('reaches the built graph only with the uploaded filename', () => {
    const p = plan({ reference: REF, hiresFix: true }, withRef())
    const run = { positive: 'p', negative: 'n', seed: 1 }
    expect(planToWorkflowSpec(p, run).reference).toBeUndefined()
    const spec = planToWorkflowSpec(p, { ...run, referenceFilename: 'studio_ref_9.png' })
    expect(spec.reference).toMatchObject({ filename: 'studio_ref_9.png', ipadapter: 'ip-adapter-plus-face_sdxl_vit-h.safetensors' })
    const { prompt } = buildStudioWorkflow(spec)
    expect(prompt.ref_load.inputs.image).toBe('studio_ref_9.png')
    expect(prompt.hires_sample.inputs.model).toEqual(['ref_apply', 0])
  })
})

// Type-level check: the detail object is assignable to the shared contract.
const _assignable: StudioCapabilities = {} as StudioCapabilitiesDetail
void _assignable
