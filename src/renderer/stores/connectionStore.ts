import { create } from 'zustand'

interface ConnectionState {
  ollamaConnected: boolean
  ollamaModel: string | null
  comfyuiConnected: boolean
  comfyuiError: string | null
  lastCheckTime: number | null

  setOllamaConnection: (connected: boolean, model?: string | null) => void
  setComfyuiConnection: (connected: boolean, error?: string | null) => void
  checkConnections: () => Promise<void>
}

export const useConnectionStore = create<ConnectionState>((set) => ({
  ollamaConnected: false,
  ollamaModel: null,
  comfyuiConnected: false,
  comfyuiError: null,
  lastCheckTime: null,

  setOllamaConnection: (connected, model = null) => set({
    ollamaConnected: connected,
    ollamaModel: model
  }),

  setComfyuiConnection: (connected, error = null) => set({
    comfyuiConnected: connected,
    comfyuiError: error
  }),

  checkConnections: async () => {
    const checkTime = Date.now()
    set({ lastCheckTime: checkTime })

    // Check Ollama connection
    try {
      if (window.forgeAPI?.ollama?.checkConnection) {
        const result = await window.forgeAPI.ollama.checkConnection()
        set({
          ollamaConnected: result.connected,
          ollamaModel: result.model || null
        })
      }
    } catch (e) {
      set({ ollamaConnected: false, ollamaModel: null })
    }

    // Check ComfyUI connection
    try {
      if (window.forgeAPI?.comfyui?.checkConnection) {
        const result = await window.forgeAPI.comfyui.checkConnection()
        set({
          comfyuiConnected: result.connected,
          comfyuiError: result.error || null
        })
      }
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error'
      set({ comfyuiConnected: false, comfyuiError: errorMsg })
    }
  },
}))
