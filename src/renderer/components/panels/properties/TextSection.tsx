import { FC } from 'react'
import { NumberInput } from '../inputs'
import { CanvasObject, useCanvasStore } from '../../../stores'

interface TextSectionProps {
  object: CanvasObject
  onUpdate: (updates: Partial<CanvasObject>) => void
}

const FONT_FAMILIES = [
  'Inter',
  'Arial',
  'Helvetica',
  'Times New Roman',
  'Georgia',
  'Courier New',
  'Verdana',
  'Roboto',
  'Open Sans',
  'Lato',
]

const FONT_WEIGHTS = [
  { label: 'Thin', value: 100 },
  { label: 'Light', value: 300 },
  { label: 'Regular', value: 400 },
  { label: 'Medium', value: 500 },
  { label: 'Semibold', value: 600 },
  { label: 'Bold', value: 700 },
  { label: 'Black', value: 900 },
]

const TEXT_ALIGNS = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
]

export const TextSection: FC<TextSectionProps> = ({ object, onUpdate }) => {
  // Only show for text objects
  if (object.type !== 'text') return null

  const canvasInstance = useCanvasStore((state) => state.canvasInstance)

  // Get text-specific properties from the Fabric object
  const fabricObj = canvasInstance?.getObjects().find((o) => o.customId === object.id) as any
  const fontSize = fabricObj?.fontSize || 24
  const fontFamily = fabricObj?.fontFamily || 'Inter'
  const fontWeight = fabricObj?.fontWeight || 400
  const textAlign = fabricObj?.textAlign || 'left'

  const updateFabricText = (updates: Record<string, any>) => {
    if (fabricObj) {
      fabricObj.set(updates)
      canvasInstance?.renderAll()
    }
  }

  return (
    <div className="p-3 border-b border-neutral-800">
      <h3 className="text-xs font-medium text-neutral-400 mb-3">Text</h3>

      <div className="space-y-2">
        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-neutral-500 uppercase tracking-wide">
            Font
          </label>
          <select
            value={fontFamily}
            onChange={(e) => updateFabricText({ fontFamily: e.target.value })}
            className="w-full bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-sm text-neutral-200 focus:outline-none focus:border-blue-500"
          >
            {FONT_FAMILIES.map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <NumberInput
            label="Size"
            value={fontSize}
            onChange={(value) => updateFabricText({ fontSize: value })}
            min={1}
            max={500}
            step={1}
          />

          <div className="flex flex-col gap-1">
            <label className="text-[10px] text-neutral-500 uppercase tracking-wide">
              Weight
            </label>
            <select
              value={fontWeight}
              onChange={(e) => updateFabricText({ fontWeight: parseInt(e.target.value) })}
              className="w-full bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-sm text-neutral-200 focus:outline-none focus:border-blue-500"
            >
              {FONT_WEIGHTS.map((weight) => (
                <option key={weight.value} value={weight.value}>
                  {weight.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] text-neutral-500 uppercase tracking-wide">
            Align
          </label>
          <div className="flex gap-1">
            {TEXT_ALIGNS.map((align) => (
              <button
                key={align.value}
                onClick={() => updateFabricText({ textAlign: align.value })}
                className={`
                  flex-1 py-1 px-2 text-xs rounded border
                  ${textAlign === align.value
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:bg-neutral-700'
                  }
                `}
              >
                {align.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
