import { FC, useCallback } from 'react'
import { Wand2 } from 'lucide-react'
import { useCanvasStore, useImageEditStore, CanvasObject } from '../../stores'
import { TransformSection, FillSection, StrokeSection, TextSection, CornerSection } from './properties'
import { Ellipse, Line } from 'fabric'

export const PropertiesPanel: FC = () => {
  const selectedIds = useCanvasStore((state) => state.selectedIds)
  const objects = useCanvasStore((state) => state.objects)
  const updateObject = useCanvasStore((state) => state.updateObject)
  const canvasInstance = useCanvasStore((state) => state.canvasInstance)

  const selectedObjects = selectedIds
    .map((id) => objects.get(id))
    .filter((obj): obj is CanvasObject => obj !== undefined)

  const handleUpdate = useCallback((id: string, updates: Partial<CanvasObject>) => {
    // Update store
    updateObject(id, updates)

    // Sync to Fabric canvas
    if (canvasInstance) {
      const fabricObj = canvasInstance.getObjects().find((o) => o.customId === id)
      if (fabricObj) {
        const fabricUpdates: Record<string, any> = {}

        if (updates.x !== undefined) fabricUpdates.left = updates.x
        if (updates.y !== undefined) fabricUpdates.top = updates.y
        if (updates.rotation !== undefined) fabricUpdates.angle = updates.rotation
        if (updates.opacity !== undefined) fabricUpdates.opacity = updates.opacity
        if (updates.fill !== undefined) fabricUpdates.fill = updates.fill
        if (updates.stroke !== undefined) fabricUpdates.stroke = updates.stroke
        if (updates.strokeWidth !== undefined) fabricUpdates.strokeWidth = updates.strokeWidth

        // Handle width/height differently based on object type
        if (updates.width !== undefined || updates.height !== undefined) {
          if (fabricObj instanceof Ellipse) {
            if (updates.width !== undefined) fabricUpdates.rx = updates.width / 2
            if (updates.height !== undefined) fabricUpdates.ry = updates.height / 2
          } else if (fabricObj instanceof Line) {
            // For lines, adjust x2/y2
            const line = fabricObj as Line
            if (updates.width !== undefined) {
              fabricUpdates.x2 = (line.x1 || 0) + updates.width
            }
            if (updates.height !== undefined) {
              fabricUpdates.y2 = (line.y1 || 0) + updates.height
            }
          } else {
            // For Rect and other objects
            if (updates.width !== undefined) {
              fabricUpdates.width = updates.width
              fabricUpdates.scaleX = 1
            }
            if (updates.height !== undefined) {
              fabricUpdates.height = updates.height
              fabricUpdates.scaleY = 1
            }
          }
        }

        fabricObj.set(fabricUpdates)
        canvasInstance.renderAll()
      }
    }
  }, [updateObject, canvasInstance])

  // No selection state
  if (selectedObjects.length === 0) {
    return (
      <div className="h-full flex flex-col">
        <div className="p-3 border-b border-neutral-800">
          <h2 className="text-sm font-medium text-neutral-300">Properties</h2>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <p className="text-sm text-neutral-500 text-center">
            Select an object to view and edit its properties
          </p>
        </div>
      </div>
    )
  }

  // Multiple selection state
  if (selectedObjects.length > 1) {
    return (
      <div className="h-full flex flex-col">
        <div className="p-3 border-b border-neutral-800">
          <h2 className="text-sm font-medium text-neutral-300">Properties</h2>
          <p className="text-xs text-neutral-500 mt-1">
            {selectedObjects.length} objects selected
          </p>
        </div>
        <div className="flex-1 flex items-center justify-center p-4">
          <p className="text-sm text-neutral-500 text-center">
            Multi-selection editing coming soon
          </p>
        </div>
      </div>
    )
  }

  // Single selection
  const object = selectedObjects[0]
  const { startEditing } = useImageEditStore()

  const handleEditWithAI = useCallback(() => {
    if (object.type === 'image' && object.src) {
      // Load image to get dimensions
      const img = new Image()
      img.onload = () => {
        startEditing(object.id, object.src!, img.width, img.height)
      }
      img.onerror = () => {
        // Fallback to object dimensions
        startEditing(object.id, object.src!, object.width, object.height)
      }
      img.src = object.src
    }
  }, [object, startEditing])

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="p-3 border-b border-neutral-800">
        <h2 className="text-sm font-medium text-neutral-300">Properties</h2>
        <div className="flex items-center gap-2 mt-1">
          <span className="text-xs text-neutral-500 capitalize">{object.type}</span>
          <span className="text-xs text-neutral-600">•</span>
          <span className="text-xs text-neutral-500 truncate">{object.name}</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* AI Edit button for images */}
        {object.type === 'image' && object.src && (
          <div className="p-3 border-b border-neutral-800">
            <button
              onClick={handleEditWithAI}
              className="w-full py-2 px-3 rounded bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white text-sm font-medium flex items-center justify-center gap-2 transition-all"
            >
              <Wand2 size={16} />
              Edit with AI
            </button>
            <p className="mt-2 text-xs text-neutral-500 text-center">
              Use AI to modify this image with prompts
            </p>
          </div>
        )}

        <TransformSection
          object={object}
          onUpdate={(updates) => handleUpdate(object.id, updates)}
        />
        <FillSection
          object={object}
          onUpdate={(updates) => handleUpdate(object.id, updates)}
        />
        <StrokeSection
          object={object}
          onUpdate={(updates) => handleUpdate(object.id, updates)}
        />
        <TextSection
          object={object}
          onUpdate={(updates) => handleUpdate(object.id, updates)}
        />
        <CornerSection
          object={object}
          onUpdate={(updates) => handleUpdate(object.id, updates)}
        />
      </div>
    </div>
  )
}
