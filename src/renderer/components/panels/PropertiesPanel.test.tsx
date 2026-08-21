import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

// Fabric needs a real canvas and is only used here for `instanceof` checks in the
// store→canvas sync. Mock it with bare classes so `new Ellipse()`/`new Line()` work.
vi.mock('fabric', () => ({ Ellipse: class Ellipse {}, Line: class Line {} }))

import { Ellipse, Line } from 'fabric'
import { PropertiesPanel } from './PropertiesPanel'
import { useCanvasStore, type CanvasObject } from '../../stores/canvasStore'

let counter = 0
function makeObject(overrides: Partial<CanvasObject> = {}): CanvasObject {
  counter += 1
  return {
    id: `obj-${counter}`, type: 'rectangle', name: `Object ${counter}`,
    x: 10, y: 20, width: 100, height: 100, rotation: 0,
    fill: '#fff', stroke: '#000', strokeWidth: 1, opacity: 1, visible: true, locked: false,
    ...overrides,
  }
}

const store = () => useCanvasStore.getState()

beforeEach(() => {
  store().clearAll()
  useCanvasStore.setState({ canvasInstance: null })
})

/** Set a labelled NumberInput inside a rendered section and commit it. */
function setNumber(label: string, value: string) {
  const wrapper = screen.getByText(label).closest('div') as HTMLElement
  const input = within(wrapper).getByRole('textbox')
  fireEvent.change(input, { target: { value } })
  fireEvent.blur(input)
}

/** Build a fake Fabric canvas holding one object that matches `id` and is `instanceof Cls`. */
function fakeCanvasWith(id: string, Cls: new () => object, extra: Record<string, unknown> = {}) {
  const fabricObj: any = new Cls()
  fabricObj.customId = id
  fabricObj.set = vi.fn()
  Object.assign(fabricObj, extra)
  const canvas: any = { getObjects: () => [fabricObj], renderAll: vi.fn() }
  return { fabricObj, canvas }
}

describe('selection states', () => {
  it('prompts to select an object when nothing is selected', () => {
    render(<PropertiesPanel />)
    expect(screen.getByText('Select an object to view and edit its properties')).toBeInTheDocument()
  })

  it('shows a multi-selection placeholder for >1 objects', () => {
    const a = makeObject(); const b = makeObject()
    store().addObject(a); store().addObject(b)
    store().setSelection([a.id, b.id])
    render(<PropertiesPanel />)
    expect(screen.getByText('2 objects selected')).toBeInTheDocument()
    expect(screen.getByText('Multi-selection editing coming soon')).toBeInTheDocument()
  })

  it('renders the editor with the object type/name and Transform section for a single selection', () => {
    const a = makeObject({ name: 'My Rect', type: 'rectangle' })
    store().addObject(a)
    store().setSelection([a.id])
    render(<PropertiesPanel />)
    expect(screen.getByText('My Rect')).toBeInTheDocument()
    expect(screen.getByText('Transform')).toBeInTheDocument()
    expect(screen.getByText('W')).toBeInTheDocument()
  })

  it('offers an "Edit with AI" button only for image objects with a src', () => {
    const img = makeObject({ type: 'image', src: 'data:image/png;base64,xx' })
    store().addObject(img)
    store().setSelection([img.id])
    render(<PropertiesPanel />)
    expect(screen.getByText('Edit with AI')).toBeInTheDocument()
  })
})

describe('store → Fabric sync (handleUpdate)', () => {
  it('updates both the store and the Fabric object', () => {
    const rect = makeObject({ type: 'rectangle' })
    store().addObject(rect)
    store().setSelection([rect.id])
    const { fabricObj, canvas } = fakeCanvasWith(rect.id, Rect)
    useCanvasStore.setState({ canvasInstance: canvas })

    render(<PropertiesPanel />)
    setNumber('X', '50')

    expect(store().objects.get(rect.id)?.x).toBe(50) // store updated
    expect(fabricObj.set).toHaveBeenCalledWith({ left: 50 }) // x -> left
    expect(canvas.renderAll).toHaveBeenCalled()
  })

  it('maps width to rx for an Ellipse', () => {
    const ell = makeObject({ type: 'ellipse', width: 100 })
    store().addObject(ell)
    store().setSelection([ell.id])
    const { fabricObj } = setupCanvas(ell.id, Ellipse as unknown as new () => object)

    render(<PropertiesPanel />)
    setNumber('W', '80')

    expect(fabricObj.set).toHaveBeenCalledWith({ rx: 40 }) // width/2
  })

  it('maps width to a Rect width + scaleX reset for non-ellipse/line objects', () => {
    const rect = makeObject({ type: 'rectangle', width: 100 })
    store().addObject(rect)
    store().setSelection([rect.id])
    const { fabricObj } = setupCanvas(rect.id, Rect)

    render(<PropertiesPanel />)
    setNumber('W', '80')

    expect(fabricObj.set).toHaveBeenCalledWith({ width: 80, scaleX: 1 })
  })

  it('maps width to x2 for a Line (x1 + width)', () => {
    const line = makeObject({ type: 'line', width: 100 })
    store().addObject(line)
    store().setSelection([line.id])
    const { fabricObj } = setupCanvas(line.id, Line as unknown as new () => object, { x1: 5, y1: 0 })

    render(<PropertiesPanel />)
    setNumber('W', '80')

    expect(fabricObj.set).toHaveBeenCalledWith({ x2: 85 }) // x1(5) + width(80)
  })
})

// A plain non-Ellipse/non-Line class for the "Rect and other objects" branch.
class Rect {}

function setupCanvas(id: string, Cls: new () => object, extra: Record<string, unknown> = {}) {
  const { fabricObj, canvas } = fakeCanvasWith(id, Cls, extra)
  useCanvasStore.setState({ canvasInstance: canvas })
  return { fabricObj, canvas }
}
