import { describe, expect, it } from 'vitest'
import { buildJobRequest } from './buildJobRequest'
import { UNBRANDED_PROMPT_SUFFIX, type JobSpec } from '../../../shared/jobs'
import type { StudioCaps } from '../../components/ai/generate/studioOptions'

const caps = (available: Partial<Record<'flux' | 'sdxl' | 'illustrious' | 'sdxl-lightning', boolean>> = {}): StudioCaps => ({
  connected: true,
  families: {
    flux: { available: available.flux ?? true },
    sdxl: { available: available.sdxl ?? true },
    illustrious: { available: available.illustrious ?? true },
    'sdxl-lightning': { available: available['sdxl-lightning'] ?? true },
  },
  loras: [],
  upscaleModels: [],
  pag: true,
  ollama: false,
})

const job = (over: Partial<JobSpec> = {}): JobSpec => ({ id: 'j', prompt: 'a red fox', aspectRatio: '16:9', count: 2, quality: 'draft', model: 'auto', ...over })

describe('buildJobRequest: plain jobs use the panel builder', () => {
  it('sends the prompt literally at the aspect ratio, count and quality asked for', () => {
    const { request, gameAsset, notes } = buildJobRequest(job(), caps())
    expect(request).toEqual({ prompt: 'a red fox', promptMode: 'literal', model: 'auto', quality: 'draft', width: 1344, height: 768, batchSize: 2 })
    expect(gameAsset).toBeUndefined()
    expect(notes).toEqual([])
  })

  it('passes seed, negative prompt, model and init image through', () => {
    const { request } = buildJobRequest(job({ seed: 0, negativePrompt: 'blurry', model: 'sdxl', denoise: 0.4, initImagePath: 'a.png' }), caps(), 'data:image/png;base64,AAA')
    expect(request).toMatchObject({ seed: 0, negativePrompt: 'blurry', model: 'sdxl', initImage: { image: 'data:image/png;base64,AAA', denoise: 0.4 } })
  })

  it('falls back to Auto and says so when the model asked for is not installed', () => {
    const { request, notes } = buildJobRequest(job({ model: 'illustrious' }), caps({ illustrious: false }))
    expect(request.model).toBe('auto')
    expect(notes).toEqual(['Illustrious is not installed; Auto picked the model instead.'])
  })
})

describe('buildJobRequest: gameAsset jobs use the Game Asset Studio builder', () => {
  const sprite = job({ count: 1, aspectRatio: '1:1', gameAsset: { assetType: 'character-sprite', style: 'pixel-16bit' } })

  it('compiles the prompt and carries the clean-up recipe', () => {
    const { request, gameAsset } = buildJobRequest(sprite, caps())
    expect(request.promptMode).toBe('literal')
    expect(request.prompt).toContain('a red fox')
    expect(request.prompt.length).toBeGreaterThan('a red fox'.length)
    expect(request.batchSize).toBe(1)
    expect(gameAsset?.build.postProcess.background).toBeDefined()
  })

  it('turns background removal off when the job says so', () => {
    const { gameAsset } = buildJobRequest({ ...sprite, gameAsset: { ...sprite.gameAsset!, removeBackground: false } }, caps())
    expect(gameAsset?.build.postProcess.background).toBeUndefined()
  })

  it('uses the job aspect ratio', () => {
    const square = buildJobRequest(sprite, caps()).request
    const wide = buildJobRequest({ ...sprite, aspectRatio: '16:9' }, caps()).request
    expect(square.width).toBe(square.height)
    expect(wide.width! / wide.height!).toBeGreaterThan(1.6)
  })

  it('passes the seed and an init image', () => {
    const { request } = buildJobRequest({ ...sprite, seed: 77, initImagePath: 'a.png', denoise: 0.5 }, caps(), 'data:image/png;base64,AAA')
    expect(request.seed).toBe(77)
    expect(request.initImage).toEqual({ image: 'data:image/png;base64,AAA', denoise: 0.5 })
  })
})

describe('buildJobRequest: unbranded', () => {
  it('appends the plain-uniform wording to a plain job', () => {
    const { request } = buildJobRequest(job({ prompt: 'a quarterback mid-throw, photoreal.', unbranded: true }), caps())
    expect(request.prompt).toBe(`a quarterback mid-throw, photoreal, ${UNBRANDED_PROMPT_SUFFIX}`)
  })

  it('appends it to a gameAsset job subject too', () => {
    const { request } = buildJobRequest(
      job({ prompt: 'a linebacker', unbranded: true, gameAsset: { assetType: 'character-sprite', style: 'pixel-16bit' } }),
      caps()
    )
    expect(request.prompt).toContain('no league shield')
  })

  it('leaves the prompt alone when unbranded is off', () => {
    expect(buildJobRequest(job(), caps()).request.prompt).toBe('a red fox')
  })
})

describe('buildJobRequest: reference images', () => {
  const REF = 'data:image/png;base64,REF'

  it('adds the reference with its weight and focus to a plain job', () => {
    const { request } = buildJobRequest(
      job({ model: 'sdxl', referenceImagePath: 'a.png', referenceWeight: 0.6, referenceStart: 0.1, referenceEnd: 0.8, referenceFocus: 'subject' }),
      caps(),
      undefined,
      REF
    )
    expect(request.reference).toEqual({ image: REF, weight: 0.6, start: 0.1, end: 0.8, focus: 'subject' })
    expect(request.initImage).toBeUndefined()
  })

  it('leaves weight and focus to the engine when the job does not set them', () => {
    const { request } = buildJobRequest(job({ referenceImagePath: 'a.png' }), caps(), undefined, REF)
    expect(request.reference).toEqual({ image: REF })
  })

  it('adds it to a gameAsset job, next to an init image', () => {
    const sprite = job({ count: 1, aspectRatio: '1:1', gameAsset: { assetType: 'npc-portrait', style: 'crpg-painted' }, initImagePath: 'b.png', denoise: 0.5, referenceImagePath: 'a.png' })
    const { request } = buildJobRequest(sprite, caps(), 'data:image/png;base64,INIT', REF)
    expect(request.reference).toEqual({ image: REF })
    expect(request.initImage).toEqual({ image: 'data:image/png;base64,INIT', denoise: 0.5 })
  })

  it('sends no reference without the image data', () => {
    expect(buildJobRequest(job(), caps()).request.reference).toBeUndefined()
  })
})
