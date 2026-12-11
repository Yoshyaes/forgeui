import { describe, it, expect, beforeEach } from 'vitest'
import {
  DEFAULT_STUDIO_ADVANCED,
  DEFAULT_STUDIO_SETTINGS,
  STUDIO_SETTINGS_KEY,
  buildStudioRequest,
  countAdvancedOverrides,
  effectiveChoices,
  galleryDeviceSize,
  isOutOfMemoryError,
  loadStudioSettings,
  negativeIsIgnored,
  parseSeed,
  predictFamily,
  saveStudioSettings,
  type StudioCaps,
  type StudioRequestInput,
} from './studioOptions'

const caps = (overrides: Partial<StudioCaps> = {}): StudioCaps => ({
  connected: true,
  families: {
    flux: { available: true, checkpoint: 'flux1-dev-fp8.safetensors' },
    sdxl: { available: true, checkpoint: 'juggernaut.safetensors' },
    illustrious: { available: true, checkpoint: 'illustrious.safetensors' },
    'sdxl-lightning': { available: true, checkpoint: 'lightning_8step.safetensors' },
  },
  loras: [],
  upscaleModels: [],
  pag: true,
  ollama: false,
  ...overrides,
})

const input = (overrides: Partial<StudioRequestInput> = {}): StudioRequestInput => ({
  prompt: 'a red fox',
  negativePrompt: '',
  settings: { ...DEFAULT_STUDIO_SETTINGS },
  advanced: { ...DEFAULT_STUDIO_ADVANCED },
  seed: '',
  seedLocked: false,
  capabilities: caps(),
  ...overrides,
})

beforeEach(() => window.localStorage.clear())

describe('buildStudioRequest', () => {
  it('sends a literal, untouched prompt with only the basics by default', () => {
    expect(buildStudioRequest(input({ prompt: '  a red fox, UI  ' }))).toEqual({
      prompt: '  a red fox, UI  ',
      promptMode: 'literal',
      model: 'auto',
      quality: 'standard',
      width: 1024,
      height: 1024,
      batchSize: 1,
    })
  })

  it('maps style, ratio, tier, count and a locked seed onto the request', () => {
    const request = buildStudioRequest(
      input({
        negativePrompt: 'blurry',
        settings: { styleId: 'anime', ratio: '16:9', quality: 'ultra', count: 4, promptMode: 'enhanced', model: 'sdxl' },
        seed: '4242',
        seedLocked: true,
      })
    )
    expect(request).toMatchObject({
      styleId: 'anime',
      negativePrompt: 'blurry',
      width: 1344,
      height: 768,
      quality: 'ultra',
      batchSize: 4,
      promptMode: 'enhanced',
      model: 'sdxl',
      seed: 4242,
    })
  })

  it('omits the seed unless it is locked and valid', () => {
    expect(buildStudioRequest(input({ seed: '77', seedLocked: false }))).not.toHaveProperty('seed')
    expect(buildStudioRequest(input({ seed: 'abc', seedLocked: true }))).not.toHaveProperty('seed')
    expect(buildStudioRequest(input({ seed: '0', seedLocked: true })).seed).toBe(0)
  })

  it('only includes advanced fields that were overridden', () => {
    const untouched = buildStudioRequest(input())
    for (const key of ['steps', 'cfg', 'guidance', 'sampler', 'scheduler', 'hiresFix', 'upscale', 'pag', 'loras', 'checkpoint']) {
      expect(untouched).not.toHaveProperty(key)
    }

    const request = buildStudioRequest(
      input({
        advanced: {
          steps: 40,
          cfg: 6,
          guidance: 2.5,
          sampler: 'dpmpp_2m',
          scheduler: 'karras',
          hiresFix: 'off',
          upscale: '2x',
          pag: 'on',
          loras: [{ name: 'detail.safetensors', strength: 0.7 }],
          checkpoint: '',
        },
      })
    )
    expect(request).toMatchObject({
      steps: 40,
      cfg: 6,
      guidance: 2.5, // auto resolves to FLUX here
      sampler: 'dpmpp_2m',
      scheduler: 'karras',
      hiresFix: false,
      upscale: '2x',
      pag: true,
      loras: [{ name: 'detail.safetensors', strength: 0.7 }],
    })
  })

  it('does not send FLUX guidance to an SDXL-type model', () => {
    const request = buildStudioRequest(
      input({ settings: { ...DEFAULT_STUDIO_SETTINGS, model: 'sdxl' }, advanced: { ...DEFAULT_STUDIO_ADVANCED, guidance: 2.5 } })
    )
    expect(request).not.toHaveProperty('guidance')
  })

  it('passes an init image with its denoise', () => {
    const request = buildStudioRequest(input({ initImage: { image: 'data:image/png;base64,AAA', denoise: 0.35 } }))
    expect(request.initImage).toEqual({ image: 'data:image/png;base64,AAA', denoise: 0.35 })
  })

  it('falls back from Magic and from an uninstalled family rather than requesting them', () => {
    const settings = { ...DEFAULT_STUDIO_SETTINGS, promptMode: 'magic' as const, model: 'illustrious' as const }
    const capabilities = caps({ ollama: false })
    capabilities.families.illustrious = { available: false }
    expect(effectiveChoices(settings, capabilities)).toEqual({ promptMode: 'enhanced', model: 'auto' })
    expect(effectiveChoices(settings, caps({ ollama: true }))).toEqual({ promptMode: 'magic', model: 'illustrious' })
  })
})

describe('predictFamily', () => {
  it('follows the style preference on Auto, FLUX otherwise', () => {
    expect(predictFamily('auto', null, caps())).toBe('flux')
    expect(predictFamily('auto', 'anime', caps())).toBe('illustrious')
    expect(predictFamily('sdxl-lightning', 'anime', caps())).toBe('sdxl-lightning')
  })

  it('falls back in engine order when the wanted family is missing, and reports none', () => {
    const capabilities = caps()
    capabilities.families.illustrious = { available: false }
    expect(predictFamily('auto', 'anime', capabilities)).toBe('sdxl')

    for (const f of Object.keys(capabilities.families) as Array<keyof typeof capabilities.families>) capabilities.families[f] = { available: false }
    expect(predictFamily('auto', null, capabilities)).toBeNull()
  })

  it('assumes the wanted family while capabilities are unknown or offline', () => {
    expect(predictFamily('auto', 'anime', null)).toBe('illustrious')
    expect(predictFamily('auto', null, caps({ connected: false }))).toBe('flux')
  })
})

describe('helpers', () => {
  it('knows which families ignore the negative prompt', () => {
    expect(negativeIsIgnored('flux')).toBe(true)
    expect(negativeIsIgnored('sdxl-lightning')).toBe(true)
    expect(negativeIsIgnored('flux', 3)).toBe(false) // cfg above 1 turns it back on
    expect(negativeIsIgnored('sdxl')).toBe(false)
    expect(negativeIsIgnored('illustrious')).toBe(false)
  })

  it('parses seeds strictly', () => {
    expect(parseSeed(' 123 ')).toBe(123)
    expect(parseSeed('')).toBeUndefined()
    expect(parseSeed('-1')).toBeUndefined()
    expect(parseSeed('1.5')).toBeUndefined()
    expect(parseSeed('99999999999999999999')).toBeUndefined()
  })

  it('counts advanced overrides', () => {
    expect(countAdvancedOverrides(DEFAULT_STUDIO_ADVANCED)).toBe(0)
    expect(countAdvancedOverrides({ ...DEFAULT_STUDIO_ADVANCED, steps: 20, pag: 'off' })).toBe(2)
  })

  it('derives the gallery device bucket from orientation', () => {
    expect(galleryDeviceSize(768, 1344)).toBe('mobile')
    expect(galleryDeviceSize(1024, 1024)).toBe('tablet')
    expect(galleryDeviceSize(1344, 768)).toBe('desktop')
  })

  it('recognises out-of-memory errors', () => {
    expect(isOutOfMemoryError('KSampler: torch.OutOfMemoryError Allocation on device')).toBe(true)
    expect(isOutOfMemoryError('CUDA error: out of memory')).toBe(true)
    expect(isOutOfMemoryError('Checkpoint not found')).toBe(false)
  })
})

describe('settings persistence', () => {
  it('round-trips through localStorage', () => {
    const settings = { styleId: 'watercolor', ratio: '3:2', quality: 'high' as const, count: 3, promptMode: 'enhanced' as const, model: 'sdxl' as const }
    saveStudioSettings(settings)
    expect(loadStudioSettings()).toEqual(settings)
  })

  it('returns defaults for missing, corrupt or out-of-range values', () => {
    expect(loadStudioSettings()).toEqual(DEFAULT_STUDIO_SETTINGS)

    window.localStorage.setItem(STUDIO_SETTINGS_KEY, '{not json')
    expect(loadStudioSettings()).toEqual(DEFAULT_STUDIO_SETTINGS)

    window.localStorage.setItem(
      STUDIO_SETTINGS_KEY,
      JSON.stringify({ styleId: 'no-such-style', ratio: '7:1', quality: 'max', count: 9, promptMode: 'sneaky', model: 'sd15' })
    )
    expect(loadStudioSettings()).toEqual(DEFAULT_STUDIO_SETTINGS)
  })

  it('survives a throwing localStorage', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied')
      },
    })
    try {
      expect(loadStudioSettings()).toEqual(DEFAULT_STUDIO_SETTINGS)
      expect(() => saveStudioSettings(DEFAULT_STUDIO_SETTINGS)).not.toThrow()
    } finally {
      Object.defineProperty(window, 'localStorage', original)
    }
  })
})
