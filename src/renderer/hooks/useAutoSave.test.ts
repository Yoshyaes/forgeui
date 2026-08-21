import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useAutoSave } from './useAutoSave'
import { useProjectStore } from '../stores/projectStore'
import { useCanvasStore } from '../stores/canvasStore'
import { useAutoSaveStore } from '../stores/autoSaveStore'

function fakeProject(): any {
  return {
    metadata: { id: 'p1', name: 'Proj', workspaceId: null, createdAt: 'x', updatedAt: 'x' },
    canvas: { objects: [], zoom: 1, panX: 0, panY: 0, selectedIds: [] },
    settings: { autoSaveEnabled: true, autoSaveIntervalMs: 30000 },
  }
}

let saveMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.useFakeTimers()
  useCanvasStore.getState().clearAll()
  useAutoSaveStore.getState().reset()
  useAutoSaveStore.setState({ isEnabled: true, intervalMs: 30000 })
  saveMock = vi.fn().mockResolvedValue(true)
  useProjectStore.setState({ currentProject: fakeProject(), isDirty: false, saveProject: saveMock as never })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useAutoSave', () => {
  it('debounces a save until the interval elapses after becoming dirty', async () => {
    renderHook(() => useAutoSave())

    act(() => {
      useProjectStore.setState({ isDirty: true })
    })

    // Not yet — still within the debounce window
    expect(saveMock).not.toHaveBeenCalled()

    await act(async () => {
      vi.advanceTimersByTime(30000)
      await Promise.resolve()
    })

    expect(saveMock).toHaveBeenCalledTimes(1)
  })

  it('does not save while clean', async () => {
    renderHook(() => useAutoSave())
    await act(async () => {
      vi.advanceTimersByTime(30000)
      await Promise.resolve()
    })
    expect(saveMock).not.toHaveBeenCalled()
  })

  it('manualSave forces a save and reports the project state', async () => {
    const { result } = renderHook(() => useAutoSave())
    expect(result.current.hasProject).toBe(true)

    let returned: boolean | undefined
    await act(async () => {
      returned = await result.current.manualSave()
    })

    expect(saveMock).toHaveBeenCalledWith(true) // forced
    expect(returned).toBe(true)
  })
})
