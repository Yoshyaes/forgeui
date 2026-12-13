import { describe, expect, it, vi } from 'vitest'
import { UNBRANDED_PROMPT_SUFFIX, type VideoJobSpec } from '../../shared/jobs'
import type { VideoRunResult } from '../comfyui/VideoGenerationService'
import { buildJobReadme } from './jobReadme'
import { runVideoJob, VIDEO_JOB_DEFAULT_NEGATIVE, videoJobOptions, type VideoJobRunner } from './videoJob'

const spec = (over: Partial<VideoJobSpec> = {}): VideoJobSpec => ({
  kind: 'video',
  id: 'clip',
  model: 'wan-i2v',
  prompt: 'push in',
  width: 832,
  height: 480,
  frames: 49,
  fps: 16,
  steps: 25,
  ...over,
})

const okResult: VideoRunResult = {
  ok: true,
  promptId: 'p1',
  warnings: ['note'],
  durationMs: 1000,
  numFrames: 49,
  video: {
    id: 'v1',
    prompt: 'push in',
    negativePrompt: 'n',
    model: 'wan-i2v',
    duration: 3,
    width: 832,
    height: 480,
    fps: 16,
    filePath: 'C:/videos/v1.mp4',
    thumbnailPath: 'C:/videos/v1_thumb.png',
    videoUrl: 'http://127.0.0.1:8000/view?filename=a.mp4',
    timestamp: '',
    favorite: false,
    tags: [],
    projectId: null,
    metadata: { steps: 25, seed: 7, guidanceScale: 6 },
  },
}

const runner = (result: VideoRunResult = okResult) => ({
  generateTextToVideoDetailed: vi.fn<VideoJobRunner['generateTextToVideoDetailed']>(async () => result),
  generateImageToVideoDetailed: vi.fn<VideoJobRunner['generateImageToVideoDetailed']>(async () => result),
})

describe('videoJobOptions', () => {
  it('maps job fields onto the Video tab options', () => {
    expect(videoJobOptions(spec({ seed: 3 }), true)).toEqual({ model: 'wan-i2v', width: 832, height: 480, numFrames: 49, fps: 16, steps: 25, seed: 3 })
  })

  it('picks LTX image-to-video only when there is an image', () => {
    expect(videoJobOptions(spec({ model: 'ltx' }), true).model).toBe('ltx-i2v')
    expect(videoJobOptions(spec({ model: 'ltx' }), false).model).toBe('ltx-t2v')
  })
})

describe('runVideoJob', () => {
  it('runs image-to-video with the init image and the default negative prompt', async () => {
    const r = runner()
    const out = await runVideoJob(r, spec(), 'data:image/png;base64,AAA')
    expect(r.generateImageToVideoDetailed).toHaveBeenCalledWith('push in', VIDEO_JOB_DEFAULT_NEGATIVE, 'data:image/png;base64,AAA', expect.objectContaining({ numFrames: 49 }))
    expect(out).toMatchObject({
      ok: true,
      videoPath: 'C:/videos/v1.mp4',
      posterPath: 'C:/videos/v1_thumb.png',
      seed: 7,
      frames: 49,
      steps: 25,
      galleryId: 'v1',
      warnings: ['note'],
    })
  })

  it('runs text-to-video for wan-t2v and appends the unbranded wording', async () => {
    const r = runner()
    await runVideoJob(r, spec({ model: 'wan-t2v', unbranded: true, negativePrompt: 'flicker' }), undefined)
    expect(r.generateTextToVideoDetailed).toHaveBeenCalledWith(`push in, ${UNBRANDED_PROMPT_SUFFIX}`, 'flicker', expect.objectContaining({ model: 'wan-t2v' }))
  })

  it('passes the failure and its code through', async () => {
    const r = runner({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    expect(await runVideoJob(r, spec(), 'data:x')).toEqual({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
  })

  it('fails when the video could not be downloaded from ComfyUI', async () => {
    const r = runner({ ...okResult, video: { ...okResult.video, filePath: '' } } as VideoRunResult)
    expect(await runVideoJob(r, spec(), 'data:x')).toMatchObject({ ok: false, error: expect.stringMatching(/could not download/) })
  })
})

describe('jobs README', () => {
  const readme = buildJobReadme({ root: 'R', inbox: 'R\\inbox', done: 'R\\done', failed: 'R\\failed' })

  it('documents video jobs, their fields and defaults', () => {
    expect(readme).toContain('## Video jobs')
    expect(readme).toContain('"kind": "video"')
    expect(readme).toContain('`wan-i2v`, `wan-t2v`, `ltx`')
    expect(readme).toContain('default 49')
    expect(readme).toContain('_poster.png')
    expect(readme).toMatch(/\*\*not\*\*\s+run again automatically/)
  })

  it('documents unbranded with the exact wording it adds', () => {
    expect(readme).toContain('`unbranded`')
    expect(readme).toContain(UNBRANDED_PROMPT_SUFFIX)
  })
})
