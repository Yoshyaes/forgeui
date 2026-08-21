import { create } from 'zustand'

interface GridState {
  showGrid: boolean
  snapToGrid: boolean
  gridSize: number
  gridColor: string

  // Actions
  toggleGrid: () => void
  toggleSnap: () => void
  setGridSize: (size: number) => void
  setGridColor: (color: string) => void
}

export const useGridStore = create<GridState>((set) => ({
  showGrid: true,
  snapToGrid: true,
  gridSize: 10,
  gridColor: '#333333',

  toggleGrid: () => set((state) => ({ showGrid: !state.showGrid })),
  toggleSnap: () => set((state) => ({ snapToGrid: !state.snapToGrid })),
  setGridSize: (size) => set({ gridSize: Math.max(5, Math.min(100, size)) }),
  setGridColor: (color) => set({ gridColor: color }),
}))

// Utility function to snap a value to grid
export function snapToGrid(value: number, gridSize: number, enabled: boolean): number {
  if (!enabled) return value
  return Math.round(value / gridSize) * gridSize
}
