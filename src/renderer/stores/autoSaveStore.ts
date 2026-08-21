import { create } from 'zustand'

export type AutoSaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

interface AutoSaveState {
  // Configuration
  isEnabled: boolean
  intervalMs: number

  // Status
  lastAutoSave: Date | null
  nextScheduledSave: Date | null
  saveInProgress: boolean
  status: AutoSaveStatus
  lastError: string | null

  // Internal timer reference (stored outside Zustand for cleanup)
  _timerId: NodeJS.Timeout | null

  // Actions - Configuration
  setEnabled: (enabled: boolean) => void
  setInterval: (ms: number) => void

  // Actions - Status updates
  setStatus: (status: AutoSaveStatus) => void
  setSaveInProgress: (inProgress: boolean) => void
  setLastAutoSave: (date: Date) => void
  setLastError: (error: string | null) => void
  markPending: () => void
  markSaving: () => void
  markSaved: () => void
  markError: (error: string) => void

  // Actions - Timer management
  scheduleNextSave: (delayMs?: number) => void
  cancelScheduledSave: () => void

  // Actions - Reset
  reset: () => void
}

const DEFAULT_INTERVAL = 30000 // 30 seconds

export const useAutoSaveStore = create<AutoSaveState>((set, get) => ({
  isEnabled: true,
  intervalMs: DEFAULT_INTERVAL,
  lastAutoSave: null,
  nextScheduledSave: null,
  saveInProgress: false,
  status: 'idle',
  lastError: null,
  _timerId: null,

  setEnabled: (enabled) => {
    set({ isEnabled: enabled })
    if (!enabled) {
      get().cancelScheduledSave()
      set({ status: 'idle' })
    }
  },

  setInterval: (ms) => {
    set({ intervalMs: Math.max(5000, ms) }) // Minimum 5 seconds
  },

  setStatus: (status) => set({ status }),

  setSaveInProgress: (inProgress) => set({ saveInProgress: inProgress }),

  setLastAutoSave: (date) => set({ lastAutoSave: date }),

  setLastError: (error) => set({ lastError: error }),

  markPending: () => {
    const { isEnabled, status } = get()
    if (isEnabled && status !== 'saving') {
      set({ status: 'pending' })
    }
  },

  markSaving: () => {
    set({
      status: 'saving',
      saveInProgress: true,
      lastError: null
    })
  },

  markSaved: () => {
    const now = new Date()
    set({
      status: 'saved',
      saveInProgress: false,
      lastAutoSave: now,
      lastError: null
    })
  },

  markError: (error) => {
    set({
      status: 'error',
      saveInProgress: false,
      lastError: error
    })
  },

  scheduleNextSave: (delayMs) => {
    const { isEnabled, intervalMs, _timerId } = get()

    // Clear any existing timer
    if (_timerId) {
      clearTimeout(_timerId)
    }

    if (!isEnabled) return

    const delay = delayMs ?? intervalMs
    const nextSave = new Date(Date.now() + delay)

    // Note: The actual save is triggered by useAutoSave hook
    // This just tracks when the next save should happen
    set({
      nextScheduledSave: nextSave,
      status: 'pending'
    })
  },

  cancelScheduledSave: () => {
    const { _timerId } = get()
    if (_timerId) {
      clearTimeout(_timerId)
    }
    set({
      _timerId: null,
      nextScheduledSave: null
    })
  },

  reset: () => {
    get().cancelScheduledSave()
    set({
      lastAutoSave: null,
      nextScheduledSave: null,
      saveInProgress: false,
      status: 'idle',
      lastError: null
    })
  }
}))
