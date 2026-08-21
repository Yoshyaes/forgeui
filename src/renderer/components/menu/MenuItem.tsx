import { FC, ReactNode } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'

interface MenuItemProps {
  label: string
  shortcut?: string
  icon?: ReactNode
  disabled?: boolean
  destructive?: boolean
  onSelect: () => void
}

export const MenuItem: FC<MenuItemProps> = ({
  label,
  shortcut,
  icon,
  disabled = false,
  destructive = false,
  onSelect,
}) => {
  return (
    <DropdownMenu.Item
      className={`
        flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm
        ${disabled
          ? 'text-neutral-500 cursor-not-allowed'
          : destructive
            ? 'text-red-400 hover:bg-red-500/20 focus:bg-red-500/20'
            : 'text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700'
        }
      `}
      disabled={disabled}
      onSelect={onSelect}
    >
      <span className="flex items-center gap-2">
        {icon && <span className="w-4 h-4 flex items-center justify-center">{icon}</span>}
        <span>{label}</span>
      </span>
      {shortcut && (
        <span className="text-neutral-500 text-[10px] font-medium tracking-wide">
          {shortcut}
        </span>
      )}
    </DropdownMenu.Item>
  )
}
