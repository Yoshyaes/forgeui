import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { installForgeAPIMock } from '../../../../../test/mocks/forgeAPI'
import { toLocalFileUrl } from '../../../../shared/localFileUrl'
import { PreviewImage } from './PreviewImage'

const COMFY_URL = 'http://127.0.0.1:8000/view?filename=ForgeUI_studio_00050_.png&subfolder=&type=output'
const CACHED = 'C:\\Users\\me\\AppData\\Roaming\\forgeui\\images\\abc.png'
let fetchImageAsDataUrl: ReturnType<typeof vi.fn>
// jsdom really loads <img> sources here (node-canvas is installed): this 1x1 PNG decodes,
// while local-file: URLs and junk data URLs fail on their own, like a real failure would.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const JUNK = 'data:image/png;base64,Tk9UQVBORw=='

beforeEach(() => {
  const api = installForgeAPIMock() as any
  fetchImageAsDataUrl = vi.fn().mockResolvedValue(PNG)
  api.comfyui.fetchImageAsDataUrl = fetchImageAsDataUrl
})

const img = () => screen.getByRole('img', { name: 'preview' })

describe('PreviewImage', () => {
  it('shows the cached file through local-file when it exists, without touching ComfyUI', () => {
    render(<PreviewImage url={COMFY_URL} localPath={CACHED} alt="preview" />)
    expect(img()).toHaveAttribute('src', toLocalFileUrl(CACHED))
    expect(fetchImageAsDataUrl).not.toHaveBeenCalled()
  })

  it('never points the renderer at the ComfyUI URL: it fetches it through the main process', async () => {
    render(<PreviewImage url={COMFY_URL} alt="preview" />)
    await waitFor(() => expect(img()).toHaveAttribute('src', PNG))
    expect(fetchImageAsDataUrl).toHaveBeenCalledWith(COMFY_URL)
    expect(document.querySelector(`img[src="${COMFY_URL}"]`)).toBeNull()
  })

  it('switches to the cached file once the gallery has saved it', async () => {
    const { rerender } = render(<PreviewImage url={COMFY_URL} alt="preview" />)
    await waitFor(() => expect(img()).toHaveAttribute('src', PNG))
    rerender(<PreviewImage url={COMFY_URL} localPath={CACHED} alt="preview" />)
    expect(img()).toHaveAttribute('src', toLocalFileUrl(CACHED))
  })

  it('retries once against the original when the cached file fails to load', async () => {
    render(<PreviewImage url={COMFY_URL} localPath={CACHED} alt="preview" />)
    fireEvent.error(img())
    await waitFor(() => expect(img()).toHaveAttribute('src', PNG))
    expect(fetchImageAsDataUrl).toHaveBeenCalledTimes(1)
  })

  it('tries the cached file when it arrives after the original already failed', async () => {
    fetchImageAsDataUrl.mockResolvedValue(null)
    const { rerender } = render(<PreviewImage url={COMFY_URL} alt="preview" />)
    await screen.findByText('Preview unavailable')
    rerender(<PreviewImage url={COMFY_URL} localPath={CACHED} alt="preview" />)
    expect(img()).toHaveAttribute('src', toLocalFileUrl(CACHED))
  })

  it('shows a clear unavailable state when both sources fail, and stops retrying', async () => {
    fetchImageAsDataUrl.mockResolvedValue(JUNK)
    render(<PreviewImage url={COMFY_URL} localPath={CACHED} alt="preview" unavailableText="Preview unavailable, image saved to gallery" />)
    fireEvent.error(img()) // the cached file fails, then the main-process copy fails to decode
    expect(await screen.findByText('Preview unavailable, image saved to gallery')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'preview' })).toBeNull()
    await act(async () => {})
    expect(fetchImageAsDataUrl).toHaveBeenCalledTimes(1)
  })

  it('treats a failed main-process fetch as a failed source', async () => {
    fetchImageAsDataUrl.mockRejectedValue(new Error('ipc down'))
    render(<PreviewImage url={COMFY_URL} alt="preview" />)
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument()
  })

  it('uses data URLs directly', () => {
    render(<PreviewImage url="data:image/png;base64,INLINE" alt="preview" />)
    expect(img()).toHaveAttribute('src', 'data:image/png;base64,INLINE')
    expect(fetchImageAsDataUrl).not.toHaveBeenCalled()
  })
})
