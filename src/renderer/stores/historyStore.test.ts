import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { useHistoryStore } from './historyStore'
import { useCanvasStore, type CanvasObject } from './canvasStore'

let counter = 0
function makeObject(overrides: Partial<CanvasObject> = {}): CanvasObject {
  counter += 1
  return {
    id: `obj-${counter}`,
    type: 'rectangle',
    name: `Object ${counter}`,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    fill: '#ffffff',
    stroke: '#000000',
    strokeWidth: 1,
    opacity: 1,
    visible: true,
    locked: false,
    ...overrides,
  }
}

const history = () => useHistoryStore.getState()
const canvas = () => useCanvasStore.getState()

beforeEach(() => {
  canvas().clearAll()
  history().clear()
  useHistoryStore.setState({ isRecording: true })
})

afterEach(() => {
  // Defensively close any batch a test left open (module-level state).
  history().endBatch()
})

describe('pushEntry', () => {
  it('records an entry with a timestamp and exposes canUndo', () => {
    history().pushEntry({ type: 'add', objects: [makeObject()] })
    expect(history().undoStack).toHaveLength(1)
    expect(history().undoStack[0].timestamp).toBeTypeOf('number')
    expect(history().canUndo()).toBe(true)
    expect(history().canRedo()).toBe(false)
  })

  it('does nothing while recording is disabled', () => {
    useHistoryStore.setState({ isRecording: false })
    history().pushEntry({ type: 'add', objects: [makeObject()] })
    expect(history().undoStack).toHaveLength(0)
  })

  it('clears the redo stack when a new action is pushed', () => {
    useHistoryStore.setState({ redoStack: [{ type: 'add', timestamp: 1, objects: [] }] })
    history().pushEntry({ type: 'add', objects: [makeObject()] })
    expect(history().redoStack).toHaveLength(0)
  })

  it('caps the undo stack at maxStackSize, dropping the oldest', () => {
    const max = history().maxStackSize
    for (let i = 0; i < max + 5; i++) {
      history().pushEntry({ type: 'add', objects: [makeObject()] })
    }
    expect(history().undoStack).toHaveLength(max)
  })
})

describe('undo / redo against the canvas', () => {
  it('undoing an "add" deletes the object; redo re-adds it', () => {
    const a = makeObject()
    canvas().addObject(a)
    history().pushEntry({ type: 'add', objects: [a] })

    history().undo()
    expect(canvas().objects.get(a.id)).toBeUndefined()
    expect(history().undoStack).toHaveLength(0)
    expect(history().redoStack).toHaveLength(1)

    history().redo()
    expect(canvas().objects.get(a.id)).toBeDefined()
    expect(history().undoStack).toHaveLength(1)
    expect(history().redoStack).toHaveLength(0)
  })

  it('undoing an "update" restores the previous state; redo applies the new one', () => {
    const a = makeObject({ fill: 'red' })
    canvas().addObject(a)
    canvas().updateObject(a.id, { fill: 'blue' })
    history().pushEntry({
      type: 'update',
      objectId: a.id,
      previousState: { fill: 'red' },
      newState: { fill: 'blue' },
    })

    history().undo()
    expect(canvas().objects.get(a.id)?.fill).toBe('red')

    history().redo()
    expect(canvas().objects.get(a.id)?.fill).toBe('blue')
  })

  it('does not record while applying an undo (isRecording restored afterwards)', () => {
    const a = makeObject()
    canvas().addObject(a)
    history().pushEntry({ type: 'add', objects: [a] })
    history().undo()
    expect(history().isRecording).toBe(true)
  })
})

describe('batching', () => {
  it('buffers entries and flushes them as a single multi entry on endBatch', () => {
    history().startBatch()
    history().pushEntry({ type: 'add', objects: [makeObject()] })
    history().pushEntry({ type: 'add', objects: [makeObject()] })
    // buffered, not yet on the undo stack
    expect(history().undoStack).toHaveLength(0)

    history().endBatch()
    expect(history().undoStack).toHaveLength(1)
    const entry = history().undoStack[0]
    expect(entry.type).toBe('multi')
    expect(entry.entries).toHaveLength(2)
  })

  it('endBatch with no buffered entries adds nothing', () => {
    history().startBatch()
    history().endBatch()
    expect(history().undoStack).toHaveLength(0)
  })
})
