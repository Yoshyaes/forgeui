import { create } from 'zustand'
import type {
  GeneratedVideo,
  GeneratedVideoSummary,
  VideoFilters,
  VideoGenerationProgress,
} from '../types/global'

interface VideoState {
  // Data
  videos: GeneratedVideoSummary[]
  selectedVideo: GeneratedVideo | null
  total: number
  isLoading: boolean
  error: string | null

  // Generation state
  isGenerating: boolean
  currentProgress: VideoGenerationProgress | null
  lastGeneratedId: string | null

  // UI state
  viewMode: 'grid' | 'list'
  isModalOpen: boolean
  filters: VideoFilters
  initImageForVideo: string | null  // base64 PNG set by "Animate" button

  // Actions
  loadVideos: () => Promise<void>
  refreshVideos: () => Promise<void>
  deleteVideo: (id: string) => Promise<void>
  toggleFavorite: (id: string) => Promise<void>
  openModal: (id: string) => Promise<void>
  closeModal: () => void
  setFilters: (filters: Partial<VideoFilters>) => void
  clearFilters: () => void
  setIsGenerating: (v: boolean) => void
  setProgress: (p: VideoGenerationProgress | null) => void
  addVideo: (video: GeneratedVideoSummary) => void
  setInitImageForVideo: (base64: string | null) => void
  setViewMode: (mode: 'grid' | 'list') => void
}

export const useVideoStore = create<VideoState>((set, get) => ({
  videos: [],
  selectedVideo: null,
  total: 0,
  isLoading: false,
  error: null,
  isGenerating: false,
  currentProgress: null,
  lastGeneratedId: null,
  viewMode: 'grid',
  isModalOpen: false,
  filters: {},
  initImageForVideo: null,

  loadVideos: async () => {
    set({ isLoading: true, error: null })
    try {
      const { filters } = get()
      const result = await window.forgeAPI?.video.getVideos({ filters })
      if (result) {
        set({ videos: result.items, total: result.total })
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to load videos' })
    } finally {
      set({ isLoading: false })
    }
  },

  refreshVideos: async () => {
    return get().loadVideos()
  },

  deleteVideo: async (id: string) => {
    await window.forgeAPI?.video.deleteVideo(id)
    set(state => ({
      videos: state.videos.filter(v => v.id !== id),
      total: state.total - 1,
    }))
  },

  toggleFavorite: async (id: string) => {
    const video = get().videos.find(v => v.id === id)
    if (!video) return
    const newFavorite = !video.favorite
    await window.forgeAPI?.video.updateVideo(id, { favorite: newFavorite })
    set(state => ({
      videos: state.videos.map(v => v.id === id ? { ...v, favorite: newFavorite } : v),
    }))
    if (get().selectedVideo?.id === id) {
      set(state => ({
        selectedVideo: state.selectedVideo ? { ...state.selectedVideo, favorite: newFavorite } : null,
      }))
    }
  },

  openModal: async (id: string) => {
    const full = await window.forgeAPI?.video.getVideo(id)
    if (full) {
      set({ selectedVideo: full, isModalOpen: true })
    }
  },

  closeModal: () => set({ selectedVideo: null, isModalOpen: false }),

  setFilters: (filters: Partial<VideoFilters>) => {
    set(state => ({ filters: { ...state.filters, ...filters } }))
    get().loadVideos()
  },

  clearFilters: () => {
    set({ filters: {} })
    get().loadVideos()
  },

  setIsGenerating: (v: boolean) => set({ isGenerating: v }),

  setProgress: (p: VideoGenerationProgress | null) => set({ currentProgress: p }),

  addVideo: (video: GeneratedVideoSummary) => {
    set(state => ({
      videos: [video, ...state.videos],
      total: state.total + 1,
      lastGeneratedId: video.id,
    }))
  },

  setInitImageForVideo: (base64: string | null) => set({ initImageForVideo: base64 }),

  setViewMode: (mode: 'grid' | 'list') => set({ viewMode: mode }),
}))
