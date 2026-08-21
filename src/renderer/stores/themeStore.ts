import { create } from 'zustand'

export interface ColorToken {
  name: string
  value: string
  category: 'primary' | 'secondary' | 'neutral' | 'success' | 'warning' | 'error' | 'custom'
}

export interface TypographyToken {
  name: string
  fontFamily: string
  fontSize: number
  fontWeight: number
  lineHeight: number
  letterSpacing: number
}

export interface SpacingToken {
  name: string
  value: number
}

export interface Theme {
  id: string
  name: string
  colors: ColorToken[]
  typography: TypographyToken[]
  spacing: SpacingToken[]
  borderRadius: SpacingToken[]
}

interface ThemeState {
  themes: Theme[]
  activeThemeId: string | null

  // Actions
  addTheme: (theme: Theme) => void
  updateTheme: (id: string, updates: Partial<Theme>) => void
  deleteTheme: (id: string) => void
  setActiveTheme: (id: string | null) => void
  duplicateTheme: (id: string) => void

  // Token actions
  addColorToken: (themeId: string, token: ColorToken) => void
  updateColorToken: (themeId: string, tokenName: string, updates: Partial<ColorToken>) => void
  deleteColorToken: (themeId: string, tokenName: string) => void

  addTypographyToken: (themeId: string, token: TypographyToken) => void
  updateTypographyToken: (themeId: string, tokenName: string, updates: Partial<TypographyToken>) => void
  deleteTypographyToken: (themeId: string, tokenName: string) => void

  addSpacingToken: (themeId: string, token: SpacingToken) => void
  updateSpacingToken: (themeId: string, tokenName: string, updates: Partial<SpacingToken>) => void
  deleteSpacingToken: (themeId: string, tokenName: string) => void

  // Computed
  getActiveTheme: () => Theme | null
  getColorByName: (name: string) => string | null
}

// Default theme with common design tokens
const defaultTheme: Theme = {
  id: 'default',
  name: 'Default Theme',
  colors: [
    // Primary
    { name: 'primary-50', value: '#eff6ff', category: 'primary' },
    { name: 'primary-100', value: '#dbeafe', category: 'primary' },
    { name: 'primary-200', value: '#bfdbfe', category: 'primary' },
    { name: 'primary-300', value: '#93c5fd', category: 'primary' },
    { name: 'primary-400', value: '#60a5fa', category: 'primary' },
    { name: 'primary-500', value: '#3b82f6', category: 'primary' },
    { name: 'primary-600', value: '#2563eb', category: 'primary' },
    { name: 'primary-700', value: '#1d4ed8', category: 'primary' },
    { name: 'primary-800', value: '#1e40af', category: 'primary' },
    { name: 'primary-900', value: '#1e3a8a', category: 'primary' },
    // Neutral
    { name: 'neutral-50', value: '#fafafa', category: 'neutral' },
    { name: 'neutral-100', value: '#f5f5f5', category: 'neutral' },
    { name: 'neutral-200', value: '#e5e5e5', category: 'neutral' },
    { name: 'neutral-300', value: '#d4d4d4', category: 'neutral' },
    { name: 'neutral-400', value: '#a3a3a3', category: 'neutral' },
    { name: 'neutral-500', value: '#737373', category: 'neutral' },
    { name: 'neutral-600', value: '#525252', category: 'neutral' },
    { name: 'neutral-700', value: '#404040', category: 'neutral' },
    { name: 'neutral-800', value: '#262626', category: 'neutral' },
    { name: 'neutral-900', value: '#171717', category: 'neutral' },
    // Success
    { name: 'success-500', value: '#22c55e', category: 'success' },
    { name: 'success-600', value: '#16a34a', category: 'success' },
    // Warning
    { name: 'warning-500', value: '#f59e0b', category: 'warning' },
    { name: 'warning-600', value: '#d97706', category: 'warning' },
    // Error
    { name: 'error-500', value: '#ef4444', category: 'error' },
    { name: 'error-600', value: '#dc2626', category: 'error' },
  ],
  typography: [
    { name: 'heading-1', fontFamily: 'Inter', fontSize: 48, fontWeight: 700, lineHeight: 1.2, letterSpacing: -0.02 },
    { name: 'heading-2', fontFamily: 'Inter', fontSize: 36, fontWeight: 700, lineHeight: 1.25, letterSpacing: -0.02 },
    { name: 'heading-3', fontFamily: 'Inter', fontSize: 30, fontWeight: 600, lineHeight: 1.3, letterSpacing: -0.01 },
    { name: 'heading-4', fontFamily: 'Inter', fontSize: 24, fontWeight: 600, lineHeight: 1.35, letterSpacing: 0 },
    { name: 'heading-5', fontFamily: 'Inter', fontSize: 20, fontWeight: 600, lineHeight: 1.4, letterSpacing: 0 },
    { name: 'heading-6', fontFamily: 'Inter', fontSize: 16, fontWeight: 600, lineHeight: 1.5, letterSpacing: 0 },
    { name: 'body-large', fontFamily: 'Inter', fontSize: 18, fontWeight: 400, lineHeight: 1.6, letterSpacing: 0 },
    { name: 'body', fontFamily: 'Inter', fontSize: 16, fontWeight: 400, lineHeight: 1.6, letterSpacing: 0 },
    { name: 'body-small', fontFamily: 'Inter', fontSize: 14, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0 },
    { name: 'caption', fontFamily: 'Inter', fontSize: 12, fontWeight: 400, lineHeight: 1.4, letterSpacing: 0.01 },
    { name: 'button', fontFamily: 'Inter', fontSize: 14, fontWeight: 500, lineHeight: 1, letterSpacing: 0.02 },
  ],
  spacing: [
    { name: 'xs', value: 4 },
    { name: 'sm', value: 8 },
    { name: 'md', value: 16 },
    { name: 'lg', value: 24 },
    { name: 'xl', value: 32 },
    { name: '2xl', value: 48 },
    { name: '3xl', value: 64 },
    { name: '4xl', value: 96 },
  ],
  borderRadius: [
    { name: 'none', value: 0 },
    { name: 'sm', value: 2 },
    { name: 'md', value: 4 },
    { name: 'lg', value: 8 },
    { name: 'xl', value: 12 },
    { name: '2xl', value: 16 },
    { name: 'full', value: 9999 },
  ],
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  themes: [defaultTheme],
  activeThemeId: 'default',

  addTheme: (theme) => set((state) => ({
    themes: [...state.themes, theme],
  })),

  updateTheme: (id, updates) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === id ? { ...t, ...updates } : t
    ),
  })),

  deleteTheme: (id) => set((state) => ({
    themes: state.themes.filter((t) => t.id !== id),
    activeThemeId: state.activeThemeId === id ? null : state.activeThemeId,
  })),

  setActiveTheme: (id) => set({ activeThemeId: id }),

  duplicateTheme: (id) => {
    const theme = get().themes.find((t) => t.id === id)
    if (!theme) return

    const newTheme: Theme = {
      ...theme,
      id: `${theme.id}-${Date.now()}`,
      name: `${theme.name} Copy`,
      colors: [...theme.colors],
      typography: [...theme.typography],
      spacing: [...theme.spacing],
      borderRadius: [...theme.borderRadius],
    }

    set((state) => ({ themes: [...state.themes, newTheme] }))
  },

  // Color token actions
  addColorToken: (themeId, token) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId ? { ...t, colors: [...t.colors, token] } : t
    ),
  })),

  updateColorToken: (themeId, tokenName, updates) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId
        ? {
            ...t,
            colors: t.colors.map((c) =>
              c.name === tokenName ? { ...c, ...updates } : c
            ),
          }
        : t
    ),
  })),

  deleteColorToken: (themeId, tokenName) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId
        ? { ...t, colors: t.colors.filter((c) => c.name !== tokenName) }
        : t
    ),
  })),

  // Typography token actions
  addTypographyToken: (themeId, token) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId ? { ...t, typography: [...t.typography, token] } : t
    ),
  })),

  updateTypographyToken: (themeId, tokenName, updates) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId
        ? {
            ...t,
            typography: t.typography.map((ty) =>
              ty.name === tokenName ? { ...ty, ...updates } : ty
            ),
          }
        : t
    ),
  })),

  deleteTypographyToken: (themeId, tokenName) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId
        ? { ...t, typography: t.typography.filter((ty) => ty.name !== tokenName) }
        : t
    ),
  })),

  // Spacing token actions
  addSpacingToken: (themeId, token) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId ? { ...t, spacing: [...t.spacing, token] } : t
    ),
  })),

  updateSpacingToken: (themeId, tokenName, updates) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId
        ? {
            ...t,
            spacing: t.spacing.map((s) =>
              s.name === tokenName ? { ...s, ...updates } : s
            ),
          }
        : t
    ),
  })),

  deleteSpacingToken: (themeId, tokenName) => set((state) => ({
    themes: state.themes.map((t) =>
      t.id === themeId
        ? { ...t, spacing: t.spacing.filter((s) => s.name !== tokenName) }
        : t
    ),
  })),

  // Computed
  getActiveTheme: () => {
    const { themes, activeThemeId } = get()
    return themes.find((t) => t.id === activeThemeId) || null
  },

  getColorByName: (name) => {
    const theme = get().getActiveTheme()
    if (!theme) return null
    const token = theme.colors.find((c) => c.name === name)
    return token?.value || null
  },
}))
