import { describe, it, expect, beforeEach } from 'vitest'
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

const store = () => useCanvasStore.getState()

beforeEach(() => {
  store().clearAll()
})

describe('addObject', () => {
  it('auto-assigns sequential z-indices and advances nextZIndex', () => {
    const a = makeObject()
    const b = makeObject()
    store().addObject(a)
    store().addObject(b)

    expect(store().objects.get(a.id)?.zIndex).toBe(0)
    expect(store().objects.get(b.id)?.zIndex).toBe(1)
    expect(store().nextZIndex).toBe(2)
  })

  it('respects an explicit z-index and keeps nextZIndex ahead of it', () => {
    const a = makeObject({ zIndex: 10 })
    store().addObject(a)
    expect(store().objects.get(a.id)?.zIndex).toBe(10)
    expect(store().nextZIndex).toBe(11)
  })
})

describe('layer ordering', () => {
  it('bringForward swaps z-index with the next-higher neighbor', () => {
    const a = makeObject()
    const b = makeObject()
    store().addObject(a) // z 0
    store().addObject(b) // z 1
    store().bringForward(a.id)

    expect(store().objects.get(a.id)?.zIndex).toBe(1)
    expect(store().objects.get(b.id)?.zIndex).toBe(0)
  })

  it('bringForward is a no-op for the top object', () => {
    const a = makeObject()
    const b = makeObject()
    store().addObject(a)
    store().addObject(b)
    store().bringForward(b.id) // already top
    expect(store().objects.get(b.id)?.zIndex).toBe(1)
  })

  it('sendToBack drops the object below the current minimum', () => {
    const a = makeObject()
    const b = makeObject()
    store().addObject(a) // z 0
    store().addObject(b) // z 1
    store().sendToBack(b.id)
    expect(store().objects.get(b.id)?.zIndex).toBe(-1)
  })

  it('getObjectsByZIndex returns objects in ascending z order', () => {
    const a = makeObject()
    const b = makeObject()
    const c = makeObject()
    store().addObject(a)
    store().addObject(b)
    store().addObject(c)
    store().sendToBack(c.id)
    const order = store().getObjectsByZIndex().map((o) => o.id)
    expect(order).toEqual([c.id, a.id, b.id])
  })
})

describe('reorderLayer', () => {
  it('reassigns contiguous z-indices based on the new position', () => {
    const a = makeObject()
    const b = makeObject()
    const c = makeObject()
    ;[a, b, c].forEach((o) => store().addObject(o))
    // move a (index 0) to index 2
    store().reorderLayer(a.id, 2)
    const order = store().getObjectsByZIndex().map((o) => o.id)
    expect(order).toEqual([b.id, c.id, a.id])
    expect(store().getObjectsByZIndex().map((o) => o.zIndex)).toEqual([0, 1, 2])
  })
})

describe('grouping', () => {
  it('returns null when fewer than two objects are supplied', () => {
    const a = makeObject()
    store().addObject(a)
    expect(store().groupObjects([a.id])).toBeNull()
  })

  it('creates a group sized to the bounding box and sets child parentIds', () => {
    const a = makeObject({ x: 10, y: 10, width: 100, height: 100 })
    const b = makeObject({ x: 60, y: 80, width: 100, height: 100 })
    store().addObject(a)
    store().addObject(b)

    const groupId = store().groupObjects([a.id, b.id])
    expect(groupId).toBeTypeOf('string')

    const group = store().objects.get(groupId!)!
    expect(group.type).toBe('group')
    expect(group.x).toBe(10)
    expect(group.y).toBe(10)
    expect(group.width).toBe(150) // (60+100) - 10
    expect(group.height).toBe(170) // (80+100) - 10
    expect(group.children).toEqual([a.id, b.id])
    expect(store().objects.get(a.id)?.parentId).toBe(groupId)
    expect(store().selectedIds).toEqual([groupId])
  })

  it('ungroup removes the group and clears child parentIds', () => {
    const a = makeObject()
    const b = makeObject()
    store().addObject(a)
    store().addObject(b)
    const groupId = store().groupObjects([a.id, b.id])!

    store().ungroupObjects(groupId)
    expect(store().objects.get(groupId)).toBeUndefined()
    expect(store().objects.get(a.id)?.parentId).toBeUndefined()
    expect(store().selectedIds).toEqual([a.id, b.id])
  })
})

describe('selection', () => {
  it('adds without duplicates and removes', () => {
    store().addToSelection('x')
    store().addToSelection('x')
    expect(store().selectedIds).toEqual(['x'])
    store().removeFromSelection('x')
    expect(store().selectedIds).toEqual([])
  })

  it('deleting an object also removes it from the selection', () => {
    const a = makeObject()
    store().addObject(a)
    store().setSelection([a.id])
    store().deleteObject(a.id)
    expect(store().objects.get(a.id)).toBeUndefined()
    expect(store().selectedIds).toEqual([])
  })
})

describe('zoom', () => {
  it('clamps zoom to the [0.1, 10] range', () => {
    store().setZoom(50)
    expect(store().zoom).toBe(10)
    store().setZoom(0.001)
    expect(store().zoom).toBe(0.1)
  })
})
