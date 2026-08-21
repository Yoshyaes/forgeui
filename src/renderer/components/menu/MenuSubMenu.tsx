import { FC, ReactNode } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronRight } from 'lucide-react'

interface MenuSubMenuProps {
  label: string
  disabled?: boolean
  children: ReactNode
}

export const MenuSubMenu: FC<MenuSubMenuProps> = ({
  label,
  disabled = false,
  children,
}) => {
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger
        className={`
          flex items-center justify-between gap-4 px-3 py-1.5 text-xs outline-none cursor-default rounded-sm
          ${disabled
            ? 'text-neutral-500 cursor-not-allowed'
            : 'text-neutral-200 hover:bg-neutral-700 focus:bg-neutral-700 data-[state=open]:bg-neutral-700'
          }
        `}
        disabled={disabled}
      >
        <span className="flex items-center gap-2">
          <span className="w-4 h-4" />
          <span>{label}</span>
        </span>
        <ChevronRight className="w-3 h-3 text-neutral-500" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          className="min-w-[180px] bg-neutral-800 border border-neutral-700 rounded-md p-1 shadow-xl"
          sideOffset={4}
          alignOffset={-4}
        >
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  )
}
