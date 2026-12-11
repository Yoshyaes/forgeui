import { useEffect, useRef } from 'react'
import {
  useToolStore,
  useHistoryStore,
  useCanvasStore,
  useGridStore,
  useProjectStore,
  useImageEditStore,
  CanvasObject,
  Tool,
} from '../stores'
import { useUIStore } from '../stores/uiStore'
import { isAppShortcutTarget, isCanvasShortcutTarget } from '../lib/shortcutScope'
import { v4 as uuidv4 } from 'uuid'

const toolKeyMap: Record<string, Tool> = {
  v: 'select',
  h: 'pan',
  f: 'frame',
  r: 'rectangle',
  o: 'ellipse',
  l: 'line',
  t: 'text',
  b: 'brush',
}

// Clipboard for copied objects (in-memory, not system clipboard for complex objects)
let clipboard: CanvasObject[] = []

export function useKeyboardShortcuts() {
  const { setActiveTool } = useToolStore()
  const { undo, redo, canUndo, canRedo, pushEntry } = useHistoryStore()
  const {
    selectedIds,
    objects,
    addObject,
    deleteObject,
    setSelection,
    clearSelection,
    groupObjects,
    ungroupObjects,
    bringToFront,
    sendToBack,
    bringForward,
    sendBackward,
    zoom,
    setZoom,
  } = useCanvasStore()
  const { toggleGrid, toggleSnap } = useGridStore()
  const { currentProject, isDirty, saveProject } = useProjectStore()
  const { openPreferences, openKeyboardShortcuts } = useUIStore()

  // Use refs to get latest values in event handlers
  const selectedIdsRef = useRef(selectedIds)
  const objectsRef = useRef(objects)

  useEffect(() => {
    selectedIdsRef.current = selectedIds
    objectsRef.current = objects
  }, [selectedIds, objects])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      const isCtrlOrCmd = e.ctrlKey || e.metaKey

      // App shortcuts work from anywhere except a text field.
      if (!isAppShortcutTarget(e.target)) return

      // Save: Ctrl/Cmd + S
      if (isCtrlOrCmd && key === 's' && !e.shiftKey) {
        e.preventDefault()
        if (currentProject && isDirty) {
          saveProject()
        }
        return
      }

      // New Project: Ctrl/Cmd + N
      if (isCtrlOrCmd && key === 'n') {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('forge:new-project'))
        return
      }

      // Open Project: Ctrl/Cmd + O
      if (isCtrlOrCmd && key === 'o') {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('forge:open-project'))
        return
      }

      // Preferences: Ctrl/Cmd + ,
      if (isCtrlOrCmd && key === ',') {
        e.preventDefault()
        openPreferences()
        return
      }

      // Keyboard Shortcuts: Ctrl/Cmd + /
      if (isCtrlOrCmd && key === '/') {
        e.preventDefault()
        openKeyboardShortcuts()
        return
      }

      // Everything below acts on the canvas: only with focus in the canvas or the layers list.
      if (!isCanvasShortcutTarget(e.target)) return

      // Undo: Ctrl/Cmd + Z
      if (isCtrlOrCmd && key === 'z' && !e.shiftKey) {
        e.preventDefault()
        if (canUndo()) {
          undo()
        }
        return
      }

      // Redo: Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y
      if ((isCtrlOrCmd && key === 'z' && e.shiftKey) || (isCtrlOrCmd && key === 'y')) {
        e.preventDefault()
        if (canRedo()) {
          redo()
        }
        return
      }

      // Copy: Ctrl/Cmd + C
      if (isCtrlOrCmd && key === 'c') {
        e.preventDefault()
        const currentSelectedIds = selectedIdsRef.current
        const currentObjects = objectsRef.current

        if (currentSelectedIds.length > 0) {
          clipboard = currentSelectedIds
            .map((id) => currentObjects.get(id))
            .filter((obj): obj is CanvasObject => obj !== undefined)
            .map((obj) => ({ ...obj })) // Deep copy
        }
        return
      }

      // Paste: Ctrl/Cmd + V
      if (isCtrlOrCmd && key === 'v') {
        e.preventDefault()

        if (clipboard.length > 0) {
          const newIds: string[] = []
          const newObjects: CanvasObject[] = []

          clipboard.forEach((obj) => {
            const newId = uuidv4()
            const newObj: CanvasObject = {
              ...obj,
              id: newId,
              name: `${obj.name} copy`,
              x: obj.x + 20, // Offset paste position
              y: obj.y + 20,
            }
            newObjects.push(newObj)
            newIds.push(newId)
            addObject(newObj)
          })

          // Record in history
          if (newObjects.length > 0) {
            pushEntry({ type: 'add', objects: newObjects })
          }

          // Select the pasted objects
          setSelection(newIds)
        }
        return
      }

      // Duplicate: Ctrl/Cmd + D
      if (isCtrlOrCmd && key === 'd') {
        e.preventDefault()
        const currentSelectedIds = selectedIdsRef.current
        const currentObjects = objectsRef.current

        if (currentSelectedIds.length > 0) {
          const newIds: string[] = []
          const newObjects: CanvasObject[] = []

          currentSelectedIds.forEach((id) => {
            const obj = currentObjects.get(id)
            if (obj) {
              const newId = uuidv4()
              const newObj: CanvasObject = {
                ...obj,
                id: newId,
                name: `${obj.name} copy`,
                x: obj.x + 20,
                y: obj.y + 20,
              }
              newObjects.push(newObj)
              newIds.push(newId)
              addObject(newObj)
            }
          })

          // Record in history
          if (newObjects.length > 0) {
            pushEntry({ type: 'add', objects: newObjects })
          }

          // Select the duplicated objects
          setSelection(newIds)
        }
        return
      }

      // Deselect All: Ctrl/Cmd + Shift + A
      if (isCtrlOrCmd && key === 'a' && e.shiftKey) {
        e.preventDefault()
        clearSelection()
        return
      }

      // Select All: Ctrl/Cmd + A
      if (isCtrlOrCmd && key === 'a' && !e.shiftKey) {
        e.preventDefault()
        const allIds = Array.from(objectsRef.current.keys())
        setSelection(allIds)
        return
      }

      // Toggle Grid: G (without modifiers)
      if (key === 'g' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        toggleGrid()
        return
      }

      // Group: Ctrl/Cmd + G
      if (isCtrlOrCmd && key === 'g' && !e.shiftKey) {
        e.preventDefault()
        const currentSelectedIds = selectedIdsRef.current
        if (currentSelectedIds.length >= 2) {
          groupObjects(currentSelectedIds)
        }
        return
      }

      // Ungroup: Ctrl/Cmd + Shift + G
      if (isCtrlOrCmd && key === 'g' && e.shiftKey) {
        e.preventDefault()
        const currentSelectedIds = selectedIdsRef.current
        const currentObjects = objectsRef.current
        if (currentSelectedIds.length === 1) {
          const obj = currentObjects.get(currentSelectedIds[0])
          if (obj?.type === 'group') {
            ungroupObjects(currentSelectedIds[0])
          }
        }
        return
      }

      // Toggle Snap: Shift + S
      if (key === 's' && e.shiftKey && !isCtrlOrCmd) {
        e.preventDefault()
        toggleSnap()
        return
      }

      // Cut: Ctrl/Cmd + X
      if (isCtrlOrCmd && key === 'x') {
        e.preventDefault()
        const currentSelectedIds = selectedIdsRef.current
        const currentObjects = objectsRef.current

        if (currentSelectedIds.length > 0) {
          // Copy to clipboard
          clipboard = currentSelectedIds
            .map((id) => currentObjects.get(id))
            .filter((obj): obj is CanvasObject => obj !== undefined)
            .map((obj) => ({ ...obj }))

          // Record in history before deleting
          const objectsToDelete = currentSelectedIds
            .map((id) => currentObjects.get(id))
            .filter((obj): obj is CanvasObject => obj !== undefined)
          if (objectsToDelete.length > 0) {
            pushEntry({ type: 'delete', objects: objectsToDelete })
          }

          // Delete selected objects
          currentSelectedIds.forEach((id) => deleteObject(id))
        }
        return
      }

      // Delete: Delete or Backspace
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault()
        const currentSelectedIds = selectedIdsRef.current
        const currentObjects = objectsRef.current

        if (currentSelectedIds.length > 0) {
          // Record in history
          const objectsToDelete = currentSelectedIds
            .map((id) => currentObjects.get(id))
            .filter((obj): obj is CanvasObject => obj !== undefined)
          if (objectsToDelete.length > 0) {
            pushEntry({ type: 'delete', objects: objectsToDelete })
          }

          // Delete objects
          currentSelectedIds.forEach((id) => deleteObject(id))
        }
        return
      }

      // Zoom to 100%: Ctrl/Cmd + 0
      if (isCtrlOrCmd && key === '0') {
        e.preventDefault()
        setZoom(1)
        return
      }

      // Zoom In: Ctrl/Cmd + = or +
      if (isCtrlOrCmd && (key === '=' || key === '+')) {
        e.preventDefault()
        setZoom(Math.min(zoom + 0.25, 10))
        return
      }

      // Zoom Out: Ctrl/Cmd + -
      if (isCtrlOrCmd && key === '-') {
        e.preventDefault()
        setZoom(Math.max(zoom - 0.25, 0.1))
        return
      }

      // Bring to Front: Ctrl/Cmd + Shift + ]
      if (isCtrlOrCmd && key === ']' && e.shiftKey) {
        e.preventDefault()
        selectedIdsRef.current.forEach((id) => bringToFront(id))
        return
      }

      // Bring Forward: Ctrl/Cmd + ]
      if (isCtrlOrCmd && key === ']' && !e.shiftKey) {
        e.preventDefault()
        selectedIdsRef.current.forEach((id) => bringForward(id))
        return
      }

      // Send to Back: Ctrl/Cmd + Shift + [
      if (isCtrlOrCmd && key === '[' && e.shiftKey) {
        e.preventDefault()
        selectedIdsRef.current.forEach((id) => sendToBack(id))
        return
      }

      // Send Backward: Ctrl/Cmd + [
      if (isCtrlOrCmd && key === '[' && !e.shiftKey) {
        e.preventDefault()
        selectedIdsRef.current.forEach((id) => sendBackward(id))
        return
      }

      // Lock: Ctrl/Cmd + L
      if (isCtrlOrCmd && key === 'l' && !e.shiftKey) {
        e.preventDefault()
        const currentObjects = objectsRef.current
        selectedIdsRef.current.forEach((id) => {
          const obj = currentObjects.get(id)
          if (obj) {
            pushEntry({ type: 'update', objectId: id, previousState: { locked: obj.locked }, newState: { locked: true } })
            useCanvasStore.getState().updateObject(id, { locked: true })
          }
        })
        return
      }

      // Unlock All: Ctrl/Cmd + Shift + L
      if (isCtrlOrCmd && key === 'l' && e.shiftKey) {
        e.preventDefault()
        const currentObjects = objectsRef.current
        Array.from(currentObjects.values()).forEach((obj) => {
          if (obj.locked) {
            pushEntry({ type: 'update', objectId: obj.id, previousState: { locked: true }, newState: { locked: false } })
            useCanvasStore.getState().updateObject(obj.id, { locked: false })
          }
        })
        return
      }

      // Tool shortcuts
      if (toolKeyMap[key] && !isCtrlOrCmd && !e.altKey) {
        // Special handling for brush tool - only allow when in image edit mode
        if (key === 'b') {
          const { isEditing, editMode, setEditMode } = useImageEditStore.getState()
          if (isEditing) {
            e.preventDefault()
            // If not already in masked mode, switch to it
            if (editMode !== 'masked') {
              setEditMode('masked')
            }
            setActiveTool(toolKeyMap[key])
          }
          return
        }

        e.preventDefault()
        setActiveTool(toolKeyMap[key])
        return
      }

      // Edit with AI: E (when image is selected)
      if (key === 'e' && !isCtrlOrCmd && !e.altKey && !e.shiftKey) {
        const currentSelectedIds = selectedIdsRef.current
        const currentObjects = objectsRef.current

        if (currentSelectedIds.length === 1) {
          const obj = currentObjects.get(currentSelectedIds[0])
          if (obj?.type === 'image' && obj.src) {
            e.preventDefault()
            // Load image dimensions and start editing
            const img = new Image()
            img.onload = () => {
              useImageEditStore.getState().startEditing(obj.id, obj.src!, img.width, img.height)
            }
            img.onerror = () => {
              useImageEditStore.getState().startEditing(obj.id, obj.src!, obj.width, obj.height)
            }
            img.src = obj.src
          }
        }
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    setActiveTool,
    undo,
    redo,
    canUndo,
    canRedo,
    addObject,
    deleteObject,
    setSelection,
    clearSelection,
    pushEntry,
    toggleGrid,
    toggleSnap,
    groupObjects,
    ungroupObjects,
    bringToFront,
    sendToBack,
    bringForward,
    sendBackward,
    zoom,
    setZoom,
    currentProject,
    isDirty,
    saveProject,
    openPreferences,
    openKeyboardShortcuts,
  ])
}

