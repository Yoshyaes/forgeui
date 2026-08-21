import { FC, ReactNode, useCallback, useRef } from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'

interface MenuBarItemProps {
  label: string
  accessKey?: string
  children: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

// Helper to render label with underlined access key
function renderLabelWithAccessKey(label: string, accessKey?: string) {
  if (!accessKey) return label

  const index = label.toLowerCase().indexOf(accessKey.toLowerCase())
  if (index === -1) return label

  return (
    <>
      {label.slice(0, index)}
      <span className="underline">{label[index]}</span>
      {label.slice(index + 1)}
    </>
  )
}

export const MenuBarItem: FC<MenuBarItemProps> = ({
  label,
  accessKey,
  children,
  open,
  onOpenChange,
  onHoverWhileMenuOpen,
  isAnyMenuOpen,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null)

  const handleOpenChange = useCallback((isOpen: boolean) => {
    onOpenChange?.(isOpen)
  }, [onOpenChange])

  const handleMouseEnter = useCallback(() => {
    // If any menu is currently open and we hover over this one, switch to it
    if (isAnyMenuOpen && !open) {
      onHoverWhileMenuOpen?.()
    }
  }, [isAnyMenuOpen, open, onHoverWhileMenuOpen])

  return (
    <DropdownMenu.Root open={open} onOpenChange={handleOpenChange}>
      <DropdownMenu.Trigger
        ref={triggerRef}
        onMouseEnter={handleMouseEnter}
        className={`
          px-3 py-1 text-xs text-neutral-300 rounded-sm outline-none
          hover:bg-neutral-800 focus:bg-neutral-800
          data-[state=open]:bg-neutral-700 data-[state=open]:text-neutral-100
          transition-colors duration-75
        `}
      >
        {renderLabelWithAccessKey(label, accessKey)}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="min-w-[220px] bg-neutral-800 border border-neutral-700 rounded-md p-1 shadow-xl z-50"
          sideOffset={2}
          align="start"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
