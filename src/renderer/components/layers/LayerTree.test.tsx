import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { LayerTree } from './LayerTree'
import { useCanvasStore, type CanvasObject } from '../../stores/canvasStore'

let counter = 0
function makeObject(overrides: Partial<CanvasObject> = {}): CanvasObject {
  counter += 1
  return {
    id: `obj-${counter}`,
    type: 'rectangle',
    name: `Layer ${counter}`,
    x: 0, y: 0, width: 100, height: 100, rotation: 0,
    fill: '#fff', stroke: '#000', strokeWidth: 1, opacity: 1,
    visible: true, locked: false,
    ...overrides,
  }
}

const store = () => useCanvasStore.getState()

/** The draggable row element that contains a given layer name. */
function row(name: string): HTMLElement {
  return screen.getByText(name).closest('div[draggable]') as HTMLElement
}

beforeEach(() => {
  store().clearAll()
})

describe('LayerTree rendering', () => {
  it('shows an empty state when there are no objects', () => {
    render(<LayerTree />)
    expect(screen.getByText('No objects yet')).toBeInTheDocument()
  })

  it('lists objects and hides the layer controls until something is selected', () => {
    store().addObject(makeObject({ name: 'Alpha' }))
    store().addObject(makeObject({ name: 'Beta' }))
    render(<LayerTree />)

    expect(screen.getByText('Alpha')).toBeInTheDocument()
    expect(screen.getByText('Beta')).toBeInTheDocument()
    expect(screen.queryByTitle('Bring to front')).not.toBeInTheDocument()
  })

  it('orders rows top-layer-first (highest z-index at the top)', () => {
    store().addObject(makeObject({ name: 'Bottom' })) // z 0
    store().addObject(makeObject({ name: 'Top' }))    // z 1
    render(<LayerTree />)

    const names = screen.getAllByText(/Bottom|Top/).map((el) => el.textContent)
    expect(names).toEqual(['Top', 'Bottom'])
  })
})

describe('selection', () => {
  it('selects a single layer on click and reveals the controls', () => {
    const a = makeObject({ name: 'Alpha' })
    store().addObject(a)
    render(<LayerTree />)

    fireEvent.click(screen.getByText('Alpha'))

    expect(store().selectedIds).toEqual([a.id])
    expect(screen.getByTitle('Bring to front')).toBeInTheDocument()
  })

  it('adds to the selection on shift-click', () => {
    const a = makeObject({ name: 'Alpha' })
    const b = makeObject({ name: 'Beta' })
    store().addObject(a)
    store().addObject(b)
    render(<LayerTree />)

    fireEvent.click(screen.getByText('Alpha'))
    fireEvent.click(screen.getByText('Beta'), { shiftKey: true })

    expect(store().selectedIds).toEqual([a.id, b.id])
  })
})

describe('per-row toggles', () => {
  it('toggles visibility via the eye button without selecting the row', () => {
    const a = makeObject({ name: 'Alpha', visible: true })
    store().addObject(a)
    render(<LayerTree />)

    const [eyeButton] = within(row('Alpha')).getAllByRole('button') // leaf row: [eye, lock]
    fireEvent.click(eyeButton)

    expect(store().objects.get(a.id)?.visible).toBe(false)
    expect(store().selectedIds).toEqual([]) // stopPropagation: no selection
  })

  it('toggles lock via the lock button', () => {
    const a = makeObject({ name: 'Alpha', locked: false })
    store().addObject(a)
    render(<LayerTree />)

    const buttons = within(row('Alpha')).getAllByRole('button')
    fireEvent.click(buttons[1]) // lock
    expect(store().objects.get(a.id)?.locked).toBe(true)
  })
})

describe('z-order controls', () => {
  it('brings the selected layer to the front', () => {
    const a = makeObject({ name: 'Alpha' }) // z 0
    const b = makeObject({ name: 'Beta' })  // z 1
    store().addObject(a)
    store().addObject(b)
    render(<LayerTree />)

    fireEvent.click(screen.getByText('Alpha')) // select a
    fireEvent.click(screen.getByTitle('Bring to front'))

    const topMost = store().getObjectsByZIndex().at(-1) // highest z-index
    expect(topMost?.id).toBe(a.id)
  })
})

describe('grouping', () => {
  it('disables Group with a single selection and groups with two', () => {
    const a = makeObject({ name: 'Alpha' })
    const b = makeObject({ name: 'Beta' })
    store().addObject(a)
    store().addObject(b)
    render(<LayerTree />)

    fireEvent.click(screen.getByText('Alpha'))
    expect(screen.getByTitle('Group (Ctrl+G)')).toBeDisabled()

    fireEvent.click(screen.getByText('Beta'), { shiftKey: true })
    expect(screen.getByTitle('Group (Ctrl+G)')).not.toBeDisabled()

    fireEvent.click(screen.getByTitle('Group (Ctrl+G)'))
    expect(store().getObjectsArray().some((o) => o.type === 'group')).toBe(true)
  })

  it('ungroups a selected group', () => {
    const a = makeObject({ name: 'Alpha' })
    const b = makeObject({ name: 'Beta' })
    store().addObject(a)
    store().addObject(b)
    store().groupObjects([a.id, b.id]) // selects the new group
    render(<LayerTree />)

    const ungroup = screen.getByTitle('Ungroup (Ctrl+Shift+G)')
    expect(ungroup).not.toBeDisabled()
    fireEvent.click(ungroup)
    expect(store().getObjectsArray().some((o) => o.type === 'group')).toBe(false)
  })
})

describe('expand / collapse', () => {
  it('hides group children until expanded, then reveals them', () => {
    const a = makeObject({ name: 'Child A' })
    const b = makeObject({ name: 'Child B' })
    store().addObject(a)
    store().addObject(b)
    store().groupObjects([a.id, b.id]) // group named "Group", children get parentId
    render(<LayerTree />)

    // Children are collapsed by default.
    expect(screen.queryByText('Child A')).not.toBeInTheDocument()

    const [expandButton] = within(row('Group')).getAllByRole('button') // group row: [chevron, eye, lock]
    fireEvent.click(expandButton)

    expect(screen.getByText('Child A')).toBeInTheDocument()
    expect(screen.getByText('Child B')).toBeInTheDocument()
  })
})
