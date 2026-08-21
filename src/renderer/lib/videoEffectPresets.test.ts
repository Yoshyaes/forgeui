import { describe, it, expect } from 'vitest'
import {
  VIDEO_EFFECT_PRESETS,
  applyPresetToPrompt,
  applyPresetToNegativePrompt,
} from './videoEffectPresets'

describe('VIDEO_EFFECT_PRESETS', () => {
  it('has unique ids', () => {
    const ids = VIDEO_EFFECT_PRESETS.map(p => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('never ships a motionLora — no LoRA files are installed on this ComfyUI setup', () => {
    for (const preset of VIDEO_EFFECT_PRESETS) {
      expect(preset.motionLora).toBeUndefined()
    }
  })

  it('caps every preset at 3 or fewer simultaneous camera moves', () => {
    for (const preset of VIDEO_EFFECT_PRESETS) {
      expect((preset.cameraMoves ?? []).length).toBeLessThanOrEqual(3)
    }
  })
})

describe('applyPresetToPrompt', () => {
  it('substitutes {subject} with the trimmed user prompt', () => {
    const preset = VIDEO_EFFECT_PRESETS.find(p => p.promptTemplate.includes('{subject}'))!
    const result = applyPresetToPrompt(preset, '  a red fox  ')
    expect(result).not.toContain('{subject}')
    expect(result).toContain('a red fox')
  })

  it('falls back to a generic subject when the user prompt is empty', () => {
    const preset = VIDEO_EFFECT_PRESETS.find(p => p.promptTemplate.includes('{subject}'))!
    const result = applyPresetToPrompt(preset, '   ')
    expect(result).toContain('the subject')
  })

  it('prepends the user prompt as a clause for templates without {subject}', () => {
    const preset = { id: 'x', name: 'X', category: 'vfx' as const, description: '', promptTemplate: 'glitch effect' }
    expect(applyPresetToPrompt(preset, 'a robot')).toBe('a robot, glitch effect')
    expect(applyPresetToPrompt(preset, '')).toBe('glitch effect')
  })
})

describe('applyPresetToNegativePrompt', () => {
  const preset = { id: 'x', name: 'X', category: 'cinematic' as const, description: '', promptTemplate: '', negativePromptSuffix: 'color, oversaturated' }
  const noSuffix = { id: 'y', name: 'Y', category: 'cinematic' as const, description: '', promptTemplate: '' }

  it('returns the original negative prompt untouched when the preset has no suffix', () => {
    expect(applyPresetToNegativePrompt(noSuffix, 'blurry')).toBe('blurry')
  })

  it('sets the suffix directly when there is no existing negative prompt', () => {
    expect(applyPresetToNegativePrompt(preset, '')).toBe('color, oversaturated')
  })

  it('appends the suffix to an existing negative prompt', () => {
    expect(applyPresetToNegativePrompt(preset, 'blurry')).toBe('blurry, color, oversaturated')
  })

  it('does not duplicate the suffix if already present', () => {
    expect(applyPresetToNegativePrompt(preset, 'blurry, color, oversaturated')).toBe('blurry, color, oversaturated')
  })
})
