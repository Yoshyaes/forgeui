import { FC } from 'react'
import { ColorPicker, NumberInput } from '../inputs'
import { CanvasObject } from '../../../stores'

interface StrokeSectionProps {
  object: CanvasObject
  onUpdate: (updates: Partial<CanvasObject>) => void
}

export const StrokeSection: FC<StrokeSectionProps> = ({ object, onUpdate }) => {
  return (
    <div className="p-3 border-b border-neutral-800">
      <h3 className="text-xs font-medium text-neutral-400 mb-3">Stroke</h3>

      <div className="space-y-2">
        <ColorPicker
          label="Color"
          value={object.stroke || '#1d4ed8'}
          onChange={(stroke) => onUpdate({ stroke })}
        />

        <NumberInput
          label="Width"
          value={object.strokeWidth}
          onChange={(strokeWidth) => onUpdate({ strokeWidth })}
          min={0}
          max={100}
          step={1}
        />
      </div>
    </div>
  )
}
