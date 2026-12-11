import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type LeftSidebarTab = 'layers' | 'ai' | 'library' | 'smart' | 'tokens' | 'assets'
export type RightSidebarTab = 'design' | 'ai' | 'generate' | 'gameassets' | 'gallery' | 'video' | 'sketch' | 'code' | 'keys' | 'usage'

interface UIState {
  // Panel visibility
  leftSidebarVisible: boolean
  rightSidebarVisible: boolean
  statusBarVisible: boolean

  // Active tabs (for focusing)
  leftSidebarTab: LeftSidebarTab
  rightSidebarTab: RightSidebarTab

  // Dialogs
  preferencesOpen: boolean
  keyboardShortcutsOpen: boolean
  aboutOpen: boolean

  // Actions - Panel visibility
  toggleLeftSidebar: () => void
  toggleRightSidebar: () => void
  toggleStatusBar: () => void
  setLeftSidebarVisible: (visible: boolean) => void
  setRightSidebarVisible: (visible: boolean) => void
  setStatusBarVisible: (visible: boolean) => void

  // Actions - Tab focus
  setLeftSidebarTab: (tab: LeftSidebarTab) => void
  setRightSidebarTab: (tab: RightSidebarTab) => void
  focusLeftSidebarTab: (tab: LeftSidebarTab) => void
  focusRightSidebarTab: (tab: RightSidebarTab) => void

  // Actions - Dialogs
  openPreferences: () => void
  closePreferences: () => void
  openKeyboardShortcuts: () => void
  closeKeyboardShortcuts: () => void
  openAbout: () => void
  closeAbout: () => void

  // Actions - Layout
  resetLayout: () => void
}

const defaultState = {
  leftSidebarVisible: true,
  rightSidebarVisible: true,
  statusBarVisible: true,
  leftSidebarTab: 'layers' as LeftSidebarTab,
  rightSidebarTab: 'design' as RightSidebarTab,
  preferencesOpen: false,
  keyboardShortcutsOpen: false,
  aboutOpen: false,
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      ...defaultState,

      // Panel visibility toggles
      toggleLeftSidebar: () => set((state) => ({ leftSidebarVisible: !state.leftSidebarVisible })),
      toggleRightSidebar: () => set((state) => ({ rightSidebarVisible: !state.rightSidebarVisible })),
      toggleStatusBar: () => set((state) => ({ statusBarVisible: !state.statusBarVisible })),

      setLeftSidebarVisible: (visible) => set({ leftSidebarVisible: visible }),
      setRightSidebarVisible: (visible) => set({ rightSidebarVisible: visible }),
      setStatusBarVisible: (visible) => set({ statusBarVisible: visible }),

      // Tab management
      setLeftSidebarTab: (tab) => set({ leftSidebarTab: tab }),
      setRightSidebarTab: (tab) => set({ rightSidebarTab: tab }),

      // Focus panel and switch to tab
      focusLeftSidebarTab: (tab) => set({ leftSidebarVisible: true, leftSidebarTab: tab }),
      focusRightSidebarTab: (tab) => set({ rightSidebarVisible: true, rightSidebarTab: tab }),

      // Dialog controls
      openPreferences: () => set({ preferencesOpen: true }),
      closePreferences: () => set({ preferencesOpen: false }),
      openKeyboardShortcuts: () => set({ keyboardShortcutsOpen: true }),
      closeKeyboardShortcuts: () => set({ keyboardShortcutsOpen: false }),
      openAbout: () => set({ aboutOpen: true }),
      closeAbout: () => set({ aboutOpen: false }),

      // Reset to defaults
      resetLayout: () => set({
        leftSidebarVisible: true,
        rightSidebarVisible: true,
        statusBarVisible: true,
        leftSidebarTab: 'layers',
        rightSidebarTab: 'design',
      }),
    }),
    {
      name: 'forgeui-ui-state',
      partialize: (state) => ({
        leftSidebarVisible: state.leftSidebarVisible,
        rightSidebarVisible: state.rightSidebarVisible,
        statusBarVisible: state.statusBarVisible,
        leftSidebarTab: state.leftSidebarTab,
        rightSidebarTab: state.rightSidebarTab,
      }),
    }
  )
)
