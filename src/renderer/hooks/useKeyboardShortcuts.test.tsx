import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { installForgeAPIMock } from '../../../test/mocks/forgeAPI'
import { useCanvasStore, useHistoryStore, CanvasObject } from '../stores'
import { useUIStore } from '../stores/uiStore'
import { useKeyboardShortcuts } from './useKeyboardShortcuts'
import { canvasShortcutScopeProps, isCanvasShortcutTarget } from '../lib/shortcutScope'

const rect = (id: string): CanvasObject =>
  ({
    id,
    type: 'rectangle',
    name: id,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    fill: '#fff',
    stroke: 'transparent',
    strokeWidth: 0,
    opacity: 1,
    visible: true,
    locked: false,
  }) as CanvasObject

/** The app layout in miniature: a canvas, a layers list and a side panel. */
function Harness() {
  useKeyboardShortcuts()
  return (
    <div>
      <div {...canvasShortcutScopeProps} data-testid="canvas">
        <canvas data-testid="fabric" />
      </div>
      <div {...canvasShortcutScopeProps} data-testid="layers">
        <button type="button">Layer a</button>
        <input aria-label="Rename layer" />
      </div>
      <aside aria-label="Generate panel">
        <button type="button">Use as init</button>
        <textarea aria-label="Prompt" />
        <div data-testid="panel-blank" tabIndex={-1} />
      </aside>
      <div role="dialog" aria-label="Dialog">
        <button type="button">OK</button>
      </div>
    </div>
  )
}

const ids = () => Array.from(useCanvasStore.getState().objects.keys()).sort()
const selected = () => [...useCanvasStore.getState().selectedIds].sort()
const press = (el: Element, key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
  ;(el as HTMLElement).focus?.()
  fireEvent.keyDown(el, { key, ...mods })
}

beforeEach(() => {
  installForgeAPIMock()
  useCanvasStore.setState({ objects: new Map(), selectedIds: [] })
  useHistoryStore.getState().clear?.()
  const store = useCanvasStore.getState()
  store.addObject(rect('a'))
  store.addObject(rect('b'))
  store.setSelection(['a'])
})

describe('canvas shortcuts outside the canvas', () => {
  it.each([
    ['a side-panel button', () => screen.getByRole('button', { name: 'Use as init' })],
    ['blank side-panel space', () => screen.getByTestId('panel-blank')],
    ['the prompt textarea', () => screen.getByRole('textbox', { name: 'Prompt' })],
    ['a dialog', () => screen.getByRole('button', { name: 'OK' })],
    ['the page body', () => document.body],
  ])('Ctrl+A then Delete from %s leaves the canvas alone', (_where, target) => {
    render(<Harness />)
    press(target(), 'a', { ctrlKey: true })
    press(target(), 'Delete')
    press(target(), 'Backspace')
    expect(selected()).toEqual(['a'])
    expect(ids()).toEqual(['a', 'b'])
  })

  it('Ctrl+Z from a side panel does not undo canvas history', () => {
    render(<Harness />)
    press(screen.getByTestId('canvas'), 'Delete')
    expect(ids()).toEqual(['b'])
    press(screen.getByRole('button', { name: 'Use as init' }), 'z', { ctrlKey: true })
    expect(ids()).toEqual(['b'])
  })

  it('tool keys typed outside the canvas do not switch tools or toggle the grid', async () => {
    const { useToolStore, useGridStore } = await import('../stores')
    render(<Harness />)
    const before = { tool: useToolStore.getState().activeTool, grid: useGridStore.getState().showGrid }
    press(screen.getByRole('button', { name: 'Use as init' }), 'r')
    press(screen.getByRole('button', { name: 'Use as init' }), 'g')
    expect(useToolStore.getState().activeTool).toBe(before.tool)
    expect(useGridStore.getState().showGrid).toBe(before.grid)
  })
})

describe('canvas shortcuts inside the canvas and the layers list', () => {
  it('Delete removes the selection when the canvas has focus', () => {
    render(<Harness />)
    press(screen.getByTestId('fabric'), 'Delete')
    expect(ids()).toEqual(['b'])
  })

  it('Ctrl+A selects all and Ctrl+Shift+A deselects all from the layers list', () => {
    render(<Harness />)
    const layer = screen.getByRole('button', { name: 'Layer a' })
    press(layer, 'a', { ctrlKey: true })
    expect(selected()).toEqual(['a', 'b'])
    press(layer, 'A', { ctrlKey: true, shiftKey: true })
    expect(selected()).toEqual([])
  })

  it('Ctrl+Z undoes a delete from the canvas', () => {
    render(<Harness />)
    const canvas = screen.getByTestId('canvas')
    press(canvas, 'Delete')
    press(canvas, 'z', { ctrlKey: true })
    expect(ids()).toEqual(['a', 'b'])
  })

  it('typing in a field inside the layers list is not a shortcut', () => {
    render(<Harness />)
    press(screen.getByRole('textbox', { name: 'Rename layer' }), 'Backspace')
    expect(ids()).toEqual(['a', 'b'])
  })
})

describe('app shortcuts', () => {
  it('Ctrl+, opens preferences from a side panel, but not while typing', () => {
    useUIStore.setState({ preferencesOpen: false } as any)
    render(<Harness />)
    press(screen.getByRole('textbox', { name: 'Prompt' }), ',', { ctrlKey: true })
    expect((useUIStore.getState() as any).preferencesOpen).toBe(false)
    press(screen.getByRole('button', { name: 'Use as init' }), ',', { ctrlKey: true })
    expect((useUIStore.getState() as any).preferencesOpen).toBe(true)
  })
})

describe('isCanvasShortcutTarget', () => {
  it('accepts only non-editable elements inside a canvas scope', () => {
    render(<Harness />)
    expect(isCanvasShortcutTarget(screen.getByTestId('canvas'))).toBe(true)
    expect(isCanvasShortcutTarget(screen.getByTestId('fabric'))).toBe(true)
    expect(isCanvasShortcutTarget(screen.getByRole('textbox', { name: 'Rename layer' }))).toBe(false)
    expect(isCanvasShortcutTarget(screen.getByTestId('panel-blank'))).toBe(false)
    expect(isCanvasShortcutTarget(document.body)).toBe(false)
    expect(isCanvasShortcutTarget(null)).toBe(false)
  })
})
