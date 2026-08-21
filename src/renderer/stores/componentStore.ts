import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'
import { CanvasObject } from './canvasStore'

export interface ComponentVariant {
  id: string
  name: string
  properties: Partial<CanvasObject>
}

export interface MasterComponent {
  id: string
  name: string
  description?: string
  category: string
  baseObject: CanvasObject
  variants: ComponentVariant[]
  createdAt: number
  updatedAt: number
}

export interface ComponentInstance {
  id: string
  masterId: string
  variantId?: string
  overrides: Partial<CanvasObject>
  canvasObjectId: string // Reference to the actual canvas object
}

interface ComponentState {
  masterComponents: Map<string, MasterComponent>
  instances: Map<string, ComponentInstance>

  // Master component actions
  createMasterComponent: (name: string, baseObject: CanvasObject, category?: string) => string
  updateMasterComponent: (id: string, updates: Partial<MasterComponent>) => void
  deleteMasterComponent: (id: string) => void
  duplicateMasterComponent: (id: string) => string | null

  // Variant actions
  addVariant: (masterId: string, name: string, properties: Partial<CanvasObject>) => string | null
  updateVariant: (masterId: string, variantId: string, updates: Partial<ComponentVariant>) => void
  deleteVariant: (masterId: string, variantId: string) => void

  // Instance actions
  createInstance: (masterId: string, canvasObjectId: string, variantId?: string) => string
  updateInstanceOverrides: (instanceId: string, overrides: Partial<CanvasObject>) => void
  resetInstanceOverrides: (instanceId: string) => void
  detachInstance: (instanceId: string) => void
  deleteInstance: (instanceId: string) => void
  switchInstanceVariant: (instanceId: string, variantId: string | undefined) => void

  // Computed
  getMasterComponent: (id: string) => MasterComponent | undefined
  getInstance: (id: string) => ComponentInstance | undefined
  getInstancesByMaster: (masterId: string) => ComponentInstance[]
  getMasterByCanvasObject: (canvasObjectId: string) => MasterComponent | undefined
  getInstanceByCanvasObject: (canvasObjectId: string) => ComponentInstance | undefined
  getMasterComponents: () => MasterComponent[]
  getComponentsByCategory: (category: string) => MasterComponent[]
  getCategories: () => string[]
}

export const useComponentStore = create<ComponentState>((set, get) => ({
  masterComponents: new Map(),
  instances: new Map(),

  // Master component actions
  createMasterComponent: (name, baseObject, category = 'Custom') => {
    const id = uuidv4()
    const now = Date.now()

    const masterComponent: MasterComponent = {
      id,
      name,
      category,
      baseObject: { ...baseObject },
      variants: [],
      createdAt: now,
      updatedAt: now,
    }

    set((state) => {
      const newMasters = new Map(state.masterComponents)
      newMasters.set(id, masterComponent)
      return { masterComponents: newMasters }
    })

    return id
  },

  updateMasterComponent: (id, updates) => {
    set((state) => {
      const master = state.masterComponents.get(id)
      if (!master) return state

      const newMasters = new Map(state.masterComponents)
      newMasters.set(id, {
        ...master,
        ...updates,
        updatedAt: Date.now(),
      })
      return { masterComponents: newMasters }
    })
  },

  deleteMasterComponent: (id) => {
    set((state) => {
      const newMasters = new Map(state.masterComponents)
      newMasters.delete(id)

      // Also delete all instances of this component
      const newInstances = new Map(state.instances)
      state.instances.forEach((instance, instanceId) => {
        if (instance.masterId === id) {
          newInstances.delete(instanceId)
        }
      })

      return { masterComponents: newMasters, instances: newInstances }
    })
  },

  duplicateMasterComponent: (id) => {
    const master = get().masterComponents.get(id)
    if (!master) return null

    const newId = uuidv4()
    const now = Date.now()

    const duplicate: MasterComponent = {
      ...master,
      id: newId,
      name: `${master.name} Copy`,
      baseObject: { ...master.baseObject, id: uuidv4() },
      variants: master.variants.map((v) => ({ ...v, id: uuidv4() })),
      createdAt: now,
      updatedAt: now,
    }

    set((state) => {
      const newMasters = new Map(state.masterComponents)
      newMasters.set(newId, duplicate)
      return { masterComponents: newMasters }
    })

    return newId
  },

  // Variant actions
  addVariant: (masterId, name, properties) => {
    const master = get().masterComponents.get(masterId)
    if (!master) return null

    const variantId = uuidv4()
    const variant: ComponentVariant = {
      id: variantId,
      name,
      properties,
    }

    set((state) => {
      const newMasters = new Map(state.masterComponents)
      const existingMaster = newMasters.get(masterId)!
      newMasters.set(masterId, {
        ...existingMaster,
        variants: [...existingMaster.variants, variant],
        updatedAt: Date.now(),
      })
      return { masterComponents: newMasters }
    })

    return variantId
  },

  updateVariant: (masterId, variantId, updates) => {
    set((state) => {
      const master = state.masterComponents.get(masterId)
      if (!master) return state

      const newMasters = new Map(state.masterComponents)
      newMasters.set(masterId, {
        ...master,
        variants: master.variants.map((v) =>
          v.id === variantId ? { ...v, ...updates } : v
        ),
        updatedAt: Date.now(),
      })
      return { masterComponents: newMasters }
    })
  },

  deleteVariant: (masterId, variantId) => {
    set((state) => {
      const master = state.masterComponents.get(masterId)
      if (!master) return state

      const newMasters = new Map(state.masterComponents)
      newMasters.set(masterId, {
        ...master,
        variants: master.variants.filter((v) => v.id !== variantId),
        updatedAt: Date.now(),
      })

      // Update instances that use this variant
      const newInstances = new Map(state.instances)
      state.instances.forEach((instance, instanceId) => {
        if (instance.masterId === masterId && instance.variantId === variantId) {
          newInstances.set(instanceId, { ...instance, variantId: undefined })
        }
      })

      return { masterComponents: newMasters, instances: newInstances }
    })
  },

  // Instance actions
  createInstance: (masterId, canvasObjectId, variantId) => {
    const instanceId = uuidv4()

    const instance: ComponentInstance = {
      id: instanceId,
      masterId,
      variantId,
      overrides: {},
      canvasObjectId,
    }

    set((state) => {
      const newInstances = new Map(state.instances)
      newInstances.set(instanceId, instance)
      return { instances: newInstances }
    })

    return instanceId
  },

  updateInstanceOverrides: (instanceId, overrides) => {
    set((state) => {
      const instance = state.instances.get(instanceId)
      if (!instance) return state

      const newInstances = new Map(state.instances)
      newInstances.set(instanceId, {
        ...instance,
        overrides: { ...instance.overrides, ...overrides },
      })
      return { instances: newInstances }
    })
  },

  resetInstanceOverrides: (instanceId) => {
    set((state) => {
      const instance = state.instances.get(instanceId)
      if (!instance) return state

      const newInstances = new Map(state.instances)
      newInstances.set(instanceId, {
        ...instance,
        overrides: {},
      })
      return { instances: newInstances }
    })
  },

  detachInstance: (instanceId) => {
    set((state) => {
      const newInstances = new Map(state.instances)
      newInstances.delete(instanceId)
      return { instances: newInstances }
    })
  },

  deleteInstance: (instanceId) => {
    set((state) => {
      const newInstances = new Map(state.instances)
      newInstances.delete(instanceId)
      return { instances: newInstances }
    })
  },

  switchInstanceVariant: (instanceId, variantId) => {
    set((state) => {
      const instance = state.instances.get(instanceId)
      if (!instance) return state

      const newInstances = new Map(state.instances)
      newInstances.set(instanceId, {
        ...instance,
        variantId,
      })
      return { instances: newInstances }
    })
  },

  // Computed
  getMasterComponent: (id) => get().masterComponents.get(id),

  getInstance: (id) => get().instances.get(id),

  getInstancesByMaster: (masterId) => {
    const instances: ComponentInstance[] = []
    get().instances.forEach((instance) => {
      if (instance.masterId === masterId) {
        instances.push(instance)
      }
    })
    return instances
  },

  getMasterByCanvasObject: (canvasObjectId) => {
    let found: MasterComponent | undefined
    get().masterComponents.forEach((master) => {
      if (master.baseObject.id === canvasObjectId) {
        found = master
      }
    })
    return found
  },

  getInstanceByCanvasObject: (canvasObjectId) => {
    let found: ComponentInstance | undefined
    get().instances.forEach((instance) => {
      if (instance.canvasObjectId === canvasObjectId) {
        found = instance
      }
    })
    return found
  },

  getMasterComponents: () => Array.from(get().masterComponents.values()),

  getComponentsByCategory: (category) => {
    return Array.from(get().masterComponents.values()).filter(
      (c) => c.category === category
    )
  },

  getCategories: () => {
    const categories = new Set<string>()
    get().masterComponents.forEach((c) => categories.add(c.category))
    return Array.from(categories)
  },
}))

// Utility to compute final properties for an instance
export function computeInstanceProperties(
  master: MasterComponent,
  instance: ComponentInstance
): CanvasObject {
  const variant = instance.variantId
    ? master.variants.find((v) => v.id === instance.variantId)
    : undefined

  return {
    ...master.baseObject,
    ...(variant?.properties || {}),
    ...instance.overrides,
    id: instance.canvasObjectId,
  }
}
