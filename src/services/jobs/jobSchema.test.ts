import { describe, expect, it } from 'vitest'
import { isVideoJob } from '../../shared/jobs'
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
    expect(result.ok && !isVideoJob(result.job) && result.job.denoise).toBe(0.6)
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

  it('accepts a reference image with weight and focus, and keeps them off a job without one', () => {
    const ref = { ...base, model: 'sdxl', referenceImagePath: 'inputs/ingrid.png', referenceWeight: 0.6, referenceStart: 0, referenceEnd: 0.7, referenceFocus: 'face' }
    expect(validateJob(ref)).toEqual({ ok: true, job: ref })
    const result = validateJob({ ...base, referenceImagePath: 'a.png' })
    expect(result.ok && !isVideoJob(result.job) && result.job).toEqual({ ...base, model: 'auto', referenceImagePath: 'a.png' })
  })

  it('rejects reference weight or focus without a reference image, out of range, or with FLUX', () => {
    expect(errorsOf({ ...base, referenceWeight: 0.5 })).toMatch(/referenceWeight: only allowed together with referenceImagePath/)
    expect(errorsOf({ ...base, referenceFocus: 'face' })).toMatch(/referenceFocus: only allowed together with referenceImagePath/)
    expect(errorsOf({ ...base, referenceImagePath: 'a.png', referenceWeight: 2 })).toMatch(/referenceWeight: a number from 0.05 to 1.5/)
    expect(errorsOf({ ...base, referenceImagePath: 'a.png', referenceWeight: '0.5' })).toMatch(/referenceWeight/)
    expect(errorsOf({ ...base, referenceImagePath: 'a.png', referenceFocus: 'body' })).toMatch(/referenceFocus: one of "face", "subject"/)
    expect(errorsOf({ ...base, referenceImagePath: '' })).toMatch(/referenceImagePath: must be a non-empty string/)
    expect(errorsOf({ ...base, referenceImagePath: 'a\0b.png' })).toMatch(/referenceImagePath: not a usable path/)
    expect(errorsOf({ ...base, model: 'flux', referenceImagePath: 'a.png' })).toMatch(/referenceImagePath: needs an SDXL-family model/)
    expect(errorsOf({ ...base, referenceStart: 0.2 })).toMatch(/referenceStart: only allowed together with referenceImagePath/)
    expect(errorsOf({ ...base, referenceImagePath: 'a.png', referenceEnd: 1.2 })).toMatch(/referenceEnd: a number from 0 to 1/)
    expect(errorsOf({ ...base, referenceImagePath: 'a.png', referenceStart: 0.6, referenceEnd: 0.65 })).toMatch(/referenceEnd: must be at least 0.1 after referenceStart/)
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

describe('validateJob: unbranded', () => {
  it('accepts unbranded on an image job and keeps it only when true', () => {
    expect(validateJob({ ...base, unbranded: true })).toEqual({ ok: true, job: { ...base, model: 'auto', unbranded: true } })
    expect(validateJob({ ...base, unbranded: false })).toEqual({ ok: true, job: { ...base, model: 'auto' } })
    expect(validateJob({ ...base, kind: 'image' })).toEqual({ ok: true, job: { ...base, model: 'auto' } })
  })

  it('rejects a non-boolean unbranded and an unknown kind', () => {
    expect(errorsOf({ ...base, unbranded: 'yes' })).toMatch(/unbranded: must be true or false/)
    expect(errorsOf({ ...base, kind: 'gif' })).toMatch(/kind: "image" \(the default\) or "video"/)
  })
})

describe('validateJob: video jobs', () => {
  const video = { kind: 'video', id: 'tg-clip-01', model: 'wan-i2v', prompt: 'the camera pushes in slowly', initImagePath: 'done/tg/a.png' }

  it('fills in the safe Wan defaults: 832x480, 49 frames, 16 fps, 25 steps', () => {
    expect(validateJob(video)).toEqual({
      ok: true,
      job: { ...video, width: 832, height: 480, frames: 49, fps: 16, steps: 25 },
    })
  })

  it('fills in LTX defaults and allows LTX without an image', () => {
    const result = validateJob({ kind: 'video', id: 'l1', model: 'ltx', prompt: 'waves' })
    expect(result).toEqual({ ok: true, job: { kind: 'video', id: 'l1', model: 'ltx', prompt: 'waves', width: 768, height: 512, frames: 97, fps: 24, steps: 30 } })
  })

  it('accepts every video field', () => {
    const job = { ...video, negativePrompt: 'flicker', width: 640, height: 352, frames: 81, fps: 16, steps: 20, seed: 7, outName: 'clip', unbranded: true }
    expect(validateJob(job)).toEqual({ ok: true, job })
  })

  it('still fails unknown keys, including image-only keys', () => {
    const errors = errorsOf({ ...video, aspectRatio: '16:9', count: 1, blocks: 30 })
    expect(errors).toMatch(/Unknown keys for a video job: "aspectRatio", "count", "blocks"/)
    expect(errors).toMatch(/Allowed keys: "kind", "id", "model"/)
  })

  it('needs an image for wan-i2v and refuses one for wan-t2v', () => {
    const { initImagePath: _drop, ...noImage } = video
    expect(errorsOf(noImage)).toMatch(/initImagePath: required for wan-i2v/)
    expect(errorsOf({ ...video, model: 'wan-t2v' })).toMatch(/not used by wan-t2v/)
  })

  it('checks model, size, frames, fps and steps', () => {
    const errors = errorsOf({ ...video, model: 'wan', width: 833, height: 2000, frames: 50, fps: 60, steps: 100 })
    expect(errors).toMatch(/model: required for a video job, one of "wan-i2v", "wan-t2v", "ltx"/)
    expect(errors).toMatch(/width: a multiple of 16/)
    expect(errors).toMatch(/height: a multiple of 16/)
    expect(errors).toMatch(/frames: 17 to 81, one more than a multiple of 4/)
    expect(errors).toMatch(/fps: a whole number from 8 to 30/)
    expect(errors).toMatch(/steps: a whole number from 4 to 40/)
  })

  it('caps Wan at 81 frames and uses 8n+1 for LTX', () => {
    expect(errorsOf({ ...video, frames: 121 })).toMatch(/frames: 17 to 81/)
    expect(validateJob({ kind: 'video', id: 'l2', model: 'ltx', prompt: 'p', frames: 121 }).ok).toBe(true)
    expect(errorsOf({ kind: 'video', id: 'l3', model: 'ltx', prompt: 'p', frames: 45 })).toMatch(/multiple of 8/)
  })

  it('reports every problem at once', () => {
    const result = validateJob({ kind: 'video' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.length).toBeGreaterThanOrEqual(3)
  })
})
