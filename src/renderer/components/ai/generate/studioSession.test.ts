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
