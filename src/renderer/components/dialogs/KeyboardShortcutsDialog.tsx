import { FC } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

interface KeyboardShortcutsDialogProps {
  open: boolean
  onClose: () => void
}

interface ShortcutGroup {
  title: string
  shortcuts: { keys: string; description: string }[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'File',
    shortcuts: [
      { keys: 'Ctrl+N', description: 'New Project' },
      { keys: 'Ctrl+O', description: 'Open Project' },
      { keys: 'Ctrl+S', description: 'Save Project' },
      { keys: 'Ctrl+Shift+S', description: 'Save As' },
    ],
  },
  {
    title: 'Edit',
    shortcuts: [
      { keys: 'Ctrl+Z', description: 'Undo' },
      { keys: 'Ctrl+Shift+Z', description: 'Redo' },
      { keys: 'Ctrl+X', description: 'Cut' },
      { keys: 'Ctrl+C', description: 'Copy' },
      { keys: 'Ctrl+V', description: 'Paste' },
      { keys: 'Ctrl+D', description: 'Duplicate' },
      { keys: 'Delete', description: 'Delete' },
      { keys: 'Ctrl+A', description: 'Select All' },
      { keys: 'Ctrl+Shift+A', description: 'Deselect All' },
    ],
  },
  {
    title: 'View',
    shortcuts: [
      { keys: 'Ctrl+=', description: 'Zoom In' },
      { keys: 'Ctrl+-', description: 'Zoom Out' },
      { keys: 'Ctrl+0', description: 'Zoom to 100%' },
      { keys: 'Ctrl+1', description: 'Zoom to Fit' },
      { keys: 'G', description: 'Toggle Grid' },
      { keys: 'Shift+S', description: 'Toggle Snap to Grid' },
    ],
  },
  {
    title: 'Object',
    shortcuts: [
      { keys: 'Ctrl+]', description: 'Bring Forward' },
      { keys: 'Ctrl+Shift+]', description: 'Bring to Front' },
      { keys: 'Ctrl+[', description: 'Send Backward' },
      { keys: 'Ctrl+Shift+[', description: 'Send to Back' },
      { keys: 'Ctrl+G', description: 'Group' },
      { keys: 'Ctrl+Shift+G', description: 'Ungroup' },
      { keys: 'Ctrl+L', description: 'Lock' },
      { keys: 'Ctrl+Shift+L', description: 'Unlock All' },
    ],
  },
  {
    title: 'Tools',
    shortcuts: [
      { keys: 'V', description: 'Select Tool' },
      { keys: 'H', description: 'Pan Tool' },
      { keys: 'F', description: 'Frame Tool' },
      { keys: 'R', description: 'Rectangle Tool' },
      { keys: 'O', description: 'Ellipse Tool' },
      { keys: 'L', description: 'Line Tool' },
      { keys: 'T', description: 'Text Tool' },
    ],
  },
  {
    title: 'General',
    shortcuts: [
      { keys: 'Ctrl+,', description: 'Preferences' },
      { keys: 'Ctrl+/', description: 'Keyboard Shortcuts' },
      { keys: 'Alt+F', description: 'File Menu' },
      { keys: 'Alt+E', description: 'Edit Menu' },
      { keys: 'Alt+V', description: 'View Menu' },
      { keys: 'Escape', description: 'Close Menu/Dialog' },
    ],
  },
]

export const KeyboardShortcutsDialog: FC<KeyboardShortcutsDialogProps> = ({ open, onClose }) => {
  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] max-h-[80vh] bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl z-50 overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-neutral-700">
            <Dialog.Title className="text-lg font-semibold text-neutral-100">
              Keyboard Shortcuts
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                className="p-1 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-700 rounded transition-colors"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>

          <div className="p-4 overflow-y-auto max-h-[calc(80vh-60px)]">
            <div className="grid grid-cols-2 gap-6">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title}>
                  <h3 className="text-sm font-medium text-neutral-300 mb-2">{group.title}</h3>
                  <div className="space-y-1">
                    {group.shortcuts.map((shortcut) => (
                      <div
                        key={shortcut.keys}
                        className="flex items-center justify-between py-1 px-2 rounded hover:bg-neutral-700/50"
                      >
                        <span className="text-xs text-neutral-400">{shortcut.description}</span>
                        <kbd className="px-2 py-0.5 text-[10px] font-mono bg-neutral-700 text-neutral-300 rounded border border-neutral-600">
                          {shortcut.keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
