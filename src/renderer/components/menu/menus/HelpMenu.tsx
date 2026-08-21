import { FC } from 'react'
import { MenuBarItem } from '../MenuBarItem'
import { MenuItem } from '../MenuItem'
import { MenuSeparator } from '../MenuSeparator'
import { useUIStore } from '../../../stores/uiStore'

interface HelpMenuProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onHoverWhileMenuOpen?: () => void
  isAnyMenuOpen?: boolean
}

export const HelpMenu: FC<HelpMenuProps> = ({ open, onOpenChange, onHoverWhileMenuOpen, isAnyMenuOpen }) => {
  const { openKeyboardShortcuts, openAbout } = useUIStore()

  const handleKeyboardShortcuts = () => {
    openKeyboardShortcuts()
  }

  const handleDocumentation = () => {
    // Open documentation in default browser
    window.open('https://github.com/forgeui/forgeui#readme', '_blank')
  }

  const handleReportIssue = () => {
    // Open GitHub issues page
    window.open('https://github.com/forgeui/forgeui/issues', '_blank')
  }

  const handleAbout = () => {
    openAbout()
  }

  return (
    <MenuBarItem label="Help" accessKey="H" open={open} onOpenChange={onOpenChange} onHoverWhileMenuOpen={onHoverWhileMenuOpen} isAnyMenuOpen={isAnyMenuOpen}>
      <MenuItem
        label="Keyboard Shortcuts"
        shortcut="Ctrl+/"
        onSelect={handleKeyboardShortcuts}
      />
      <MenuItem
        label="Documentation"
        onSelect={handleDocumentation}
      />

      <MenuSeparator />

      <MenuItem
        label="Report Issue"
        onSelect={handleReportIssue}
      />

      <MenuSeparator />

      <MenuItem
        label="About ForgeUI"
        onSelect={handleAbout}
      />
    </MenuBarItem>
  )
}
