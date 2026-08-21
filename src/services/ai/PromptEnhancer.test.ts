import { describe, it, expect } from 'vitest'
import {
  STYLE_PRESETS,
  analyzePrompt,
  enhancePrompt,
  getStylePresets,
  getStylePreset,
  suggestPromptCompletions,
  generatePromptVariations,
} from './PromptEnhancer'

describe('analyzePrompt', () => {
  it('classifies UI prompts and recommends flux-dev', () => {
    const a = analyzePrompt('modern dashboard UI with a sidebar and navigation')
    expect(a.category).toBe('ui-design')
    expect(a.recommendedModel).toBe('flux-dev')
    expect(a.confidence).toBeGreaterThan(0)
    expect(a.keywords.length).toBeGreaterThan(0)
  })

  it('classifies photographic prompts', () => {
    expect(analyzePrompt('professional headshot portrait photo, natural light').category).toBe('photo')
  })

  it('falls back to general with low confidence for unmatched prompts', () => {
    const a = analyzePrompt('zxqw blorp')
    expect(a.category).toBe('general')
    expect(a.confidence).toBe(0.3)
    expect(a.suggestedNegative).toContain('blurry')
  })
})

describe('enhancePrompt', () => {
  it('applies a style preset suffix and its negative suffix', () => {
    const result = enhancePrompt('a hero section', { stylePreset: 'photorealistic' })
    const preset = getStylePreset('photorealistic')!
    expect(result.prompt).toBe('a hero section' + preset.promptSuffix)
    expect(result.negativePrompt).toContain(preset.negativeSuffix)
  })

  it('auto-enhances with category modifiers when no preset is given', () => {
    const result = enhancePrompt('mobile app login screen')
    expect(result.prompt.startsWith('mobile app login screen')).toBe(true)
    expect(result.prompt.length).toBeGreaterThan('mobile app login screen'.length)
    expect(result.negativePrompt).toBeTruthy()
  })

  it('keeps a caller-provided custom negative prompt verbatim', () => {
    const result = enhancePrompt('a logo', { customNegative: 'no text' })
    expect(result.negativePrompt).toBe('no text')
  })
})

describe('style preset lookups', () => {
  it('returns all presets when no category filter is supplied', () => {
    expect(getStylePresets()).toHaveLength(STYLE_PRESETS.length)
  })

  it('filters presets by category', () => {
    const photoPresets = getStylePresets('photo')
    expect(photoPresets.length).toBeGreaterThan(0)
    expect(photoPresets.every((p) => p.category === 'photo' || p.category === 'all')).toBe(true)
  })

  it('looks up a preset by id', () => {
    expect(getStylePreset('glassmorphism')?.name).toBe('Glassmorphism')
    expect(getStylePreset('does-not-exist')).toBeUndefined()
  })
})

describe('suggestPromptCompletions', () => {
  it('returns UI suggestions for a UI seed', () => {
    const suggestions = suggestPromptCompletions('dashboard')
    expect(suggestions.length).toBeGreaterThan(0)
    expect(suggestions.length).toBeLessThanOrEqual(5)
  })
})

describe('generatePromptVariations', () => {
  it('always includes the base prompt and produces the requested count', () => {
    const variations = generatePromptVariations('clean dashboard UI', 4)
    expect(variations).toHaveLength(4)
    expect(variations[0]).toBe('clean dashboard UI')
    expect(new Set(variations).size).toBe(variations.length) // no duplicates
  })
})
