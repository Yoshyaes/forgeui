import { FC, useState } from 'react'
import { Plus, Trash2, Copy, ChevronDown, ChevronRight, Link, Unlink, RotateCcw, Box } from 'lucide-react'
import { useComponentStore, MasterComponent, computeInstanceProperties } from '../../stores/componentStore'
import { useCanvasStore, CanvasObject } from '../../stores'
import { ColorPicker, NumberInput } from './inputs'

export const ComponentPanel: FC = () => {
  const { selectedIds, objects, addObject, updateObject } = useCanvasStore()
  const {
    masterComponents,
    instances,
    createMasterComponent,
    updateMasterComponent,
    deleteMasterComponent,
    addVariant,
    updateVariant,
    deleteVariant,
    createInstance,
    updateInstanceOverrides,
    resetInstanceOverrides,
    detachInstance,
    switchInstanceVariant,
    getMasterComponent,
    getInstance,
    getInstanceByCanvasObject,
    getMasterByCanvasObject,
    getMasterComponents,
    getInstancesByMaster,
  } = useComponentStore()

  const [expandedMasters, setExpandedMasters] = useState<Set<string>>(new Set())
  const [newVariantName, setNewVariantName] = useState('')

  const selectedObject = selectedIds.length === 1 ? objects.get(selectedIds[0]) : null
  const selectedInstance = selectedObject ? getInstanceByCanvasObject(selectedObject.id) : null
  const selectedMaster = selectedInstance ? getMasterComponent(selectedInstance.masterId) : null
  const isMasterSelected = selectedObject ? getMasterByCanvasObject(selectedObject.id) !== undefined : false

  const toggleMasterExpanded = (id: string) => {
    const next = new Set(expandedMasters)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setExpandedMasters(next)
  }

  const handleCreateComponent = () => {
    if (!selectedObject) return

    const masterId = createMasterComponent(
      selectedObject.name || 'Component',
      selectedObject,
      'Custom'
    )

    // Expand the newly created component
    setExpandedMasters((prev) => new Set([...prev, masterId]))
  }

  const handleAddVariant = (masterId: string) => {
    if (!newVariantName.trim()) return

    addVariant(masterId, newVariantName.trim(), {})
    setNewVariantName('')
  }

  const handleCreateInstance = (master: MasterComponent, variantId?: string) => {
    // Create a new canvas object based on the master
    const variant = variantId ? master.variants.find((v) => v.id === variantId) : undefined
    const newObjectId = crypto.randomUUID()

    const newObject: CanvasObject = {
      ...master.baseObject,
      ...(variant?.properties || {}),
      id: newObjectId,
      name: `${master.name} Instance`,
      x: master.baseObject.x + 50,
      y: master.baseObject.y + 50,
    }

    addObject(newObject)
    createInstance(master.id, newObjectId, variantId)
  }

  const handleDetachInstance = () => {
    if (!selectedInstance) return
    detachInstance(selectedInstance.id)
  }

  const handleResetOverrides = () => {
    if (!selectedInstance || !selectedMaster) return
    resetInstanceOverrides(selectedInstance.id)

    // Update the canvas object to match master
    const variant = selectedInstance.variantId
      ? selectedMaster.variants.find((v) => v.id === selectedInstance.variantId)
      : undefined

    updateObject(selectedInstance.canvasObjectId, {
      ...selectedMaster.baseObject,
      ...(variant?.properties || {}),
      id: selectedInstance.canvasObjectId,
    })
  }

  const allMasters = getMasterComponents()

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="p-3 border-b border-neutral-800">
        <h2 className="text-sm font-medium text-neutral-300">Smart Components</h2>
        <p className="text-xs text-neutral-500 mt-1">
          Create reusable components with variants
        </p>
      </div>

      {/* Selected Object Info */}
      {selectedObject && (
        <div className="p-3 border-b border-neutral-800 bg-neutral-800/30">
          <div className="flex items-center gap-2 mb-2">
            <Box size={14} className="text-neutral-400" />
            <span className="text-sm text-neutral-300 truncate flex-1">
              {selectedObject.name}
            </span>
          </div>

          {selectedInstance && selectedMaster ? (
            // Instance controls
            <div className="space-y-2">
              <div className="flex items-center gap-1 text-xs">
                <Link size={12} className="text-blue-400" />
                <span className="text-blue-400">Instance of</span>
                <span className="text-neutral-300">{selectedMaster.name}</span>
              </div>

              {selectedMaster.variants.length > 0 && (
                <div>
                  <label className="text-[10px] text-neutral-500 uppercase">Variant</label>
                  <select
                    value={selectedInstance.variantId || ''}
                    onChange={(e) =>
                      switchInstanceVariant(selectedInstance.id, e.target.value || undefined)
                    }
                    className="w-full mt-1 bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200"
                  >
                    <option value="">Default</option>
                    {selectedMaster.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  onClick={handleResetOverrides}
                  className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs bg-neutral-700 hover:bg-neutral-600 rounded text-neutral-300"
                >
                  <RotateCcw size={12} />
                  Reset
                </button>
                <button
                  onClick={handleDetachInstance}
                  className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs bg-neutral-700 hover:bg-neutral-600 rounded text-neutral-300"
                >
                  <Unlink size={12} />
                  Detach
                </button>
              </div>
            </div>
          ) : isMasterSelected ? (
            <div className="text-xs text-yellow-400/80">
              This is a master component
            </div>
          ) : (
            <button
              onClick={handleCreateComponent}
              className="w-full flex items-center justify-center gap-1 py-1.5 text-xs bg-blue-600 hover:bg-blue-500 rounded text-white"
            >
              <Plus size={14} />
              Create Component
            </button>
          )}
        </div>
      )}

      {/* Component List */}
      <div className="flex-1 overflow-y-auto p-3">
        {allMasters.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-sm text-neutral-500">No components yet</p>
            <p className="text-xs text-neutral-600 mt-1">
              Select an object and click "Create Component"
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {allMasters.map((master) => {
              const isExpanded = expandedMasters.has(master.id)
              const instanceCount = getInstancesByMaster(master.id).length

              return (
                <div
                  key={master.id}
                  className="border border-neutral-700 rounded overflow-hidden"
                >
                  {/* Master Header */}
                  <div
                    className="flex items-center gap-2 p-2 bg-neutral-800/50 cursor-pointer hover:bg-neutral-800"
                    onClick={() => toggleMasterExpanded(master.id)}
                  >
                    {isExpanded ? (
                      <ChevronDown size={14} className="text-neutral-400" />
                    ) : (
                      <ChevronRight size={14} className="text-neutral-400" />
                    )}
                    <div
                      className="w-4 h-4 rounded"
                      style={{ backgroundColor: master.baseObject.fill }}
                    />
                    <span className="flex-1 text-sm text-neutral-200 truncate">
                      {master.name}
                    </span>
                    <span className="text-xs text-neutral-500">
                      {instanceCount} {instanceCount === 1 ? 'instance' : 'instances'}
                    </span>
                  </div>

                  {/* Expanded Content */}
                  {isExpanded && (
                    <div className="p-2 border-t border-neutral-700 space-y-3">
                      {/* Name edit */}
                      <div>
                        <label className="text-[10px] text-neutral-500 uppercase">Name</label>
                        <input
                          type="text"
                          value={master.name}
                          onChange={(e) =>
                            updateMasterComponent(master.id, { name: e.target.value })
                          }
                          className="w-full mt-1 bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200"
                        />
                      </div>

                      {/* Category */}
                      <div>
                        <label className="text-[10px] text-neutral-500 uppercase">Category</label>
                        <input
                          type="text"
                          value={master.category}
                          onChange={(e) =>
                            updateMasterComponent(master.id, { category: e.target.value })
                          }
                          className="w-full mt-1 bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200"
                        />
                      </div>

                      {/* Variants */}
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-[10px] text-neutral-500 uppercase">
                            Variants ({master.variants.length})
                          </label>
                        </div>

                        <div className="space-y-1">
                          {/* Default variant */}
                          <div className="flex items-center gap-2 p-1.5 bg-neutral-700/50 rounded text-xs">
                            <div
                              className="w-3 h-3 rounded"
                              style={{ backgroundColor: master.baseObject.fill }}
                            />
                            <span className="flex-1 text-neutral-300">Default</span>
                            <button
                              onClick={() => handleCreateInstance(master)}
                              className="p-1 hover:bg-neutral-600 rounded text-neutral-400"
                              title="Create instance"
                            >
                              <Plus size={12} />
                            </button>
                          </div>

                          {/* Custom variants */}
                          {master.variants.map((variant) => (
                            <div
                              key={variant.id}
                              className="flex items-center gap-2 p-1.5 bg-neutral-700/50 rounded text-xs"
                            >
                              <div
                                className="w-3 h-3 rounded"
                                style={{
                                  backgroundColor:
                                    variant.properties.fill || master.baseObject.fill,
                                }}
                              />
                              <input
                                type="text"
                                value={variant.name}
                                onChange={(e) =>
                                  updateVariant(master.id, variant.id, {
                                    name: e.target.value,
                                  })
                                }
                                className="flex-1 bg-transparent text-neutral-300 focus:outline-none"
                              />
                              <button
                                onClick={() => handleCreateInstance(master, variant.id)}
                                className="p-1 hover:bg-neutral-600 rounded text-neutral-400"
                                title="Create instance"
                              >
                                <Plus size={12} />
                              </button>
                              <button
                                onClick={() => deleteVariant(master.id, variant.id)}
                                className="p-1 hover:bg-red-900/50 rounded text-neutral-400 hover:text-red-400"
                                title="Delete variant"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                        </div>

                        {/* Add variant form */}
                        <div className="flex gap-1 mt-2">
                          <input
                            type="text"
                            value={newVariantName}
                            onChange={(e) => setNewVariantName(e.target.value)}
                            placeholder="Variant name..."
                            className="flex-1 bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200 placeholder-neutral-500"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddVariant(master.id)
                            }}
                          />
                          <button
                            onClick={() => handleAddVariant(master.id)}
                            disabled={!newVariantName.trim()}
                            className="px-2 py-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed rounded text-xs text-white"
                          >
                            Add
                          </button>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex gap-2 pt-2 border-t border-neutral-700">
                        <button
                          onClick={() => deleteMasterComponent(master.id)}
                          className="flex items-center gap-1 px-2 py-1 text-xs text-red-400 hover:bg-red-900/30 rounded"
                        >
                          <Trash2 size={12} />
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
