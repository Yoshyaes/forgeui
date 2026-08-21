import { FC } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { MenuBarItem } from '../MenuBarItem'
import { MenuItem } from '../MenuItem'
import { MenuSeparator } from '../MenuSeparator'
import { MenuCheckboxItem } from '../MenuCheckboxItem'
import { MenuSubMenu } from '../MenuSubMenu'
import { useCanvasStore, useGridStore } from '../../../stores'
import { useUIStore } from '../../../stores/uiStore'

interface ViewMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

const GRID_SIZES = [8, 10, 16, 20, 32]

export const ViewMenu: FC<ViewMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const { zoom, setZoom, objects } = useCanvasStore()
  const { showGrid, snapToGrid, gridSize, toggleGrid, toggleSnap, setGridSize } = useGridStore()
  const {
    leftSidebarVisible,
    rightSidebarVisible,
    statusBarVisible,
    toggleLeftSidebar,
    toggleRightSidebar,
    toggleStatusBar
  } = useUIStore()

  const hasObjects = objects.size > 0

  const handleZoomIn = () => {
    setZoom(Math.min(zoom + 0.25, 10))
  }

  const handleZoomOut = () => {
    setZoom(Math.max(zoom - 0.25, 0.1))
  }

  const handleZoom100 = () => {
    setZoom(1)
  }

  const handleZoomToFit = () => {
    // TODO: Calculate bounding box of all objects and fit to view
    console.log('Zoom to Fit not implemented yet')
  }

  return (
    <MenuBarItem label="View" accessKey="V" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <MenuItem
        label="Zoom In"
        shortcut="Ctrl+="
        disabled={zoom >= 10}
        onSelect={handleZoomIn}
      />
      <MenuItem
        label="Zoom Out"
        shortcut="Ctrl+-"
        disabled={zoom <= 0.1}
        onSelect={handleZoomOut}
      />
      <MenuItem
        label="Zoom to 100%"
        shortcut="Ctrl+0"
        disabled={zoom === 1}
        onSelect={handleZoom100}
      />
      <MenuItem
        label="Zoom to Fit"
        shortcut="Ctrl+1"
        disabled={!hasObjects}
        onSelect={handleZoomToFit}
      />

      <MenuSeparator />

      <MenuCheckboxItem
        label="Show Grid"
        shortcut="G"
        checked={showGrid}
        onCheckedChange={toggleGrid}
      />
      <MenuCheckboxItem
        label="Snap to Grid"
        shortcut="Shift+S"
        checked={snapToGrid}
        onCheckedChange={toggleSnap}
      />
      <MenuSubMenu label="Grid Size">
        <DropdownMenu.RadioGroup value={String(gridSize)} onValueChange={(v) => setGridSize(Number(v))}>
          {GRID_SIZES.map((size) => (
            <DropdownMenu.RadioItem
              key={size}
              value={String(size)}
              className={`
                flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm
                text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700
              `}
            >
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 flex items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <span className="w-2 h-2 bg-current rounded-full" />
                  </DropdownMenu.ItemIndicator>
                </span>
                <span>{size}px</span>
              </span>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </MenuSubMenu>

      <MenuSeparator />

      <MenuSubMenu label="Panels">
        <MenuCheckboxItem
          label="Left Sidebar"
          checked={leftSidebarVisible}
          onCheckedChange={toggleLeftSidebar}
        />
        <MenuCheckboxItem
          label="Right Sidebar"
          checked={rightSidebarVisible}
          onCheckedChange={toggleRightSidebar}
        />
        <MenuCheckboxItem
          label="Status Bar"
          checked={statusBarVisible}
          onCheckedChange={toggleStatusBar}
        />
      </MenuSubMenu>
    </MenuBarItem>
  )
}
