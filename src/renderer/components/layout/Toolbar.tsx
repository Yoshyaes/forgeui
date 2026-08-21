import { FC } from 'react'
import {
  MousePointer2,
  Square,
  Circle,
  Type,
  Minus,
  Frame,
  Hand,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Grid3X3,
  Magnet
} from 'lucide-react'
import { useToolStore, Tool, useCanvasStore, useHistoryStore, useGridStore } from '../../stores'

interface ToolButtonProps {
  icon: React.ReactNode
  label: string
  active?: boolean
  disabled?: boolean
  onClick?: () => void
}

const ToolButton: FC<ToolButtonProps> = ({ icon, label, active = false, disabled = false, onClick }) => (
  <button
    className={`
      p-2 rounded-md transition-colors
      ${active ? 'bg-blue-600 text-white' : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800'}
      ${disabled ? 'opacity-30 cursor-not-allowed hover:bg-transparent hover:text-neutral-400' : ''}
    `}
    onClick={disabled ? undefined : onClick}
    title={label}
    disabled={disabled}
  >
    {icon}
  </button>
)

const Divider: FC = () => <div className="w-px h-6 bg-neutral-700 mx-1" />

export const Toolbar: FC = () => {
  const { activeTool, setActiveTool } = useToolStore()
  const { zoom, setZoom } = useCanvasStore()
  const { undo, redo, canUndo, canRedo } = useHistoryStore()
  const { showGrid, snapToGrid, toggleGrid, toggleSnap } = useGridStore()

  const handleToolClick = (tool: Tool) => () => setActiveTool(tool)
  const zoomPercent = Math.round(zoom * 100)

  return (
    <div className="h-12 bg-neutral-900 border-b border-neutral-800 flex items-center px-3 gap-1">
      {/* Selection Tools */}
      <ToolButton
        icon={<MousePointer2 size={18} />}
        label="Select (V)"
        active={activeTool === 'select'}
        onClick={handleToolClick('select')}
      />
      <ToolButton
        icon={<Hand size={18} />}
        label="Pan (H)"
        active={activeTool === 'pan'}
        onClick={handleToolClick('pan')}
      />

      <Divider />

      {/* Shape Tools */}
      <ToolButton
        icon={<Frame size={18} />}
        label="Frame (F)"
        active={activeTool === 'frame'}
        onClick={handleToolClick('frame')}
      />
      <ToolButton
        icon={<Square size={18} />}
        label="Rectangle (R)"
        active={activeTool === 'rectangle'}
        onClick={handleToolClick('rectangle')}
      />
      <ToolButton
        icon={<Circle size={18} />}
        label="Ellipse (O)"
        active={activeTool === 'ellipse'}
        onClick={handleToolClick('ellipse')}
      />
      <ToolButton
        icon={<Minus size={18} />}
        label="Line (L)"
        active={activeTool === 'line'}
        onClick={handleToolClick('line')}
      />
      <ToolButton
        icon={<Type size={18} />}
        label="Text (T)"
        active={activeTool === 'text'}
        onClick={handleToolClick('text')}
      />

      <div className="flex-1" />

      {/* Undo/Redo */}
      <ToolButton
        icon={<Undo2 size={18} />}
        label="Undo (Ctrl+Z)"
        disabled={!canUndo()}
        onClick={undo}
      />
      <ToolButton
        icon={<Redo2 size={18} />}
        label="Redo (Ctrl+Shift+Z)"
        disabled={!canRedo()}
        onClick={redo}
      />

      <Divider />

      {/* Grid Controls */}
      <ToolButton
        icon={<Grid3X3 size={18} />}
        label="Toggle Grid (G)"
        active={showGrid}
        onClick={toggleGrid}
      />
      <ToolButton
        icon={<Magnet size={18} />}
        label="Snap to Grid"
        active={snapToGrid}
        onClick={toggleSnap}
      />

      <Divider />

      {/* Zoom Controls */}
      <ToolButton
        icon={<ZoomOut size={18} />}
        label="Zoom Out"
        onClick={() => setZoom(zoom - 0.1)}
      />
      <span className="text-xs text-neutral-400 w-12 text-center">{`${zoomPercent}%`}</span>
      <ToolButton
        icon={<ZoomIn size={18} />}
        label="Zoom In"
        onClick={() => setZoom(zoom + 0.1)}
      />
    </div>
  )
}
