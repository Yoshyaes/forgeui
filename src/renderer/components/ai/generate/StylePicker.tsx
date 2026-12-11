import { FC, useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Check, ChevronDown, ChevronRight, Palette, Search, X } from 'lucide-react'
import type { StudioModelFamily } from '../../../../shared/studio'
import { STUDIO_STYLES, STUDIO_STYLE_CATEGORIES, getStudioStyle, type StudioStyle } from '../../../../services/ai/StudioStyles'
import { STUDIO_FAMILY_INFO } from './studioOptions'
import { focusRing, labelClass } from './ui'

interface StylePickerProps {
  value: string | null
  onChange: (styleId: string | null) => void
  /** Family the request will run on — decides which of the style's phrasings is previewed. */
  family: StudioModelFamily | null
  disabled?: boolean
}

function matches(style: StudioStyle, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [style.name, style.description, style.category, style.id].some(text => text.toLowerCase().includes(q))
}

const tileClass = (selected: boolean) =>
  `relative text-left rounded border p-2 transition-colors ${focusRing} ${
    selected ? 'border-blue-500 bg-blue-600/15' : 'border-neutral-700 bg-neutral-800 hover:border-neutral-500 hover:bg-neutral-700/60'
  }`

export const StylePicker: FC<StylePickerProps> = ({ value, onChange, family, disabled }) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [showAdds, setShowAdds] = useState(false)
  const selected = getStudioStyle(value)

  const groups = useMemo(
    () =>
      STUDIO_STYLE_CATEGORIES.map(category => ({
        category,
        styles: STUDIO_STYLES.filter(s => s.category === category.id && matches(s, query)),
      })).filter(group => group.styles.length > 0),
    [query]
  )
  const firstMatch = groups[0]?.styles[0]

  const choose = (styleId: string | null) => {
    onChange(styleId)
    setOpen(false)
  }

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) setQuery('')
  }

  const adds = selected && family ? selected.prompts[family] : undefined

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className={labelClass}>Style</span>
        {selected && (
          <button
            type="button"
            onClick={() => onChange(null)}
            disabled={disabled}
            className={`text-[10px] text-neutral-500 hover:text-neutral-200 rounded ${focusRing}`}
          >
            Clear
          </button>
        )}
      </div>

      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={`Style: ${selected ? selected.name : 'None'}. Change style`}
            className={`w-full flex items-center gap-2 rounded border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-left hover:border-neutral-500 transition-colors disabled:opacity-50 ${focusRing}`}
          >
            <Palette size={14} className={selected ? 'text-blue-400 flex-shrink-0' : 'text-neutral-500 flex-shrink-0'} />
            <span className="flex-1 min-w-0">
              <span className="block text-xs text-white truncate">{selected ? selected.name : 'None'}</span>
              <span className="block text-[10px] text-neutral-500 truncate">
                {selected ? selected.description : 'No style phrases are added to your prompt'}
              </span>
            </span>
            <ChevronDown size={14} className="text-neutral-500 flex-shrink-0" />
          </button>
        </Dialog.Trigger>

        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/60 z-50" />
          <Dialog.Content className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(680px,92vw)] max-h-[82vh] flex flex-col bg-neutral-900 border border-neutral-700 rounded-lg shadow-xl z-50 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800">
              <div>
                <Dialog.Title className="text-sm font-semibold text-neutral-100">Choose a style</Dialog.Title>
                <Dialog.Description className="text-[10px] text-neutral-500">
                  A style adds its own phrases around your prompt. It never changes your other settings.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button type="button" aria-label="Close" className={`p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded ${focusRing}`}>
                  <X size={16} />
                </button>
              </Dialog.Close>
            </div>

            <div className="px-4 py-2 border-b border-neutral-800">
              <div className="relative">
                <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500" />
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && firstMatch) {
                      e.preventDefault()
                      choose(firstMatch.id)
                    }
                  }}
                  placeholder="Search styles…"
                  aria-label="Search styles"
                  className="w-full bg-neutral-800 border border-neutral-700 rounded pl-7 pr-2 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
              {!query.trim() && (
                <button type="button" onClick={() => choose(null)} aria-pressed={!selected} className={`w-full ${tileClass(!selected)}`}>
                  <span className="block text-xs font-medium text-white">None</span>
                  <span className="block text-[10px] text-neutral-400">Your prompt only — no style phrases added</span>
                  {!selected && <Check size={12} className="absolute top-2 right-2 text-blue-400" />}
                </button>
              )}

              {groups.map(({ category, styles }) => (
                <section key={category.id} aria-label={category.name}>
                  <h3 className="text-[10px] font-medium uppercase tracking-wide text-neutral-500 mb-1.5">
                    {category.name} <span className="normal-case tracking-normal text-neutral-600">· {category.description}</span>
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {styles.map(style => {
                      const isSelected = style.id === value
                      return (
                        <button
                          key={style.id}
                          type="button"
                          onClick={() => choose(style.id)}
                          aria-pressed={isSelected}
                          title={style.description}
                          className={tileClass(isSelected)}
                        >
                          <span className="block text-xs font-medium text-white pr-4 truncate">{style.name}</span>
                          <span className="block text-[10px] leading-snug text-neutral-400 line-clamp-2 min-h-[2.5em]">{style.description}</span>
                          <span className="block text-[9px] text-neutral-600 mt-1">Best on {STUDIO_FAMILY_INFO[style.preferredFamily].label}</span>
                          {isSelected && <Check size={12} className="absolute top-2 right-2 text-blue-400" />}
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}

              {groups.length === 0 && (
                <p className="text-xs text-neutral-500 text-center py-8">No styles match “{query.trim()}”.</p>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {selected && adds && (
        <div className="mt-1">
          <button
            type="button"
            onClick={() => setShowAdds(v => !v)}
            aria-expanded={showAdds}
            className={`inline-flex items-center gap-0.5 text-[10px] text-neutral-500 hover:text-neutral-300 rounded ${focusRing}`}
          >
            {showAdds ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
            What this style adds to your prompt
          </button>
          {showAdds && (
            <dl className="mt-1 p-2 rounded bg-neutral-800/60 border border-neutral-800 text-[10px] leading-relaxed text-neutral-300 space-y-0.5 break-words">
              {adds.prefix.trim() && (
                <div>
                  <dt className="inline text-neutral-500">Before: </dt>
                  <dd className="inline">{adds.prefix.trim()}</dd>
                </div>
              )}
              {adds.suffix && (
                <div>
                  <dt className="inline text-neutral-500">After: </dt>
                  <dd className="inline">{adds.suffix}</dd>
                </div>
              )}
              {adds.negative && (
                <div>
                  <dt className="inline text-neutral-500">Negative: </dt>
                  <dd className="inline">{adds.negative}</dd>
                </div>
              )}
            </dl>
          )}
        </div>
      )}
    </div>
  )
}
