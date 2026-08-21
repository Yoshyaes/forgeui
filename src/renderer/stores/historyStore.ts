import { create } from 'zustand'
import { CanvasObject, useCanvasStore } from './canvasStore'

export interface HistoryEntry {
  type: 'add' | 'delete' | 'update' | 'multi'
  timestamp: number
  // For add/delete
  objects?: CanvasObject[]
  // For update
  objectId?: string
  previousState?: Partial<CanvasObject>
  newState?: Partial<CanvasObject>
  // For multi (batch operations)
  entries?: HistoryEntry[]
}

interface HistoryState {
  undoStack: HistoryEntry[]
  redoStack: HistoryEntry[]
  maxStackSize: number
  isRecording: boolean

  // Actions
  pushEntry: (entry: Omit<HistoryEntry, 'timestamp'>) => void
  undo: () => void
  redo: () => void
  clear: () => void
  startBatch: () => void
  endBatch: () => void

  // Computed
  canUndo: () => boolean
  canRedo: () => boolean
}

// Batch tracking for grouping multiple operations
let batchEntries: HistoryEntry[] = []
let isBatching = false

export const useHistoryStore = create<HistoryState>((set, get) => ({
  undoStack: [],
  redoStack: [],
  maxStackSize: 50,
  isRecording: true,

  pushEntry: (entry) => {
    if (!get().isRecording) return

    const fullEntry: HistoryEntry = {
      ...entry,
      timestamp: Date.now(),
    }

    if (isBatching) {
      batchEntries.push(fullEntry)
      return
    }

    set((state) => {
      const newStack = [...state.undoStack, fullEntry]
      // Limit stack size
      if (newStack.length > state.maxStackSize) {
        newStack.shift()
      }
      return {
        undoStack: newStack,
        redoStack: [], // Clear redo stack on new action
      }
    })
  },

  undo: () => {
    const { undoStack, isRecording } = get()
    if (undoStack.length === 0) return

    const entry = undoStack[undoStack.length - 1]
    const canvasStore = useCanvasStore.getState()

    // Temporarily disable recording to prevent undo action from being recorded
    set({ isRecording: false })

    try {
      applyUndo(entry, canvasStore)
    } finally {
      set({ isRecording: true })
    }

    set((state) => ({
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, entry],
    }))
  },

  redo: () => {
    const { redoStack } = get()
    if (redoStack.length === 0) return

    const entry = redoStack[redoStack.length - 1]
    const canvasStore = useCanvasStore.getState()

    // Temporarily disable recording
    set({ isRecording: false })

    try {
      applyRedo(entry, canvasStore)
    } finally {
      set({ isRecording: true })
    }

    set((state) => ({
      redoStack: state.redoStack.slice(0, -1),
      undoStack: [...state.undoStack, entry],
    }))
  },

  clear: () => set({ undoStack: [], redoStack: [] }),

  startBatch: () => {
    isBatching = true
    batchEntries = []
  },

  endBatch: () => {
    isBatching = false
    if (batchEntries.length > 0) {
      const batchEntry: HistoryEntry = {
        type: 'multi',
        timestamp: Date.now(),
        entries: [...batchEntries],
      }
      batchEntries = []

      set((state) => {
        const newStack = [...state.undoStack, batchEntry]
        if (newStack.length > state.maxStackSize) {
          newStack.shift()
        }
        return {
          undoStack: newStack,
          redoStack: [],
        }
      })
    }
  },

  canUndo: () => get().undoStack.length > 0,
  canRedo: () => get().redoStack.length > 0,
}))

// Helper functions to apply undo/redo operations
function applyUndo(entry: HistoryEntry, canvasStore: ReturnType<typeof useCanvasStore.getState>) {
  switch (entry.type) {
    case 'add':
      // Undo add = delete
      entry.objects?.forEach((obj) => {
        canvasStore.deleteObject(obj.id)
      })
      break

    case 'delete':
      // Undo delete = add
      entry.objects?.forEach((obj) => {
        canvasStore.addObject(obj)
      })
      break

    case 'update':
      // Undo update = restore previous state
      if (entry.objectId && entry.previousState) {
        canvasStore.updateObject(entry.objectId, entry.previousState)
        syncToFabric(entry.objectId, entry.previousState, canvasStore.canvasInstance)
      }
      break

    case 'multi':
      // Undo batch in reverse order
      entry.entries?.slice().reverse().forEach((e) => applyUndo(e, canvasStore))
      break
  }
}

function applyRedo(entry: HistoryEntry, canvasStore: ReturnType<typeof useCanvasStore.getState>) {
  switch (entry.type) {
    case 'add':
      // Redo add = add
      entry.objects?.forEach((obj) => {
        canvasStore.addObject(obj)
      })
      break

    case 'delete':
      // Redo delete = delete
      entry.objects?.forEach((obj) => {
        canvasStore.deleteObject(obj.id)
      })
      break

    case 'update':
      // Redo update = apply new state
      if (entry.objectId && entry.newState) {
        canvasStore.updateObject(entry.objectId, entry.newState)
        syncToFabric(entry.objectId, entry.newState, canvasStore.canvasInstance)
      }
      break

    case 'multi':
      // Redo batch in original order
      entry.entries?.forEach((e) => applyRedo(e, canvasStore))
      break
  }
}

// Sync store changes to Fabric canvas
function syncToFabric(objectId: string, updates: Partial<CanvasObject>, canvas: any) {
  if (!canvas) return

  const fabricObj = canvas.getObjects().find((o: any) => o.customId === objectId)
  if (!fabricObj) return

  const fabricUpdates: Record<string, any> = {}

  if (updates.x !== undefined) fabricUpdates.left = updates.x
  if (updates.y !== undefined) fabricUpdates.top = updates.y
  if (updates.rotation !== undefined) fabricUpdates.angle = updates.rotation
  if (updates.opacity !== undefined) fabricUpdates.opacity = updates.opacity
  if (updates.fill !== undefined) fabricUpdates.fill = updates.fill
  if (updates.stroke !== undefined) fabricUpdates.stroke = updates.stroke
  if (updates.strokeWidth !== undefined) fabricUpdates.strokeWidth = updates.strokeWidth
  if (updates.visible !== undefined) fabricUpdates.visible = updates.visible

  if (updates.width !== undefined) {
    fabricUpdates.width = updates.width
    fabricUpdates.scaleX = 1
  }
  if (updates.height !== undefined) {
    fabricUpdates.height = updates.height
    fabricUpdates.scaleY = 1
  }

  fabricObj.set(fabricUpdates)
  canvas.renderAll()
}
