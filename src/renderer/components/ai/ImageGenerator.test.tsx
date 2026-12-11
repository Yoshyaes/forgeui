import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
// Runtime matchers come from test/setup.jsdom.ts; this import makes their types visible to tsc.
import '@testing-library/jest-dom/vitest'
import type { StudioGenerateResult } from '../../../shared/studio'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../../test/mocks/forgeAPI'
import { useGalleryStore } from '../../stores/galleryStore'
import { useCanvasStore } from '../../stores/canvasStore'
import { useStudioSession } from './generate/studioSession'
import { STUDIO_SETTINGS_KEY } from './generate/studioOptions'
import { useConnectionStore } from '../../stores/connectionStore'

// UpscaleDialog pulls in heavy AI deps; the panel only needs to know when it is opened.
vi.mock('./UpscaleDialog', () => ({
  UpscaleDialog: ({ isOpen, imageUrl }: { isOpen: boolean; imageUrl?: string }) =>
    isOpen ? <div data-testid="upscale-dialog">{imageUrl ?? 'from-file'}</div> : null,
}))

import { ImageGenerator } from './ImageGenerator'

// The shared mock only declares what the stores call; the panel also uses these.
type PanelAPI = ForgeAPIMock & {
  comfyui: ForgeAPIMock['comfyui'] & { fetchImageAsDataUrl: ReturnType<typeof vi.fn>; clearQueue: ReturnType<typeof vi.fn> }
}
let api: PanelAPI

const result = (overrides: Partial<StudioGenerateResult> = {}): StudioGenerateResult => ({
  success: true,
  images: [
    { url: 'http://comfy/view?filename=a.png', seed: 1000, width: 1344, height: 768 },
    { url: 'http://comfy/view?filename=b.png', seed: 1001, width: 1344, height: 768 },
  ],
  model: 'flux',
  checkpoint: 'flux1-dev-fp8.safetensors',
  positive: 'Watercolor painting of a red fox, loose transparent washes',
  negative: '',
  settings: { width: 1344, height: 768, steps: 24, cfg: 1, guidance: 3.5, sampler: 'euler', scheduler: 'simple', hiresFix: false, upscale: 'none', pag: false },
  warnings: [],
  ...overrides,
})

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.localStorage.clear()
  const base = installForgeAPIMock()
  api = base as PanelAPI
  api.comfyui.fetchImageAsDataUrl = vi.fn().mockResolvedValue('data:image/png;base64,SOURCE')
  api.comfyui.clearQueue = vi.fn().mockResolvedValue({ success: true, cleared: 1 })
  useStudioSession.getState().reset()
  useGalleryStore.setState({ images: [], total: 0, error: null })
  useCanvasStore.setState({ objects: new Map() })
})

/** Render and wait until capabilities have been applied (the model list is filled from them). */
async function renderPanel() {
  const view = render(<ImageGenerator />)
  await waitFor(() => expect(api.comfyui.getStudioCapabilities).toHaveBeenCalled())
  await waitFor(() => expect(screen.getByRole('button', { name: /^Generate/ })).toBeInTheDocument())
  await act(async () => {})
  return view
}

const typePrompt = (text: string) => fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: text } })
const generateButton = () => screen.getByRole('button', { name: /^Generat/ })
const lastRequest = () => api.comfyui.generateStudio.mock.calls.at(-1)![0]

async function generate() {
  fireEvent.click(generateButton())
  await waitFor(() => expect(useStudioSession.getState().isGenerating).toBe(false))
  await act(async () => {})
}

describe('request built from UI state', () => {
  it('sends a literal prompt with nothing added by default', async () => {
    await renderPanel()
    typePrompt('a red fox in snow')
    await generate()

    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
    expect(lastRequest()).toEqual({
      prompt: 'a red fox in snow',
      promptMode: 'literal',
      model: 'auto',
      quality: 'standard',
      width: 1024,
      height: 1024,
      batchSize: 1,
      // Names this run across retries; see studioSession.
      resumeKey: expect.stringMatching(/^run:/),
    })
    expect(screen.getByRole('radio', { name: 'Literal' })).toBeChecked()
  })

  it('maps style, ratio, tier, count, prompt mode and negative onto the request', async () => {
    await renderPanel()
    typePrompt('a red fox')

    fireEvent.click(screen.getByRole('button', { name: /Change style/ }))
    fireEvent.change(await screen.findByLabelText('Search styles'), { target: { value: 'watercol' } })
    fireEvent.click(screen.getByRole('button', { name: /^Watercolor/ }))

    fireEvent.click(screen.getByRole('radio', { name: 'Aspect ratio 16 by 9' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Quality High' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Image count 3' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Enhanced' }))
    fireEvent.click(screen.getByRole('button', { name: /Negative prompt/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Negative prompt' }), { target: { value: 'blurry' } })
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sdxl' } })

    await generate()
    expect(lastRequest()).toMatchObject({
      prompt: 'a red fox',
      negativePrompt: 'blurry',
      styleId: 'watercolor',
      promptMode: 'enhanced',
      model: 'sdxl',
      quality: 'high',
      width: 1344,
      height: 768,
      batchSize: 3,
    })
    expect(lastRequest()).not.toHaveProperty('seed')
  })

  it('choosing a style suggests ratios but changes no setting', async () => {
    await renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /Change style/ }))
    fireEvent.click(await screen.findByRole('button', { name: /^Cinematic Still/ }))

    expect(screen.getByRole('radio', { name: 'Aspect ratio 1 by 1' })).toBeChecked()
    const ultrawide = screen.getByRole('radio', { name: 'Aspect ratio 21 by 9' })
    expect(ultrawide).toHaveAccessibleDescription(/suggested for this style/)
    expect(ultrawide).not.toBeChecked()
    expect(screen.getByText(/Cinematic Still suits/)).toBeInTheDocument()

    // The suggestion is one click away, and only then does the ratio change.
    fireEvent.click(screen.getByRole('button', { name: '21:9' }))
    expect(screen.getByRole('radio', { name: 'Aspect ratio 21 by 9' })).toBeChecked()
  })

  it('locks a typed seed and sends it; random mode sends none', async () => {
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '4242' } })
    expect(screen.getByRole('button', { name: /Seed locked/ })).toHaveAttribute('aria-pressed', 'true')
    await generate()
    expect(lastRequest().seed).toBe(4242)

    fireEvent.click(screen.getByRole('button', { name: /Seed locked/ }))
    await generate()
    expect(lastRequest()).not.toHaveProperty('seed')
  })

  it('generates with Ctrl+Enter from the prompt box and ignores an empty prompt', async () => {
    await renderPanel()
    fireEvent.keyDown(screen.getByLabelText('Prompt'), { key: 'Enter', ctrlKey: true })
    expect(api.comfyui.generateStudio).not.toHaveBeenCalled()
    expect(generateButton()).toBeDisabled()

    typePrompt('a red fox')
    fireEvent.keyDown(screen.getByLabelText('Prompt'), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(useStudioSession.getState().isGenerating).toBe(false))
  })

  it('sends advanced overrides only when set', async () => {
    api.comfyui.getStudioCapabilities.mockResolvedValue({
      ...(await api.comfyui.getStudioCapabilities()),
      loras: ['detail.safetensors'],
      samplers: ['euler', 'dpmpp_2m'],
      schedulers: ['simple', 'karras'],
    })
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }))
    fireEvent.change(screen.getByLabelText('Steps'), { target: { value: '40' } })
    fireEvent.change(screen.getByLabelText('Sampler'), { target: { value: 'dpmpp_2m' } })
    fireEvent.change(screen.getByLabelText('Hires fix'), { target: { value: 'on' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'detail.safetensors' }))
    expect(screen.getByText('4 overrides')).toBeInTheDocument()

    await generate()
    expect(lastRequest()).toMatchObject({ steps: 40, sampler: 'dpmpp_2m', hiresFix: true, loras: [{ name: 'detail.safetensors', strength: 0.8 }] })
    expect(lastRequest()).not.toHaveProperty('cfg')
    expect(lastRequest()).not.toHaveProperty('scheduler')
  })

  it('shows an empty-state hint when no LoRAs are installed', async () => {
    await renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }))
    expect(screen.getByText(/No LoRAs installed/)).toBeInTheDocument()
  })
})

describe('results', () => {
  it('renders the batch, warnings and exactly what was sent', async () => {
    api.comfyui.generateStudio.mockResolvedValue(
      result({ warnings: ['Illustrious is not installed; used SDXL (jugg.safetensors) instead.'], negative: 'photograph, 3d render' })
    )
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    const run = screen.getByRole('region', { name: /^Result/ })
    expect(within(run).getByRole('button', { name: 'Image 1 of 2, seed 1000' })).toBeInTheDocument()
    expect(within(run).getByRole('button', { name: 'Image 2 of 2, seed 1001' })).toBeInTheDocument()
    expect(within(run).getByText(/Illustrious is not installed; used SDXL/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument() // warnings are notes, not errors

    expect(within(run).queryByText(/loose transparent washes/)).not.toBeInTheDocument()
    fireEvent.click(within(run).getByRole('button', { name: 'Exactly what was sent' }))
    expect(within(run).getByText('Watercolor painting of a red fox, loose transparent washes')).toBeInTheDocument()
    expect(within(run).getByText('photograph, 3d render')).toBeInTheDocument()
    expect(within(run).getByText(/24 steps · CFG 1 · guidance 3.5 · euler \/ simple/)).toBeInTheDocument()
    expect(within(run).getByText(/flux1-dev-fp8\.safetensors/)).toBeInTheDocument()
  })

  it('saves every image to the gallery with its own seed, real size and model', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    await waitFor(() => expect(api.gallery.addImage).toHaveBeenCalledTimes(2))
    const saved = api.gallery.addImage.mock.calls.map(c => c[0])
    expect(saved.map(s => s.imageUrl)).toEqual(['http://comfy/view?filename=a.png', 'http://comfy/view?filename=b.png'])
    for (const record of saved) {
      expect(record).toMatchObject({ prompt: 'a red fox', provider: 'comfyui', mode: 'creative', deviceSize: 'desktop', width: 1344, height: 768, cost: null })
    }
    await waitFor(() => expect(api.gallery.updateImage).toHaveBeenCalledTimes(2))
    expect(api.gallery.updateImage.mock.calls[0][1].tags).toEqual(expect.arrayContaining(['seed:1000', 'model:flux', 'quality:standard']))
    expect(api.gallery.updateImage.mock.calls[1][1].tags).toContain('seed:1001')

    await waitFor(() => expect(screen.getByRole('button', { name: 'Saved to gallery' })).toBeDisabled())
  })

  it('offers a manual save when the automatic one fails', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result({ images: [{ url: 'http://comfy/a.png', seed: 5, width: 1024, height: 1024 }] }))
    api.gallery.addImage.mockResolvedValueOnce(null)
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    const save = await screen.findByRole('button', { name: 'Save to gallery' })
    fireEvent.click(save)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saved to gallery' })).toBeInTheDocument())
    expect(api.gallery.addImage).toHaveBeenCalledTimes(2)
  })

  it('reports a partial batch as fewer images plus the engine warning', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result({ warnings: ['2 of 4 images failed: out of memory'] }))
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.click(screen.getByRole('radio', { name: 'Image count 4' }))
    await generate()

    expect(screen.getByText(/2 of 4 images ·/)).toBeInTheDocument()
    expect(screen.getByText('2 of 4 images failed: out of memory')).toBeInTheDocument()
  })

  it('shows result.error, with VRAM guidance for out-of-memory failures', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'KSampler: CUDA error: out of memory' })
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('KSampler: CUDA error: out of memory')
    expect(alert).toHaveTextContent(/ran out of GPU memory/i)
    expect(alert).toHaveTextContent(/close other GPU apps \(e\.g\. Ollama\)/i)
    expect(api.gallery.addImage).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows an ordinary error without the VRAM hint, and survives a rejected IPC call', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce({ success: false, images: [], error: 'The prompt is empty.' })
    await renderPanel()
    typePrompt('a red fox')
    await generate()
    expect(screen.getByRole('alert')).toHaveTextContent('The prompt is empty.')
    expect(screen.getByRole('alert')).not.toHaveTextContent(/VRAM/)

    api.comfyui.generateStudio.mockRejectedValueOnce(new Error('IPC channel closed'))
    await generate()
    expect(screen.getByRole('alert')).toHaveTextContent('IPC channel closed')
  })

  it('reuses a seed, runs variations with new seeds, and copies the seed', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '1000' } })
    await generate()

    fireEvent.click(screen.getAllByRole('button', { name: 'Image 2 of 2, seed 1001' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Copy seed' }))
    expect(writeText).toHaveBeenCalledWith('1001')

    fireEvent.click(screen.getByRole('button', { name: 'Reuse seed' }))
    expect(screen.getByLabelText('Seed')).toHaveValue('1001')

    fireEvent.click(screen.getByRole('button', { name: /Variations/ }))
    await waitFor(() => expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(useStudioSession.getState().isGenerating).toBe(false))
    expect(lastRequest()).toMatchObject({ prompt: 'a red fox', batchSize: 1 })
    expect(lastRequest()).not.toHaveProperty('seed')
  })

  it('uses a result as the init image with a denoise slider', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    fireEvent.click(screen.getByRole('button', { name: /Use as init/ }))
    fireEvent.change(screen.getByLabelText(/Image-to-image strength/), { target: { value: '0.35' } })
    typePrompt('a red fox at night')
    await generate()

    expect(api.comfyui.fetchImageAsDataUrl).toHaveBeenCalledWith('http://comfy/view?filename=a.png')
    expect(lastRequest()).toMatchObject({ prompt: 'a red fox at night', initImage: { image: 'data:image/png;base64,SOURCE', denoise: 0.35 } })

    fireEvent.click(screen.getByRole('button', { name: 'Remove source image' }))
    await generate()
    expect(lastRequest()).not.toHaveProperty('initImage')
  })

  it('adds an image to the canvas at its real size and opens the upscale dialog for it', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    fireEvent.click(screen.getByRole('button', { name: 'Add to canvas' }))
    await waitFor(() => expect(useCanvasStore.getState().objects.size).toBe(1))
    expect([...useCanvasStore.getState().objects.values()][0]).toMatchObject({ type: 'image', width: 1344, height: 768, src: 'http://comfy/view?filename=a.png' })

    fireEvent.click(screen.getByRole('button', { name: /^Upscale$/ }))
    expect(screen.getByTestId('upscale-dialog')).toHaveTextContent('http://comfy/view?filename=a.png')
  })
})

describe('progress', () => {
  it('shows step progress and "Image 2 of 4" for a batch, and can cancel', async () => {
    let emit: (p: object) => void = () => {}
    api.comfyui.onProgress.mockImplementation(((cb: (p: object) => void) => {
      emit = cb
      return () => {}
    }) as never)
    let finish: (r: StudioGenerateResult) => void = () => {}
    api.comfyui.generateStudio.mockImplementation(() => new Promise<StudioGenerateResult>(resolve => (finish = resolve)))

    await renderPanel()
    typePrompt('a red fox')
    fireEvent.click(screen.getByRole('radio', { name: 'Image count 4' }))
    fireEvent.click(generateButton())

    const status = await screen.findByRole('status')
    expect(status).toHaveTextContent('Starting...')
    expect(status).toHaveTextContent('Standard quality · 4 images')

    act(() => emit({ promptId: 'p2', status: 'running', currentStep: 6, totalSteps: 24, batchIndex: 1, batchTotal: 4 }))
    expect(status).toHaveTextContent('Image 2 of 4')
    expect(status).toHaveTextContent('Sampling... (6/24)')
    expect(within(status).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')

    fireEvent.click(within(status).getByRole('button', { name: /Cancel/ }))
    expect(api.comfyui.cancelStudio).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.getByText('Generation cancelled.')).toBeInTheDocument()

    // The engine eventually answers the cancelled call: no error is raised for it.
    await act(async () => finish({ success: false, images: [], error: 'Generation was cancelled.' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('omits the batch label for a single image', async () => {
    let emit: (p: object) => void = () => {}
    api.comfyui.onProgress.mockImplementation(((cb: (p: object) => void) => {
      emit = cb
      return () => {}
    }) as never)
    api.comfyui.generateStudio.mockImplementation(() => new Promise(() => {}))
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.click(generateButton())
    const status = await screen.findByRole('status')
    act(() => emit({ promptId: 'p1', status: 'running', currentNode: 'VAEDecode', batchIndex: 0, batchTotal: 1 }))
    expect(status).toHaveTextContent('Decoding image...')
    expect(status).not.toHaveTextContent(/Image 1 of 1/)
    act(() => useStudioSession.getState().cancel())
  })
})

describe('model loading notice', () => {
  function captureProgress() {
    let emit: (p: object) => void = () => {}
    api.comfyui.onProgress.mockImplementation(((cb: (p: object) => void) => {
      emit = cb
      return () => {}
    }) as never)
    api.comfyui.generateStudio.mockImplementation(() => new Promise(() => {}))
    return (p: object) => emit(p)
  }

  it('names the step from the node class, not the workflow node id', async () => {
    const emit = captureProgress()
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.click(generateButton())
    const status = await screen.findByRole('status')
    act(() => emit({ promptId: 'p1', status: 'running', currentNode: 'unet', currentNodeType: 'UNETLoader' }))
    expect(status).toHaveTextContent('Loading FLUX UNET...')
    act(() => emit({ promptId: 'p1', status: 'running', currentNode: 'sample', currentNodeType: 'SomethingNew' }))
    expect(status).toHaveTextContent('Processing...')
    act(() => useStudioSession.getState().cancel())
  })

  it('says "Loading model, first run is slow" after a minute of loading, and drops it at the first step', async () => {
    const emit = captureProgress()
    await renderPanel()
    typePrompt('a red fox')
    fireEvent.click(generateButton())
    const status = await screen.findByRole('status')
    act(() => emit({ promptId: 'p1', status: 'running', currentNode: 'unet', currentNodeType: 'UNETLoader' }))
    expect(status).not.toHaveTextContent('Loading model, first run is slow')

    act(() => useStudioSession.setState({ loadingSince: Date.now() - 61_000 }))
    expect(status).toHaveTextContent('Loading model, first run is slow')

    act(() => emit({ promptId: 'p1', status: 'running', currentStep: 1, totalSteps: 20 }))
    expect(status).not.toHaveTextContent('Loading model, first run is slow')
    act(() => useStudioSession.getState().cancel())
  })
})

describe('ComfyUI restarts and out of memory', () => {
  const restarted = { success: false, images: [], error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' as const }

  it('shows "ComfyUI restarted during this job" with "Retry generation" that sends the same request', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce(restarted).mockResolvedValueOnce(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('ComfyUI restarted during this job')
    const first = lastRequest()

    fireEvent.click(within(alert).getByRole('button', { name: 'Retry generation' }))
    await waitFor(() => expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(useStudioSession.getState().isGenerating).toBe(false))
    expect(lastRequest()).toEqual(first)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('holds Retry until ComfyUI is back', async () => {
    api.comfyui.generateStudio.mockResolvedValueOnce(restarted)
    const online = await api.comfyui.getStudioCapabilities()
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    api.comfyui.getStudioCapabilities.mockResolvedValue({ ...online, connected: false })
    act(() => useConnectionStore.setState({ comfyuiConnected: true }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry generation' })).toBeDisabled())
    expect(screen.getByRole('alert')).toHaveTextContent('Waiting for ComfyUI…')

    api.comfyui.getStudioCapabilities.mockResolvedValue(online)
    act(() => useConnectionStore.setState({ comfyuiConnected: false }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry generation' })).toBeEnabled())
  })

  it('for a job, says the job folder will run it again instead of offering Retry', async () => {
    api.comfyui.generateStudio.mockResolvedValue(restarted)
    await renderPanel()
    await act(async () => void (await useStudioSession.getState().generate({ prompt: 'x' } as never, { jobId: 'fox-1', jobAttempt: 1 })))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('ComfyUI restarted during this job')
    expect(alert).toHaveTextContent('Job fox-1 runs again automatically once ComfyUI is back.')
    expect(within(alert).queryByRole('button', { name: 'Retry generation' })).not.toBeInTheDocument()

    await act(async () => void (await useStudioSession.getState().generate({ prompt: 'x' } as never, { jobId: 'fox-1', jobAttempt: 2 })))
    expect(screen.getByRole('alert')).toHaveTextContent('Job fox-1 failed after its automatic retry. It is in jobs\\failed.')
  })

  it('a batch cut short by a restart: shows the images that came back, says how many are missing, offers Retry', async () => {
    api.comfyui.generateStudio.mockResolvedValue({
      success: true,
      images: [
        { url: 'http://127.0.0.1:8000/view?filename=a.png', seed: 1, width: 64, height: 64 },
        { url: 'http://127.0.0.1:8000/view?filename=b.png', seed: 2, width: 64, height: 64 },
      ],
      incomplete: { missing: 2, total: 4, errorCode: 'comfy-restarted' },
    })
    await renderPanel()
    await act(async () => void (await useStudioSession.getState().generate({ prompt: 'x', batchSize: 4 } as never)))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('ComfyUI restarted during this job')
    expect(alert).toHaveTextContent('2 of 4 images are missing. Retry generates only those.')
    expect(within(alert).getByRole('button', { name: 'Retry generation' })).toBeInTheDocument()
    expect(useStudioSession.getState().runs[0].images).toHaveLength(2)
  })

  it('for a job batch cut short, says the job generates the missing images', async () => {
    api.comfyui.generateStudio.mockResolvedValue({
      success: true,
      images: [{ url: 'http://127.0.0.1:8000/view?filename=a.png', seed: 1, width: 64, height: 64 }],
      incomplete: { missing: 3, total: 4, errorCode: 'comfy-restarted' },
    })
    await renderPanel()
    await act(async () => void (await useStudioSession.getState().generate({ prompt: 'x' } as never, { jobId: 'fox-1', jobAttempt: 1 })))
    expect(screen.getByRole('alert')).toHaveTextContent('Job fox-1 generates the missing images once ComfyUI is back.')
    expect(within(screen.getByRole('alert')).queryByRole('button', { name: 'Retry generation' })).not.toBeInTheDocument()

    await act(async () => void (await useStudioSession.getState().generate({ prompt: 'x' } as never, { jobId: 'fox-1', jobAttempt: 2 })))
    expect(screen.getByRole('alert')).toHaveTextContent('Job fox-1 finished with the images it has. Its result.json lists what is missing.')
  })

  it('suggests Draft quality or a smaller size when the GPU runs out of memory, without Retry', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'KSampler: torch.OutOfMemoryError', errorCode: 'out-of-memory' })
    await renderPanel()
    typePrompt('a red fox')
    await generate()
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Generation ran out of GPU memory (VRAM)')
    expect(alert).toHaveTextContent('Try Draft quality or a smaller size.')
    expect(within(alert).queryByRole('button', { name: 'Retry generation' })).not.toBeInTheDocument()
  })
})

describe('capabilities', () => {
  it('lists only installed model families', async () => {
    const caps = await api.comfyui.getStudioCapabilities()
    api.comfyui.getStudioCapabilities.mockResolvedValue({
      ...caps,
      families: { ...caps.families, flux: { available: false }, illustrious: { available: false } },
    })
    await renderPanel()

    const options = within(screen.getByLabelText('Model')).getAllByRole('option').map(o => o.textContent)
    expect(options).toHaveLength(3)
    expect(options[0]).toBe('Auto → SDXL') // FLUX missing, so Auto falls back like the engine does
    expect(options[1]).toMatch(/^SDXL/)
    expect(options[2]).toMatch(/^Lightning/)
  })

  it('offers Magic only when Ollama is up', async () => {
    const first = await renderPanel()
    expect(screen.getByRole('radio', { name: 'Literal' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Enhanced' })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Magic' })).not.toBeInTheDocument()
    first.unmount()

    api.comfyui.getStudioCapabilities.mockResolvedValue({ ...(await api.comfyui.getStudioCapabilities()), ollama: true })
    await renderPanel()
    fireEvent.click(await screen.findByRole('radio', { name: 'Magic' }))
    typePrompt('a red fox')
    await generate()
    expect(lastRequest().promptMode).toBe('magic')
  })

  it('annotates the negative prompt for models that ignore it', async () => {
    await renderPanel() // Auto -> FLUX
    expect(screen.getByRole('button', { name: /Negative prompt.*ignored by FLUX/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Negative prompt/ }))
    expect(screen.getByText(/never reads a negative prompt/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sdxl' } })
    expect(screen.queryByText(/never reads a negative prompt/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'sdxl-lightning' } })
    expect(screen.getByRole('button', { name: /ignored by Lightning/ })).toBeInTheDocument()
  })

  it('disables generation and says why when ComfyUI is offline', async () => {
    const caps = await api.comfyui.getStudioCapabilities()
    api.comfyui.getStudioCapabilities.mockResolvedValue({ ...caps, connected: false })
    render(<ImageGenerator />)

    expect(await screen.findByText(/ComfyUI is not running/)).toBeInTheDocument()
    typePrompt('a red fox')
    const button = screen.getByRole('button', { name: 'Generate' })
    expect(button).toHaveTextContent('ComfyUI offline')
    expect(button).toBeDisabled()

    // Retry re-reads capabilities; once ComfyUI answers the panel becomes usable.
    api.comfyui.getStudioCapabilities.mockResolvedValue(caps)
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Generate/ })).toBeEnabled())
  })
})

describe('persistence', () => {
  it('remembers style, ratio, tier, count and prompt mode across mounts', async () => {
    const first = await renderPanel()
    fireEvent.click(screen.getByRole('radio', { name: 'Aspect ratio 3 by 2' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Quality Draft' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Image count 2' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Enhanced' }))
    fireEvent.click(screen.getByRole('button', { name: /Change style/ }))
    fireEvent.click(await screen.findByRole('button', { name: /^Anime/ }))

    expect(JSON.parse(window.localStorage.getItem(STUDIO_SETTINGS_KEY)!)).toMatchObject({
      styleId: 'anime',
      ratio: '3:2',
      quality: 'draft',
      count: 2,
      promptMode: 'enhanced',
    })
    first.unmount()

    await renderPanel()
    expect(screen.getByRole('radio', { name: 'Aspect ratio 3 by 2' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Quality Draft' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Image count 2' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Enhanced' })).toBeChecked()
    expect(screen.getByRole('button', { name: /Style: Anime/ })).toBeInTheDocument()
  })

  it('keeps the prompt and results when the tab is unmounted and reopened', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    const first = await renderPanel()
    typePrompt('a red fox')
    await generate()
    first.unmount()

    await renderPanel()
    expect(screen.getByLabelText('Prompt')).toHaveValue('a red fox')
    expect(screen.getByRole('button', { name: 'Image 1 of 2, seed 1000' })).toBeInTheDocument()
  })
})

describe('agent-friendly layout', () => {
  const scroller = () => screen.getByRole('button', { name: 'Clear results' }).closest('.overflow-y-auto') as HTMLElement

  it('keeps the prompt, prompt modes and Generate outside the scrolling area', async () => {
    await renderPanel()
    const scrolling = scroller()
    expect(scrolling).toBeTruthy()
    expect(scrolling.contains(screen.getByRole('textbox', { name: 'Prompt' }))).toBe(false)
    expect(scrolling.contains(screen.getByRole('radiogroup', { name: 'Prompt mode' }))).toBe(false)
    expect(scrolling.contains(screen.getByRole('button', { name: 'Generate' }))).toBe(false)
    // Settings and results are what scrolls.
    expect(scrolling.contains(screen.getByRole('radiogroup', { name: 'Aspect ratio' }))).toBe(true)
    expect(scrolling.contains(screen.getByRole('radiogroup', { name: 'Quality' }))).toBe(true)
    expect(scrolling.contains(screen.getByRole('button', { name: /Negative prompt/ }))).toBe(true)
  })

  it('never scrolls to a new result; a "New result" pill does it on request', async () => {
    const original = Element.prototype.scrollIntoView
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      api.comfyui.generateStudio.mockResolvedValue(result())
      await renderPanel()
      typePrompt('a red fox')
      await generate()

      expect(scrollIntoView).not.toHaveBeenCalled()
      const pill = screen.getByRole('button', { name: 'New result' })
      fireEvent.click(pill)
      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: 'New result' })).toBeNull()
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('shows the newest run in full and folds older runs into thumbnails, newest first', async () => {
    await renderPanel()
    for (const [i, text] of ['first', 'second', 'third'].entries()) {
      api.comfyui.generateStudio.mockResolvedValueOnce(result({ images: [{ url: `http://comfy/view?filename=${text}.png`, seed: 10 * (i + 1), width: 64, height: 64 }] }))
      typePrompt(text)
      await generate()
    }
    expect(screen.getAllByRole('region', { name: /^Result:/ })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Image 1 of 1, seed 30' })).toBeInTheDocument()
    const older = screen.getAllByRole('button', { name: /^Show result:/ })
    expect(older).toHaveLength(2)
    // Every result action has exactly one match: only the newest card is expanded.
    expect(screen.getAllByRole('button', { name: 'Use as init' })).toHaveLength(1)

    fireEvent.click(older[1]) // the oldest
    expect(screen.getAllByRole('region', { name: /^Result:/ })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Image 1 of 1, seed 10' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse result' }))
    expect(screen.getAllByRole('region', { name: /^Result:/ })).toHaveLength(1)
  })

  it('"Clear results" empties the list but never the gallery or files', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()
    await waitFor(() => expect(useGalleryStore.getState().images).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: 'Clear results' }))
    expect(screen.queryByRole('region', { name: /^Result:/ })).toBeNull()
    expect(screen.getByText(/Results appear here/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear results' })).toBeDisabled()
    expect(useGalleryStore.getState().images).toHaveLength(2)
    expect(api.gallery.deleteImage).not.toHaveBeenCalled()
    expect(api.gallery.bulkDelete).not.toHaveBeenCalled()
  })

  it('"Use as init" shows a clear banner with a full Remove button, and Esc in the panel removes it', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    fireEvent.click(screen.getByRole('button', { name: 'Use as init' }))
    const banner = screen.getByRole('region', { name: 'Image-to-image source' })
    expect(banner).toHaveTextContent('Generating from image.')
    const remove = within(banner).getByRole('button', { name: 'Remove source image' })
    expect(remove).toHaveTextContent('Remove')
    // The banner is in the pinned area, above the prompt.
    expect(scroller().contains(banner)).toBe(false)
    expect(banner.compareDocumentPosition(screen.getByRole('textbox', { name: 'Prompt' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Image-to-image source' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveFocus())

    // And from a settings control further down the panel.
    fireEvent.click(screen.getByRole('button', { name: 'Use as init' }))
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Quality Draft' }), { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Image-to-image source' })).toBeNull()
  })

  it('gives every control an agent needs a stable name that does not come from placeholder text', async () => {
    api.comfyui.generateStudio.mockResolvedValue(result())
    await renderPanel()
    typePrompt('a red fox')
    await generate()

    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveAttribute('aria-label', 'Prompt')
    expect(screen.getByRole('textbox', { name: 'Seed' })).toHaveAttribute('aria-label', 'Seed')
    expect(screen.getByRole('button', { name: 'Generate' })).toHaveAttribute('aria-label', 'Generate')
    for (const ratio of ['1:1', '4:5', '3:4', '2:3', '9:16', '5:4', '4:3', '3:2', '16:9', '21:9']) {
      expect(screen.getByRole('radio', { name: `Aspect ratio ${ratio.replace(':', ' by ')}` })).toBeInTheDocument()
    }
    for (const n of [1, 2, 3, 4]) expect(screen.getByRole('radio', { name: `Image count ${n}` })).toBeInTheDocument()
    for (const q of ['Draft', 'Standard', 'High', 'Ultra']) expect(screen.getByRole('radio', { name: `Quality ${q}` })).toBeInTheDocument()
    for (const action of ['Add to canvas', 'Use as init', 'Variations', 'Upscale', 'Download']) {
      expect(screen.getByRole('button', { name: action })).toHaveAttribute('aria-label', action)
    }

    // Names hold while a generation runs (the visible text changes, the name does not).
    let finish!: (value: StudioGenerateResult) => void
    api.comfyui.generateStudio.mockReturnValue(new Promise(resolve => (finish = resolve)))
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))
    const busy = await screen.findByRole('button', { name: 'Generate' })
    expect(busy).toHaveTextContent(/Generating/)
    expect(busy).toHaveAttribute('aria-busy', 'true')
    await act(async () => finish(result()))
  })
})
