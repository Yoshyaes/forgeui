import { create } from 'zustand'

export type EditMode = 'full' | 'masked'
export type EditProvider = 'comfyui' | 'replicate'
export type EditResultAction = 'replace' | 'add_new' | 'gallery_only'

interface ImageEditState {
  // Edit session state
  isEditing: boolean
  targetImageId: string | null
  targetImageSrc: string | null
  targetImageWidth: number
  targetImageHeight: number

  // Edit mode
  editMode: EditMode

  // Mask state
  maskDataUrl: string | null
  brushSize: number
  brushOpacity: number

  // Prompts
  editPrompt: string
  negativePrompt: string

  // Provider
  provider: EditProvider

  // Processing state
  isProcessing: boolean
  progress: number
  progressMessage: string
  error: string | null

  // Result
  resultImageUrl: string | null
  showResultDialog: boolean

  // Actions
  startEditing: (imageId: string, imageSrc: string, width: number, height: number) => void
  cancelEditing: () => void

  setEditMode: (mode: EditMode) => void

  setMask: (maskDataUrl: string) => void
  clearMask: () => void
  setBrushSize: (size: number) => void
  setBrushOpacity: (opacity: number) => void

  setEditPrompt: (prompt: string) => void
  setNegativePrompt: (prompt: string) => void

  setProvider: (provider: EditProvider) => void

  setProcessing: (isProcessing: boolean, progress?: number, message?: string) => void
  setError: (error: string | null) => void

  setResult: (imageUrl: string) => void
  clearResult: () => void
  closeResultDialog: () => void

  reset: () => void
}

const initialState = {
  isEditing: false,
  targetImageId: null,
  targetImageSrc: null,
  targetImageWidth: 0,
  targetImageHeight: 0,

  editMode: 'full' as EditMode,

  maskDataUrl: null,
  brushSize: 30,
  brushOpacity: 0.5,

  editPrompt: '',
  negativePrompt: '',

  provider: 'comfyui' as EditProvider,

  isProcessing: false,
  progress: 0,
  progressMessage: '',
  error: null,

  resultImageUrl: null,
  showResultDialog: false,
}

export const useImageEditStore = create<ImageEditState>((set, get) => ({
  ...initialState,

  startEditing: (imageId, imageSrc, width, height) => {
    set({
      isEditing: true,
      targetImageId: imageId,
      targetImageSrc: imageSrc,
      targetImageWidth: width,
      targetImageHeight: height,
      // Reset edit state but keep preferences
      maskDataUrl: null,
      editPrompt: '',
      negativePrompt: '',
      error: null,
      resultImageUrl: null,
      showResultDialog: false,
    })
  },

  cancelEditing: () => {
    set({
      isEditing: false,
      targetImageId: null,
      targetImageSrc: null,
      targetImageWidth: 0,
      targetImageHeight: 0,
      maskDataUrl: null,
      editPrompt: '',
      negativePrompt: '',
      isProcessing: false,
      progress: 0,
      progressMessage: '',
      error: null,
      resultImageUrl: null,
      showResultDialog: false,
    })
  },

  setEditMode: (mode) => {
    set({ editMode: mode })
    // Clear mask when switching to full mode
    if (mode === 'full') {
      set({ maskDataUrl: null })
    }
  },

  setMask: (maskDataUrl) => set({ maskDataUrl }),

  clearMask: () => set({ maskDataUrl: null }),

  setBrushSize: (size) => set({ brushSize: Math.max(5, Math.min(100, size)) }),

  setBrushOpacity: (opacity) => set({ brushOpacity: Math.max(0.1, Math.min(1, opacity)) }),

  setEditPrompt: (prompt) => set({ editPrompt: prompt }),

  setNegativePrompt: (prompt) => set({ negativePrompt: prompt }),

  setProvider: (provider) => set({ provider }),

  setProcessing: (isProcessing, progress = 0, message = '') => {
    set({
      isProcessing,
      progress,
      progressMessage: message,
      error: isProcessing ? null : get().error,
    })
  },

  setError: (error) => set({ error, isProcessing: false }),

  setResult: (imageUrl) => {
    set({
      resultImageUrl: imageUrl,
      showResultDialog: true,
      isProcessing: false,
      progress: 100,
      progressMessage: 'Edit complete!',
    })
  },

  clearResult: () => set({ resultImageUrl: null, showResultDialog: false }),

  closeResultDialog: () => set({ showResultDialog: false }),

  reset: () => set(initialState),
}))
