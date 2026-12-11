import { FC, KeyboardEvent } from 'react'
import type { StudioModelFamily } from '../../../../shared/studio'
import { STUDIO_ASPECT_RATIOS } from '../../../../services/ai/StudioStyles'
import { STUDIO_FAMILY_INFO, resolveSize } from './studioOptions'
import { chipClass, labelClass } from './ui'

interface AspectRatioPickerProps {
  value: string
  onChange: (label: string) => void
  /** Family the size is resolved for (the chosen one, or what Auto will pick). */
  family: StudioModelFamily | null
  /** Ratios the current style suggests, best first. Marked, never applied automatically. */
  recommended?: string[]
  recommendedBy?: string
  disabled?: boolean
}

const WHAT_FOR: Record<string, string> = {
  '1:1': 'square',
  '4:5': 'portrait, social post',
  '3:4': 'portrait, tablet',
  '2:3': 'portrait, poster',
  '9:16': 'tall, phone screen',
  '5:4': 'landscape, print',
  '4:3': 'landscape, classic screen',
  '3:2': 'landscape, photo',
  '16:9': 'wide, desktop screen',
  '21:9': 'ultrawide, cinematic',
}

export const AspectRatioPicker: FC<AspectRatioPickerProps> = ({ value, onChange, family, recommended = [], recommendedBy, disabled }) => {
  const size = resolveSize(value, family)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowDown' ? 5 : event.key === 'ArrowUp' ? -5 : 0
    if (!step) return
    const count = STUDIO_ASPECT_RATIOS.length
    const current = Math.max(0, STUDIO_ASPECT_RATIOS.findIndex(r => r.label === value))
    const next = (current + step + count) % count
    event.preventDefault()
    onChange(STUDIO_ASPECT_RATIOS[next].label)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className={labelClass}>Aspect ratio</span>
        <span className="text-[10px] text-neutral-500 tabular-nums">
          {size.width} × {size.height} px{family ? ` · ${STUDIO_FAMILY_INFO[family].label}` : ''}
        </span>
      </div>

      <div role="radiogroup" aria-label="Aspect ratio" onKeyDown={onKeyDown} className="grid grid-cols-5 gap-1">
        {STUDIO_ASPECT_RATIOS.map(ratio => {
          const selected = ratio.label === value
          const suggested = recommended.includes(ratio.label)
          // A small glyph with the ratio's real proportions, fitted into a 14px box.
          const glyphW = ratio.ratio >= 1 ? 14 : Math.max(5, Math.round(14 * ratio.ratio))
          const glyphH = ratio.ratio >= 1 ? Math.max(5, Math.round(14 / ratio.ratio)) : 14
          const pixels = resolveSize(ratio.label, family)
          return (
            <button
              key={ratio.label}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`Aspect ratio ${ratio.label.replace(':', ' by ')}`}
              tabIndex={selected ? 0 : -1}
              title={`${ratio.label} — ${WHAT_FOR[ratio.label] ?? ratio.orientation} · ${pixels.width}×${pixels.height}${suggested ? ' · suggested for this style' : ''}`}
              disabled={disabled}
              onClick={() => onChange(ratio.label)}
              className={`relative flex flex-col items-center justify-end gap-1 h-11 pb-1 ${chipClass(selected)}`}
            >
              <span
                aria-hidden
                className={`block rounded-[2px] border ${selected ? 'border-white' : 'border-neutral-500'}`}
                style={{ width: glyphW, height: glyphH }}
              />
              <span className="text-[10px] leading-none tabular-nums">{ratio.label}</span>
              {suggested && (
                <span aria-hidden className={`absolute top-1 right-1 w-1 h-1 rounded-full ${selected ? 'bg-white' : 'bg-blue-400'}`} />
              )}
            </button>
          )
        })}
      </div>

      {recommended.length > 0 && (
        <p className="mt-1 text-[10px] text-neutral-500">
          <span aria-hidden className="inline-block w-1 h-1 rounded-full bg-blue-400 align-middle mr-1" />
          {recommendedBy ?? 'This style'} suits{' '}
          {recommended.map((label, i) => (
            <span key={label}>
              {i > 0 && ', '}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(label)}
                className="text-neutral-300 hover:text-white underline decoration-neutral-600 underline-offset-2 tabular-nums focus:outline-none focus-visible:text-white focus-visible:decoration-blue-500"
              >
                {label}
              </button>
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
