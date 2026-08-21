import { FC } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { MenuBarItem } from '../MenuBarItem'
import { MenuSeparator } from '../MenuSeparator'
import { useToolStore, type Tool } from '../../../stores'
import {
  MousePointer2,
  Hand,
  Square,
  Circle,
  Minus,
  Type,
  Frame
} from 'lucide-react'

interface ToolsMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: React.ReactNode }[] = [
  { tool: 'select', label: 'Select', shortcut: 'V', icon: <MousePointer2 className="w-3 h-3" /> },
  { tool: 'pan', label: 'Pan', shortcut: 'H', icon: <Hand className="w-3 h-3" /> },
]

const SHAPE_TOOLS: { tool: Tool; label: string; shortcut: string; icon: React.ReactNode }[] = [
  { tool: 'frame', label: 'Frame', shortcut: 'F', icon: <Frame className="w-3 h-3" /> },
  { tool: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: <Square className="w-3 h-3" /> },
  { tool: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle className="w-3 h-3" /> },
  { tool: 'line', label: 'Line', shortcut: 'L', icon: <Minus className="w-3 h-3" /> },
  { tool: 'text', label: 'Text', shortcut: 'T', icon: <Type className="w-3 h-3" /> },
]

export const ToolsMenu: FC<ToolsMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const { activeTool, setActiveTool } = useToolStore()

  return (
    <MenuBarItem label="Tools" accessKey="T" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <DropdownMenu.RadioGroup value={activeTool} onValueChange={(v) => setActiveTool(v as Tool)}>
        {TOOLS.map(({ tool, label, shortcut, icon }) => (
          <DropdownMenu.RadioItem
            key={tool}
            value={tool}
            className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700"
          >
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 flex items-center justify-center">
                <DropdownMenu.ItemIndicator>
                  <span className="w-2 h-2 bg-current rounded-full" />
                </DropdownMenu.ItemIndicator>
              </span>
              <span className="w-4 h-4 flex items-center justify-center text-neutral-400">
                {icon}
              </span>
              <span>{label}</span>
            </span>
            <span className="text-neutral-500 text-[10px] font-medium tracking-wide">
              {shortcut}
            </span>
          </DropdownMenu.RadioItem>
        ))}

        <MenuSeparator />

        {SHAPE_TOOLS.map(({ tool, label, shortcut, icon }) => (
          <DropdownMenu.RadioItem
            key={tool}
            value={tool}
            className="flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700"
          >
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 flex items-center justify-center">
                <DropdownMenu.ItemIndicator>
                  <span className="w-2 h-2 bg-current rounded-full" />
                </DropdownMenu.ItemIndicator>
              </span>
              <span className="w-4 h-4 flex items-center justify-center text-neutral-400">
                {icon}
              </span>
              <span>{label}</span>
            </span>
            <span className="text-neutral-500 text-[10px] font-medium tracking-wide">
              {shortcut}
            </span>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </MenuBarItem>
  )
}
