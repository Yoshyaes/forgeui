import { FC, ReactNode, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ImageDown,
  Loader2,
  Lock,
  Maximize2,
  Plus,
  Save,
  Shuffle,
} from 'lucide-react'
import { getStudioStyle } from '../../../../services/ai/StudioStyles'
import { STUDIO_FAMILY_INFO, STUDIO_QUALITY_TIERS, formatDuration } from './studioOptions'
import type { RunImage, StudioRun } from './studioSession'
import { focusRing } from './ui'
import { PreviewImage } from './PreviewImage'
import { downloadGeneratedImage } from './downloadImage'

interface ResultGridProps {
  run: StudioRun
  /** Disables actions that would start another generation. */
  busy?: boolean
  canUpscale?: boolean
  onAddToCanvas: (image: RunImage) => void
  onSave: (index: number) => void
  onUpscale: (image: RunImage) => void
  onVariations: (run: StudioRun) => void
  onUseAsInit: (image: RunImage) => void
  onReuseSeed: (seed: number) => void
  /** Shown for an older run the user expanded: folds it back to a thumbnail. */
  onCollapse?: () => void
}

const actionClass = `flex items-center justify-center gap-1 rounded px-1.5 py-1.5 text-[10px] bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white transition-colors disabled:opacity-40 disabled:hover:bg-neutral-800 disabled:hover:text-neutral-300 ${focusRing}`

function copyText(text: string): Promise<boolean> {
  try {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => false
    )
  } catch {
    return Promise.resolve(false)
  }
}

function settingsSummary(run: StudioRun): string[] {
  const s = run.result?.settings
  if (!s) return []
  return [
    `${s.width}×${s.height} base`,
    `${s.steps} steps`,
    `CFG ${s.cfg}`,
    s.guidance !== undefined ? `guidance ${s.guidance}` : '',
    `${s.sampler} / ${s.scheduler}`,
    s.hiresFix ? 'hires fix' : '',
    s.upscale !== 'none' ? `${s.upscale} upscale` : '',
    s.pag ? 'PAG' : '',
  ].filter(Boolean)
}

/** The run's heading: its label, or model · quality · style. */
export function runHeading(run: StudioRun): string {
  const { result, request } = run
  const style = getStudioStyle(request?.styleId)
  const tier = STUDIO_QUALITY_TIERS.find(t => t.id === request?.quality)
  return run.label ?? ([result?.model ? STUDIO_FAMILY_INFO[result.model].label : '', tier?.label, style?.name].filter(Boolean).join(' · ') || 'Result')
}

/** "2 of 4 images · 0:31 · job castle-01" style summary. */
export function runMeta(run: StudioRun): string {
  const requested = run.request?.batchSize ?? run.images.length
  const count = run.images.length
  const countText = count < requested ? `${count} of ${requested} images` : count > 1 ? `${count} images` : ''
  return [countText, run.durationMs !== undefined ? formatDuration(run.durationMs) : '', run.jobId ? `job ${run.jobId}` : '']
    .filter(Boolean)
    .join(' · ')
}

const SentRow: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="text-neutral-500">{label}</dt>
    <dd className="text-neutral-300 break-words whitespace-pre-wrap">{children}</dd>
  </div>
)

export const ResultGrid: FC<ResultGridProps> = ({ run, busy, canUpscale = true, onAddToCanvas, onSave, onUpscale, onVariations, onUseAsInit, onReuseSeed, onCollapse }) => {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [showSent, setShowSent] = useState(false)
  const [copied, setCopied] = useState<'seed' | 'prompt' | null>(null)
  const [downloadFailed, setDownloadFailed] = useState(false)

  const index = Math.min(selectedIndex, run.images.length - 1)
  const image = run.images[index]
  if (!image) return null

  const { result, request } = run
  const warnings = result?.warnings ?? []
  const style = getStudioStyle(request?.styleId)
  const heading = runHeading(run)
  const meta = runMeta(run)

  const flash = (what: 'seed' | 'prompt') => {
    setCopied(what)
    window.setTimeout(() => setCopied(current => (current === what ? null : current)), 1500)
  }

  return (
    <section className="rounded border border-neutral-800 bg-neutral-900" aria-label={`Result: ${heading}`}>
      <header className="flex items-baseline justify-between gap-2 px-2 pt-2">
        <h4 className="text-xs text-neutral-200 truncate">{heading}</h4>
        <span className="flex items-center gap-1 flex-shrink-0">
          <span className="text-[10px] text-neutral-500 tabular-nums">{meta}</span>
          {onCollapse && (
            <button type="button" onClick={onCollapse} aria-label="Collapse result" title="Fold back to a thumbnail" className={`p-0.5 rounded text-neutral-500 hover:text-white hover:bg-neutral-800 ${focusRing}`}>
              <ChevronDown size={12} className="rotate-180" />
            </button>
          )}
        </span>
      </header>

      <div className={`grid gap-1 p-2 ${run.images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {run.images.map((img, i) => {
          const selected = i === index
          return (
            <button
              key={`${img.url}-${i}`}
              type="button"
              onClick={() => setSelectedIndex(i)}
              aria-pressed={selected}
              aria-label={`Image ${i + 1} of ${run.images.length}${img.seed !== undefined ? `, seed ${img.seed}` : ''}`}
              className={`relative rounded overflow-hidden bg-neutral-800 border ${
                selected && run.images.length > 1 ? 'border-blue-500' : 'border-transparent hover:border-neutral-600'
              } ${focusRing}`}
            >
              <PreviewImage
                url={img.url}
                localPath={img.localPath}
                alt=""
                className="w-full h-auto block"
                style={{ aspectRatio: `${img.width} / ${img.height}` }}
                unavailableText={img.saveState === 'saved' ? 'Preview unavailable, image saved to gallery' : 'Preview unavailable'}
              />
              {img.saveState === 'saved' && (
                <span className="absolute top-1 right-1 p-0.5 rounded-full bg-black/70 text-green-400" title="Saved to gallery">
                  <Check size={10} />
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Actions for the selected image */}
      <div className="px-2 pb-2 space-y-1.5">
        <div className="grid grid-cols-3 gap-1">
          <button type="button" className={actionClass} onClick={() => onAddToCanvas(image)} aria-label="Add to canvas" title="Place this image on the canvas at its real size">
            <Plus size={12} />
            Canvas
          </button>
          <button
            type="button"
            className={actionClass}
            onClick={() => onSave(index)}
            disabled={image.saveState !== 'unsaved'}
            aria-label={image.saveState === 'saved' ? 'Saved to gallery' : image.saveState === 'saving' ? 'Saving to gallery' : 'Save to gallery'}
            title={image.saveState === 'saved' ? 'Already in the gallery' : 'Save this image to the gallery'}
          >
            {image.saveState === 'saved' ? <Check size={12} className="text-green-400" /> : image.saveState === 'saving' ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
            {image.saveState === 'saved' ? 'Saved' : image.saveState === 'saving' ? 'Saving' : 'Save'}
          </button>
          <button
            type="button"
            className={actionClass}
            onClick={() => onUpscale(image)}
            disabled={!canUpscale}
            aria-label="Upscale"
            title={canUpscale ? 'Upscale this image' : 'Upscaling needs ComfyUI to be running'}
          >
            <Maximize2 size={12} />
            Upscale
          </button>
          <button
            type="button"
            className={actionClass}
            onClick={() => onVariations(run)}
            disabled={busy || !request}
            aria-label="Variations"
            title="Run the same prompt and settings again with new random seeds"
          >
            <Shuffle size={12} />
            Variations
          </button>
          <button
            type="button"
            className={actionClass}
            onClick={() => onUseAsInit(image)}
            aria-label="Use as init"
            title="Use this image as the starting point for the next generation (image-to-image)"
          >
            <ImageDown size={12} />
            Use as init
          </button>
          <button
            type="button"
            className={actionClass}
            onClick={async () => {
              const ok = await downloadGeneratedImage(image, `forge-${image.seed ?? 'image'}.png`).catch(() => false)
              if (ok) return
              setDownloadFailed(true)
              window.setTimeout(() => setDownloadFailed(false), 2000)
            }}
            aria-label="Download"
            title={downloadFailed ? 'Could not read this image' : 'Download this image'}
          >
            <Download size={12} />
            {downloadFailed ? 'Failed' : 'Download'}
          </button>
        </div>

        <div className="flex items-center gap-1 text-[10px] text-neutral-500">
          <span className="flex-1 min-w-0 truncate tabular-nums">
            {image.seed !== undefined && (
              <>
                Seed <span className="text-neutral-300 select-all">{image.seed}</span> ·{' '}
              </>
            )}
            {image.width}×{image.height}
          </span>
          {image.seed !== undefined && (
            <>
              <button
                type="button"
                onClick={async () => (await copyText(String(image.seed))) && flash('seed')}
                className={`inline-flex items-center gap-1 px-1 py-0.5 rounded hover:text-white hover:bg-neutral-800 ${focusRing}`}
                aria-label="Copy seed"
              >
                {copied === 'seed' ? <Check size={10} className="text-green-400" /> : <Copy size={10} />}
                {copied === 'seed' ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => onReuseSeed(image.seed!)}
                className={`inline-flex items-center gap-1 px-1 py-0.5 rounded hover:text-white hover:bg-neutral-800 ${focusRing}`}
                aria-label="Reuse seed"
                title="Lock the seed field to this seed"
              >
                <Lock size={10} />
                Reuse
              </button>
            </>
          )}
        </div>

        {warnings.length > 0 && (
          <ul className="space-y-0.5" aria-label="Notes from the engine">
            {warnings.map((warning, i) => (
              <li key={i} className="flex items-start gap-1 text-[10px] leading-snug text-amber-300/80">
                <AlertTriangle size={10} className="flex-shrink-0 mt-0.5" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        )}

        {result && (
          <div>
            <button
              type="button"
              onClick={() => setShowSent(v => !v)}
              aria-expanded={showSent}
              className={`inline-flex items-center gap-0.5 text-[10px] text-neutral-500 hover:text-neutral-300 rounded ${focusRing}`}
            >
              {showSent ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
              Exactly what was sent
            </button>
            {showSent && (
              <dl className="mt-1 p-2 rounded bg-neutral-800/60 border border-neutral-800 text-[10px] leading-relaxed space-y-1.5">
                <SentRow label="Prompt">
                  {result.positive || <span className="italic text-neutral-600">(not reported)</span>}
                  {result.positive && (
                    <button
                      type="button"
                      onClick={async () => (await copyText(result.positive!)) && flash('prompt')}
                      className={`ml-1 inline-flex items-center gap-0.5 align-middle text-neutral-500 hover:text-white rounded ${focusRing}`}
                      aria-label="Copy sent prompt"
                    >
                      {copied === 'prompt' ? <Check size={10} className="text-green-400" /> : <Copy size={10} />}
                    </button>
                  )}
                </SentRow>
                <SentRow label="Negative">{result.negative || <span className="italic text-neutral-600">(none sent)</span>}</SentRow>
                {(result.model || result.checkpoint) && (
                  <SentRow label="Model">
                    {[result.model ? STUDIO_FAMILY_INFO[result.model].label : '', result.checkpoint].filter(Boolean).join(' · ')}
                  </SentRow>
                )}
                {settingsSummary(run).length > 0 && <SentRow label="Settings">{settingsSummary(run).join(' · ')}</SentRow>}
                {request?.promptMode && <SentRow label="Prompt mode">{request.promptMode}{style ? ` + ${style.name} style` : ''}</SentRow>}
                {request?.initImage && <SentRow label="Image-to-image">strength {request.initImage.denoise ?? 0.6}</SentRow>}
              </dl>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
