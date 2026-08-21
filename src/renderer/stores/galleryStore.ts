import { create } from 'zustand'
import type {
  GeneratedImage,
  GeneratedImageSummary,
  ImageCollection,
  GalleryFilters,
  GallerySortBy,
  GallerySortOrder,
  GalleryStats,
  ImageProvider,
  GenerationMode,
  DeviceSize,
} from '../types/global'

interface GalleryState {
  // Data
  images: GeneratedImageSummary[]
  collections: ImageCollection[]
  stats: GalleryStats | null
  selectedImage: GeneratedImage | null

  // UI state
  isLoading: boolean
  error: string | null
  viewMode: 'grid' | 'list'
  selectedImageIds: string[]
  isModalOpen: boolean

  // Pagination
  total: number
  page: number
  pageSize: number
  hasMore: boolean

  // Filters & Sort
  filters: GalleryFilters
  sortBy: GallerySortBy
  sortOrder: GallerySortOrder

  // Actions
  loadImages: (append?: boolean) => Promise<void>
  loadMore: () => Promise<void>
  refreshImages: () => Promise<void>

  addImage: (image: Omit<GeneratedImage, 'id' | 'timestamp' | 'favorite' | 'tags' | 'collectionId'>) => Promise<GeneratedImage | null>
  updateImage: (id: string, updates: Partial<GeneratedImage>) => Promise<void>
  deleteImage: (id: string) => Promise<void>
  bulkDeleteImages: (ids: string[]) => Promise<void>

  toggleFavorite: (id: string) => Promise<void>
  setFilters: (filters: Partial<GalleryFilters>) => void
  clearFilters: () => void
  setSortBy: (sortBy: GallerySortBy) => void
  setSortOrder: (order: GallerySortOrder) => void
  setViewMode: (mode: 'grid' | 'list') => void

  selectImage: (id: string) => void
  deselectImage: (id: string) => void
  clearSelection: () => void
  toggleSelection: (id: string) => void
  selectAll: () => void

  openModal: (id: string) => Promise<void>
  closeModal: () => void

  loadCollections: () => Promise<void>
  createCollection: (name: string, description?: string, color?: string) => Promise<ImageCollection | null>
  deleteCollection: (id: string) => Promise<void>
  addToCollection: (imageId: string, collectionId: string) => Promise<void>
  removeFromCollection: (imageId: string) => Promise<void>

  loadStats: () => Promise<void>
}

const DEFAULT_PAGE_SIZE = 24

export const useGalleryStore = create<GalleryState>((set, get) => ({
  // Initial state
  images: [],
  collections: [],
  stats: null,
  selectedImage: null,

  isLoading: false,
  error: null,
  viewMode: 'grid',
  selectedImageIds: [],
  isModalOpen: false,

  total: 0,
  page: 0,
  pageSize: DEFAULT_PAGE_SIZE,
  hasMore: true,

  filters: {},
  sortBy: 'timestamp',
  sortOrder: 'desc',

  // Actions
  loadImages: async (append = false) => {
    const state = get()
    if (state.isLoading) return

    set({ isLoading: true, error: null })

    try {
      const result = await window.forgeAPI?.gallery.listImages({
        limit: state.pageSize,
        offset: append ? state.images.length : 0,
        filters: state.filters,
        sortBy: state.sortBy,
        sortOrder: state.sortOrder,
      })

      if (result) {
        set({
          images: append ? [...state.images, ...result.items] : result.items,
          total: result.total,
          hasMore: (append ? state.images.length + result.items.length : result.items.length) < result.total,
          page: append ? state.page + 1 : 0,
          isLoading: false,
        })
      }
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Failed to load images',
        isLoading: false,
      })
    }
  },

  loadMore: async () => {
    const state = get()
    if (!state.hasMore || state.isLoading) return
    await get().loadImages(true)
  },

  refreshImages: async () => {
    set({ page: 0, images: [], hasMore: true })
    await get().loadImages(false)
  },

  addImage: async (imageData) => {
    try {
      const id = crypto.randomUUID()
      const image: GeneratedImage = {
        ...imageData,
        id,
        timestamp: new Date().toISOString(),
        favorite: false,
        tags: [],
        collectionId: null,
      }

      // Cache the image locally (works for both cloud and ComfyUI images)
      if (imageData.imageUrl) {
        try {
          const cacheResult = await window.forgeAPI?.gallery.cacheImage(imageData.imageUrl, id)
          if (cacheResult?.localPath) {
            image.localPath = cacheResult.localPath
            image.thumbnailPath = cacheResult.thumbnailPath
          }
        } catch (err) {
          console.error('Failed to cache image:', err)
          // Continue without caching - image will load from original URL
        }
      }

      const result = await window.forgeAPI?.gallery.addImage(image)

      if (result) {
        // Add to the beginning of the list if sorting by timestamp desc
        const state = get()
        if (state.sortBy === 'timestamp' && state.sortOrder === 'desc') {
          const summary: GeneratedImageSummary = {
            id: result.id,
            prompt: result.prompt,
            provider: result.provider,
            mode: result.mode,
            imageUrl: result.imageUrl,
            localPath: result.localPath,
            thumbnailPath: result.thumbnailPath,
            timestamp: result.timestamp,
            favorite: result.favorite,
            width: result.width,
            height: result.height,
          }
          set({
            images: [summary, ...state.images],
            total: state.total + 1,
          })
        } else {
          // Just refresh to get correct ordering
          await get().refreshImages()
        }

        return result
      }
      return null
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to add image' })
      return null
    }
  },

  updateImage: async (id, updates) => {
    try {
      await window.forgeAPI?.gallery.updateImage(id, updates)

      // Update local state
      set(state => ({
        images: state.images.map(img =>
          img.id === id ? { ...img, ...updates } : img
        ),
        selectedImage: state.selectedImage?.id === id
          ? { ...state.selectedImage, ...updates }
          : state.selectedImage,
      }))
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to update image' })
    }
  },

  deleteImage: async (id) => {
    try {
      await window.forgeAPI?.gallery.deleteImage(id)

      set(state => ({
        images: state.images.filter(img => img.id !== id),
        total: state.total - 1,
        selectedImageIds: state.selectedImageIds.filter(sid => sid !== id),
        isModalOpen: state.selectedImage?.id === id ? false : state.isModalOpen,
        selectedImage: state.selectedImage?.id === id ? null : state.selectedImage,
      }))
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to delete image' })
    }
  },

  bulkDeleteImages: async (ids) => {
    try {
      const count = await window.forgeAPI?.gallery.bulkDelete(ids)

      set(state => ({
        images: state.images.filter(img => !ids.includes(img.id)),
        total: state.total - (count || 0),
        selectedImageIds: [],
      }))
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to delete images' })
    }
  },

  toggleFavorite: async (id) => {
    const state = get()
    const image = state.images.find(img => img.id === id)
    if (!image) return

    await get().updateImage(id, { favorite: !image.favorite })
  },

  setFilters: (newFilters) => {
    set(state => ({ filters: { ...state.filters, ...newFilters } }))
    get().refreshImages()
  },

  clearFilters: () => {
    set({ filters: {} })
    get().refreshImages()
  },

  setSortBy: (sortBy) => {
    set({ sortBy })
    get().refreshImages()
  },

  setSortOrder: (sortOrder) => {
    set({ sortOrder })
    get().refreshImages()
  },

  setViewMode: (viewMode) => {
    set({ viewMode })
  },

  selectImage: (id) => {
    set(state => ({
      selectedImageIds: state.selectedImageIds.includes(id)
        ? state.selectedImageIds
        : [...state.selectedImageIds, id]
    }))
  },

  deselectImage: (id) => {
    set(state => ({
      selectedImageIds: state.selectedImageIds.filter(sid => sid !== id)
    }))
  },

  clearSelection: () => {
    set({ selectedImageIds: [] })
  },

  toggleSelection: (id) => {
    const state = get()
    if (state.selectedImageIds.includes(id)) {
      get().deselectImage(id)
    } else {
      get().selectImage(id)
    }
  },

  selectAll: () => {
    set(state => ({
      selectedImageIds: state.images.map(img => img.id)
    }))
  },

  openModal: async (id) => {
    set({ isLoading: true })
    try {
      const image = await window.forgeAPI?.gallery.getImage(id)
      set({
        selectedImage: image || null,
        isModalOpen: true,
        isLoading: false,
      })
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Failed to load image',
        isLoading: false,
      })
    }
  },

  closeModal: () => {
    set({ isModalOpen: false, selectedImage: null })
  },

  loadCollections: async () => {
    try {
      const collections = await window.forgeAPI?.gallery.listCollections()
      set({ collections: collections || [] })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load collections' })
    }
  },

  createCollection: async (name, description = '', color = '#3b82f6') => {
    try {
      const collection: ImageCollection = {
        id: crypto.randomUUID(),
        name,
        description,
        color,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        coverImageId: null,
        imageCount: 0,
      }

      const result = await window.forgeAPI?.gallery.createCollection(collection)
      if (result) {
        set(state => ({ collections: [...state.collections, result] }))
        return result
      }
      return null
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to create collection' })
      return null
    }
  },

  deleteCollection: async (id) => {
    try {
      await window.forgeAPI?.gallery.deleteCollection(id)
      set(state => ({
        collections: state.collections.filter(c => c.id !== id),
        filters: state.filters.collectionId === id
          ? { ...state.filters, collectionId: undefined }
          : state.filters,
      }))
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to delete collection' })
    }
  },

  addToCollection: async (imageId, collectionId) => {
    await get().updateImage(imageId, { collectionId })
    await get().loadCollections() // Refresh collection counts
  },

  removeFromCollection: async (imageId) => {
    await get().updateImage(imageId, { collectionId: null })
    await get().loadCollections() // Refresh collection counts
  },

  loadStats: async () => {
    try {
      const stats = await window.forgeAPI?.gallery.getStats()
      set({ stats: stats || null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load stats' })
    }
  },
}))

// Re-export types for convenience
export type {
  GeneratedImage,
  GeneratedImageSummary,
  ImageCollection,
  GalleryFilters,
  GallerySortBy,
  GallerySortOrder,
  GalleryStats,
  ImageProvider,
  GenerationMode,
  DeviceSize,
}
