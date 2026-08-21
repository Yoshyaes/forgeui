import { FC } from 'react'
import { Layers, Sparkles, LayoutGrid, Palette, Box, FolderOpen } from 'lucide-react'
import { AIStudioPanel } from '../ai'
import { ComponentLibrary } from '../library'
import { LayerTree } from '../layers'
import { ThemePanel, ComponentPanel } from '../panels'
import { AssetManager } from '../assets'
import { useUIStore, type LeftSidebarTab } from '../../stores/uiStore'

type Tab = 'layers' | 'ai' | 'components' | 'smart-components' | 'theme' | 'assets'

// Map uiStore tabs to local tabs
const tabMapping: Record<LeftSidebarTab, Tab> = {
  'layers': 'layers',
  'ai': 'ai',
  'library': 'components',
  'smart': 'smart-components',
  'tokens': 'theme',
  'assets': 'assets',
}

// Reverse mapping
const reverseTabMapping: Record<Tab, LeftSidebarTab> = {
  'layers': 'layers',
  'ai': 'ai',
  'components': 'library',
  'smart-components': 'smart',
  'theme': 'tokens',
  'assets': 'assets',
}

export const LeftSidebar: FC = () => {
  const { leftSidebarTab, setLeftSidebarTab } = useUIStore()
  const activeTab = tabMapping[leftSidebarTab]

  const setActiveTab = (tab: Tab) => {
    setLeftSidebarTab(reverseTabMapping[tab])
  }

  const tabs = [
    { id: 'layers' as Tab, icon: Layers, label: 'Layers' },
    { id: 'ai' as Tab, icon: Sparkles, label: 'AI' },
    { id: 'components' as Tab, icon: LayoutGrid, label: 'Library' },
    { id: 'smart-components' as Tab, icon: Box, label: 'Smart' },
    { id: 'assets' as Tab, icon: FolderOpen, label: 'Assets' },
    { id: 'theme' as Tab, icon: Palette, label: 'Tokens' },
  ]

  return (
    <aside className="w-64 bg-neutral-900 border-r border-neutral-700 flex flex-col">
      {/* Tab buttons */}
      <div className="flex border-b border-neutral-700">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 py-2 px-3 text-xs flex flex-col items-center gap-1 transition-colors ${
              activeTab === tab.id
                ? 'bg-neutral-800 text-white border-b-2 border-blue-500'
                : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
            }`}
          >
            <tab.icon size={16} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === 'layers' && <LayerTree />}
        {activeTab === 'ai' && <AIStudioPanel />}
        {activeTab === 'components' && <ComponentLibrary />}
        {activeTab === 'smart-components' && <ComponentPanel />}
        {activeTab === 'assets' && <AssetManager />}
        {activeTab === 'theme' && <ThemePanel />}
      </div>
    </aside>
  )
}
