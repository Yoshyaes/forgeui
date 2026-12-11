import { describe, it, expect, beforeEach, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { installForgeAPIMock } from '../../../../../test/mocks/forgeAPI'
import { useGalleryStore } from '../../../stores/galleryStore'
import { useStudioSession } from './studioSession'

let api: any

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api = installForgeAPIMock()
  useStudioSession.getState().reset()
  useGalleryStore.setState({ images: [], total: 0, error: null })
  api.comfyui.generateStudio.mockResolvedValue({
    success: true,
    images: [
      { url: 'http://127.0.0.1:8000/view?filename=a.png', seed: 1, width: 64, height: 64 },
      { url: 'http://127.0.0.1:8000/view?filename=b.png', seed: 2, width: 64, height: 64 },
    ],
  })
})

describe('studio session caching', () => {
  it('records where the gallery cached each image so previews can use it', async () => {
    api.gallery.cacheImage.mockImplementation(async (_url: string, id: string) => ({
      localPath: `C:\\forgeui\\images\\${id}.png`,
      thumbnailPath: `C:\\forgeui\\images\\thumbs\\${id}.png`,
    }))
    await useStudioSession.getState().generate({ prompt: 'a fox' } as any)
    await waitFor(() => expect(useStudioSession.getState().runs[0].images.every(i => i.saveState === 'saved')).toBe(true))
    const images = useStudioSession.getState().runs[0].images
    expect(images[0].localPath).toMatch(/^C:\\forgeui\\images\\.+\.png$/)
    expect(images[1].localPath).toMatch(/^C:\\forgeui\\images\\.+\.png$/)
    expect(images[0].localPath).not.toBe(images[1].localPath)
  })

  it('leaves localPath unset when caching failed, so previews fall back to the original', async () => {
    api.gallery.cacheImage.mockResolvedValue({ error: 'Cache failed' })
    await useStudioSession.getState().generate({ prompt: 'a fox' } as any)
    await waitFor(() => expect(useStudioSession.getState().runs[0].images[1].saveState).toBe('saved'))
    expect(useStudioSession.getState().runs[0].images[0].localPath).toBeUndefined()
  })
})

describe('studio session: ComfyUI restarts and failures', () => {
  const restarted = { success: false, images: [], error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' }
  const store = () => useStudioSession.getState()

  it('keeps the request so Retry can run it again', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce(restarted)
    const request = { prompt: 'a fox', quality: 'draft' } as any
    const outcome = await store().generate(request)
    expect(outcome).toMatchObject({ run: null, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    const first = api.comfyui.generateStudio.mock.calls[0][0]
    expect(first).toEqual({ ...request, resumeKey: expect.stringMatching(/^run:/) })
    expect(store()).toMatchObject({ error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted', retryRequest: first, failedJob: null })

    await store().retry()
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(2)
    // Same request and the same resume key, so the engine can collect what ComfyUI finished meanwhile.
    expect(api.comfyui.generateStudio.mock.calls[1][0]).toEqual(first)
    expect(store()).toMatchObject({ error: null, errorCode: null, retryRequest: null })
    expect(store().runs).toHaveLength(1)
    // The kept run's request has no resume key, so a variation of it is a new run.
    expect(store().runs[0].request).not.toHaveProperty('resumeKey')
  })

  it('gives every new panel run its own resume key', async () => {
    api.comfyui.generateStudio.mockResolvedValue(restarted)
    await store().generate({ prompt: 'a fox' } as any)
    await store().generate({ prompt: 'a fox' } as any)
    const [a, b] = api.comfyui.generateStudio.mock.calls.map((c: any[]) => c[0].resumeKey)
    expect(a).toMatch(/^run:/)
    expect(b).toMatch(/^run:/)
    expect(a).not.toBe(b)
  })

  it("keys a job-folder run by the job id, so the job's retry finds what the first try left", async () => {
    api.comfyui.generateStudio.mockResolvedValue(restarted)
    await store().generate({ prompt: 'a fox' } as any, { jobId: 'restart-test-02', jobAttempt: 1 })
    await store().generate({ prompt: 'a fox' } as any, { jobId: 'restart-test-02', jobAttempt: 2 })
    const keys = api.comfyui.generateStudio.mock.calls.map((c: any[]) => c[0].resumeKey)
    expect(keys).toEqual(['job:restart-test-02', 'job:restart-test-02'])
  })

  it('a batch cut short by a restart keeps its images and offers Retry for only the missing ones', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce({
      success: true,
      images: [{ url: 'http://127.0.0.1:8000/view?filename=a.png', seed: 1, width: 64, height: 64 }],
      incomplete: { missing: 1, total: 2, errorCode: 'comfy-restarted' },
    })
    const outcome = await store().generate({ prompt: 'a fox', batchSize: 2 } as any)
    expect(outcome.run?.images).toHaveLength(1)
    expect(outcome.incomplete).toEqual({ missing: 1, total: 2, errorCode: 'comfy-restarted' })
    const first = api.comfyui.generateStudio.mock.calls[0][0]
    expect(store()).toMatchObject({
      error: '1 of 2 images are missing. Retry generates only those.',
      errorCode: 'comfy-restarted',
      retryRequest: first,
      failedJob: null,
      isGenerating: false,
    })
    expect(store().runs).toHaveLength(1)

    await store().retry()
    // Same resume key: the engine skips the image that already came back.
    expect(api.comfyui.generateStudio.mock.calls[1][0].resumeKey).toBe(first.resumeKey)
    expect(store().runs).toHaveLength(2)
    expect(store().error).toBeNull()
  })

  it('once the retry is back, caches the image ComfyUI could not hand over before it went down', async () => {
    // Image a finished just before the restart: its gallery record was saved, but the download failed.
    api.gallery.cacheImage.mockResolvedValueOnce({ error: 'fetch failed' })
    api.comfyui.generateStudio.mockResolvedValueOnce({
      success: true,
      images: [{ url: 'http://127.0.0.1:8000/view?filename=a.png', seed: 1, width: 64, height: 64 }],
      incomplete: { missing: 1, total: 2, errorCode: 'comfy-restarted' },
    })
    await store().generate({ prompt: 'a fox', batchSize: 2 } as any)
    const earlier = store().runs[0].images[0]
    expect(earlier.saveState).toBe('saved')
    expect(earlier.localPath).toBeUndefined()
    expect(earlier.galleryId).toBeTruthy()

    api.gallery.cacheImage.mockImplementation(async (_url: string, id: string) => ({ localPath: `C:\\forgeui\\images\\${id}.png`, thumbnailPath: `C:\\t\\${id}.png` }))
    api.comfyui.generateStudio.mockResolvedValueOnce({ success: true, images: [{ url: 'http://127.0.0.1:8000/view?filename=b.png', seed: 2, width: 64, height: 64 }] })
    await store().retry()

    const first = store().runs.find(r => r.images[0].url.endsWith('a.png'))!
    expect(first.images[0]).toMatchObject({ saveState: 'saved', galleryId: earlier.galleryId, localPath: `C:\\forgeui\\images\\${earlier.galleryId}.png` })
    expect(api.gallery.cacheImage).toHaveBeenCalledWith('http://127.0.0.1:8000/view?filename=a.png', earlier.galleryId)
    expect(api.gallery.updateImage).toHaveBeenCalledWith(earlier.galleryId, { localPath: `C:\\forgeui\\images\\${earlier.galleryId}.png`, thumbnailPath: `C:\\t\\${earlier.galleryId}.png` })
  })

  it('a new run does not touch images of other runs', async () => {
    api.gallery.cacheImage.mockResolvedValue({ error: 'fetch failed' })
    await store().generate({ prompt: 'a fox' } as any)
    api.gallery.cacheImage.mockClear()
    await store().generate({ prompt: 'a cat' } as any)
    expect(api.gallery.cacheImage).toHaveBeenCalledTimes(2)
    expect(api.gallery.cacheImage.mock.calls.every((c: any[]) => c[1] !== store().runs[1].images[0].galleryId)).toBe(true)
  })

  it('a job batch cut short shows the job note instead of a Retry button', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce({
      success: true,
      images: [{ url: 'http://127.0.0.1:8000/view?filename=a.png', seed: 1, width: 64, height: 64 }],
      incomplete: { missing: 3, total: 4, errorCode: 'comfy-restarted' },
    })
    await store().generate({ prompt: 'a fox', batchSize: 4 } as any, { jobId: 'fox-1', jobAttempt: 1 })
    expect(store()).toMatchObject({ error: '3 of 4 images are missing.', retryRequest: null, failedJob: { id: 'fox-1', attempt: 1, partial: true } })
  })

  it('offers Retry when ComfyUI was offline, but not for other errors', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce({ success: false, images: [], error: 'ComfyUI is not reachable.', errorCode: 'comfy-offline' })
    await store().generate({ prompt: 'a fox' } as any)
    expect(store().retryRequest).not.toBeNull()

    api.comfyui.generateStudio.mockResolvedValueOnce({ success: false, images: [], error: 'CUDA out of memory', errorCode: 'out-of-memory' })
    await store().generate({ prompt: 'a fox' } as any)
    expect(store()).toMatchObject({ errorCode: 'out-of-memory', retryRequest: null })
    expect(await store().retry()).toBeNull()
  })

  it('leaves the retry of a job run to the job folder, and records which try it was', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce(restarted)
    await store().generate({ prompt: 'a fox' } as any, { jobId: 'fox-1', jobAttempt: 1 })
    expect(store()).toMatchObject({ errorCode: 'comfy-restarted', retryRequest: null, failedJob: { id: 'fox-1', attempt: 1 } })
  })

  it('dismissing the error forgets the retry', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce(restarted)
    await store().generate({ prompt: 'a fox' } as any)
    store().dismissError()
    expect(store()).toMatchObject({ error: null, errorCode: null, retryRequest: null })
  })

  it('tracks how long the model has been loading, from progress events', async () => {
    let release!: (value: unknown) => void
    api.comfyui.generateStudio.mockReturnValueOnce(new Promise(resolve => (release = resolve)))
    const running = store().generate({ prompt: 'a fox' } as any)
    store().setProgress({ promptId: 'p1', status: 'running', currentStep: 0 })
    const since = store().loadingSince
    expect(since).not.toBeNull()
    store().setProgress({ promptId: 'p1', status: 'running', currentNode: 'unet', currentNodeType: 'UNETLoader' })
    expect(store().loadingSince).toBe(since)
    store().setProgress({ promptId: 'p1', status: 'running', currentStep: 1, totalSteps: 20 })
    expect(store().loadingSince).toBeNull()
    release({ success: false, images: [], error: 'x' })
    await running
    expect(store().loadingSince).toBeNull()
  })
})
