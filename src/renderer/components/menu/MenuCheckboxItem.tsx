import { FC } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { Check } from 'lucide-react'

interface MenuCheckboxItemProps {
  label: string
  shortcut?: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}

export const MenuCheckboxItem: FC<MenuCheckboxItemProps> = ({
  label,
  shortcut,
  checked,
  disabled = false,
  onCheckedChange,
}) => {
  return (
    <DropdownMenu.CheckboxItem
      className={`
        flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm
        ${disabled
          ? 'text-neutral-500 cursor-not-allowed'
          : 'text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700'
        }
      `}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
    >
      <span className="flex items-center gap-2">
        <span className="w-4 h-4 flex items-center justify-center">
          <DropdownMenu.ItemIndicator>
            <Check className="w-3 h-3" />
          </DropdownMenu.ItemIndicator>
        </span>
        <span>{label}</span>
      </span>
      {shortcut && (
        <span className="text-neutral-500 text-[10px] font-medium tracking-wide">
          {shortcut}
        </span>
      )}
    </DropdownMenu.CheckboxItem>
  )
}
