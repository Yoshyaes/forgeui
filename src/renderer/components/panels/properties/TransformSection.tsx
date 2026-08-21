import { FC } from 'react'
import { NumberInput } from '../inputs'
import { CanvasObject } from '../../../stores'

interface TransformSectionProps {
  object: CanvasObject
  onUpdate: (updates: Partial<CanvasObject>) => void
}

export const TransformSection: FC<TransformSectionProps> = ({ object, onUpdate }) => {
  return (
    <div className="p-3 border-b border-neutral-800">
      <h3 className="text-xs font-medium text-neutral-400 mb-3">Transform</h3>

      <div className="grid grid-cols-2 gap-2">
        <NumberInput
          label="X"
          value={object.x}
          onChange={(x) => onUpdate({ x })}
          step={1}
        />
        <NumberInput
          label="Y"
          value={object.y}
          onChange={(y) => onUpdate({ y })}
          step={1}
        />
        <NumberInput
          label="W"
          value={object.width}
          onChange={(width) => onUpdate({ width })}
          min={1}
          step={1}
        />
        <NumberInput
          label="H"
          value={object.height}
          onChange={(height) => onUpdate({ height })}
          min={1}
          step={1}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 mt-2">
        <NumberInput
          label="Rotation"
          value={object.rotation}
          onChange={(rotation) => onUpdate({ rotation: rotation % 360 })}
          suffix="°"
          step={1}
        />
        <NumberInput
          label="Opacity"
          value={object.opacity * 100}
          onChange={(opacity) => onUpdate({ opacity: opacity / 100 })}
          min={0}
          max={100}
          suffix="%"
          step={1}
        />
      </div>
    </div>
  )
}
