import { describe, it, expect, beforeEach } from 'vitest'
import { useComponentStore, computeInstanceProperties, type MasterComponent, type ComponentInstance } from './componentStore'
import type { CanvasObject } from './canvasStore'

let counter = 0
function baseObject(overrides: Partial<CanvasObject> = {}): CanvasObject {
  counter += 1
  return {
    id: `co-${counter}`, type: 'rectangle', name: `Base ${counter}`,
    x: 0, y: 0, width: 100, height: 100, rotation: 0,
    fill: '#ff0000', stroke: '#000', strokeWidth: 1, opacity: 1, visible: true, locked: false,
    ...overrides,
  }
}

const store = () => useComponentStore.getState()

beforeEach(() => {
  useComponentStore.setState({ masterComponents: new Map(), instances: new Map() })
})

describe('master components', () => {
  it('creates a master with a default category and a copied base object', () => {
    const base = baseObject()
    const id = store().createMasterComponent('Button', base)
    const master = store().getMasterComponent(id)!
    expect(master.name).toBe('Button')
    expect(master.category).toBe('Custom')
    expect(master.baseObject).toEqual(base)
    expect(master.baseObject).not.toBe(base) // copied, not referenced
  })

  it('updates a master and bumps updatedAt', () => {
    const id = store().createMasterComponent('Button', baseObject())
    const before = store().getMasterComponent(id)!.updatedAt
    store().updateMasterComponent(id, { name: 'Primary Button' })
    const after = store().getMasterComponent(id)!
    expect(after.name).toBe('Primary Button')
    expect(after.updatedAt).toBeGreaterThanOrEqual(before)
  })

  it('deletes a master and cascades its instances', () => {
    const id = store().createMasterComponent('Button', baseObject())
    store().createInstance(id, 'canvas-1')
    store().createInstance(id, 'canvas-2')
    expect(store().getInstancesByMaster(id)).toHaveLength(2)

    store().deleteMasterComponent(id)
    expect(store().getMasterComponent(id)).toBeUndefined()
    expect(store().getInstancesByMaster(id)).toHaveLength(0)
  })

  it('duplicates a master with a new id, " Copy" name, and regenerated child ids', () => {
    const id = store().createMasterComponent('Button', baseObject())
    store().addVariant(id, 'Large', { width: 200 })
    const original = store().getMasterComponent(id)!

    const copyId = store().duplicateMasterComponent(id)!
    const copy = store().getMasterComponent(copyId)!
    expect(copyId).not.toBe(id)
    expect(copy.name).toBe('Button Copy')
    expect(copy.baseObject.id).not.toBe(original.baseObject.id) // fresh base id
    expect(copy.variants[0].id).not.toBe(original.variants[0].id) // fresh variant id
    expect(store().duplicateMasterComponent('missing')).toBeNull()
  })
})

describe('variants', () => {
  it('adds, updates, and lists variants; returns null for an unknown master', () => {
    const id = store().createMasterComponent('Button', baseObject())
    const vId = store().addVariant(id, 'Large', { width: 200 })!
    expect(store().getMasterComponent(id)!.variants).toHaveLength(1)

    store().updateVariant(id, vId, { name: 'X-Large' })
    expect(store().getMasterComponent(id)!.variants[0].name).toBe('X-Large')

    expect(store().addVariant('missing', 'V', {})).toBeNull()
  })

  it('deleting a variant clears it from instances that used it', () => {
    const id = store().createMasterComponent('Button', baseObject())
    const vId = store().addVariant(id, 'Large', { width: 200 })!
    const instId = store().createInstance(id, 'canvas-1', vId)
    expect(store().getInstance(instId)!.variantId).toBe(vId)

    store().deleteVariant(id, vId)
    expect(store().getMasterComponent(id)!.variants).toHaveLength(0)
    expect(store().getInstance(instId)!.variantId).toBeUndefined() // detached from deleted variant
  })
})

describe('instances', () => {
  it('creates, overrides (merged), resets, and switches variant', () => {
    const id = store().createMasterComponent('Button', baseObject())
    const v1 = store().addVariant(id, 'Large', { width: 200 })!
    const instId = store().createInstance(id, 'canvas-1')

    store().updateInstanceOverrides(instId, { fill: '#00ff00' })
    store().updateInstanceOverrides(instId, { x: 50 })
    expect(store().getInstance(instId)!.overrides).toEqual({ fill: '#00ff00', x: 50 }) // merged

    store().switchInstanceVariant(instId, v1)
    expect(store().getInstance(instId)!.variantId).toBe(v1)

    store().resetInstanceOverrides(instId)
    expect(store().getInstance(instId)!.overrides).toEqual({})
  })

  it('deletes / detaches an instance', () => {
    const id = store().createMasterComponent('Button', baseObject())
    const instId = store().createInstance(id, 'canvas-1')
    store().deleteInstance(instId)
    expect(store().getInstance(instId)).toBeUndefined()
  })
})

describe('queries', () => {
  it('finds masters/instances by canvas object id and groups by category', () => {
    const base = baseObject()
    const id = store().createMasterComponent('Card', base, 'Layout')
    store().createMasterComponent('Button', baseObject(), 'Custom')
    const instId = store().createInstance(id, 'canvas-9')

    expect(store().getMasterByCanvasObject(base.id)?.name).toBe('Card')
    expect(store().getInstanceByCanvasObject('canvas-9')?.id).toBe(instId)
    expect(store().getComponentsByCategory('Layout').map((m) => m.name)).toEqual(['Card'])
    expect(store().getCategories().sort()).toEqual(['Custom', 'Layout'])
  })
})

describe('computeInstanceProperties', () => {
  it('layers base ← variant ← overrides and forces the canvas object id', () => {
    const master: MasterComponent = {
      id: 'm1', name: 'M', category: 'Custom',
      baseObject: baseObject({ fill: '#ff0000', width: 100, height: 100 }),
      variants: [{ id: 'v1', name: 'Wide', properties: { fill: '#0000ff', width: 300 } }],
      createdAt: 0, updatedAt: 0,
    }
    const instance: ComponentInstance = {
      id: 'i1', masterId: 'm1', variantId: 'v1',
      overrides: { width: 500 }, canvasObjectId: 'canvas-1',
    }

    const result = computeInstanceProperties(master, instance)
    expect(result.fill).toBe('#0000ff') // variant beats base
    expect(result.width).toBe(500) // override beats variant
    expect(result.height).toBe(100) // base retained
    expect(result.id).toBe('canvas-1') // id forced to the canvas object
  })

  it('uses only base + overrides when no variant is set', () => {
    const master: MasterComponent = {
      id: 'm1', name: 'M', category: 'Custom',
      baseObject: baseObject({ fill: '#ff0000' }),
      variants: [], createdAt: 0, updatedAt: 0,
    }
    const instance: ComponentInstance = { id: 'i1', masterId: 'm1', overrides: { fill: '#00ff00' }, canvasObjectId: 'c1' }
    expect(computeInstanceProperties(master, instance).fill).toBe('#00ff00')
  })
})
