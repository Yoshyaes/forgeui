import { FC } from 'react'
import { MenuBarItem } from '../MenuBarItem'
import { MenuItem } from '../MenuItem'
import { MenuSeparator } from '../MenuSeparator'
import { useCanvasStore, useHistoryStore } from '../../../stores'

interface ObjectMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

export const ObjectMenu: FC<ObjectMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const {
    selectedIds,
    objects,
    bringToFront,
    sendToBack,
    bringForward,
    sendBackward,
    groupObjects,
    ungroupObjects,
    updateObject
  } = useCanvasStore()
  const { pushEntry } = useHistoryStore()

  const hasSelection = selectedIds.length > 0
  const hasMultipleSelected = selectedIds.length >= 2

  // Check if selection contains a group
  const selectedObjects = selectedIds.map((id) => objects.get(id)).filter(Boolean)
  const hasGroupSelected = selectedObjects.some((obj) => obj?.type === 'group')

  // Check if any objects are locked
  const hasLockedObjects = Array.from(objects.values()).some((obj) => obj.locked)

  const handleBringToFront = () => {
    selectedIds.forEach((id) => bringToFront(id))
  }

  const handleBringForward = () => {
    selectedIds.forEach((id) => bringForward(id))
  }

  const handleSendBackward = () => {
    selectedIds.forEach((id) => sendBackward(id))
  }

  const handleSendToBack = () => {
    selectedIds.forEach((id) => sendToBack(id))
  }

  const handleGroup = () => {
    if (selectedIds.length >= 2) {
      groupObjects(selectedIds)
    }
  }

  const handleUngroup = () => {
    selectedIds.forEach((id) => {
      const obj = objects.get(id)
      if (obj?.type === 'group') {
        ungroupObjects(id)
      }
    })
  }

  const handleLock = () => {
    selectedIds.forEach((id) => {
      const obj = objects.get(id)
      if (obj) {
        pushEntry({ type: 'update', objectId: id, previousState: { locked: obj.locked }, newState: { locked: true } })
        updateObject(id, { locked: true })
      }
    })
  }

  const handleUnlockAll = () => {
    Array.from(objects.values()).forEach((obj) => {
      if (obj.locked) {
        pushEntry({ type: 'update', objectId: obj.id, previousState: { locked: true }, newState: { locked: false } })
        updateObject(obj.id, { locked: false })
      }
    })
  }

  const handleFlipHorizontal = () => {
    // TODO: Implement flip horizontal using Fabric.js
    selectedIds.forEach((id) => {
      const obj = objects.get(id)
      if (obj) {
        // For now, just log - needs Fabric.js integration
        console.log('Flip horizontal:', id)
      }
    })
  }

  const handleFlipVertical = () => {
    // TODO: Implement flip vertical using Fabric.js
    selectedIds.forEach((id) => {
      const obj = objects.get(id)
      if (obj) {
        console.log('Flip vertical:', id)
      }
    })
  }

  const handleRotate90CW = () => {
    selectedIds.forEach((id) => {
      const obj = objects.get(id)
      if (obj) {
        const newRotation = (obj.rotation + 90) % 360
        pushEntry({ type: 'update', objectId: id, previousState: { rotation: obj.rotation }, newState: { rotation: newRotation } })
        updateObject(id, { rotation: newRotation })
      }
    })
  }

  const handleRotate90CCW = () => {
    selectedIds.forEach((id) => {
      const obj = objects.get(id)
      if (obj) {
        const newRotation = (obj.rotation - 90 + 360) % 360
        pushEntry({ type: 'update', objectId: id, previousState: { rotation: obj.rotation }, newState: { rotation: newRotation } })
        updateObject(id, { rotation: newRotation })
      }
    })
  }

  return (
    <MenuBarItem label="Object" accessKey="O" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <MenuItem
        label="Bring to Front"
        shortcut="Ctrl+Shift+]"
        disabled={!hasSelection}
        onSelect={handleBringToFront}
      />
      <MenuItem
        label="Bring Forward"
        shortcut="Ctrl+]"
        disabled={!hasSelection}
        onSelect={handleBringForward}
      />
      <MenuItem
        label="Send Backward"
        shortcut="Ctrl+["
        disabled={!hasSelection}
        onSelect={handleSendBackward}
      />
      <MenuItem
        label="Send to Back"
        shortcut="Ctrl+Shift+["
        disabled={!hasSelection}
        onSelect={handleSendToBack}
      />

      <MenuSeparator />

      <MenuItem
        label="Group"
        shortcut="Ctrl+G"
        disabled={!hasMultipleSelected}
        onSelect={handleGroup}
      />
      <MenuItem
        label="Ungroup"
        shortcut="Ctrl+Shift+G"
        disabled={!hasGroupSelected}
        onSelect={handleUngroup}
      />

      <MenuSeparator />

      <MenuItem
        label="Lock"
        shortcut="Ctrl+L"
        disabled={!hasSelection}
        onSelect={handleLock}
      />
      <MenuItem
        label="Unlock All"
        shortcut="Ctrl+Shift+L"
        disabled={!hasLockedObjects}
        onSelect={handleUnlockAll}
      />

      <MenuSeparator />

      <MenuItem
        label="Flip Horizontal"
        disabled={!hasSelection}
        onSelect={handleFlipHorizontal}
      />
      <MenuItem
        label="Flip Vertical"
        disabled={!hasSelection}
        onSelect={handleFlipVertical}
      />
      <MenuItem
        label="Rotate 90° CW"
        disabled={!hasSelection}
        onSelect={handleRotate90CW}
      />
      <MenuItem
        label="Rotate 90° CCW"
        disabled={!hasSelection}
        onSelect={handleRotate90CCW}
      />
    </MenuBarItem>
  )
}
