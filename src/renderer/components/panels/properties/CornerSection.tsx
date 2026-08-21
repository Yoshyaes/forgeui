import { FC } from 'react'
import { NumberInput } from '../inputs'
import { CanvasObject, useCanvasStore } from '../../../stores'

interface CornerSectionProps {
  object: CanvasObject
  onUpdate: (updates: Partial<CanvasObject>) => void
}

export const CornerSection: FC<CornerSectionProps> = ({ object }) => {
  // Only show for rectangles and frames
  if (object.type !== 'rectangle' && object.type !== 'frame') return null

  const canvasInstance = useCanvasStore((state) => state.canvasInstance)

  // Get corner radius from Fabric object
  const fabricObj = canvasInstance?.getObjects().find((o) => o.customId === object.id) as any
  const cornerRadius = fabricObj?.rx || 0

  const updateCornerRadius = (value: number) => {
    if (fabricObj) {
      fabricObj.set({ rx: value, ry: value })
      canvasInstance?.renderAll()
    }
  }

  return (
    <div className="p-3 border-b border-neutral-800">
      <h3 className="text-xs font-medium text-neutral-400 mb-3">Corners</h3>

      <NumberInput
        label="Radius"
        value={cornerRadius}
        onChange={updateCornerRadius}
        min={0}
        max={Math.min(object.width, object.height) / 2}
        step={1}
      />
    </div>
  )
}
