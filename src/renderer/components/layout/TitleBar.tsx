import { FC, useState, useEffect } from 'react'
import { Hammer, FolderOpen } from 'lucide-react'
import { useProjectStore } from '../../stores'
import { ProjectManager } from '../project'
import { ProjectBrowser } from '../project/ProjectBrowser'
import { AutoSaveIndicator } from '../project/AutoSaveIndicator'

export const TitleBar: FC = () => {
  const { currentProject, isDirty } = useProjectStore()
  const [showProjectManager, setShowProjectManager] = useState(false)
  const [showProjectBrowser, setShowProjectBrowser] = useState(false)

  const currentProjectName = currentProject?.metadata?.name || 'Untitled Project'

  // Listen for keyboard shortcut events
  useEffect(() => {
    const handleNewProject = () => setShowProjectBrowser(true)
    const handleOpenProject = () => setShowProjectBrowser(true)

    window.addEventListener('forge:new-project', handleNewProject)
    window.addEventListener('forge:open-project', handleOpenProject)

    return () => {
      window.removeEventListener('forge:new-project', handleNewProject)
      window.removeEventListener('forge:open-project', handleOpenProject)
    }
  }, [])

  return (
    <>
      <div
        className="h-9 bg-neutral-900 border-b border-neutral-800 flex items-center px-3 select-none"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex items-center gap-2">
          <Hammer className="w-4 h-4 text-blue-500" />
          <span className="text-sm font-semibold text-neutral-200">ForgeUI</span>
        </div>

        <div className="flex-1" />

        {/* Auto-save indicator */}
        <div
          className="mr-3"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <AutoSaveIndicator />
        </div>

        {/* Project name button */}
        <button
          onClick={() => setShowProjectBrowser(true)}
          className="flex items-center gap-2 px-2 py-1 rounded hover:bg-neutral-800 transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <FolderOpen size={14} className="text-neutral-400" />
          <span className="text-xs text-neutral-400">
            {currentProjectName}{isDirty && ' •'}
          </span>
        </button>
      </div>

      {/* Legacy Project Manager (for backward compatibility) */}
      <ProjectManager
        isOpen={showProjectManager}
        onClose={() => setShowProjectManager(false)}
      />

      {/* New Project Browser */}
      <ProjectBrowser
        isOpen={showProjectBrowser}
        onClose={() => setShowProjectBrowser(false)}
      />
    </>
  )
}
