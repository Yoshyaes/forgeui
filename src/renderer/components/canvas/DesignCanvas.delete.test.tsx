/**
 * Delete in the real layout: the canvas component and the app-wide shortcuts are both
 * mounted, as in App. One Delete must make one history entry, and one Undo must bring
 * the object back exactly once.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { installForgeAPIMock } from '../../../../test/mocks/forgeAPI'
import { useCanvasStore, useHistoryStore, CanvasObject } from '../../stores'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { DesignCanvas } from './DesignCanvas'
import { ActiveSelection } from 'fabric'

beforeAll(() => {
  // jsdom has no ResizeObserver; the canvas only uses it to follow its container's size.
  ;(globalThis as any).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const rect = (id: string, x = 10): CanvasObject =>
  ({
    id,
    type: 'rectangle',
    name: id,
    x,
    y: 10,
    width: 40,
    height: 40,
    rotation: 0,
    fill: '#f00',
    stroke: 'transparent',
    strokeWidth: 0,
    opacity: 1,
    visible: true,
    locked: false,
  }) as CanvasObject

function AppLike() {
  useKeyboardShortcuts()
  return (
    <div style={{ width: 800, height: 600, position: 'relative' }}>
      <DesignCanvas />
    </div>
  )
}

const fabricIds = () =>
  (useCanvasStore.getState().canvasInstance as any)
    .getObjects()
    .map((o: any) => o.customId)
    .filter(Boolean)
    .sort()

beforeEach(() => {
  installForgeAPIMock()
  useCanvasStore.setState({ objects: new Map(), selectedIds: [], canvasInstance: null } as any)
  useHistoryStore.getState().clear()
})

afterEach(() => {
  useHistoryStore.getState().clear()
})

describe('Delete on the canvas', () => {
  it('records one history entry, and one Undo fully restores the object', async () => {
    render(<AppLike />)
    await waitFor(() => expect(useCanvasStore.getState().canvasInstance).toBeTruthy())

    act(() => {
      useCanvasStore.getState().addObject(rect('a'))
      useCanvasStore.getState().addObject(rect('b', 100))
    })
    await waitFor(() => expect(fabricIds()).toEqual(['a', 'b']))
    act(() => useCanvasStore.getState().setSelection(['a']))
    useHistoryStore.getState().clear()

    const canvas = screen.getByLabelText('Canvas')
    canvas.focus()
    act(() => {
      fireEvent.keyDown(canvas, { key: 'Delete' })
    })

    await waitFor(() => expect(fabricIds()).toEqual(['b']))
    expect(Array.from(useCanvasStore.getState().objects.keys())).toEqual(['b'])
    expect(useHistoryStore.getState().undoStack).toHaveLength(1)

    act(() => {
      fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    })
    await waitFor(() => expect(fabricIds()).toEqual(['a', 'b']))
    expect(Array.from(useCanvasStore.getState().objects.keys()).sort()).toEqual(['a', 'b'])
    expect(useHistoryStore.getState().undoStack).toHaveLength(0)
  })

  it('Backspace deletes a multi-selection as one undo step', async () => {
    render(<AppLike />)
    await waitFor(() => expect(useCanvasStore.getState().canvasInstance).toBeTruthy())
    act(() => {
      useCanvasStore.getState().addObject(rect('a'))
      useCanvasStore.getState().addObject(rect('b', 100))
    })
    await waitFor(() => expect(fabricIds()).toEqual(['a', 'b']))
    act(() => useCanvasStore.getState().setSelection(['a', 'b']))
    useHistoryStore.getState().clear()

    const canvas = screen.getByLabelText('Canvas')
    canvas.focus()
    act(() => {
      fireEvent.keyDown(canvas, { key: 'Backspace' })
    })
    await waitFor(() => expect(fabricIds()).toEqual([]))
    expect(useHistoryStore.getState().undoStack).toHaveLength(1)

    act(() => {
      fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    })
    await waitFor(() => expect(fabricIds()).toEqual(['a', 'b']))
  })

  it('a multi-selection made in Fabric (drag-select) deletes as one undo step', async () => {
    render(<AppLike />)
    await waitFor(() => expect(useCanvasStore.getState().canvasInstance).toBeTruthy())
    act(() => {
      useCanvasStore.getState().addObject(rect('a'))
      useCanvasStore.getState().addObject(rect('b', 100))
    })
    await waitFor(() => expect(fabricIds()).toEqual(['a', 'b']))
    const fc = useCanvasStore.getState().canvasInstance as any
    act(() => {
      const sel = new ActiveSelection(fc.getObjects(), { canvas: fc })
      fc.setActiveObject(sel)
      fc.fire('selection:created', { selected: fc.getObjects() })
    })
    expect([...useCanvasStore.getState().selectedIds].sort()).toEqual(['a', 'b'])
    useHistoryStore.getState().clear()

    const canvas = screen.getByLabelText('Canvas')
    canvas.focus()
    act(() => {
      fireEvent.keyDown(canvas, { key: 'Delete' })
    })
    await waitFor(() => expect(fabricIds()).toEqual([]))
    expect(useCanvasStore.getState().objects.size).toBe(0)
    expect(useHistoryStore.getState().undoStack).toHaveLength(1)

    act(() => {
      fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    })
    await waitFor(() => expect(fabricIds()).toEqual(['a', 'b']))
    expect(useCanvasStore.getState().objects.size).toBe(2)
  })
})
