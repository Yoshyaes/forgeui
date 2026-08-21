import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { GeneratedImageSummary } from '../../stores'
import { useGalleryStore } from '../../stores/galleryStore'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../../test/mocks/forgeAPI'

// UpscaleDialog pulls in heavy AI deps and is only shown in the grid hover state.
vi.mock('../ai/UpscaleDialog', () => ({ UpscaleDialog: () => null }))

import { ImageCard } from './ImageCard'

let api: ForgeAPIMock
const store = () => useGalleryStore.getState()

const image: GeneratedImageSummary = {
  id: 'img-1',
  prompt: 'a cat',
  provider: 'comfyui',
  mode: 'creative',
  imageUrl: 'http://img/x.png',
  timestamp: '2026-01-01T00:00:00.000Z',
  favorite: false,
  width: 512,
  height: 512,
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  api = installForgeAPIMock()
  useGalleryStore.setState({ images: [], selectedImageIds: [], isModalOpen: false, selectedImage: null, total: 0 })
})

describe('ImageCard (list variant)', () => {
  it('renders the prompt, provider label, and dimensions', () => {
    render(<ImageCard image={image} variant="list" />)
    expect(screen.getByText('a cat')).toBeInTheDocument()
    expect(screen.getByText('ComfyUI')).toBeInTheDocument()
    expect(screen.getByText('512x512')).toBeInTheDocument()
  })

  it('toggles favorite through the gallery store', async () => {
    useGalleryStore.setState({ images: [image] }) // toggleFavorite looks the image up in the store
    render(<ImageCard image={image} variant="list" />)

    const [favoriteButton] = screen.getAllByRole('button') // [favorite, copy, delete]
    fireEvent.click(favoriteButton)

    await waitFor(() => expect(api.gallery.updateImage).toHaveBeenCalledWith('img-1', { favorite: true }))
  })

  it('copies the prompt to the clipboard', () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    render(<ImageCard image={image} variant="list" />)
    fireEvent.click(screen.getByTitle('Copy prompt'))
    expect(writeText).toHaveBeenCalledWith('a cat')
  })

  it('deletes after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<ImageCard image={image} variant="list" />)
    fireEvent.click(screen.getByTitle('Delete'))
    await waitFor(() => expect(api.gallery.deleteImage).toHaveBeenCalledWith('img-1'))
  })

  it('does not delete when the confirmation is dismissed', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<ImageCard image={image} variant="list" />)
    fireEvent.click(screen.getByTitle('Delete'))
    expect(api.gallery.deleteImage).not.toHaveBeenCalled()
  })

  it('ctrl-click toggles selection instead of opening the modal', () => {
    const { container } = render(<ImageCard image={image} variant="list" />)
    fireEvent.click(container.firstChild as HTMLElement, { ctrlKey: true })
    expect(store().selectedImageIds).toContain('img-1')
    expect(store().isModalOpen).toBe(false)
  })

  it('plain click opens the image modal', async () => {
    const { container } = render(<ImageCard image={image} variant="list" />)
    fireEvent.click(container.firstChild as HTMLElement)
    await waitFor(() => expect(store().isModalOpen).toBe(true))
    expect(api.gallery.getImage).toHaveBeenCalledWith('img-1')
  })
})
