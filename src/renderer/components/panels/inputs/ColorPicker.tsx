import { FC, useState, useRef, useEffect } from 'react'

interface ColorPickerProps {
  value: string
  onChange: (value: string) => void
  label?: string
  disabled?: boolean
}

const PRESET_COLORS = [
  '#ffffff', '#f8fafc', '#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b', '#0f172a', '#000000',
  '#fef2f2', '#fee2e2', '#fecaca', '#fca5a5', '#f87171', '#ef4444', '#dc2626', '#b91c1c', '#991b1b', '#7f1d1d', '#450a0a',
  '#fff7ed', '#ffedd5', '#fed7aa', '#fdba74', '#fb923c', '#f97316', '#ea580c', '#c2410c', '#9a3412', '#7c2d12', '#431407',
  '#fefce8', '#fef9c3', '#fef08a', '#fde047', '#facc15', '#eab308', '#ca8a04', '#a16207', '#854d0e', '#713f12', '#422006',
  '#f0fdf4', '#dcfce7', '#bbf7d0', '#86efac', '#4ade80', '#22c55e', '#16a34a', '#15803d', '#166534', '#14532d', '#052e16',
  '#eff6ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af', '#1e3a8a', '#172554',
  '#faf5ff', '#f3e8ff', '#e9d5ff', '#d8b4fe', '#c084fc', '#a855f7', '#9333ea', '#7e22ce', '#6b21a8', '#581c87', '#3b0764',
  '#fdf2f8', '#fce7f3', '#fbcfe8', '#f9a8d4', '#f472b6', '#ec4899', '#db2777', '#be185d', '#9d174d', '#831843', '#500724',
]

export const ColorPicker: FC<ColorPickerProps> = ({
  value,
  onChange,
  label,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [localValue, setLocalValue] = useState(value)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setLocalValue(value)
  }, [value])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value
    setLocalValue(newValue)
    if (/^#[0-9A-Fa-f]{6}$/.test(newValue) || /^#[0-9A-Fa-f]{3}$/.test(newValue)) {
      onChange(newValue)
    }
  }

  const handleInputBlur = () => {
    if (!/^#[0-9A-Fa-f]{6}$/.test(localValue) && !/^#[0-9A-Fa-f]{3}$/.test(localValue)) {
      setLocalValue(value)
    }
  }

  const handlePresetClick = (color: string) => {
    setLocalValue(color)
    onChange(color)
    setIsOpen(false)
  }

  const handleNativeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value
    setLocalValue(newValue)
    onChange(newValue)
  }

  return (
    <div className="flex flex-col gap-1" ref={containerRef}>
      {label && (
        <label className="text-[10px] text-neutral-500 uppercase tracking-wide">
          {label}
        </label>
      )}
      <div className="relative">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => !disabled && setIsOpen(!isOpen)}
            disabled={disabled}
            className={`
              w-8 h-8 rounded border border-neutral-700 flex-shrink-0
              disabled:opacity-50 disabled:cursor-not-allowed
              focus:outline-none focus:ring-2 focus:ring-blue-500
            `}
            style={{ backgroundColor: value }}
          >
            <input
              type="color"
              value={value}
              onChange={handleNativeChange}
              disabled={disabled}
              className="absolute opacity-0 w-0 h-0"
            />
          </button>
          <input
            type="text"
            value={localValue}
            onChange={handleInputChange}
            onBlur={handleInputBlur}
            disabled={disabled}
            className={`
              flex-1 bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-sm text-neutral-200 uppercase
              focus:outline-none focus:border-blue-500
              disabled:opacity-50 disabled:cursor-not-allowed
            `}
          />
        </div>

        {isOpen && (
          <div className="absolute z-50 top-full left-0 mt-1 p-2 bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl w-64">
            <div className="grid grid-cols-11 gap-1">
              {PRESET_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => handlePresetClick(color)}
                  className={`
                    w-5 h-5 rounded border border-neutral-600 hover:scale-110 transition-transform
                    ${color === value ? 'ring-2 ring-blue-500' : ''}
                  `}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            <div className="mt-2 pt-2 border-t border-neutral-700">
              <input
                type="color"
                value={value}
                onChange={handleNativeChange}
                className="w-full h-8 cursor-pointer rounded"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
