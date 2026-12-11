import { FC, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import * as Tabs from '@radix-ui/react-tabs'
import { X, Settings, Grid3X3, Palette, Key } from 'lucide-react'
import { useGridStore, useAutoSaveStore, useProjectStore } from '../../stores'
import { useJobStore } from '../../stores/jobStore'

interface PreferencesDialogProps {
  open: boolean
  onClose: () => void
}

export const PreferencesDialog: FC<PreferencesDialogProps> = ({ open, onClose }) => {
  const [activeTab, setActiveTab] = useState('general')

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[500px] bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl z-50 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between p-4 border-b border-neutral-700">
            <Dialog.Title className="text-lg font-semibold text-neutral-100">
              Preferences
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                className="p-1 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-700 rounded transition-colors"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>

          <Tabs.Root
            value={activeTab}
            onValueChange={setActiveTab}
            className="flex flex-1 overflow-hidden"
          >
            {/* Sidebar */}
            <Tabs.List className="w-40 bg-neutral-900/50 border-r border-neutral-700 p-2 space-y-1">
              <Tabs.Trigger
                value="general"
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left rounded transition-colors data-[state=active]:bg-neutral-700 data-[state=active]:text-white text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800"
              >
                <Settings size={14} />
                General
              </Tabs.Trigger>
              <Tabs.Trigger
                value="grid"
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left rounded transition-colors data-[state=active]:bg-neutral-700 data-[state=active]:text-white text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800"
              >
                <Grid3X3 size={14} />
                Grid
              </Tabs.Trigger>
              <Tabs.Trigger
                value="appearance"
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left rounded transition-colors data-[state=active]:bg-neutral-700 data-[state=active]:text-white text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800"
              >
                <Palette size={14} />
                Appearance
              </Tabs.Trigger>
              <Tabs.Trigger
                value="api"
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left rounded transition-colors data-[state=active]:bg-neutral-700 data-[state=active]:text-white text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800"
              >
                <Key size={14} />
                API Keys
              </Tabs.Trigger>
            </Tabs.List>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4">
              <Tabs.Content value="general" className="space-y-6">
                <GeneralSettings />
              </Tabs.Content>
              <Tabs.Content value="grid" className="space-y-6">
                <GridSettings />
              </Tabs.Content>
              <Tabs.Content value="appearance" className="space-y-6">
                <AppearanceSettings />
              </Tabs.Content>
              <Tabs.Content value="api" className="space-y-6">
                <APISettings />
              </Tabs.Content>
            </div>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const GeneralSettings: FC = () => {
  const { isEnabled, intervalMs, setEnabled, setInterval } = useAutoSaveStore()
  const { currentProject, updateProjectSettings } = useProjectStore()

  const handleAutoSaveToggle = () => {
    setEnabled(!isEnabled)
    if (currentProject) {
      updateProjectSettings({ autoSaveEnabled: !isEnabled })
    }
  }

  const handleIntervalChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newInterval = Number(e.target.value)
    setInterval(newInterval)
    if (currentProject) {
      updateProjectSettings({ autoSaveIntervalMs: newInterval })
    }
  }

  return (
    <>
      <h3 className="text-sm font-medium text-neutral-200 mb-4">General Settings</h3>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm text-neutral-300">Auto-save</label>
            <p className="text-xs text-neutral-500">Automatically save your project</p>
          </div>
          <button
            onClick={handleAutoSaveToggle}
            className={`w-10 h-5 rounded-full transition-colors ${
              isEnabled ? 'bg-blue-600' : 'bg-neutral-600'
            }`}
          >
            <div
              className={`w-4 h-4 bg-white rounded-full transition-transform ${
                isEnabled ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm text-neutral-300">Auto-save interval</label>
            <p className="text-xs text-neutral-500">How often to save changes</p>
          </div>
          <select
            value={intervalMs}
            onChange={handleIntervalChange}
            disabled={!isEnabled}
            className="bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200 disabled:opacity-50"
          >
            <option value={10000}>10 seconds</option>
            <option value={30000}>30 seconds</option>
            <option value={60000}>1 minute</option>
            <option value={120000}>2 minutes</option>
            <option value={300000}>5 minutes</option>
          </select>
        </div>

        <JobFolderSetting />
      </div>
    </>
  )
}

const JobFolderSetting: FC = () => {
  const watchEnabled = useJobStore(s => s.watchEnabled)
  const setWatchEnabled = useJobStore(s => s.setWatchEnabled)
  const folder = useJobStore(s => s.status?.folder)

  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <label id="pref-watch-jobs" className="text-sm text-neutral-300">
          Watch job folder
        </label>
        <p id="pref-watch-jobs-hint" className="text-xs text-neutral-500">
          Generate the JSON jobs dropped into {folder ? `${folder}\\inbox` : 'Documents\\ForgeUI\\jobs\\inbox'}. See README.md there.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={watchEnabled}
        aria-labelledby="pref-watch-jobs"
        aria-describedby="pref-watch-jobs-hint"
        onClick={() => setWatchEnabled(!watchEnabled)}
        className={`flex-shrink-0 w-10 h-5 rounded-full transition-colors ${watchEnabled ? 'bg-blue-600' : 'bg-neutral-600'}`}
      >
        <div className={`w-4 h-4 bg-white rounded-full transition-transform ${watchEnabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </button>
    </div>
  )
}

const GridSettings: FC = () => {
  const { showGrid, snapToGrid, gridSize, gridColor, toggleGrid, toggleSnap, setGridSize, setGridColor } = useGridStore()

  return (
    <>
      <h3 className="text-sm font-medium text-neutral-200 mb-4">Grid Settings</h3>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm text-neutral-300">Show Grid</label>
            <p className="text-xs text-neutral-500">Display grid on canvas</p>
          </div>
          <button
            onClick={() => toggleGrid()}
            className={`w-10 h-5 rounded-full transition-colors ${
              showGrid ? 'bg-blue-600' : 'bg-neutral-600'
            }`}
          >
            <div
              className={`w-4 h-4 bg-white rounded-full transition-transform ${
                showGrid ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm text-neutral-300">Snap to Grid</label>
            <p className="text-xs text-neutral-500">Align objects to grid</p>
          </div>
          <button
            onClick={() => toggleSnap()}
            className={`w-10 h-5 rounded-full transition-colors ${
              snapToGrid ? 'bg-blue-600' : 'bg-neutral-600'
            }`}
          >
            <div
              className={`w-4 h-4 bg-white rounded-full transition-transform ${
                snapToGrid ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm text-neutral-300">Grid Size</label>
            <p className="text-xs text-neutral-500">Size of grid cells in pixels</p>
          </div>
          <select
            value={gridSize}
            onChange={(e) => setGridSize(Number(e.target.value))}
            className="bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200"
          >
            <option value={8}>8px</option>
            <option value={10}>10px</option>
            <option value={16}>16px</option>
            <option value={20}>20px</option>
            <option value={32}>32px</option>
          </select>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm text-neutral-300">Grid Color</label>
            <p className="text-xs text-neutral-500">Color of grid lines</p>
          </div>
          <input
            type="color"
            value={gridColor}
            onChange={(e) => setGridColor(e.target.value)}
            className="w-8 h-8 rounded border border-neutral-600 bg-transparent cursor-pointer"
          />
        </div>
      </div>
    </>
  )
}

const AppearanceSettings: FC = () => {
  return (
    <>
      <h3 className="text-sm font-medium text-neutral-200 mb-4">Appearance</h3>

      <div className="space-y-4">
        <div className="p-4 bg-neutral-900/50 rounded-lg border border-neutral-700">
          <p className="text-sm text-neutral-400 text-center">
            Theme customization coming soon
          </p>
        </div>
      </div>
    </>
  )
}

const APISettings: FC = () => {
  return (
    <>
      <h3 className="text-sm font-medium text-neutral-200 mb-4">API Keys</h3>

      <div className="space-y-4">
        <p className="text-xs text-neutral-400">
          Configure your API keys in the Keys tab in the right sidebar for full functionality.
        </p>
        <div className="p-4 bg-neutral-900/50 rounded-lg border border-neutral-700">
          <p className="text-sm text-neutral-400 text-center">
            API key management is available in the main interface.
            <br />
            <span className="text-xs">Go to Right Sidebar &rarr; Keys tab</span>
          </p>
        </div>
      </div>
    </>
  )
}
