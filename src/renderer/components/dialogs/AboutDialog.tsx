import { FC } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X, Anvil } from 'lucide-react'

interface AboutDialogProps {
  open: boolean
  onClose: () => void
}

export const AboutDialog: FC<AboutDialogProps> = ({ open, onClose }) => {
  const version = '1.0.0' // TODO: Get from package.json
  const electronVersion = window.process?.versions?.electron ?? 'N/A'
  const nodeVersion = window.process?.versions?.node ?? 'N/A'
  const chromeVersion = window.process?.versions?.chrome ?? 'N/A'

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl z-50 overflow-hidden">
          <div className="flex items-center justify-between p-4 border-b border-neutral-700">
            <Dialog.Title className="text-lg font-semibold text-neutral-100">
              About ForgeUI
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

          <div className="p-6">
            {/* Logo and Name */}
            <div className="flex items-center gap-4 mb-6">
              <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center">
                <Anvil size={32} className="text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-neutral-100">ForgeUI</h2>
                <p className="text-sm text-neutral-400">Version {version}</p>
              </div>
            </div>

            {/* Description */}
            <p className="text-sm text-neutral-300 mb-6">
              A local-first, AI-powered design tool combining text-to-UI generation,
              sketch-to-design conversion, and production-ready code export.
            </p>

            {/* System Info */}
            <div className="space-y-2 mb-6">
              <div className="flex justify-between text-xs">
                <span className="text-neutral-500">Electron</span>
                <span className="text-neutral-300 font-mono">{electronVersion}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-neutral-500">Node.js</span>
                <span className="text-neutral-300 font-mono">{nodeVersion}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-neutral-500">Chrome</span>
                <span className="text-neutral-300 font-mono">{chromeVersion}</span>
              </div>
            </div>

            {/* Links */}
            <div className="flex gap-4 text-xs">
              <a
                href="https://github.com/forgeui/forgeui"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 hover:underline"
              >
                GitHub
              </a>
              <a
                href="https://github.com/forgeui/forgeui/blob/main/LICENSE"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 hover:underline"
              >
                License
              </a>
              <a
                href="https://github.com/forgeui/forgeui#readme"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 hover:underline"
              >
                Documentation
              </a>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3 bg-neutral-900/50 border-t border-neutral-700 text-center">
            <p className="text-[10px] text-neutral-500">
              Made with passion for designers and developers
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
