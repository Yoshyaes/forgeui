import { FC, useState, useRef } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Folder,
  FolderOpen,
  Square,
  Circle,
  Type,
  Image,
  Minus,
  Frame,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  Group,
  Ungroup,
} from 'lucide-react'
import { useCanvasStore, CanvasObject } from '../../stores'
import { canvasShortcutScopeProps } from '../../lib/shortcutScope'

const getObjectIcon = (type: CanvasObject['type']) => {
  switch (type) {
    case 'frame':
      return Frame
    case 'rectangle':
      return Square
    case 'ellipse':
      return Circle
    case 'text':
      return Type
    case 'image':
      return Image
    case 'line':
      return Minus
    case 'group':
      return Folder
    default:
      return Square
  }
}

interface LayerItemProps {
  object: CanvasObject
  depth: number
  isSelected: boolean
  isDragOver: boolean
  onSelect: (id: string, multiSelect: boolean) => void
  onDragStart: (id: string) => void
  onDragOver: (id: string) => void
  onDragEnd: () => void
  onToggleVisibility: (id: string) => void
  onToggleLock: (id: string) => void
  onToggleExpand: (id: string) => void
  isExpanded: boolean
  children?: React.ReactNode
}

const LayerItem: FC<LayerItemProps> = ({
  object,
  depth,
  isSelected,
  isDragOver,
  onSelect,
  onDragStart,
  onDragOver,
  onDragEnd,
  onToggleVisibility,
  onToggleLock,
  onToggleExpand,
  isExpanded,
  children,
}) => {
  const Icon = getObjectIcon(object.type)
  const hasChildren = object.children && object.children.length > 0

  return (
    <div>
      <div
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          onDragStart(object.id)
        }}
        onDragOver={(e) => {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          onDragOver(object.id)
        }}
        onDragEnd={onDragEnd}
        onClick={(e) => onSelect(object.id, e.shiftKey || e.ctrlKey || e.metaKey)}
        className={`flex items-center gap-1 px-2 py-1 cursor-pointer text-sm transition-colors ${
          isSelected
            ? 'bg-blue-600 text-white'
            : isDragOver
              ? 'bg-blue-500/30 text-neutral-300'
              : 'hover:bg-neutral-800 text-neutral-300'
        }`}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
      >
        {hasChildren ? (
          <button
            onClick={(e) => {
              e.stopPropagation()
              onToggleExpand(object.id)
            }}
            className="p-0.5 hover:bg-neutral-700 rounded"
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className="w-4" />
        )}

        <Icon size={14} className={isSelected ? 'text-white' : 'text-neutral-400'} />

        <span className="flex-1 truncate">{object.name}</span>

        <button
          onClick={(e) => {
            e.stopPropagation()
            onToggleVisibility(object.id)
          }}
          className={`p-0.5 rounded ${isSelected ? 'hover:bg-blue-500' : 'hover:bg-neutral-700'}`}
        >
          {object.visible ? <Eye size={12} /> : <EyeOff size={12} className="opacity-50" />}
        </button>

        <button
          onClick={(e) => {
            e.stopPropagation()
            onToggleLock(object.id)
          }}
          className={`p-0.5 rounded ${isSelected ? 'hover:bg-blue-500' : 'hover:bg-neutral-700'}`}
        >
          {object.locked ? <Lock size={12} className="text-yellow-500" /> : <Unlock size={12} />}
        </button>
      </div>

      {hasChildren && isExpanded && children}
    </div>
  )
}

export const LayerTree: FC = () => {
  const {
    objects,
    selectedIds,
    setSelection,
    addToSelection,
    updateObject,
    getObjectsByZIndex,
    bringToFront,
    sendToBack,
    bringForward,
    sendBackward,
    reorderLayer,
    groupObjects,
    ungroupObjects,
  } = useCanvasStore()

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)

  const sortedObjects = getObjectsByZIndex().reverse() // Reverse so top layers appear first

  // Filter to only show root-level objects (no parent)
  const rootObjects = sortedObjects.filter((obj) => !obj.parentId)

  const handleSelect = (id: string, multiSelect: boolean) => {
    if (multiSelect) {
      addToSelection(id)
    } else {
      setSelection([id])
    }
  }

  const handleToggleExpand = (id: string) => {
    const next = new Set(expandedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setExpandedIds(next)
  }

  const handleDragStart = (id: string) => {
    setDraggedId(id)
  }

  const handleDragOver = (id: string) => {
    if (draggedId && draggedId !== id) {
      setDragOverId(id)
    }
  }

  const handleDragEnd = () => {
    if (draggedId && dragOverId) {
      // Find indices in sorted array
      const allObjects = getObjectsByZIndex().reverse()
      const draggedIndex = allObjects.findIndex((o) => o.id === draggedId)
      const targetIndex = allObjects.findIndex((o) => o.id === dragOverId)

      if (draggedIndex !== -1 && targetIndex !== -1) {
        // Convert back to z-index order (reversed)
        const actualDraggedIndex = allObjects.length - 1 - draggedIndex
        const actualTargetIndex = allObjects.length - 1 - targetIndex
        reorderLayer(draggedId, actualTargetIndex)
      }
    }
    setDraggedId(null)
    setDragOverId(null)
  }

  const handleGroup = () => {
    if (selectedIds.length >= 2) {
      groupObjects(selectedIds)
    }
  }

  const handleUngroup = () => {
    if (selectedIds.length === 1) {
      const obj = objects.get(selectedIds[0])
      if (obj?.type === 'group') {
        ungroupObjects(selectedIds[0])
      }
    }
  }

  const selectedObject = selectedIds.length === 1 ? objects.get(selectedIds[0]) : null
  const canUngroup = selectedObject?.type === 'group'

  const renderObject = (obj: CanvasObject, depth: number = 0): React.ReactNode => {
    const childObjects = obj.children
      ? sortedObjects.filter((o) => obj.children?.includes(o.id))
      : []

    return (
      <LayerItem
        key={obj.id}
        object={obj}
        depth={depth}
        isSelected={selectedIds.includes(obj.id)}
        isDragOver={dragOverId === obj.id}
        onSelect={handleSelect}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onToggleVisibility={(id) => {
          const o = objects.get(id)
          if (o) updateObject(id, { visible: !o.visible })
        }}
        onToggleLock={(id) => {
          const o = objects.get(id)
          if (o) updateObject(id, { locked: !o.locked })
        }}
        onToggleExpand={handleToggleExpand}
        isExpanded={expandedIds.has(obj.id)}
      >
        {childObjects.map((child) => renderObject(child, depth + 1))}
      </LayerItem>
    )
  }

  return (
    <div {...canvasShortcutScopeProps} className="h-full flex flex-col outline-none">
      {/* Header */}
      <div className="p-3 border-b border-neutral-800">
        <h2 className="text-sm font-medium text-neutral-300">Layers</h2>
        <p className="text-xs text-neutral-500 mt-1">Drag to reorder, click to select</p>
      </div>

      {/* Layer Controls */}
      {selectedIds.length > 0 && (
        <div className="p-2 border-b border-neutral-800 flex gap-1">
          <button
            onClick={() => selectedIds.forEach((id) => bringToFront(id))}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
            title="Bring to front"
          >
            <ChevronsUp size={14} />
          </button>
          <button
            onClick={() => selectedIds.forEach((id) => bringForward(id))}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
            title="Bring forward"
          >
            <ArrowUp size={14} />
          </button>
          <button
            onClick={() => selectedIds.forEach((id) => sendBackward(id))}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
            title="Send backward"
          >
            <ArrowDown size={14} />
          </button>
          <button
            onClick={() => selectedIds.forEach((id) => sendToBack(id))}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
            title="Send to back"
          >
            <ChevronsDown size={14} />
          </button>

          <div className="w-px bg-neutral-700 mx-1" />

          <button
            onClick={handleGroup}
            disabled={selectedIds.length < 2}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
            title="Group (Ctrl+G)"
          >
            <Group size={14} />
          </button>
          <button
            onClick={handleUngroup}
            disabled={!canUngroup}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
            title="Ungroup (Ctrl+Shift+G)"
          >
            <Ungroup size={14} />
          </button>
        </div>
      )}

      {/* Layer List */}
      <div className="flex-1 overflow-y-auto">
        {rootObjects.length === 0 ? (
          <div className="text-neutral-500 text-sm text-center py-8">No objects yet</div>
        ) : (
          <div className="py-1">{rootObjects.map((obj) => renderObject(obj))}</div>
        )}
      </div>
    </div>
  )
}
