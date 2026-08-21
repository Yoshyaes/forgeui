import { FC } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Circle } from 'lucide-react'

interface MenuRadioItemProps {
  label: string
  value: string
  shortcut?: string
  disabled?: boolean
}

export const MenuRadioItem: FC<MenuRadioItemProps> = ({
  label,
  value,
  shortcut,
  disabled = false,
}) => {
  return (
    <DropdownMenu.RadioItem
      className={`
        flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm
        ${disabled
          ? 'text-neutral-500 cursor-not-allowed'
          : 'text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700'
        }
      `}
      value={value}
      disabled={disabled}
    >
      <span className="flex items-center gap-2">
        <span className="w-4 h-4 flex items-center justify-center">
          <DropdownMenu.ItemIndicator>
            <Circle className="w-2 h-2 fill-current" />
          </DropdownMenu.ItemIndicator>
        </span>
        <span>{label}</span>
      </span>
      {shortcut && (
        <span className="text-neutral-500 text-[10px] font-medium tracking-wide">
          {shortcut}
        </span>
      )}
    </DropdownMenu.RadioItem>
  )
}
