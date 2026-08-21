import { FC } from 'react'
import { Code, Image, Sparkles, Key, Camera, Images, Settings2, BarChart3, Film } from 'lucide-react'
import { CodePanel } from '../code'
import { ImageGenerator, PipelinePanel, SketchToCode } from '../ai'
import { AIProvidersPanel } from '../settings'
import { GalleryPanel } from '../gallery'
import { PropertiesPanel } from '../panels'
import { UsagePanel } from '../usage'
import { VideoGenerator } from '../video'
import { useUIStore, type RightSidebarTab } from '../../stores/uiStore'

type TabType = 'properties' | 'code' | 'images' | 'pipeline' | 'settings' | 'sketch' | 'gallery' | 'usage' | 'video'

// Map uiStore tabs to local tabs
const tabMapping: Record<RightSidebarTab, TabType> = {
  'design': 'properties',
  'ai': 'pipeline',
  'generate': 'images',
  'gallery': 'gallery',
  'video': 'video',
  'sketch': 'sketch',
  'code': 'code',
  'keys': 'settings',
  'usage': 'usage',
}

// Reverse mapping
const reverseTabMapping: Record<TabType, RightSidebarTab> = {
  'properties': 'design',
  'pipeline': 'ai',
  'images': 'generate',
  'gallery': 'gallery',
  'video': 'video',
  'sketch': 'sketch',
  'code': 'code',
  'settings': 'keys',
  'usage': 'usage',
}

interface TabButtonProps {
  icon: React.ReactNode
  label: string
  active: boolean
  onClick: () => void
}

const TabButton: FC<TabButtonProps> = ({ icon, label, active, onClick }) => (
  <button
    className={`
      flex-1 flex flex-col items-center justify-center gap-1 py-2 transition-colors
      ${active ? 'text-blue-500 bg-neutral-800' : 'text-neutral-500 hover:text-neutral-300 hover:bg-neutral-800/50'}
    `}
    onClick={onClick}
    title={label}
  >
    {icon}
    <span className="text-[10px]">{label}</span>
  </button>
)

export const RightSidebar: FC = () => {
  const { rightSidebarTab, setRightSidebarTab } = useUIStore()
  const activeTab = tabMapping[rightSidebarTab]

  const setActiveTab = (tab: TabType) => {
    setRightSidebarTab(reverseTabMapping[tab])
  }

  return (
    <div className="w-[22rem] bg-neutral-900 border-l border-neutral-800 flex flex-col">
      {/* Tab Buttons */}
      <div className="flex border-b border-neutral-800">
        <TabButton
          icon={<Settings2 size={18} />}
          label="Design"
          active={activeTab === 'properties'}
          onClick={() => setActiveTab('properties')}
        />
        <TabButton
          icon={<Sparkles size={18} />}
          label="AI"
          active={activeTab === 'pipeline'}
          onClick={() => setActiveTab('pipeline')}
        />
        <TabButton
          icon={<Image size={18} />}
          label="Generate"
          active={activeTab === 'images'}
          onClick={() => setActiveTab('images')}
        />
        <TabButton
          icon={<Images size={18} />}
          label="Gallery"
          active={activeTab === 'gallery'}
          onClick={() => setActiveTab('gallery')}
        />
        <TabButton
          icon={<Film size={18} />}
          label="Video"
          active={activeTab === 'video'}
          onClick={() => setActiveTab('video')}
        />
        <TabButton
          icon={<Camera size={18} />}
          label="Sketch"
          active={activeTab === 'sketch'}
          onClick={() => setActiveTab('sketch')}
        />
        <TabButton
          icon={<Code size={18} />}
          label="Code"
          active={activeTab === 'code'}
          onClick={() => setActiveTab('code')}
        />
        <TabButton
          icon={<Key size={18} />}
          label="Keys"
          active={activeTab === 'settings'}
          onClick={() => setActiveTab('settings')}
        />
        <TabButton
          icon={<BarChart3 size={18} />}
          label="Usage"
          active={activeTab === 'usage'}
          onClick={() => setActiveTab('usage')}
        />
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === 'properties' && <PropertiesPanel />}
        {activeTab === 'pipeline' && <PipelinePanel />}
        {activeTab === 'images' && <ImageGenerator />}
        {activeTab === 'gallery' && <GalleryPanel />}
        {activeTab === 'video' && <VideoGenerator />}
        {activeTab === 'sketch' && <SketchToCode />}
        {activeTab === 'code' && <CodePanel />}
        {activeTab === 'settings' && <AIProvidersPanel />}
        {activeTab === 'usage' && <UsagePanel />}
      </div>
    </div>
  )
}
