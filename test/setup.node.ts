/**
 * Node-project test setup.
 *
 * Several services do a value import of `electron` (e.g. ComfyUIService:
 * `import { BrowserWindow } from 'electron'`). In a Node test env `electron`
 * resolves to a path string, not the API, so any module that transitively loads
 * it would throw at import time. Stub it globally here so importing those
 * modules is safe. Pure modules (workflow builders, exporters) elide the import
 * entirely and never touch this — it's a safety net for transitive loads.
 *
 * Extend this file in later milestones (e.g. a controllable WebSocket fake for
 * ComfyUIService progress tests).
 */
import { vi } from 'vitest'

vi.mock('electron', () => {
  class FakeBrowserWindow {
    static getAllWindows() {
      return []
    }
    webContents = { send: vi.fn() }
  }
  return {
    BrowserWindow: FakeBrowserWindow,
    app: {
      getPath: () => '/tmp/forgeui-test',
      getName: () => 'forgeui',
      whenReady: () => Promise.resolve(),
      on: vi.fn(),
      quit: vi.fn(),
    },
    ipcMain: { handle: vi.fn(), on: vi.fn(), removeHandler: vi.fn() },
    dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
    shell: { openExternal: vi.fn() },
  }
})
