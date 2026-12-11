import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installForgeAPIMock } from '../../../../test/mocks/forgeAPI'
import { useGalleryStore } from '../../stores/galleryStore'
import { useStudioSession } from '../../components/ai/generate/studioSession'
import { dataUrlOf, spriteImage, studioResult } from '../../components/gameassets/testFixtures'
import { loadPixelImage } from '../gameassets'
import { runJobInPanel } from './runJob'
import type { JobSpec } from '../../../shared/jobs'

let api: any

const job = (over: Partial<JobSpec> = {}): JobSpec => ({ id: 'fox-1', prompt: 'a red fox', aspectRatio: '1:1', count: 2, quality: 'draft', model: 'auto', ...over })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api = installForgeAPIMock()
  useStudioSession.getState().reset()
  useGalleryStore.setState({ images: [], total: 0, error: null })
  api.gallery.cacheImage.mockImplementation(async (_url: string, id: string) => ({ localPath: `C:\\forgeui\\images\\${id}.png`, thumbnailPath: `C:\\forgeui\\images\\thumbs\\${id}.png` }))
  api.comfyui.generateStudio.mockResolvedValue(studioResult(2))
})

describe('runJobInPanel', () => {
  it('runs through the panel session: same engine call, panel results and gallery', async () => {
    const outcome = await runJobInPanel({ job: job({ seed: 5 }) })

    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
    expect(api.comfyui.generateStudio.mock.calls[0][0]).toMatchObject({ prompt: 'a red fox', promptMode: 'literal', quality: 'draft', batchSize: 2, seed: 5 })

    const run = useStudioSession.getState().runs[0]
    expect(run.jobId).toBe('fox-1')
    expect(run.images.every(i => i.saveState === 'saved')).toBe(true)
    expect(api.gallery.addImage).toHaveBeenCalledTimes(2)

    expect(outcome).toMatchObject({ ok: true, prompt: 'POSITIVE SENT', model: 'flux', checkpoint: 'flux1-dev-fp8.safetensors' })
    if (!outcome.ok) throw new Error('expected success')
    expect(outcome.images).toHaveLength(2)
    expect(outcome.images[0]).toMatchObject({ seed: 1000, width: 1024, height: 1024 })
    expect(outcome.images[0].galleryId).toBe(run.images[0].galleryId)
    expect(outcome.images[0].localPath).toBe(`C:\\forgeui\\images\\${run.images[0].galleryId}.png`)
  })

  it('leaves the prompt the user is typing alone', async () => {
    useStudioSession.getState().setPrompt('my own idea')
    await runJobInPanel({ job: job() })
    expect(useStudioSession.getState().prompt).toBe('my own idea')
  })

  it("waits for the user's own generation to finish first", async () => {
    let finishUserRun!: (value: unknown) => void
    api.comfyui.generateStudio.mockImplementationOnce(() => new Promise(resolve => (finishUserRun = resolve)))
    const userRun = useStudioSession.getState().generate({ prompt: 'user prompt' })
    await vi.waitFor(() => expect(useStudioSession.getState().isGenerating).toBe(true))

    const jobRun = runJobInPanel({ job: job() })
    await new Promise(r => setTimeout(r, 20))
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)

    finishUserRun(studioResult(1))
    await userRun
    const outcome = await jobRun
    expect(outcome.ok).toBe(true)
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(2)
    expect(api.comfyui.generateStudio.mock.calls[1][0].prompt).toBe('a red fox')
  })

  it('reports the engine error', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'KSampler: CUDA error: out of memory' })
    await expect(runJobInPanel({ job: job() })).resolves.toEqual({ ok: false, error: 'KSampler: CUDA error: out of memory' })
  })

  it('passes on a restart code, so the job folder retries, and shows which try failed', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    const outcome = await runJobInPanel({ job: job(), attempt: 2 })
    expect(outcome).toEqual({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    expect(useStudioSession.getState().failedJob).toEqual({ id: job().id, attempt: 2 })
  })

  it('a batch cut short by a restart: returns the images it has and tells the job folder how many are missing', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ ...studioResult(1), incomplete: { missing: 1, total: 2, errorCode: 'comfy-restarted' } })
    const outcome = await runJobInPanel({ job: job() })
    expect(outcome).toMatchObject({ ok: true, incomplete: { missing: 1, total: 2, errorCode: 'comfy-restarted' } })
    if (!outcome.ok) throw new Error('expected success')
    expect(outcome.images).toHaveLength(1)
    expect(api.comfyui.generateStudio.mock.calls[0][0].resumeKey).toBe('job:fox-1')
    expect(useStudioSession.getState().failedJob).toEqual({ id: 'fox-1', attempt: 1, partial: true })
  })

  it('reports a cancel from the panel', async () => {
    let finish!: (value: unknown) => void
    api.comfyui.generateStudio.mockImplementation(() => new Promise(resolve => (finish = resolve)))
    const pending = runJobInPanel({ job: job() })
    await vi.waitFor(() => expect(useStudioSession.getState().isGenerating).toBe(true))
    useStudioSession.getState().cancel()
    finish({ success: false, images: [], error: 'Generation was cancelled.' })
    await expect(pending).resolves.toEqual({ ok: false, error: 'The job was cancelled in ForgeUI.' })
  })

  it('cleans up gameAsset images before showing and saving them', async () => {
    const raw = dataUrlOf(spriteImage(96))
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    api.comfyui.fetchImageAsDataUrl = vi.fn().mockResolvedValue(raw)

    const outcome = await runJobInPanel({
      job: job({ count: 1, gameAsset: { assetType: 'character-sprite', style: 'pixel-16bit', removeBackground: true } }),
    })
    if (!outcome.ok) throw new Error(outcome.error)

    expect(api.comfyui.fetchImageAsDataUrl).toHaveBeenCalledWith('http://127.0.0.1:8000/view?filename=out_0.png')
    const url = outcome.images[0].url
    expect(url).toMatch(/^data:image\/png;base64,/)
    expect(useStudioSession.getState().runs[0].images[0].url).toBe(url)
    expect(api.gallery.cacheImage).toHaveBeenCalledWith(url, expect.any(String))

    const cleaned = await loadPixelImage(url)
    expect(cleaned.data[3]).toBe(0) // The magenta corner is now transparent.
    const opaque = cleaned.data.filter((_, i) => i % 4 === 3 && cleaned.data[i] === 255).length
    expect(opaque).toBeGreaterThan(0)
  })

  it('fails the job when the clean-up cannot read the image', async () => {
    api.comfyui.fetchImageAsDataUrl = vi.fn().mockResolvedValue(null)
    const outcome = await runJobInPanel({ job: job({ count: 1, gameAsset: { assetType: 'prop', style: 'pixel-16bit' } }) })
    expect(outcome).toMatchObject({ ok: false, error: expect.stringMatching(/could not be cleaned up: could not read the image/) })
    expect(api.gallery.addImage).not.toHaveBeenCalled()
  })
})
