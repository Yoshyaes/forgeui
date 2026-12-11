/**
 * Small presentational pieces shared by the Game Asset Studio panels. They follow the app's
 * existing look (neutral-800 inputs, blue-500 accent, text-xs body, 10px labels).
 */
import { FC, ReactNode, useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'

export const inputClass =
  'w-full bg-neutral-800 border border-neutral-700 rounded px-2 py-1 text-xs text-neutral-200 placeholder:text-neutral-600 focus:outline-none focus:border-blue-500 disabled:opacity-50'

export const FieldLabel: FC<{ children: ReactNode; htmlFor?: string; hint?: string }> = ({ children, htmlFor, hint }) => (
  <label htmlFor={htmlFor} className="flex items-baseline justify-between text-[10px] uppercase tracking-wide text-neutral-500 mb-1">
    <span>{children}</span>
    {hint && <span className="normal-case tracking-normal text-neutral-600">{hint}</span>}
  </label>
)

interface SectionProps {
  title: string
  /** Shown right of the title while collapsed (a summary of what is inside). */
  summary?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
  action?: ReactNode
}

/** Collapsible section with a real button header (keyboard + aria-expanded). */
export const Section: FC<SectionProps> = ({ title, summary, defaultOpen = false, children, action }) => {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <section className="border-t border-neutral-800">
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(o => !o)}
          className="flex-1 min-w-0 flex items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-neutral-300 hover:text-neutral-100 focus:outline-none focus-visible:bg-neutral-800"
        >
          {open ? <ChevronDown size={12} className="shrink-0 text-neutral-500" /> : <ChevronRight size={12} className="shrink-0 text-neutral-500" />}
          <span className="shrink-0">{title}</span>
          {!open && summary && <span className="ml-auto min-w-0 truncate text-[10px] font-normal text-neutral-500">{summary}</span>}
        </button>
        {action && <div className="pr-2 shrink-0">{action}</div>}
      </div>
      {open && (
        <div id={id} className="px-3 pb-3 space-y-3">
          {children}
        </div>
      )}
    </section>
  )
}

interface SegmentedProps<T extends string | number> {
  label: string
  value: T
  options: Array<{ value: T; label: string; title?: string; disabled?: boolean }>
  onChange: (value: T) => void
  disabled?: boolean
}

export function Segmented<T extends string | number>({ label, value, options, onChange, disabled }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded border border-neutral-700 overflow-hidden">
      {options.map(o => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          disabled={disabled || o.disabled}
          onClick={() => onChange(o.value)}
          className={`flex-1 px-1.5 py-1 text-[11px] transition-colors border-r border-neutral-700 last:border-r-0 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue-400 disabled:opacity-40 ${
            o.value === value ? 'bg-blue-600 text-white' : 'bg-neutral-800 text-neutral-400 hover:text-neutral-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const Check: FC<{ label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; title?: string }> = ({
  label,
  checked,
  onChange,
  disabled,
  title,
}) => (
  <label title={title} className={`flex items-center gap-2 text-xs ${disabled ? 'text-neutral-600' : 'text-neutral-300 cursor-pointer'}`}>
    <input
      type="checkbox"
      className="accent-blue-500 h-3.5 w-3.5"
      checked={checked}
      disabled={disabled}
      onChange={e => onChange(e.target.checked)}
    />
    {label}
  </label>
)

export const Badge: FC<{ tone?: 'neutral' | 'amber' | 'blue'; children: ReactNode; title?: string }> = ({ tone = 'neutral', children, title }) => {
  const tones = {
    neutral: 'bg-neutral-800 text-neutral-400 border-neutral-700',
    amber: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    blue: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
  }
  return (
    <span title={title} className={`inline-flex items-center shrink-0 rounded border px-1 py-px text-[9px] leading-3 uppercase tracking-wide ${tones[tone]}`}>
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Catalog picker (styles, asset types): a button that opens an in-flow, searchable, grouped list.
// ---------------------------------------------------------------------------

export interface PickerItem {
  id: string
  name: string
  description: string
  /** Small right-aligned tag (era, layout). */
  tag?: string
  badge?: string
  group: string
}

interface CatalogPickerProps {
  label: string
  items: PickerItem[]
  /** Group id -> heading, in display order. */
  groups: Record<string, string>
  value: string
  onChange: (id: string) => void
  /** Ids matching a query, in order. */
  search: (query: string) => string[]
  searchPlaceholder: string
}

export const CatalogPicker: FC<CatalogPickerProps> = ({ label, items, groups, value, onChange, search, searchPlaceholder }) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const current = items.find(i => i.id === value)

  const matchIds = query.trim() ? search(query) : null
  const visible = matchIds ? items.filter(i => matchIds.includes(i.id)) : items
  const grouped = Object.keys(groups)
    .map(g => ({ id: g, label: groups[g], items: visible.filter(i => i.group === g) }))
    .filter(g => g.items.length > 0)

  useEffect(() => {
    if (!open) return
    const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    selected?.scrollIntoView?.({ block: 'nearest' })
  }, [open])

  const close = (focusButton = true) => {
    setOpen(false)
    setQuery('')
    if (focusButton) buttonRef.current?.focus()
  }
  const pick = (id: string) => {
    onChange(id)
    close()
  }
  const options = () => Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])
  const moveFocus = (delta: number) => {
    const els = options()
    if (els.length === 0) return
    const at = els.indexOf(document.activeElement as HTMLElement)
    els[Math.max(0, Math.min(els.length - 1, at + delta))]?.focus()
  }

  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.name ?? 'none'}`}
        onClick={() => (open ? close() : setOpen(true))}
        className={`w-full text-left rounded border px-2 py-1.5 transition-colors focus:outline-none focus-visible:border-blue-500 ${
          open ? 'bg-neutral-800 border-blue-500' : 'bg-neutral-800 border-neutral-700 hover:border-neutral-600'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 truncate text-xs text-neutral-100">{current?.name ?? 'Choose…'}</span>
          {current?.badge && <Badge tone="amber">{current.badge}</Badge>}
          <ChevronDown size={12} className={`ml-auto shrink-0 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
        {current && <div className="mt-0.5 text-[10px] leading-snug text-neutral-500 line-clamp-2">{current.description}</div>}
      </button>

      {open && (
        <div
          className="mt-1 rounded border border-neutral-700 bg-neutral-800"
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              moveFocus(1)
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              if (options().indexOf(document.activeElement as HTMLElement) <= 0) listRef.current?.parentElement?.querySelector('input')?.focus()
              else moveFocus(-1)
            }
          }}
        >
          <div className="relative border-b border-neutral-700">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && visible.length > 0) {
                  e.preventDefault()
                  e.stopPropagation()
                  pick(visible[0].id)
                }
              }}
              placeholder={searchPlaceholder}
              aria-label={`Search ${label.toLowerCase()}`}
              aria-controls={listId}
              className="w-full bg-transparent pl-7 pr-2 py-1.5 text-xs text-neutral-200 placeholder:text-neutral-600 focus:outline-none"
            />
          </div>
          <div ref={listRef} id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto py-1">
            {grouped.length === 0 && <div className="px-2 py-3 text-center text-[11px] text-neutral-500">Nothing matches “{query}”.</div>}
            {grouped.map(group => (
              <div key={group.id} role="group" aria-label={group.label}>
                <div className="sticky top-0 bg-neutral-800 px-2 py-1 text-[9px] uppercase tracking-wider text-neutral-500">{group.label}</div>
                {group.items.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={item.id === value}
                    onClick={() => pick(item.id)}
                    className={`w-full text-left px-2 py-1.5 focus:outline-none focus-visible:bg-neutral-700 hover:bg-neutral-700/60 border-l-2 ${
                      item.id === value ? 'border-blue-500 bg-blue-500/10' : 'border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="min-w-0 truncate text-xs text-neutral-200">{item.name}</span>
                      {item.badge && <Badge tone="amber">{item.badge}</Badge>}
                      {item.tag && <span className="ml-auto shrink-0 text-[9px] text-neutral-500">{item.tag}</span>}
                    </div>
                    <div className="text-[10px] leading-snug text-neutral-500 line-clamp-2">{item.description}</div>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
