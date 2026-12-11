import { create } from 'zustand'
import type { ComfyHealth } from '../../shared/comfyHealth'

const COMFY_UNREACHABLE = 'ComfyUI is not reachable'

interface ConnectionState {
  ollamaConnected: boolean
  ollamaModel: string | null
  comfyuiConnected: boolean
  comfyuiError: string | null
  /** Where ComfyUI answered, from the main process's health monitor. */
  comfyuiUrl: string | null
  lastCheckTime: number | null

  setOllamaConnection: (connected: boolean, model?: string | null) => void
  setComfyuiConnection: (connected: boolean, error?: string | null) => void
  /** Applies a health report pushed (or returned) by the main process. */
  applyComfyHealth: (health: ComfyHealth) => void
  checkOllama: () => Promise<void>
  /** Checks Ollama and ComfyUI now. ComfyUI goes through the health monitor when it is there. */
  checkConnections: () => Promise<void>
}

export const useConnectionStore = create<ConnectionState>((set, get) => ({
  ollamaConnected: false,
  ollamaModel: null,
  comfyuiConnected: false,
  comfyuiError: null,
  comfyuiUrl: null,
  lastCheckTime: null,

  setOllamaConnection: (connected, model = null) => set({
    ollamaConnected: connected,
    ollamaModel: model
  }),

  setComfyuiConnection: (connected, error = null) => set({
    comfyuiConnected: connected,
    comfyuiError: error
  }),

  applyComfyHealth: (health) => {
    if (!health || typeof health.connected !== 'boolean') return
    set({
      comfyuiConnected: health.connected,
      comfyuiError: health.connected ? null : COMFY_UNREACHABLE,
      comfyuiUrl: health.connected ? health.url ?? null : null,
    })
  },

  checkOllama: async () => {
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
  },

  checkConnections: async () => {
    set({ lastCheckTime: Date.now() })
    await get().checkOllama()

    // Check ComfyUI connection
    try {
      const api = window.forgeAPI?.comfyui
      if (api?.checkHealth) {
        get().applyComfyHealth(await api.checkHealth())
      } else if (api?.checkConnection) {
        const result = await api.checkConnection()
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
