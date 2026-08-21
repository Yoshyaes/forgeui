import { FC } from 'react'
import { MenuBarItem } from '../MenuBarItem'
import { MenuItem } from '../MenuItem'
import { MenuSeparator } from '../MenuSeparator'
import { useHistoryStore, useCanvasStore } from '../../../stores'
import { useUIStore } from '../../../stores/uiStore'

interface EditMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

// Clipboard for cut/copy/paste operations
let clipboard: any[] = []

export const EditMenu: FC<EditMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const { canUndo, canRedo, undo, redo } = useHistoryStore()
  const { selectedIds, objects, deleteObject, addObject, setSelection, clearSelection } = useCanvasStore()
  const { openPreferences } = useUIStore()

  const hasSelection = selectedIds.length > 0
  const hasObjects = objects.size > 0
  const hasClipboard = clipboard.length > 0

  const handleUndo = () => {
    undo()
  }

  const handleRedo = () => {
    redo()
  }

  const handleCut = () => {
    if (selectedIds.length === 0) return
    // Copy to clipboard
    clipboard = selectedIds
      .map((id) => objects.get(id))
      .filter((obj): obj is NonNullable<typeof obj> => obj !== undefined)
      .map((obj) => ({ ...obj }))
    // Delete selected objects
    selectedIds.forEach((id) => deleteObject(id))
  }

  const handleCopy = () => {
    if (selectedIds.length === 0) return
    clipboard = selectedIds
      .map((id) => objects.get(id))
      .filter((obj): obj is NonNullable<typeof obj> => obj !== undefined)
      .map((obj) => ({ ...obj }))
  }

  const handlePaste = () => {
    if (clipboard.length === 0) return
    const newIds: string[] = []
    clipboard.forEach((obj) => {
      const newId = crypto.randomUUID()
      newIds.push(newId)
      addObject({
        ...obj,
        id: newId,
        x: obj.x + 20,
        y: obj.y + 20,
        name: `${obj.name} copy`,
      })
    })
    setSelection(newIds)
  }

  const handleDuplicate = () => {
    if (selectedIds.length === 0) return
    const objectsToDuplicate = selectedIds
      .map((id) => objects.get(id))
      .filter((obj): obj is NonNullable<typeof obj> => obj !== undefined)

    const newIds: string[] = []
    objectsToDuplicate.forEach((obj) => {
      const newId = crypto.randomUUID()
      newIds.push(newId)
      addObject({
        ...obj,
        id: newId,
        x: obj.x + 20,
        y: obj.y + 20,
        name: `${obj.name} copy`,
      })
    })
    setSelection(newIds)
  }

  const handleDelete = () => {
    selectedIds.forEach((id) => deleteObject(id))
  }

  const handleSelectAll = () => {
    const allIds = Array.from(objects.keys())
    setSelection(allIds)
  }

  const handleDeselectAll = () => {
    clearSelection()
  }

  const handlePreferences = () => {
    openPreferences()
  }

  return (
    <MenuBarItem label="Edit" accessKey="E" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <MenuItem
        label="Undo"
        shortcut="Ctrl+Z"
        disabled={!canUndo()}
        onSelect={handleUndo}
      />
      <MenuItem
        label="Redo"
        shortcut="Ctrl+Shift+Z"
        disabled={!canRedo()}
        onSelect={handleRedo}
      />

      <MenuSeparator />

      <MenuItem
        label="Cut"
        shortcut="Ctrl+X"
        disabled={!hasSelection}
        onSelect={handleCut}
      />
      <MenuItem
        label="Copy"
        shortcut="Ctrl+C"
        disabled={!hasSelection}
        onSelect={handleCopy}
      />
      <MenuItem
        label="Paste"
        shortcut="Ctrl+V"
        disabled={!hasClipboard}
        onSelect={handlePaste}
      />
      <MenuItem
        label="Duplicate"
        shortcut="Ctrl+D"
        disabled={!hasSelection}
        onSelect={handleDuplicate}
      />
      <MenuItem
        label="Delete"
        shortcut="Del"
        disabled={!hasSelection}
        onSelect={handleDelete}
      />

      <MenuSeparator />

      <MenuItem
        label="Select All"
        shortcut="Ctrl+A"
        disabled={!hasObjects}
        onSelect={handleSelectAll}
      />
      <MenuItem
        label="Deselect All"
        shortcut="Ctrl+Shift+A"
        disabled={!hasSelection}
        onSelect={handleDeselectAll}
      />

      <MenuSeparator />

      <MenuItem
        label="Preferences..."
        shortcut="Ctrl+,"
        onSelect={handlePreferences}
      />
    </MenuBarItem>
  )
}
