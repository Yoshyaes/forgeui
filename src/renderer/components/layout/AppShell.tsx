import { FC } from 'react'
import { TitleBar } from './TitleBar'
import { Toolbar } from './Toolbar'
import { LeftSidebar } from './LeftSidebar'
import { RightSidebar } from './RightSidebar'
import { StatusBar } from './StatusBar'
import { DesignCanvas } from '../canvas'
import { MenuBar } from '../menu'
import { useUIStore } from '../../stores/uiStore'
import { KeyboardShortcutsDialog } from '../dialogs/KeyboardShortcutsDialog'
import { AboutDialog } from '../dialogs/AboutDialog'
import { PreferencesDialog } from '../dialogs/PreferencesDialog'
import { ImageEditModal } from '../ai'

export const AppShell: FC = () => {
  const {
    leftSidebarVisible,
    rightSidebarVisible,
    statusBarVisible,
    keyboardShortcutsOpen,
    closeKeyboardShortcuts,
    aboutOpen,
    closeAbout,
    preferencesOpen,
    closePreferences
  } = useUIStore()

  return (
    <div className="h-screen w-screen flex flex-col bg-neutral-900 text-neutral-100 overflow-hidden">
      <TitleBar />
      <MenuBar />
      <Toolbar />
      <div className="flex flex-1 overflow-hidden">
        {leftSidebarVisible && <LeftSidebar />}
        <main className="flex-1 relative overflow-hidden bg-neutral-800">
          <DesignCanvas />
        </main>
        {rightSidebarVisible && <RightSidebar />}
      </div>
      {statusBarVisible && <StatusBar />}

      {/* Dialogs */}
      <KeyboardShortcutsDialog open={keyboardShortcutsOpen} onClose={closeKeyboardShortcuts} />
      <AboutDialog open={aboutOpen} onClose={closeAbout} />
      <PreferencesDialog open={preferencesOpen} onClose={closePreferences} />

      {/* Image Edit Modal */}
      <ImageEditModal />
    </div>
  )
}
