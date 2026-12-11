import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../../test/mocks/forgeAPI'
import { useConnectionStore } from '../../stores/connectionStore'
import type { ComfyHealth } from '../../../shared/comfyHealth'
import { StatusBar } from './StatusBar'

let api: ForgeAPIMock & { ollama: { checkConnection: ReturnType<typeof vi.fn> }; comfyui: { checkConnection: ReturnType<typeof vi.fn> } }
let push: (health: ComfyHealth) => void

const health = (connected: boolean, url?: string): ComfyHealth => ({ connected, ...(url ? { url } : {}), checkedAt: 2, since: 2 })

beforeEach(() => {
  api = installForgeAPIMock() as typeof api
  ;(api as any).ollama = { ...(api as any).ollama, checkConnection: vi.fn().mockResolvedValue({ connected: true, model: 'llama' }) }
  ;(api.comfyui as any).checkConnection = vi.fn().mockResolvedValue({ connected: true })
  push = () => {}
  api.comfyui.onHealth.mockImplementation(((cb: (h: ComfyHealth) => void) => {
    push = cb
    return () => {}
  }) as never)
  useConnectionStore.setState({ comfyuiConnected: false, comfyuiError: null, comfyuiUrl: null, ollamaConnected: false })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('StatusBar: ComfyUI health', () => {
  it('follows the health monitor: green when it reports ComfyUI, red when it drops, green again on its own', async () => {
    render(<StatusBar />)
    await act(async () => {})

    act(() => push(health(true, 'http://127.0.0.1:8000')))
    expect(screen.getByTitle('ComfyUI connected at http://127.0.0.1:8000')).toHaveTextContent('ComfyUIconnected')

    act(() => push(health(false)))
    const down = screen.getByTitle(/ComfyUI is not reachable\. ForgeUI checks every 15 seconds and turns this green when ComfyUI is back\./)
    expect(down).toHaveTextContent('not reachable')

    act(() => push(health(true, 'http://127.0.0.1:8001')))
    expect(screen.getByTitle('ComfyUI connected at http://127.0.0.1:8001')).toBeInTheDocument()
  })

  it('shows the last known health at mount, and ignores a monitor that has not checked yet', async () => {
    api.comfyui.getHealth.mockResolvedValueOnce(health(true, 'http://127.0.0.1:8000'))
    render(<StatusBar />)
    expect(await screen.findByTitle('ComfyUI connected at http://127.0.0.1:8000')).toBeInTheDocument()
  })

  it('does not poll ComfyUI from the window; Ollama is still checked every 15s', async () => {
    vi.useFakeTimers()
    render(<StatusBar />)
    await act(async () => {})
    expect(api.ollama.checkConnection).toHaveBeenCalledTimes(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_000)))
    expect(api.ollama.checkConnection).toHaveBeenCalledTimes(2)
    expect(api.comfyui.checkConnection).not.toHaveBeenCalled()
    expect(api.comfyui.checkHealth).not.toHaveBeenCalled()
  })

  it('the refresh button asks the monitor to check now', async () => {
    api.comfyui.checkHealth.mockResolvedValueOnce(health(true, 'http://127.0.0.1:8000'))
    render(<StatusBar />)
    await act(async () => {})
    await act(async () => fireEvent.click(screen.getByTitle('Click to refresh connection status')))
    expect(api.comfyui.checkHealth).toHaveBeenCalledTimes(1)
    expect(screen.getByTitle('ComfyUI connected at http://127.0.0.1:8000')).toBeInTheDocument()
  })

  it('falls back to polling from the window with an older preload', async () => {
    delete (api.comfyui as any).onHealth
    delete (api.comfyui as any).getHealth
    delete (api.comfyui as any).checkHealth
    render(<StatusBar />)
    await act(async () => {})
    expect(api.comfyui.checkConnection).toHaveBeenCalledTimes(1)
    expect(useConnectionStore.getState().comfyuiConnected).toBe(true)
  })
})
