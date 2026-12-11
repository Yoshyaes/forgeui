import { FC, useState } from 'react'
import { ChevronDown, ChevronRight, ImageDown, X } from 'lucide-react'
import type { StudioModelFamily, StudioPromptMode } from '../../../../shared/studio'
import type { StudioStyle } from '../../../../services/ai/StudioStyles'
import { STUDIO_FAMILY_INFO, STUDIO_PROMPT_MODES } from './studioOptions'
import { Segmented, focusRing, inputClass, labelClass, quietButtonClass } from './ui'
import { PreviewImage } from './PreviewImage'

/** Subject-only starting points for the "UI Mockup" style (the style itself supplies the design phrasing). */
const UI_STARTERS = [
  { name: 'Landing page', prompt: 'a landing page with a hero section, headline, call-to-action button and feature cards' },
  { name: 'Mobile app', prompt: 'a mobile app home screen with a greeting header, summary cards and a bottom tab bar' },
  { name: 'Dashboard', prompt: 'an analytics dashboard with a sidebar, KPI tiles, a line chart and a data table, dark mode' },
  { name: 'E-commerce', prompt: 'an e-commerce product page with a photo gallery, price, size selector and add-to-cart button' },
]

export interface InitImageState {
  url: string
  /** The gallery's cached copy of the source, when it has one. */
  localPath?: string
  denoise: number
}

interface PromptSectionProps {
  prompt: string
  onPromptChange: (prompt: string) => void
  promptMode: StudioPromptMode
  /** Whether the local LLM is up; Magic is only offered then. */
  magicAvailable: boolean
  onPromptModeChange: (mode: StudioPromptMode) => void
  style: StudioStyle | undefined
  initImage: InitImageState | null
  onInitImageChange: (initImage: InitImageState | null) => void
  disabled?: boolean
}

/**
 * The pinned top of the Generate panel: the image-to-image banner (when a source image is
 * set), the prompt and the prompt mode. It never scrolls, so the prompt is always in reach.
 */
export const PromptSection: FC<PromptSectionProps> = ({
  prompt,
  onPromptChange,
  promptMode,
  magicAvailable,
  onPromptModeChange,
  style,
  initImage,
  onInitImageChange,
  disabled,
}) => {
  const promptModes = STUDIO_PROMPT_MODES.filter(m => m.id !== 'magic' || magicAvailable)
  const promptModeHint =
    promptMode === 'literal'
      ? style
        ? `Sent as typed, wrapped in the ${style.name} style's phrases. Nothing else is added.`
        : 'Sent exactly as typed. Nothing is added.'
      : `${STUDIO_PROMPT_MODES.find(m => m.id === promptMode)!.hint} Each result shows exactly what was sent.`

  return (
    <div>
      {initImage && (
        <div role="region" aria-label="Image-to-image source" className="mb-2 p-1.5 rounded border border-blue-500/70 bg-blue-600/15">
          <div className="flex items-center gap-2">
            <PreviewImage
              key={initImage.url}
              url={initImage.url}
              localPath={initImage.localPath}
              alt="Source for image-to-image"
              className="w-10 h-10 rounded object-cover flex-shrink-0"
              unavailableText=""
            />
            <p className="flex-1 min-w-0 text-xs font-medium text-blue-100">Generating from image.</p>
            <button
              type="button"
              onClick={() => onInitImageChange(null)}
              aria-label="Remove source image"
              title="Stop generating from this image (Esc)"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded bg-neutral-700 hover:bg-neutral-600 text-xs text-white ${focusRing}`}
            >
              <X size={12} />
              Remove
            </button>
          </div>
          <label htmlFor="studio-denoise" className="mt-1.5 flex items-center justify-between text-[10px] text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <ImageDown size={10} />
              Image-to-image strength
            </span>
            <span className="tabular-nums text-neutral-200">{initImage.denoise.toFixed(2)}</span>
          </label>
          <input
            id="studio-denoise"
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            value={initImage.denoise}
            onChange={e => onInitImageChange({ ...initImage, denoise: parseFloat(e.target.value) })}
            disabled={disabled}
            className="w-full accent-blue-500"
          />
          <p className="text-[10px] text-neutral-500">Lower stays closer to the source. It is centre-cropped to the chosen ratio.</p>
        </div>
      )}
      <label htmlFor="studio-prompt" className={`${labelClass} mb-1`}>
        Prompt
      </label>
      <textarea
        id="studio-prompt"
        aria-label="Prompt"
        value={prompt}
        onChange={e => onPromptChange(e.target.value)}
        onMouseDown={e => e.stopPropagation()}
        onClick={e => {
          // Carried over from the previous panel: the canvas shell can swallow the click that should focus this box.
          e.stopPropagation()
          e.currentTarget.focus()
        }}
        placeholder="Describe the image you want…"
        rows={4}
        className={`${inputClass} resize-y min-h-[4.5rem] max-h-[30vh]`}
      />

      <div className="mt-1.5">
        <Segmented
          label="Prompt mode"
          value={promptMode}
          onChange={mode => onPromptModeChange(mode)}
          disabled={disabled}
          options={promptModes.map(m => ({ value: m.id, label: m.label, title: m.hint }))}
        />
        <p className="mt-1 text-[10px] leading-snug text-neutral-500">{promptModeHint}</p>
      </div>
    </div>
  )
}

interface PromptExtrasProps {
  onPromptChange: (prompt: string) => void
  negativePrompt: string
  onNegativePromptChange: (negativePrompt: string) => void
  style: StudioStyle | undefined
  family: StudioModelFamily | null
  /** The model in use never evaluates a negative prompt. */
  negativeIgnored: boolean
}

/** Prompt helpers that live in the scrolling settings: UI starters and the negative prompt. */
export const PromptExtras: FC<PromptExtrasProps> = ({ onPromptChange, negativePrompt, onNegativePromptChange, style, family, negativeIgnored }) => {
  const [showNegative, setShowNegative] = useState(false)
  return (
    <div className="space-y-1.5">
      {style?.id === 'ui-mockup' && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] text-neutral-500">UI starters:</span>
          {UI_STARTERS.map(starter => (
            <button key={starter.name} type="button" onClick={() => onPromptChange(starter.prompt)} className={`${quietButtonClass} bg-neutral-800`} title={starter.prompt}>
              {starter.name}
            </button>
          ))}
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={() => setShowNegative(v => !v)}
          aria-expanded={showNegative}
          aria-controls="studio-negative-panel"
          className={`inline-flex items-center gap-0.5 text-[10px] text-neutral-400 hover:text-neutral-200 rounded ${focusRing}`}
        >
          {showNegative ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
          Negative prompt
          {negativePrompt.trim() && <span className="ml-1 text-blue-300">· set</span>}
          {negativeIgnored && family && <span className="ml-1 text-amber-300/80">· ignored by {STUDIO_FAMILY_INFO[family].label}</span>}
        </button>
        {showNegative && (
          <div id="studio-negative-panel" className="mt-1">
            <textarea
              value={negativePrompt}
              onChange={e => onNegativePromptChange(e.target.value)}
              onMouseDown={e => e.stopPropagation()}
              aria-label="Negative prompt"
              aria-describedby={negativeIgnored ? 'studio-negative-note' : undefined}
              placeholder="What to keep out of the image…"
              rows={2}
              className={`${inputClass} resize-y ${negativeIgnored ? 'opacity-50' : ''}`}
            />
            {negativeIgnored && family && (
              <p id="studio-negative-note" className="mt-0.5 text-[10px] leading-snug text-amber-300/80">
                {STUDIO_FAMILY_INFO[family].label} samples at CFG 1 and never reads a negative prompt, so this will not be sent. Describe what you
                want instead, or pick an SDXL-type model.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
