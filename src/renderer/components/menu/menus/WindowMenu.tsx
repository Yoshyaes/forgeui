import { FC } from 'react'
import { MenuBarItem } from '../MenuBarItem'
import { MenuItem } from '../MenuItem'
import { MenuSeparator } from '../MenuSeparator'
import { useUIStore } from '../../../stores/uiStore'

interface WindowMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

export const WindowMenu: FC<WindowMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const {
    focusLeftSidebarTab,
    focusRightSidebarTab,
    resetLayout
  } = useUIStore()

  const handleMinimize = () => {
    // Use Electron's remote module or IPC to minimize
    // For now, this is a no-op as window controls may be handled by the TitleBar
  }

  const handleMaximize = () => {
    // Use Electron's remote module or IPC to maximize
    // For now, this is a no-op as window controls may be handled by the TitleBar
  }

  const handleResetLayout = () => {
    resetLayout()
  }

  const handleFocusAIStudio = () => {
    focusLeftSidebarTab('ai')
  }

  const handleFocusGallery = () => {
    focusRightSidebarTab('gallery')
  }

  const handleFocusComponents = () => {
    focusLeftSidebarTab('library')
  }

  const handleFocusLayers = () => {
    focusLeftSidebarTab('layers')
  }

  const handleFocusProperties = () => {
    focusRightSidebarTab('design')
  }

  const handleFocusCode = () => {
    focusRightSidebarTab('code')
  }

  return (
    <MenuBarItem label="Window" accessKey="W" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <MenuItem
        label="Minimize"
        onSelect={handleMinimize}
      />
      <MenuItem
        label="Maximize"
        onSelect={handleMaximize}
      />

      <MenuSeparator />

      <MenuItem
        label="Reset Layout"
        onSelect={handleResetLayout}
      />

      <MenuSeparator />

      <MenuItem
        label="Layers"
        onSelect={handleFocusLayers}
      />
      <MenuItem
        label="Properties"
        onSelect={handleFocusProperties}
      />
      <MenuItem
        label="AI Studio"
        onSelect={handleFocusAIStudio}
      />
      <MenuItem
        label="Components"
        onSelect={handleFocusComponents}
      />
      <MenuItem
        label="Gallery"
        onSelect={handleFocusGallery}
      />
      <MenuItem
        label="Code"
        onSelect={handleFocusCode}
      />
    </MenuBarItem>
  )
}
