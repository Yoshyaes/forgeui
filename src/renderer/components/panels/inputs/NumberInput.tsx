import { FC, useState, useEffect, useRef } from 'react'

interface NumberInputProps {
  value: number
  onChange: (value: number) => void
  label?: string
  min?: number
  max?: number
  step?: number
  suffix?: string
  disabled?: boolean
}

export const NumberInput: FC<NumberInputProps> = ({
  value,
  onChange,
  label,
  min,
  max,
  step = 1,
  suffix,
  disabled = false,
}) => {
  const [localValue, setLocalValue] = useState(value.toString())
  const [isDragging, setIsDragging] = useState(false)
  const startX = useRef(0)
  const startValue = useRef(value)

  useEffect(() => {
    setLocalValue(Math.round(value * 100) / 100 + '')
  }, [value])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalValue(e.target.value)
  }

  const handleBlur = () => {
    let num = parseFloat(localValue)
    if (isNaN(num)) num = 0
    if (min !== undefined) num = Math.max(min, num)
    if (max !== undefined) num = Math.min(max, num)
    setLocalValue(Math.round(num * 100) / 100 + '')
    onChange(num)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleBlur()
      ;(e.target as HTMLInputElement).blur()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const newValue = value + step
      onChange(max !== undefined ? Math.min(max, newValue) : newValue)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      const newValue = value - step
      onChange(min !== undefined ? Math.max(min, newValue) : newValue)
    }
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    if (disabled) return
    setIsDragging(true)
    startX.current = e.clientX
    startValue.current = value

    const handleMouseMove = (e: MouseEvent) => {
      const delta = (e.clientX - startX.current) * step
      let newValue = startValue.current + delta
      if (min !== undefined) newValue = Math.max(min, newValue)
      if (max !== undefined) newValue = Math.min(max, newValue)
      onChange(Math.round(newValue * 100) / 100)
    }

    const handleMouseUp = () => {
      setIsDragging(false)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
  }

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label
          className={`text-[10px] text-neutral-500 uppercase tracking-wide cursor-ew-resize select-none ${isDragging ? 'text-blue-400' : ''}`}
          onMouseDown={handleMouseDown}
        >
          {label}
        </label>
      )}
      <div className="relative">
        <input
          type="text"
          value={localValue}
          onChange={handleChange}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          className={`
            w-full bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-sm text-neutral-200
            focus:outline-none focus:border-blue-500
            disabled:opacity-50 disabled:cursor-not-allowed
            ${suffix ? 'pr-6' : ''}
          `}
        />
        {suffix && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-neutral-500">
            {suffix}
          </span>
        )}
      </div>
    </div>
  )
}
