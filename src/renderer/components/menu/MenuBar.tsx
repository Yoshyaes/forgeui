import { FC, useCallback, useEffect, useState } from 'react'
import { FileMenu, EditMenu, ViewMenu, ObjectMenu, ToolsMenu, WindowMenu, HelpMenu } from './menus'

type MenuKey = 'file' | 'edit' | 'view' | 'object' | 'tools' | 'window' | 'help' | null

const MENU_ACCESS_KEYS: Record<string, MenuKey> = {
  'f': 'file',
  'e': 'edit',
  'v': 'view',
  'o': 'object',
  't': 'tools',
  'w': 'window',
  'h': 'help',
}

export const MenuBar: FC = () => {
  const [openMenu, setOpenMenu] = useState<MenuKey>(null)

  // Handle Alt+key access
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Alt+key to open menus
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const key = e.key.toLowerCase()
        const menu = MENU_ACCESS_KEYS[key]
        if (menu) {
          e.preventDefault()
          setOpenMenu((current) => (current === menu ? null : menu))
        }
      }

      // Escape to close menu
      if (e.key === 'Escape' && openMenu) {
        setOpenMenu(null)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [openMenu])

  const handleOpenChange = useCallback((menu: MenuKey) => (isOpen: boolean) => {
    setOpenMenu(isOpen ? menu : null)
  }, [])

  const handleHoverWhileMenuOpen = useCallback((menu: MenuKey) => () => {
    setOpenMenu(menu)
  }, [])

  const isAnyMenuOpen = openMenu !== null

  return (
    <div
      className="h-7 bg-neutral-900 border-b border-neutral-800 flex items-center px-2 gap-0.5 select-none"
      role="menubar"
      aria-label="Application menu"
    >
      <FileMenu
        open={openMenu === 'file'}
        onOpenChange={handleOpenChange('file')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('file')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
      <EditMenu
        open={openMenu === 'edit'}
        onOpenChange={handleOpenChange('edit')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('edit')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
      <ViewMenu
        open={openMenu === 'view'}
        onOpenChange={handleOpenChange('view')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('view')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
      <ObjectMenu
        open={openMenu === 'object'}
        onOpenChange={handleOpenChange('object')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('object')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
      <ToolsMenu
        open={openMenu === 'tools'}
        onOpenChange={handleOpenChange('tools')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('tools')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
      <WindowMenu
        open={openMenu === 'window'}
        onOpenChange={handleOpenChange('window')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('window')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
      <HelpMenu
        open={openMenu === 'help'}
        onOpenChange={handleOpenChange('help')}
        onHoverWhileMenuOpen={handleHoverWhileMenuOpen('help')}
        isAnyMenuOpen={isAnyMenuOpen}
      />
    </div>
  )
}
