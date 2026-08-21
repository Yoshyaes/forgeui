import { create } from 'zustand'

export type Tool =
  | 'select'
  | 'pan'
  | 'frame'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'text'
  | 'brush'

interface ToolState {
  activeTool: Tool
  setActiveTool: (tool: Tool) => void
}

export const useToolStore = create<ToolState>((set) => ({
  activeTool: 'select',
  setActiveTool: (tool) => set({ activeTool: tool }),
}))
