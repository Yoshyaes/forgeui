import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { installForgeAPIMock } from '../../../../../test/mocks/forgeAPI'
import { toLocalFileUrl } from '../../../../shared/localFileUrl'
import { ResultGrid } from './ResultGrid'
import type { RunImage, StudioRun } from './studioSession'
import { dataUrlToBlob } from './downloadImage'

const COMFY_URL = 'http://127.0.0.1:8000/view?filename=a.png&subfolder=&type=output'
const CACHED = 'C:\\forgeui\\images\\abc.png'
let api: any

/** jsdom's Blob has no .text(). */
const readBlob = (blob: Blob) =>
  new Promise<string>(resolve => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.readAsText(blob)
  })
let clicked: HTMLAnchorElement[]

const run = (image: Partial<RunImage> = {}): StudioRun => ({
  id: 'run-1',
  images: [{ url: COMFY_URL, seed: 42, width: 1344, height: 768, saveState: 'saved', localPath: CACHED, ...image }],
})

const renderGrid = (r: StudioRun) =>
  render(
    <ResultGrid run={r} onAddToCanvas={vi.fn()} onSave={vi.fn()} onUpscale={vi.fn()} onVariations={vi.fn()} onUseAsInit={vi.fn()} onReuseSeed={vi.fn()} />
  )

beforeEach(() => {
  api = installForgeAPIMock()
  api.comfyui.fetchImageAsDataUrl = vi.fn().mockResolvedValue('data:image/png;base64,RlJPTU1BSU4=')
  api.gallery.getImageData = vi.fn().mockResolvedValue({ dataUrl: 'data:image/png;base64,Q0FDSEVE' })
  clicked = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this)
  })
  ;(URL as any).createObjectURL = vi.fn(() => 'blob:forge/1')
  ;(URL as any).revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ResultGrid previews', () => {
  it('renders the cached file, not the ComfyUI URL', () => {
    renderGrid(run())
    const img = document.querySelector('img')!
    expect(img.getAttribute('src')).toBe(toLocalFileUrl(CACHED))
  })

  it('says the image is in the gallery when no preview can be shown', async () => {
    api.comfyui.fetchImageAsDataUrl.mockResolvedValue(null)
    renderGrid(run())
    fireEvent.error(document.querySelector('img')!)
    expect(await screen.findByText('Preview unavailable, image saved to gallery')).toBeInTheDocument()
  })

  it('does not claim the gallery has it when it was never saved', async () => {
    api.comfyui.fetchImageAsDataUrl.mockResolvedValue(null)
    renderGrid(run({ saveState: 'unsaved', localPath: undefined }))
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument()
  })
})

describe('ResultGrid download', () => {
  it('downloads the cached gallery file', async () => {
    renderGrid(run())
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    await waitFor(() => expect(clicked).toHaveLength(1))
    expect(api.gallery.getImageData).toHaveBeenCalledWith(CACHED)
    expect(clicked[0].download).toBe('forge-42.png')
    expect(clicked[0].getAttribute('href')).toBe('blob:forge/1')
    const blob = (URL.createObjectURL as any).mock.calls[0][0] as Blob
    expect(blob.type).toBe('image/png')
    expect(await readBlob(blob)).toBe('CACHED')
  })

  it('falls back to the main-process copy before the cache exists', async () => {
    renderGrid(run({ saveState: 'saving', localPath: undefined }))
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    await waitFor(() => expect(clicked).toHaveLength(1))
    expect(api.comfyui.fetchImageAsDataUrl).toHaveBeenCalledWith(COMFY_URL)
    const blob = (URL.createObjectURL as any).mock.calls[0][0] as Blob
    expect(await readBlob(blob)).toBe('FROMMAIN')
  })

  it('shows a failure instead of downloading nothing', async () => {
    api.gallery.getImageData.mockResolvedValue({ error: 'File not found' })
    api.comfyui.fetchImageAsDataUrl.mockResolvedValue(null)
    renderGrid(run())
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    const download = screen.getByRole('button', { name: 'Download' })
    await waitFor(() => expect(download).toHaveTextContent('Failed'))
    expect(download).toHaveAccessibleDescription('Could not read this image')
    expect(clicked).toHaveLength(0)
  })
})

describe('dataUrlToBlob', () => {
  it('decodes base64 data URLs and rejects anything else', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,SGk=')!
    expect(blob.type).toBe('image/png')
    expect(await readBlob(blob)).toBe('Hi')
    expect(dataUrlToBlob('local-file://abs/x')).toBeNull()
    expect(dataUrlToBlob('data:text/plain,Hi')).toBeNull()
  })
})
