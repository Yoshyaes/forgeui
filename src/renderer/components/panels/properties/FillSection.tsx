import { FC } from 'react'
import { ColorPicker } from '../inputs'
import { CanvasObject } from '../../../stores'

interface FillSectionProps {
  object: CanvasObject
  onUpdate: (updates: Partial<CanvasObject>) => void
}

export const FillSection: FC<FillSectionProps> = ({ object, onUpdate }) => {
  // Don't show fill for lines
  if (object.type === 'line') return null

  return (
    <div className="p-3 border-b border-neutral-800">
      <h3 className="text-xs font-medium text-neutral-400 mb-3">Fill</h3>

      <ColorPicker
        label="Color"
        value={object.fill || '#3b82f6'}
        onChange={(fill) => onUpdate({ fill })}
      />
    </div>
  )
}
