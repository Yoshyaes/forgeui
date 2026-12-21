import { describe, expect, it, vi } from 'vitest'
import { JobBridge, sanitizeOutcome } from './jobBridge'
import type { JobSpec } from '../../shared/jobs'

const job: JobSpec = { id: 'a', prompt: 'x', aspectRatio: '1:1', count: 1, quality: 'draft', model: 'auto' }

describe('JobBridge', () => {
  it('sends the job to the window and resolves with its answer', async () => {
    const send = vi.fn()
    const bridge = new JobBridge(() => ({ send }), () => 'req-1')
    const result = bridge.run({ job, attempt: 1 })
    expect(send).toHaveBeenCalledWith('jobs:run', { job, attempt: 1, requestId: 'req-1' })
    expect(bridge.settle('req-1', { ok: true, images: [{ url: 'u', width: 1, height: 1 }], prompt: 'x', warnings: [], durationMs: 5 })).toBe(true)
    await expect(result).resolves.toMatchObject({ ok: true, prompt: 'x' })
    expect(bridge.size).toBe(0)
  })

  it('ignores answers for unknown or already settled requests', async () => {
    const bridge = new JobBridge(() => ({ send: vi.fn() }), () => 'req-1')
    const result = bridge.run({ job, attempt: 1 })
    expect(bridge.settle('other', { ok: false, error: 'x' })).toBe(false)
    expect(bridge.settle(42, { ok: false, error: 'x' })).toBe(false)
    bridge.settle('req-1', { ok: false, error: 'first' })
    expect(bridge.settle('req-1', { ok: false, error: 'second' })).toBe(false)
    await expect(result).resolves.toEqual({ ok: false, error: 'first' })
  })

  it('fails at once when there is no window', async () => {
    await expect(new JobBridge(() => null).run({ job, attempt: 1 })).resolves.toEqual({ ok: false, error: 'The ForgeUI window is not open.' })
  })

  it('fails every waiting job when the window reloads', async () => {
    let n = 0
    const bridge = new JobBridge(() => ({ send: vi.fn() }), () => `r${++n}`)
    const a = bridge.run({ job, attempt: 1 })
    const b = bridge.run({ job, attempt: 2 })
    bridge.failAll('The ForgeUI window reloaded during the job.')
    await expect(a).resolves.toEqual({ ok: false, error: 'The ForgeUI window reloaded during the job.' })
    await expect(b).resolves.toMatchObject({ ok: false })
  })
})

describe('sanitizeOutcome', () => {
  it('keeps only known fields with the right types', () => {
    const out = sanitizeOutcome({
      ok: true,
      images: [
        { url: 'http://x/a.png', width: 10, height: 20, seed: 3, galleryId: 'g', localPath: 'C:\\a.png', extra: 'drop' },
        { url: 5, width: 1, height: 1 },
        'junk',
      ],
      prompt: 'p',
      model: 'gpt',
      warnings: ['w', 7],
      durationMs: 'slow',
      exec: 'rm -rf',
    })
    expect(out).toEqual({
      ok: true,
      images: [{ url: 'http://x/a.png', width: 10, height: 20, seed: 3, galleryId: 'g', localPath: 'C:\\a.png' }],
      prompt: 'p',
      warnings: ['w'],
      durationMs: 0,
    })
  })

  it('turns anything that is not a success into an error outcome', () => {
    expect(sanitizeOutcome(null)).toEqual({ ok: false, error: 'The job failed without an error message.' })
    expect(sanitizeOutcome({ ok: 'yes' })).toMatchObject({ ok: false })
    expect(sanitizeOutcome({ ok: true, images: [] })).toEqual({ ok: false, error: 'The job finished without an image.' })
  })

  it('keeps a known error code and drops anything else', () => {
    expect(sanitizeOutcome({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })).toEqual({
      ok: false,
      error: 'ComfyUI restarted during this job.',
      errorCode: 'comfy-restarted',
    })
    expect(sanitizeOutcome({ ok: false, error: 'x', errorCode: 'rm -rf' })).toEqual({ ok: false, error: 'x' })
    expect(sanitizeOutcome({ ok: false, error: 'x', errorCode: { toString: () => 'out-of-memory' } })).toEqual({ ok: false, error: 'x' })
  })
  it('keeps a well-formed "batch cut short" note and drops a malformed one', () => {
    const base = { ok: true, images: [{ url: 'data:image/png;base64,AA==', width: 8, height: 8 }], prompt: 'p', warnings: [], durationMs: 1 }
    expect(sanitizeOutcome({ ...base, incomplete: { missing: 2, total: 4, errorCode: 'comfy-restarted', extra: 'x' } })).toMatchObject({
      incomplete: { missing: 2, total: 4, errorCode: 'comfy-restarted' },
    })
    expect((sanitizeOutcome({ ...base, incomplete: { missing: 2, total: 4, errorCode: 'comfy-restarted', extra: 'x' } }) as any).incomplete).not.toHaveProperty('extra')
    for (const bad of [
      { missing: 0, total: 4, errorCode: 'comfy-restarted' },
      { missing: 5, total: 4, errorCode: 'comfy-restarted' },
      { missing: 1.5, total: 4, errorCode: 'comfy-restarted' },
      { missing: 2, total: 4, errorCode: 'out-of-memory' },
      { missing: '2', total: 4, errorCode: 'comfy-restarted' },
      'incomplete',
    ]) {
      expect(sanitizeOutcome({ ...base, incomplete: bad })).not.toHaveProperty('incomplete')
    }
  })
})
