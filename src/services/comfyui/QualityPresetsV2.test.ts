import { describe, it, expect } from 'vitest'
import {
  ADVANCED_SAMPLERS,
  QUALITY_MODES_V2,
  getRecommendedSampler,
  getOptimalSteps,
  isPAGSupported,
  getRecommendedPAGScale,
} from './QualityPresetsV2'

describe('getRecommendedSampler', () => {
  it('returns euler+simple for FLUX models (flow-matching only supports this)', () => {
    expect(getRecommendedSampler('flux-dev', 'high')).toEqual({ sampler: 'euler', scheduler: 'simple' })
    expect(getRecommendedSampler('flux-schnell', 'low')).toEqual({ sampler: 'euler', scheduler: 'simple' })
  })

  it('returns euler+sgm_uniform for sdxl-lightning', () => {
    expect(getRecommendedSampler('sdxl-lightning', 'medium')).toBe(ADVANCED_SAMPLERS['euler_sgm'])
  })

  it('scales sdxl sampler quality by level', () => {
    expect(getRecommendedSampler('sdxl', 'low')).toBe(ADVANCED_SAMPLERS['euler'])
    expect(getRecommendedSampler('sdxl', 'medium')).toBe(ADVANCED_SAMPLERS['dpmpp_2m_karras'])
    expect(getRecommendedSampler('sdxl', 'high')).toBe(ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'])
  })

  it('scales sd15 sampler quality by level', () => {
    expect(getRecommendedSampler('sd15', 'medium')).toBe(ADVANCED_SAMPLERS['uni_pc'])
    expect(getRecommendedSampler('sd15', 'high')).toBe(ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'])
  })

  it('falls back to euler for an unknown model type', () => {
    expect(getRecommendedSampler('totally-unknown' as never, 'low')).toBe(ADVANCED_SAMPLERS['euler'])
  })
})

describe('getOptimalSteps', () => {
  it('looks up steps from the per-sampler guide', () => {
    expect(getOptimalSteps('uni_pc', 'low')).toBe(10)
    expect(getOptimalSteps('euler', 'high')).toBe(35)
    expect(getOptimalSteps('dpmpp_3m_sde', 'medium')).toBe(25)
  })

  it('falls back to 20 for an unknown sampler', () => {
    expect(getOptimalSteps('nonexistent-sampler', 'high')).toBe(20)
  })
})

describe('isPAGSupported', () => {
  it('is true for FLUX and SDXL families', () => {
    expect(isPAGSupported('flux-dev')).toBe(true)
    expect(isPAGSupported('flux-schnell')).toBe(true)
    expect(isPAGSupported('sdxl')).toBe(true)
    expect(isPAGSupported('sdxl-lightning')).toBe(true)
  })

  it('is false for unsupported model types', () => {
    expect(isPAGSupported('sd15')).toBe(false)
    expect(isPAGSupported('whatever')).toBe(false)
  })
})

describe('getRecommendedPAGScale', () => {
  it('returns the tuned scale per model + use case', () => {
    expect(getRecommendedPAGScale('flux-dev', 'ui-design')).toBe(3.0)
    expect(getRecommendedPAGScale('sdxl', 'ui-design')).toBe(3.5)
    expect(getRecommendedPAGScale('flux-schnell', 'photo')).toBe(1.5)
  })

  it('falls back to 2.5 for unknown model or use case', () => {
    expect(getRecommendedPAGScale('unknown-model', 'general')).toBe(2.5)
    expect(getRecommendedPAGScale('flux-dev', 'unknown-use-case' as never)).toBe(2.5)
  })
})

describe('QUALITY_MODES_V2', () => {
  it('exposes the five quality tiers', () => {
    expect(Object.keys(QUALITY_MODES_V2)).toEqual(['instant', 'fast', 'balanced', 'quality', 'maximum'])
  })

  it('instant is the lightning preset with 4 steps and no PAG', () => {
    expect(QUALITY_MODES_V2.instant.model).toBe('sdxl-lightning')
    expect(QUALITY_MODES_V2.instant.steps).toBe(4)
    expect(QUALITY_MODES_V2.instant.pag.enabled).toBe(false)
    expect(QUALITY_MODES_V2.instant.upscale.method).toBe('none')
  })

  it('maximum enables PAG, multi-pass, and tiled upscaling', () => {
    expect(QUALITY_MODES_V2.maximum.pag.enabled).toBe(true)
    expect(QUALITY_MODES_V2.maximum.multiPass.enabled).toBe(true)
    expect(QUALITY_MODES_V2.maximum.upscale.method).toBe('4x-tiled')
    expect(QUALITY_MODES_V2.maximum.upscale.tileSize).toBe(512)
  })

  it('escalates PAG scale from balanced to maximum', () => {
    expect(QUALITY_MODES_V2.balanced.pag.scale).toBeLessThan(QUALITY_MODES_V2.quality.pag.scale)
    expect(QUALITY_MODES_V2.quality.pag.scale).toBeLessThan(QUALITY_MODES_V2.maximum.pag.scale)
  })
})
