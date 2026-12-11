import { describe, expect, it } from 'vitest'
import { fallbackJobName, validateJob } from './jobSchema'

const base = { id: 'job-1', prompt: 'a red fox', aspectRatio: '16:9', count: 2, quality: 'draft' }

const errorsOf = (raw: unknown) => {
  const result = validateJob(raw)
  if (result.ok) throw new Error('expected the job to be rejected')
  return result.errors.join('\n')
}

describe('validateJob', () => {
  it('accepts the minimal job and defaults model to auto', () => {
    expect(validateJob(base)).toEqual({ ok: true, job: { ...base, model: 'auto' } })
  })

  it('accepts every optional field', () => {
    const job = {
      ...base,
      negativePrompt: 'blurry',
      model: 'sdxl',
      seed: 0,
      initImagePath: 'inputs/a.png',
      denoise: 0.35,
      gameAsset: { assetType: 'character-sprite', style: 'pixel-16bit', removeBackground: true },
      outName: 'fox_out',
    }
    expect(validateJob(job)).toEqual({ ok: true, job })
  })

  it('gives an init image the panel default strength', () => {
    const result = validateJob({ ...base, initImagePath: 'a.png' })
    expect(result.ok && result.job.denoise).toBe(0.6)
  })

  it('rejects anything that is not a plain object', () => {
    for (const raw of [null, [], 'job', 3, true]) expect(errorsOf(raw)).toMatch(/JSON object/)
  })

  it('rejects unknown keys and names them', () => {
    const errors = errorsOf({ ...base, steps: 30, __proto__x: 1 })
    expect(errors).toMatch(/Unknown keys: "steps", "__proto__x"/)
  })

  it('rejects unknown keys inside gameAsset', () => {
    expect(errorsOf({ ...base, gameAsset: { assetType: 'prop', style: 'voxel', palette: 'nes' } })).toMatch(/gameAsset: unknown key: "palette"/)
  })

  it('checks required fields and reports all problems at once', () => {
    const errors = errorsOf({})
    for (const field of ['id:', 'prompt:', 'aspectRatio:', 'count:', 'quality:']) expect(errors).toContain(field)
  })

  it.each([
    ['id', '../escape'],
    ['id', 'a/b'],
    ['id', 'a\\b'],
    ['id', '-leading'],
    ['id', 'x'.repeat(65)],
    ['id', 'con'],
    ['id', 'NUL'],
    ['id', 'has space'],
    ['id', 'dot.json'],
    ['id', 7],
    ['outName', '..'],
    ['outName', 'C:\\x'],
    ['prompt', '   '],
    ['prompt', 'x'.repeat(4001)],
    ['prompt', ['a']],
    ['negativePrompt', 5],
    ['aspectRatio', '7:3'],
    ['aspectRatio', '16x9'],
    ['count', 0],
    ['count', 5],
    ['count', 1.5],
    ['count', '2'],
    ['quality', 'max'],
    ['model', 'dalle'],
    ['seed', -1],
    ['seed', 1.5],
    ['seed', '42'],
    ['seed', 2 ** 60],
    ['initImagePath', ''],
    ['initImagePath', 42],
    ['initImagePath', 'a\0b.png'],
    ['gameAsset', 'character-sprite'],
    ['gameAsset', null],
  ])('rejects %s = %j', (key, value) => {
    expect(errorsOf({ ...base, [key]: value })).toContain(`${key}`)
  })

  it('rejects a denoise without an init image, or out of range', () => {
    expect(errorsOf({ ...base, denoise: 0.5 })).toMatch(/denoise: only allowed together with initImagePath/)
    expect(errorsOf({ ...base, initImagePath: 'a.png', denoise: 0 })).toMatch(/denoise: a number from 0.05 to 1/)
    expect(errorsOf({ ...base, initImagePath: 'a.png', denoise: 1.5 })).toMatch(/denoise/)
  })

  it('checks game asset ids against the Game Asset Studio catalogs', () => {
    expect(errorsOf({ ...base, gameAsset: { assetType: 'spaceship', style: 'pixel-16bit' } })).toMatch(/gameAsset.assetType/)
    expect(errorsOf({ ...base, gameAsset: { assetType: 'prop', style: 'oil-paint' } })).toMatch(/gameAsset.style/)
    expect(errorsOf({ ...base, gameAsset: { assetType: 'prop', style: 'voxel', removeBackground: 'yes' } })).toMatch(/removeBackground/)
  })

  it('drops an empty negative prompt instead of sending it', () => {
    const result = validateJob({ ...base, negativePrompt: '  ' })
    expect(result.ok && 'negativePrompt' in result.job).toBe(false)
  })
})

describe('fallbackJobName', () => {
  it('makes a safe name from any file name', () => {
    expect(fallbackJobName('my job (1).json')).toBe('my_job_1_')
    expect(fallbackJobName('..\\..\\x.JSON')).toBe('x')
    expect(fallbackJobName('nul.json')).toBe('job')
    expect(fallbackJobName('.json')).toBe('job')
  })
})
