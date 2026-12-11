/**
 * Game Asset Studio — the preview stage: crisp nearest-neighbour canvas, before/after, zoom,
 * transparency backdrop, 3x3 tiling, sprite-sheet cell overlay, size / colour readout and swatches.
 *
 * The stage has a fixed height in the sidebar and fills its parent in the workspace dialog, so
 * nothing below it moves while a re-run is in flight (the previous result stays on screen).
 */
import { CSSProperties, FC, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Grid3X3, Loader2, Minus, Plus, Scan } from 'lucide-react'
import { tilePreview, toHex, type PixelImage, type Rect } from '@/lib/gameassets'
import { useGameAssetStore, type PreviewBackground, type StudioAsset } from '../../stores/gameAssetStore'
import { effectiveExportScale, seamLabel } from './studioRecipe'
import { Segmented } from './ui'

/** Draws a PixelImage 1:1 into a canvas and lets CSS scale it without smoothing. */
export const PixelCanvas: FC<{ image: PixelImage; scale: number; label?: string; className?: string }> = ({ image, scale, label, className }) => {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    canvas.width = image.width
    canvas.height = image.height
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const id = ctx.createImageData(image.width, image.height)
      id.data.set(image.data)
      ctx.putImageData(id, 0, 0)
    } catch {
      // No 2D context (headless environments): the element still reports its size.
    }
  }, [image])
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      data-native-size={`${image.width}x${image.height}`}
      className={className}
      style={{ width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)), imageRendering: 'pixelated', display: 'block' }}
    />
  )
}

const CHECKER: CSSProperties = {
  backgroundColor: '#262626',
  backgroundImage: 'linear-gradient(45deg, #333 25%, transparent 25%, transparent 75%, #333 75%), linear-gradient(45deg, #333 25%, transparent 25%, transparent 75%, #333 75%)',
  backgroundSize: '16px 16px',
  backgroundPosition: '0 0, 8px 8px',
}

export function backdropStyle(background: PreviewBackground, color: string): CSSProperties {
  if (background === 'dark') return { backgroundColor: '#0a0a0a' }
  if (background === 'light') return { backgroundColor: '#f5f5f5' }
  if (background === 'color') return { backgroundColor: color }
  return CHECKER
}

const fmtSeam = (score: number) => (Number.isFinite(score) ? score.toFixed(2) : '–')

const ZOOM_STEPS = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32]

/** Largest scale that fits the box; whole numbers when enlarging so art pixels stay square. */
export function fitScale(width: number, height: number, boxWidth: number, boxHeight: number): number {
  const s = Math.min(boxWidth / Math.max(1, width), boxHeight / Math.max(1, height))
  if (!Number.isFinite(s) || s <= 0) return 1
  return s >= 1 ? Math.floor(s) : s
}

interface AssetPreviewProps {
  asset: StudioAsset
  /** true inside the workspace dialog: the stage grows to fill the available height. */
  wide?: boolean
}

export const AssetPreview: FC<AssetPreviewProps> = ({ asset, wide = false }) => {
  const settings = useGameAssetStore(s => s.settings)
  const updateSettings = useGameAssetStore(s => s.updateSettings)
  const [view, setView] = useState<'after' | 'before'>('after')
  const [zoom, setZoom] = useState<'fit' | number>('fit')
  const [tiled, setTiled] = useState(false)
  const [showCells, setShowCells] = useState(true)
  const stageRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ width: wide ? 720 : 318, height: wide ? 520 : 248 })

  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) setBox({ width: el.clientWidth - 16, height: el.clientHeight - 16 })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [wide])

  // A different asset starts from the fitted "after" view.
  useEffect(() => {
    setView('after')
    setZoom('fit')
    setTiled(false)
  }, [asset.id])

  const processed = asset.processed
  const base = view === 'before' ? asset.raw : processed.image
  const shown = useMemo(() => (tiled ? tilePreview(base, 3, 3) : base), [base, tiled])
  const scale = zoom === 'fit' ? fitScale(shown.width, shown.height, box.width, box.height) : zoom

  const stepZoom = (dir: 1 | -1) => {
    const current = scale
    const next = dir > 0 ? ZOOM_STEPS.find(z => z > current + 1e-6) : [...ZOOM_STEPS].reverse().find(z => z < current - 1e-6)
    if (next) setZoom(next)
  }

  const cells: Rect[] = useMemo(() => {
    if (!asset.sheet || tiled) return []
    if (view === 'before') return (processed.frames ?? []).map(f => f.source)
    return processed.atlas?.frames ?? []
  }, [asset.sheet, tiled, view, processed])

  const exportScale = effectiveExportScale(asset.controls, processed.width, processed.height)
  const zoomLabel = scale >= 1 ? `${scale}×` : `${Math.round(scale * 100)}%`
  const seam = processed.seam ? seamLabel(processed.seam.after) : null
  const seamTone = { good: 'text-emerald-400', warn: 'text-amber-300', bad: 'text-red-400' }

  return (
    <div className={wide ? 'flex flex-col min-h-0 flex-1' : ''}>
      {/* toolbar */}
      <div className="flex items-center gap-1.5 mb-1.5">
        <div className="w-28 shrink-0">
          <Segmented
            label="Before or after clean-up"
            value={view}
            onChange={setView}
            options={[
              { value: 'after', label: 'After', title: 'The cleaned, game-ready result' },
              { value: 'before', label: 'Before', title: 'The original image, untouched' },
            ]}
          />
        </div>
        {asset.tileable && (
          <button
            type="button"
            aria-pressed={tiled}
            onClick={() => setTiled(t => !t)}
            title="Repeat the image 3×3 to check for seams"
            className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 ${
              tiled ? 'border-blue-500 bg-blue-500/15 text-blue-300' : 'border-neutral-700 bg-neutral-800 text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Grid3X3 size={12} /> 3×3
          </button>
        )}
        {asset.sheet && (
          <button
            type="button"
            aria-pressed={showCells}
            onClick={() => setShowCells(s => !s)}
            title="Outline the cells the sheet was sliced into"
            className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[11px] focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 ${
              showCells ? 'border-blue-500 bg-blue-500/15 text-blue-300' : 'border-neutral-700 bg-neutral-800 text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Scan size={12} /> Cells
          </button>
        )}
        <div className="ml-auto flex items-center rounded border border-neutral-700 bg-neutral-800 text-neutral-400">
          <button type="button" aria-label="Zoom out" onClick={() => stepZoom(-1)} className="p-1 hover:text-neutral-100 focus:outline-none focus-visible:text-blue-400">
            <Minus size={12} />
          </button>
          <button
            type="button"
            onClick={() => setZoom('fit')}
            title="Fit to view"
            aria-label={`Zoom ${zoomLabel}${zoom === 'fit' ? ' (fit)' : ''}. Reset to fit`}
            className="w-10 text-center text-[10px] tabular-nums hover:text-neutral-100 focus:outline-none focus-visible:text-blue-400"
          >
            {zoomLabel}
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => stepZoom(1)} className="p-1 hover:text-neutral-100 focus:outline-none focus-visible:text-blue-400">
            <Plus size={12} />
          </button>
        </div>
      </div>

      {/* stage */}
      <div
        ref={stageRef}
        data-testid="asset-stage"
        className={`relative flex overflow-auto rounded border border-neutral-700 ${wide ? 'flex-1 min-h-[16rem]' : 'h-64'}`}
        style={backdropStyle(settings.previewBackground, settings.previewColor)}
      >
        <div className="relative m-auto shrink-0 p-2">
          <div className="relative">
            <PixelCanvas
              image={shown}
              scale={scale}
              label={`${view === 'before' ? 'Original' : 'Cleaned'} ${asset.subject}${tiled ? ', tiled 3 by 3' : ''}`}
            />
            {showCells &&
              cells.map((c, i) => (
                <div
                  key={i}
                  data-testid="sheet-cell"
                  className="pointer-events-none absolute border border-blue-400/80"
                  style={{ left: c.x * scale, top: c.y * scale, width: c.width * scale, height: c.height * scale }}
                >
                  {scale * c.width >= 28 && <span className="absolute left-0 top-0 bg-blue-500/80 px-0.5 text-[8px] leading-3 text-white">{i + 1}</span>}
                </div>
              ))}
          </div>
        </div>
        {/* fixed-position busy marker: never shifts the layout */}
        <div className="pointer-events-none absolute right-1.5 top-1.5 h-4 w-4" aria-hidden={!asset.pending}>
          {asset.pending && <Loader2 size={14} className="animate-spin text-blue-400" aria-label="Cleaning up" />}
        </div>
      </div>

      {/* backdrop + readout */}
      <div className="mt-1.5 flex items-center gap-2">
        <div role="radiogroup" aria-label="Preview background" className="flex items-center gap-1">
          {(
            [
              { id: 'checker', title: 'Checkerboard (shows transparency)', style: { ...CHECKER, backgroundSize: '8px 8px', backgroundPosition: '0 0, 4px 4px' } },
              { id: 'dark', title: 'Dark background', style: { backgroundColor: '#0a0a0a' } },
              { id: 'light', title: 'Light background', style: { backgroundColor: '#f5f5f5' } },
              { id: 'color', title: 'Custom colour background', style: { backgroundColor: settings.previewColor } },
            ] as Array<{ id: PreviewBackground; title: string; style: CSSProperties }>
          ).map(b => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={settings.previewBackground === b.id}
              aria-label={b.title}
              title={b.title}
              onClick={() => updateSettings({ previewBackground: b.id })}
              className={`h-4 w-4 rounded-sm border focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 ${
                settings.previewBackground === b.id ? 'border-blue-400 ring-1 ring-blue-400' : 'border-neutral-600'
              }`}
              style={b.style}
            />
          ))}
          {settings.previewBackground === 'color' && (
            <input
              type="color"
              aria-label="Background colour"
              value={settings.previewColor}
              onChange={e => updateSettings({ previewColor: e.target.value })}
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
            />
          )}
        </div>
        <div className="ml-auto text-right text-[10px] tabular-nums text-neutral-400" data-testid="asset-readout">
          {view === 'before' ? (
            <span>
              original {asset.raw.width}×{asset.raw.height} px
            </span>
          ) : (
            <span>
              {processed.width}×{processed.height} px · {processed.colorCount.toLocaleString()} {processed.colorCount === 1 ? 'colour' : 'colours'}
              {exportScale > 1 && (
                <span className="text-neutral-500">
                  {' '}
                  · exports {processed.width * exportScale}×{processed.height * exportScale}
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* palette */}
      <div className="mt-1.5 flex min-h-[14px] flex-wrap gap-px" aria-label="Palette" role="list">
        {processed.palette.map((c, i) => (
          <span key={i} role="listitem" title={toHex(c)} className="h-3.5 w-3.5 border border-black/40" style={{ backgroundColor: toHex(c) }} />
        ))}
        {processed.colorCount > processed.palette.length && (
          <span className="ml-1 self-center text-[9px] text-neutral-600">main {processed.palette.length} of {processed.colorCount.toLocaleString()}</span>
        )}
      </div>

      {seam && processed.seam && (
        <p className="mt-1.5 text-[10px] text-neutral-500" data-testid="seam-score">
          Seam score <span className={`tabular-nums ${seamTone[seam.tone]}`}>{fmtSeam(processed.seam.after)}</span>{' '}
          <span className={seamTone[seam.tone]}>({seam.text})</span>
          <span className="text-neutral-600"> · original {fmtSeam(processed.seam.before)} · about 1 is seamless, above 2 shows</span>
        </p>
      )}
    </div>
  )
}
