import { FC } from 'react'
import { MenuBarItem } from '../MenuBarItem'
import { MenuItem } from '../MenuItem'
import { MenuSeparator } from '../MenuSeparator'
import { MenuSubMenu } from '../MenuSubMenu'
import { useProjectStore } from '../../../stores'

interface FileMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

export const FileMenu: FC<FileMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const { currentProject, recentProjects, isDirty, saveProject, closeProject, openProject } = useProjectStore()

  const handleNewProject = () => {
    window.dispatchEvent(new CustomEvent('forge:new-project'))
  }

  const handleOpenProject = () => {
    window.dispatchEvent(new CustomEvent('forge:open-project'))
  }

  const handleSave = () => {
    saveProject()
  }

  const handleSaveAs = () => {
    // TODO: Implement save as dialog
    console.log('Save As not implemented yet')
  }

  const handleDuplicate = async () => {
    if (currentProject) {
      const { duplicateProject } = useProjectStore.getState()
      await duplicateProject(currentProject.metadata.id)
    }
  }

  const handleExport = async (format: 'react' | 'html' | 'svg') => {
    // Trigger export through the code panel's export functionality
    window.dispatchEvent(new CustomEvent('forge:export', { detail: { format } }))
  }

  const handleProjectSettings = () => {
    window.dispatchEvent(new CustomEvent('forge:project-settings'))
  }

  const handleClose = () => {
    closeProject()
  }

  const handleExit = () => {
    window.close()
  }

  const handleOpenRecent = (projectId: string) => {
    openProject(projectId)
  }

  return (
    <MenuBarItem label="File" accessKey="F" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <MenuItem
        label="New Project"
        shortcut="Ctrl+N"
        onSelect={handleNewProject}
      />
      <MenuItem
        label="Open Project..."
        shortcut="Ctrl+O"
        onSelect={handleOpenProject}
      />
      <MenuSubMenu label="Open Recent" disabled={recentProjects.length === 0}>
        {recentProjects.slice(0, 10).map((project) => (
          <MenuItem
            key={project.projectId}
            label={project.projectName}
            onSelect={() => handleOpenRecent(project.projectId)}
          />
        ))}
        {recentProjects.length > 0 && (
          <>
            <MenuSeparator />
            <MenuItem
              label="Clear Recent"
              onSelect={() => useProjectStore.getState().clearRecentProjects()}
            />
          </>
        )}
      </MenuSubMenu>

      <MenuSeparator />

      <MenuItem
        label="Save"
        shortcut="Ctrl+S"
        disabled={!currentProject || !isDirty}
        onSelect={handleSave}
      />
      <MenuItem
        label="Save As..."
        shortcut="Ctrl+Shift+S"
        disabled={!currentProject}
        onSelect={handleSaveAs}
      />
      <MenuItem
        label="Duplicate Project"
        disabled={!currentProject}
        onSelect={handleDuplicate}
      />

      <MenuSeparator />

      <MenuSubMenu label="Export" disabled={!currentProject}>
        <MenuItem
          label="Export as React"
          onSelect={() => handleExport('react')}
        />
        <MenuItem
          label="Export as HTML"
          onSelect={() => handleExport('html')}
        />
        <MenuItem
          label="Export as SVG"
          onSelect={() => handleExport('svg')}
        />
      </MenuSubMenu>

      <MenuSeparator />

      <MenuItem
        label="Project Settings..."
        disabled={!currentProject}
        onSelect={handleProjectSettings}
      />

      <MenuSeparator />

      <MenuItem
        label="Close Project"
        disabled={!currentProject}
        onSelect={handleClose}
      />
      <MenuItem
        label="Exit"
        shortcut="Alt+F4"
        onSelect={handleExit}
      />
    </MenuBarItem>
  )
}
