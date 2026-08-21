import { create } from 'zustand'

export type AssetType = 'image' | 'icon' | 'font'

export interface Asset {
  id: string
  name: string
  type: AssetType
  url: string // Local file path or data URL
  thumbnail?: string
  tags: string[]
  folder?: string
  createdAt: number
  size?: number // File size in bytes
  dimensions?: { width: number; height: number }
}

export interface AssetFolder {
  id: string
  name: string
  parentId?: string
}

// Built-in icon libraries
export interface IconLibrary {
  id: string
  name: string
  icons: IconDefinition[]
}

export interface IconDefinition {
  name: string
  svg: string
  tags: string[]
}

interface AssetState {
  assets: Map<string, Asset>
  folders: Map<string, AssetFolder>
  selectedAssetIds: string[]
  activeFolder: string | null
  searchQuery: string
  filterType: AssetType | 'all'

  // Actions
  addAsset: (asset: Asset) => void
  updateAsset: (id: string, updates: Partial<Asset>) => void
  deleteAsset: (id: string) => void
  bulkDeleteAssets: (ids: string[]) => void

  addFolder: (folder: AssetFolder) => void
  updateFolder: (id: string, updates: Partial<AssetFolder>) => void
  deleteFolder: (id: string) => void

  setSelectedAssets: (ids: string[]) => void
  setActiveFolder: (folderId: string | null) => void
  setSearchQuery: (query: string) => void
  setFilterType: (type: AssetType | 'all') => void

  // Computed
  getAssets: () => Asset[]
  getFilteredAssets: () => Asset[]
  getAssetsByFolder: (folderId: string | null) => Asset[]
  getFolders: () => AssetFolder[]
  getRootFolders: () => AssetFolder[]
  getChildFolders: (parentId: string) => AssetFolder[]
}

// Default icon library with common icons
const defaultIcons: IconDefinition[] = [
  {
    name: 'arrow-left',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>',
    tags: ['navigation', 'direction'],
  },
  {
    name: 'arrow-right',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    tags: ['navigation', 'direction'],
  },
  {
    name: 'check',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    tags: ['action', 'success'],
  },
  {
    name: 'x',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    tags: ['action', 'close'],
  },
  {
    name: 'plus',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
    tags: ['action', 'add'],
  },
  {
    name: 'minus',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>',
    tags: ['action', 'remove'],
  },
  {
    name: 'search',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    tags: ['action', 'find'],
  },
  {
    name: 'menu',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>',
    tags: ['navigation', 'hamburger'],
  },
  {
    name: 'home',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    tags: ['navigation', 'house'],
  },
  {
    name: 'settings',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    tags: ['action', 'cog', 'gear'],
  },
  {
    name: 'user',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    tags: ['account', 'person', 'profile'],
  },
  {
    name: 'heart',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
    tags: ['favorite', 'like', 'love'],
  },
  {
    name: 'star',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    tags: ['favorite', 'rating'],
  },
  {
    name: 'bell',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    tags: ['notification', 'alert'],
  },
  {
    name: 'mail',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
    tags: ['email', 'message'],
  },
  {
    name: 'calendar',
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>',
    tags: ['date', 'schedule', 'event'],
  },
]

export const iconLibraries: IconLibrary[] = [
  {
    id: 'default',
    name: 'Default Icons',
    icons: defaultIcons,
  },
]

export const useAssetStore = create<AssetState>((set, get) => ({
  assets: new Map(),
  folders: new Map(),
  selectedAssetIds: [],
  activeFolder: null,
  searchQuery: '',
  filterType: 'all',

  addAsset: (asset) =>
    set((state) => {
      const newAssets = new Map(state.assets)
      newAssets.set(asset.id, asset)
      return { assets: newAssets }
    }),

  updateAsset: (id, updates) =>
    set((state) => {
      const newAssets = new Map(state.assets)
      const existing = newAssets.get(id)
      if (existing) {
        newAssets.set(id, { ...existing, ...updates })
      }
      return { assets: newAssets }
    }),

  deleteAsset: (id) =>
    set((state) => {
      const newAssets = new Map(state.assets)
      newAssets.delete(id)
      return {
        assets: newAssets,
        selectedAssetIds: state.selectedAssetIds.filter((aid) => aid !== id),
      }
    }),

  bulkDeleteAssets: (ids) =>
    set((state) => {
      const newAssets = new Map(state.assets)
      ids.forEach((id) => newAssets.delete(id))
      return {
        assets: newAssets,
        selectedAssetIds: state.selectedAssetIds.filter((aid) => !ids.includes(aid)),
      }
    }),

  addFolder: (folder) =>
    set((state) => {
      const newFolders = new Map(state.folders)
      newFolders.set(folder.id, folder)
      return { folders: newFolders }
    }),

  updateFolder: (id, updates) =>
    set((state) => {
      const newFolders = new Map(state.folders)
      const existing = newFolders.get(id)
      if (existing) {
        newFolders.set(id, { ...existing, ...updates })
      }
      return { folders: newFolders }
    }),

  deleteFolder: (id) =>
    set((state) => {
      const newFolders = new Map(state.folders)
      newFolders.delete(id)
      // Also move assets from this folder to root
      const newAssets = new Map(state.assets)
      newAssets.forEach((asset, assetId) => {
        if (asset.folder === id) {
          newAssets.set(assetId, { ...asset, folder: undefined })
        }
      })
      return {
        folders: newFolders,
        assets: newAssets,
        activeFolder: state.activeFolder === id ? null : state.activeFolder,
      }
    }),

  setSelectedAssets: (ids) => set({ selectedAssetIds: ids }),

  setActiveFolder: (folderId) => set({ activeFolder: folderId }),

  setSearchQuery: (query) => set({ searchQuery: query }),

  setFilterType: (type) => set({ filterType: type }),

  getAssets: () => Array.from(get().assets.values()),

  getFilteredAssets: () => {
    const { assets, searchQuery, filterType, activeFolder } = get()
    let result = Array.from(assets.values())

    // Filter by folder
    if (activeFolder) {
      result = result.filter((a) => a.folder === activeFolder)
    } else {
      result = result.filter((a) => !a.folder)
    }

    // Filter by type
    if (filterType !== 'all') {
      result = result.filter((a) => a.type === filterType)
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase()
      result = result.filter(
        (a) =>
          a.name.toLowerCase().includes(query) ||
          a.tags.some((t) => t.toLowerCase().includes(query))
      )
    }

    return result.sort((a, b) => b.createdAt - a.createdAt)
  },

  getAssetsByFolder: (folderId) => {
    const { assets } = get()
    return Array.from(assets.values()).filter((a) =>
      folderId ? a.folder === folderId : !a.folder
    )
  },

  getFolders: () => Array.from(get().folders.values()),

  getRootFolders: () => {
    const { folders } = get()
    return Array.from(folders.values()).filter((f) => !f.parentId)
  },

  getChildFolders: (parentId) => {
    const { folders } = get()
    return Array.from(folders.values()).filter((f) => f.parentId === parentId)
  },
}))
