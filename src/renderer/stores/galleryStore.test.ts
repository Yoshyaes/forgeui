import { describe, it, expect, beforeEach } from 'vitest'
import { useGalleryStore } from './galleryStore'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../test/mocks/forgeAPI'

let api: ForgeAPIMock
const store = () => useGalleryStore.getState()

function summary(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    prompt: `prompt ${id}`,
    provider: 'comfyui',
    mode: 'creative',
    imageUrl: `http://img/${id}`,
    timestamp: '2026-01-01T00:00:00.000Z',
    favorite: false,
    width: 512,
    height: 512,
    ...overrides,
  }
}

beforeEach(() => {
  api = installForgeAPIMock()
  useGalleryStore.setState({
    images: [],
    collections: [],
    stats: null,
    selectedImage: null,
    isLoading: false,
    error: null,
    selectedImageIds: [],
    isModalOpen: false,
    total: 0,
    page: 0,
    hasMore: true,
    filters: {},
    sortBy: 'timestamp',
    sortOrder: 'desc',
  })
})

describe('loadImages', () => {
  it('requests the first page with current paging/filter/sort and stores results', async () => {
    api.gallery.listImages.mockResolvedValue({ items: [summary('a'), summary('b')], total: 5 })
    await store().loadImages()

    expect(api.gallery.listImages).toHaveBeenCalledWith({
      limit: 24,
      offset: 0,
      filters: {},
      sortBy: 'timestamp',
      sortOrder: 'desc',
    })
    expect(store().images.map((i) => i.id)).toEqual(['a', 'b'])
    expect(store().total).toBe(5)
    expect(store().hasMore).toBe(true) // 2 < 5
    expect(store().isLoading).toBe(false)
  })

  it('appends and offsets by the current image count', async () => {
    useGalleryStore.setState({ images: [summary('a')] as never, total: 5 })
    api.gallery.listImages.mockResolvedValue({ items: [summary('b')], total: 5 })

    await store().loadImages(true)

    expect(api.gallery.listImages).toHaveBeenCalledWith(expect.objectContaining({ offset: 1 }))
    expect(store().images.map((i) => i.id)).toEqual(['a', 'b'])
    expect(store().page).toBe(1)
  })

  it('records an error and clears loading when the IPC call rejects', async () => {
    api.gallery.listImages.mockRejectedValue(new Error('boom'))
    await store().loadImages()
    expect(store().error).toBe('boom')
    expect(store().isLoading).toBe(false)
  })

  it('marks hasMore false once everything is loaded', async () => {
    api.gallery.listImages.mockResolvedValue({ items: [summary('a'), summary('b')], total: 2 })
    await store().loadImages()
    expect(store().hasMore).toBe(false)
  })
})

describe('loadMore', () => {
  it('does nothing when there is nothing more to load', async () => {
    useGalleryStore.setState({ hasMore: false })
    await store().loadMore()
    expect(api.gallery.listImages).not.toHaveBeenCalled()
  })
})

describe('addImage', () => {
  it('caches the image, persists it, and prepends a summary when sorted newest-first', async () => {
    api.gallery.cacheImage.mockResolvedValue({ localPath: '/cache/x.png', thumbnailPath: '/cache/x.webp' })

    const result = await store().addImage({
      prompt: 'a cat',
      negativePrompt: '',
      provider: 'comfyui',
      mode: 'creative',
      deviceSize: 'desktop',
      width: 512,
      height: 512,
      imageUrl: 'http://img/new',
      cost: null,
    } as never)

    expect(result).not.toBeNull()
    // cached with the generated id, then persisted
    expect(api.gallery.cacheImage).toHaveBeenCalledWith('http://img/new', result!.id)
    expect(api.gallery.addImage).toHaveBeenCalledTimes(1)
    expect(result!.localPath).toBe('/cache/x.png')
    // prepended to the list
    expect(store().images[0].id).toBe(result!.id)
    expect(store().total).toBe(1)
  })
})

describe('deleteImage', () => {
  it('removes the image locally and decrements the total', async () => {
    useGalleryStore.setState({ images: [summary('a'), summary('b')] as never, total: 2 })
    await store().deleteImage('a')
    expect(api.gallery.deleteImage).toHaveBeenCalledWith('a')
    expect(store().images.map((i) => i.id)).toEqual(['b'])
    expect(store().total).toBe(1)
  })
})

describe('bulkDeleteImages', () => {
  it('removes the deleted ids and subtracts the returned count', async () => {
    useGalleryStore.setState({ images: [summary('a'), summary('b'), summary('c')] as never, total: 3 })
    api.gallery.bulkDelete.mockResolvedValue(2)
    await store().bulkDeleteImages(['a', 'b'])
    expect(store().images.map((i) => i.id)).toEqual(['c'])
    expect(store().total).toBe(1)
    expect(store().selectedImageIds).toEqual([])
  })
})

describe('toggleFavorite', () => {
  it('flips favorite via updateImage', async () => {
    useGalleryStore.setState({ images: [summary('a', { favorite: false })] as never })
    await store().toggleFavorite('a')
    expect(api.gallery.updateImage).toHaveBeenCalledWith('a', { favorite: true })
    expect(store().images[0].favorite).toBe(true)
  })
})

describe('setFilters', () => {
  it('merges filters and refreshes from the backend', async () => {
    api.gallery.listImages.mockResolvedValue({ items: [], total: 0 })
    store().setFilters({ search: 'cat' })
    expect(store().filters.search).toBe('cat')
    // refreshImages → loadImages(false)
    expect(api.gallery.listImages).toHaveBeenCalled()
  })
})

describe('collections + stats', () => {
  it('creates a collection and appends it', async () => {
    const created = await store().createCollection('Favorites', 'desc', '#000000')
    expect(created?.name).toBe('Favorites')
    expect(store().collections.map((c) => c.name)).toContain('Favorites')
    expect(api.gallery.createCollection).toHaveBeenCalled()
  })

  it('loads stats', async () => {
    api.gallery.getStats.mockResolvedValue({ total: 7, byProvider: {}, byMode: {}, totalCost: 1.5, favorites: 2 })
    await store().loadStats()
    expect(store().stats?.total).toBe(7)
  })
})
