import { KeyboardEvent, ReactNode } from 'react'

/** Shared look for the Generate tab controls. */
export const focusRing = 'focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-500'
export const labelClass = 'block text-[10px] font-medium uppercase tracking-wide text-neutral-500'
export const inputClass = `w-full bg-neutral-800 border border-neutral-700 rounded px-2 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 disabled:opacity-50`
export const chipClass = (selected: boolean) =>
  `rounded text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${focusRing} ${
    selected ? 'bg-blue-600 text-white' : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
  }`
export const quietButtonClass = `inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-neutral-400 ${focusRing}`

export interface SegmentedOption<T extends string | number> {
  value: T
  label: ReactNode
  /** Stable accessible name, when the visible label alone is ambiguous (e.g. "Quality Draft"). */
  ariaLabel?: string
  title?: string
  disabled?: boolean
}

interface SegmentedProps<T extends string | number> {
  /** Accessible name of the group. */
  label: string
  value: T
  options: ReadonlyArray<SegmentedOption<T>>
  onChange: (value: T) => void
  disabled?: boolean
  className?: string
}

/** A single-choice row of chips: one tab stop, arrow keys move the selection. */
export function Segmented<T extends string | number>({ label, value, options, onChange, disabled, className }: SegmentedProps<T>) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    const enabled = options.filter(o => !o.disabled)
    const current = enabled.findIndex(o => o.value === value)
    const next = enabled[(current + step + enabled.length) % enabled.length]
    if (!next) return
    event.preventDefault()
    onChange(next.value)
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    buttons[options.indexOf(next)]?.focus()
  }

  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={className ?? 'flex gap-1'}>
      {options.map((option, index) => {
        const selected = option.value === value
        const tabStop = selected || (index === 0 && !options.some(o => o.value === value))
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            tabIndex={tabStop ? 0 : -1}
            title={option.title}
            disabled={disabled || option.disabled}
            onClick={() => onChange(option.value)}
            className={`flex-1 min-w-0 px-2 py-1.5 ${chipClass(selected)}`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
