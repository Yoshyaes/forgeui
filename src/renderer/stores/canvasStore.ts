import { create } from 'zustand'
import type { Canvas } from 'fabric'

export interface CanvasObject {
  id: string
  type: 'frame' | 'rectangle' | 'ellipse' | 'line' | 'text' | 'group' | 'image'
  name: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  opacity: number
  visible: boolean
  locked: boolean
  zIndex?: number // Layer order (higher = on top) - auto-assigned if not provided
  children?: string[] // for frames/groups
  parentId?: string
  src?: string // for images
}

interface CanvasState {
  objects: Map<string, CanvasObject>
  selectedIds: string[]
  zoom: number
  panX: number
  panY: number
  canvasInstance: Canvas | null
  nextZIndex: number // Track the next available z-index

  // Actions
  addObject: (obj: CanvasObject) => void
  updateObject: (id: string, updates: Partial<CanvasObject>) => void
  deleteObject: (id: string) => void
  setSelection: (ids: string[]) => void
  addToSelection: (id: string) => void
  removeFromSelection: (id: string) => void
  clearSelection: () => void
  clearAll: () => void
  setZoom: (zoom: number) => void
  setPan: (x: number, y: number) => void
  setCanvasInstance: (canvas: Canvas | null) => void

  // Layer ordering
  bringToFront: (id: string) => void
  sendToBack: (id: string) => void
  bringForward: (id: string) => void
  sendBackward: (id: string) => void
  reorderLayer: (id: string, newIndex: number) => void

  // Grouping
  groupObjects: (ids: string[]) => string | null
  ungroupObjects: (groupId: string) => void

  // Computed
  getObjectsArray: () => CanvasObject[]
  getSelectedObjects: () => CanvasObject[]
  getObjectsByZIndex: () => CanvasObject[]
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  objects: new Map(),
  selectedIds: [],
  zoom: 1,
  panX: 0,
  panY: 0,
  canvasInstance: null,
  nextZIndex: 0,

  addObject: (obj) => set((state) => {
    const newObjects = new Map(state.objects)
    // Assign z-index if not provided
    const zIndex = obj.zIndex ?? state.nextZIndex
    newObjects.set(obj.id, { ...obj, zIndex })
    return { objects: newObjects, nextZIndex: Math.max(state.nextZIndex, zIndex) + 1 }
  }),
  
  updateObject: (id, updates) => set((state) => {
    const newObjects = new Map(state.objects)
    const existing = newObjects.get(id)
    if (existing) {
      newObjects.set(id, { ...existing, ...updates })
    }
    return { objects: newObjects }
  }),
  
  deleteObject: (id) => set((state) => {
    const newObjects = new Map(state.objects)
    newObjects.delete(id)
    return { 
      objects: newObjects,
      selectedIds: state.selectedIds.filter(sid => sid !== id)
    }
  }),
  
  setSelection: (ids) => set({ selectedIds: ids }),
  
  addToSelection: (id) => set((state) => ({
    selectedIds: state.selectedIds.includes(id) 
      ? state.selectedIds 
      : [...state.selectedIds, id]
  })),
  
  removeFromSelection: (id) => set((state) => ({
    selectedIds: state.selectedIds.filter(sid => sid !== id)
  })),
  
  clearSelection: () => set({ selectedIds: [] }),

  clearAll: () => set({ objects: new Map(), selectedIds: [], zoom: 1, panX: 0, panY: 0, nextZIndex: 0 }),

  setZoom: (zoom) => set({ zoom: Math.max(0.1, Math.min(10, zoom)) }),

  setPan: (x, y) => set({ panX: x, panY: y }),

  setCanvasInstance: (canvas) => set({ canvasInstance: canvas }),

  // Layer ordering functions
  bringToFront: (id) => set((state) => {
    const obj = state.objects.get(id)
    if (!obj) return state
    const newObjects = new Map(state.objects)
    newObjects.set(id, { ...obj, zIndex: state.nextZIndex })
    return { objects: newObjects, nextZIndex: state.nextZIndex + 1 }
  }),

  sendToBack: (id) => set((state) => {
    const obj = state.objects.get(id)
    if (!obj) return state
    const newObjects = new Map(state.objects)
    // Find the minimum z-index and go below it
    const minZIndex = Math.min(...Array.from(state.objects.values()).map((o) => o.zIndex ?? 0))
    newObjects.set(id, { ...obj, zIndex: minZIndex - 1 })
    return { objects: newObjects }
  }),

  bringForward: (id) => set((state) => {
    const obj = state.objects.get(id)
    if (!obj) return state
    const sortedObjects = Array.from(state.objects.values()).sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    const currentIndex = sortedObjects.findIndex((o) => o.id === id)
    if (currentIndex === sortedObjects.length - 1) return state // Already at top

    const newObjects = new Map(state.objects)
    const nextObj = sortedObjects[currentIndex + 1]
    // Swap z-indices
    newObjects.set(id, { ...obj, zIndex: nextObj.zIndex ?? 0 })
    newObjects.set(nextObj.id, { ...nextObj, zIndex: obj.zIndex ?? 0 })
    return { objects: newObjects }
  }),

  sendBackward: (id) => set((state) => {
    const obj = state.objects.get(id)
    if (!obj) return state
    const sortedObjects = Array.from(state.objects.values()).sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    const currentIndex = sortedObjects.findIndex((o) => o.id === id)
    if (currentIndex === 0) return state // Already at bottom

    const newObjects = new Map(state.objects)
    const prevObj = sortedObjects[currentIndex - 1]
    // Swap z-indices
    newObjects.set(id, { ...obj, zIndex: prevObj.zIndex ?? 0 })
    newObjects.set(prevObj.id, { ...prevObj, zIndex: obj.zIndex ?? 0 })
    return { objects: newObjects }
  }),

  reorderLayer: (id, newIndex) => set((state) => {
    const obj = state.objects.get(id)
    if (!obj) return state
    const sortedObjects = Array.from(state.objects.values()).sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    const currentIndex = sortedObjects.findIndex((o) => o.id === id)
    if (currentIndex === newIndex) return state

    const newObjects = new Map(state.objects)
    // Remove from current position and insert at new position
    sortedObjects.splice(currentIndex, 1)
    sortedObjects.splice(newIndex, 0, obj)
    // Reassign z-indices based on new order
    sortedObjects.forEach((o, i) => {
      newObjects.set(o.id, { ...newObjects.get(o.id)!, zIndex: i })
    })
    return { objects: newObjects, nextZIndex: sortedObjects.length }
  }),

  // Grouping functions
  groupObjects: (ids) => {
    if (ids.length < 2) return null
    const state = get()
    const objectsToGroup = ids
      .map((id) => state.objects.get(id))
      .filter((obj): obj is CanvasObject => obj !== undefined)

    if (objectsToGroup.length < 2) return null

    // Calculate bounding box for the group
    const minX = Math.min(...objectsToGroup.map((o) => o.x))
    const minY = Math.min(...objectsToGroup.map((o) => o.y))
    const maxX = Math.max(...objectsToGroup.map((o) => o.x + o.width))
    const maxY = Math.max(...objectsToGroup.map((o) => o.y + o.height))
    const maxZIndex = Math.max(...objectsToGroup.map((o) => o.zIndex ?? 0))

    const groupId = crypto.randomUUID()
    const group: CanvasObject = {
      id: groupId,
      type: 'group',
      name: 'Group',
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
      rotation: 0,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      zIndex: maxZIndex + 1,
      children: ids,
    }

    set((state) => {
      const newObjects = new Map(state.objects)
      // Add group
      newObjects.set(groupId, group)
      // Update children to reference parent
      ids.forEach((id) => {
        const obj = newObjects.get(id)
        if (obj) {
          newObjects.set(id, { ...obj, parentId: groupId })
        }
      })
      return {
        objects: newObjects,
        selectedIds: [groupId],
        nextZIndex: maxZIndex + 2,
      }
    })

    return groupId
  },

  ungroupObjects: (groupId) => set((state) => {
    const group = state.objects.get(groupId)
    if (!group || group.type !== 'group' || !group.children) return state

    const newObjects = new Map(state.objects)
    // Remove parent reference from children
    group.children.forEach((childId) => {
      const child = newObjects.get(childId)
      if (child) {
        const { parentId, ...rest } = child
        newObjects.set(childId, rest as CanvasObject)
      }
    })
    // Remove the group
    newObjects.delete(groupId)

    return {
      objects: newObjects,
      selectedIds: group.children,
    }
  }),

  getObjectsArray: () => Array.from(get().objects.values()),

  getSelectedObjects: () => {
    const { objects, selectedIds } = get()
    return selectedIds
      .map((id) => objects.get(id))
      .filter((obj): obj is CanvasObject => obj !== undefined)
  },

  getObjectsByZIndex: () => {
    return Array.from(get().objects.values()).sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
  },
}))
