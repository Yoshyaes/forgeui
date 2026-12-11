/**
 * Game Asset Studio — the controls that act on one result: live clean-up (bound to the recipe),
 * sprite-sheet slicing + animation preview, and export. Changing a clean-up control re-runs the
 * recipe on the asset's kept raw image; nothing here ever regenerates.
 */
import { FC, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check as CheckIcon, FolderDown, ImagePlus, Images, Loader2, Pause, Play, RotateCcw } from 'lucide-react'
import { v4 as uuidv4 } from 'uuid'
import { PALETTES, frameIndexAt, getAuthenticPixelSize, getPalette, getStyle, pixelImageToCanvas, pixelImageToDataUrl, type DitherMode } from '@/lib/gameassets'
import { useCanvasStore, useGalleryStore } from '../../stores'
import { useGameAssetStore, type StudioAsset } from '../../stores/gameAssetStore'
import { ATLAS_FORMATS, buildExportFiles, getAtlasFormat, renderExportImage, type AtlasFormat } from './exportFiles'
import { EXPORT_SCALES, PIXEL_GRID_SIZES, effectiveExportScale, maxExportScale, type OutlineSetting, type PixelGridSetting, type PostControls } from './studioRecipe'
import { Badge, Check, FieldLabel, Segmented, inputClass } from './ui'

const DITHERS: Array<{ value: DitherMode; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'bayer2', label: 'Ordered 2×2' },
  { value: 'bayer4', label: 'Ordered 4×4' },
  { value: 'bayer8', label: 'Ordered 8×8' },
  { value: 'floyd-steinberg', label: 'Floyd–Steinberg' },
]
const COLOR_LIMITS = [2, 3, 4, 8, 12, 16, 24, 32, 48, 64, 128, 256]

const withValue = (list: number[], value: number | undefined) =>
  value !== undefined && value > 0 && !list.includes(value) ? [...list, value].sort((a, b) => a - b) : list

// ---------------------------------------------------------------------------
// Clean-up controls
// ---------------------------------------------------------------------------

export const CleanupControls: FC<{ asset: StudioAsset }> = ({ asset }) => {
  const updateControls = useGameAssetStore(s => s.updateControls)
  const resetControls = useGameAssetStore(s => s.resetControls)
  const c = asset.controls
  const uid = useId()
  const set = (patch: Partial<PostControls>) => updateControls(asset.id, patch)
  const isSheet = !!asset.sheet
  const softBackground = asset.baseRecipe.background?.mode === 'black-to-alpha'
  const palette = getPalette(c.paletteId)
  const fixedPalette = palette?.kind === 'fixed'
  const paletteActive = c.paletteId !== 'adaptive' || c.maxColors > 0
  const gridSizes = withValue(
    withValue(PIXEL_GRID_SIZES, typeof asset.baseControls.pixelGrid === 'number' ? asset.baseControls.pixelGrid : undefined),
    getAuthenticPixelSize(asset.styleId, asset.baseControls)?.pixelGrid,
  )
  const colorLimits = withValue(withValue(COLOR_LIMITS, asset.baseControls.maxColors), getAuthenticPixelSize(asset.styleId, asset.baseControls)?.maxColors)
  const maxScale = maxExportScale(asset.processed.width, asset.processed.height)
  const scale = effectiveExportScale(c, asset.processed.width, asset.processed.height)
  const styleName = getStyle(asset.styleId)?.name
  const changed = JSON.stringify(c) !== JSON.stringify(asset.baseControls)

  const gridValue = String(c.pixelGrid)
  // Era-authentic size, computed from the style defaults (not the current value) so it is stable.
  const authentic = getAuthenticPixelSize(asset.styleId, asset.baseControls)
  const isAuthentic = !!authentic && c.pixelGrid === authentic.pixelGrid && c.maxColors === authentic.maxColors
  const parseGrid = (v: string): PixelGridSetting => (v === 'off' || v === 'auto' ? v : Number(v))

  return (
    <div className="space-y-3">
      {/* background */}
      <div>
        <Check label="Remove background" checked={c.removeBackground} onChange={v => set({ removeBackground: v })} />
        <div className={`mt-1.5 flex items-center gap-2 ${c.removeBackground && !softBackground ? '' : 'opacity-40'}`}>
          <label htmlFor={`${uid}-tol`} className="w-16 shrink-0 text-[10px] text-neutral-500">
            Tolerance
          </label>
          <input
            id={`${uid}-tol`}
            type="range"
            min={0}
            max={200}
            step={2}
            value={c.tolerance}
            disabled={!c.removeBackground || softBackground}
            onChange={e => set({ tolerance: Number(e.target.value) })}
            aria-valuetext={c.tolerance === 0 ? 'Auto' : String(c.tolerance)}
            title={softBackground ? 'This asset turns black into transparency by brightness, so there is no tolerance.' : 'How far from the background colour a pixel may be and still be removed. All the way left = Auto: measured from the backdrop of each image (recommended).'}
            className="h-1 flex-1 accent-blue-500"
          />
          <span className="w-7 text-right text-[10px] tabular-nums text-neutral-400">{c.tolerance === 0 ? 'Auto' : c.tolerance}</span>
        </div>
      </div>

      {/* pixel grid */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="flex items-baseline justify-between">
            <FieldLabel htmlFor={`${uid}-grid`}>{isSheet ? 'Cell size' : 'Pixel grid'}</FieldLabel>
            {authentic && (
              <button
                type="button"
                className={`text-[10px] ${isAuthentic ? 'text-blue-400' : 'text-neutral-500 hover:text-neutral-300'}`}
                aria-pressed={isAuthentic}
                onClick={() => set(isAuthentic ? { pixelGrid: asset.baseControls.pixelGrid, maxColors: asset.baseControls.maxColors } : authentic)}
                title={`Era-authentic resolution: ${authentic.pixelGrid} px${authentic.maxColors ? `, ${authentic.maxColors} colours` : ''}. Truer to the hardware, but small features such as eyes can disappear. Click again to go back to the default.`}
              >
                Authentic
              </button>
            )}
          </div>
          <select
            id={`${uid}-grid`}
            className={inputClass}
            value={gridValue}
            onChange={e => set({ pixelGrid: parseGrid(e.target.value) })}
            title={isSheet ? 'Real pixels across one cell of the sheet' : 'Real pixels along the longest side of the asset'}
          >
            <option value="off">Off (keep resolution)</option>
            {!isSheet && <option value="auto">Auto-detect</option>}
            {gridSizes.map(n => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor={`${uid}-scale`}>Export scale</FieldLabel>
          <select
            id={`${uid}-scale`}
            className={inputClass}
            value={scale}
            onChange={e => set({ exportScale: Number(e.target.value) })}
            title="Whole-number nearest-neighbour enlargement applied to the exported PNG"
          >
            {withValue(withValue(EXPORT_SCALES, asset.baseControls.exportScale), scale)
              .filter(s => s <= maxScale || s === 1)
              .map(s => (
              <option key={s} value={s}>
                {s}× → {asset.processed.width * s}×{asset.processed.height * s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* palette */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <FieldLabel htmlFor={`${uid}-pal`}>Palette</FieldLabel>
          <select id={`${uid}-pal`} className={inputClass} value={c.paletteId} onChange={e => set({ paletteId: e.target.value })} title={palette?.description}>
            {PALETTES.map(p => (
              <option key={p.id} value={p.id}>
                {p.id === 'adaptive' ? 'Adaptive (from image)' : p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor={`${uid}-colors`}>Colours</FieldLabel>
          <select
            id={`${uid}-colors`}
            className={inputClass}
            value={c.maxColors}
            onChange={e => set({ maxColors: Number(e.target.value) })}
            title={fixedPalette ? 'Use only the best N colours of the palette' : 'Reduce the image to at most N colours'}
          >
            <option value={0}>{fixedPalette ? `All ${palette?.colors.length ?? ''}`.trim() : 'No limit'}</option>
            {colorLimits
              .filter(n => !fixedPalette || n < (palette?.colors.length ?? Infinity))
              .map(n => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
          </select>
        </div>
      </div>
      <div className={paletteActive ? '' : 'opacity-40'}>
        <FieldLabel htmlFor={`${uid}-dither`}>Dithering</FieldLabel>
        <select
          id={`${uid}-dither`}
          className={inputClass}
          value={c.dither}
          disabled={!paletteActive}
          onChange={e => set({ dither: e.target.value as DitherMode })}
          title={paletteActive ? 'Pattern used to fake in-between colours' : 'Dithering needs a palette or a colour limit'}
        >
          {DITHERS.map(d => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      </div>

      {/* outline */}
      <div className={isSheet ? 'opacity-40' : ''} title={isSheet ? 'Outlines are not applied to sprite sheets: they would change the cell size.' : undefined}>
        <FieldLabel>Outline</FieldLabel>
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <Segmented<OutlineSetting>
              label="Outline"
              value={isSheet ? 'none' : c.outline}
              disabled={isSheet}
              onChange={v => set({ outline: v })}
              options={[
                { value: 'none', label: 'None' },
                { value: 'inner', label: 'Inner', title: 'Recolour the edge pixels of the silhouette' },
                { value: 'outer', label: 'Outer', title: 'Add one pixel around the silhouette' },
              ]}
            />
          </div>
          <input
            type="color"
            aria-label="Outline colour"
            value={c.outlineColor}
            disabled={isSheet || c.outline === 'none'}
            onChange={e => set({ outlineColor: e.target.value })}
            className="h-6 w-7 shrink-0 cursor-pointer rounded border border-neutral-700 bg-neutral-800 p-0.5 disabled:opacity-40"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        <Check
          label="Trim to content"
          checked={!isSheet && c.trim}
          disabled={isSheet}
          onChange={v => set({ trim: v })}
          title={isSheet ? 'Sheet cells are always trimmed and re-centred.' : 'Crop away empty space around the subject'}
        />
        <Check label="Pad to power of two" checked={c.padPowerOfTwo} onChange={v => set({ padPowerOfTwo: v })} title="Grow the canvas to 32, 64, 128… on each side" />
      </div>

      <div className="flex min-h-[24px] items-center justify-between gap-2">
        <button
          type="button"
          disabled={!changed}
          onClick={() => resetControls(asset.id)}
          title={styleName ? `Back to the defaults of “${styleName}”` : undefined}
          className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-neutral-100 disabled:opacity-40 disabled:hover:text-neutral-400 focus:outline-none focus-visible:text-blue-400"
        >
          <RotateCcw size={11} /> Reset to style defaults
        </button>
        <span className="text-[10px] tabular-nums text-neutral-600">{asset.pending ? 'updating…' : `${Math.round(asset.processed.ms)} ms`}</span>
      </div>

      <Messages items={asset.processError ? [asset.processError, ...asset.processed.warnings] : asset.processed.warnings} />
    </div>
  )
}

export const Messages: FC<{ items: string[] }> = ({ items }) =>
  items.length === 0 ? null : (
    <ul className="space-y-1" aria-label="Warnings">
      {items.map((w, i) => (
        <li key={i} className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] leading-snug text-amber-200">
          <AlertTriangle size={11} className="mt-px shrink-0" />
          <span>{w}</span>
        </li>
      ))}
    </ul>
  )

// ---------------------------------------------------------------------------
// Sprite sheet tools
// ---------------------------------------------------------------------------

const AnimationPreview: FC<{ asset: StudioAsset }> = ({ asset }) => {
  const frames = asset.processed.atlas?.frames ?? []
  const fps = asset.controls.fps
  const [playing, setPlaying] = useState(true)
  const [index, setIndex] = useState(0)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const elapsed = useRef(0)
  const image = asset.processed.image
  const source = useMemo(() => {
    try {
      return pixelImageToCanvas(image)
    } catch {
      return null
    }
  }, [image])

  useEffect(() => {
    if (!playing || frames.length < 2) return
    let last = Date.now()
    const timer = setInterval(
      () => {
        const now = Date.now()
        elapsed.current += now - last
        last = now
        setIndex(frameIndexAt(elapsed.current, fps, frames.length, { loop: true }))
      },
      Math.max(16, Math.round(1000 / Math.max(1, fps))),
    )
    return () => clearInterval(timer)
  }, [playing, fps, frames.length])

  const frame = frames[Math.min(index, frames.length - 1)]
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !frame || !source) return
    canvas.width = frame.width
    canvas.height = frame.height
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, frame.width, frame.height)
      ctx.drawImage(source, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height)
    } catch {
      // headless
    }
  }, [frame, source])

  if (!frame) return null
  const box = 88
  const s = Math.min(box / frame.width, box / frame.height)
  const scale = s >= 1 ? Math.floor(s) : s
  return (
    <div className="flex items-center gap-3">
      <div
        className="flex h-24 w-24 shrink-0 items-center justify-center rounded border border-neutral-700"
        style={{ backgroundColor: '#262626' }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Animation preview, frame ${index + 1} of ${frames.length}`}
          style={{ width: Math.round(frame.width * scale), height: Math.round(frame.height * scale), imageRendering: 'pixelated' }}
        />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying(p => !p)}
            aria-label={playing ? 'Pause animation' : 'Play animation'}
            className="flex h-6 w-6 items-center justify-center rounded bg-neutral-800 text-neutral-300 hover:bg-neutral-700 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <span className="text-[10px] tabular-nums text-neutral-500">
            frame {Math.min(index, frames.length - 1) + 1} / {frames.length}
          </span>
        </div>
        <label className="flex items-center gap-2 text-[10px] text-neutral-500">
          Speed
          <input
            type="range"
            min={1}
            max={24}
            value={fps}
            aria-label="Frames per second"
            onChange={e => useGameAssetStore.getState().updateControls(asset.id, { fps: Number(e.target.value) })}
            className="h-1 flex-1 accent-blue-500"
          />
          <span className="w-9 text-right tabular-nums text-neutral-400">{fps} fps</span>
        </label>
      </div>
    </div>
  )
}

export const SheetTools: FC<{ asset: StudioAsset }> = ({ asset }) => {
  const updateControls = useGameAssetStore(s => s.updateControls)
  const uid = useId()
  if (!asset.sheet) return null
  const c = asset.controls
  const count = asset.processed.atlas?.frames.length ?? 0
  const num = (v: string) => Math.max(1, Math.min(12, Math.floor(Number(v)) || 1))
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <FieldLabel htmlFor={`${uid}-cols`}>Columns</FieldLabel>
          <input id={`${uid}-cols`} type="number" min={1} max={12} className={inputClass} value={c.cols} onChange={e => updateControls(asset.id, { cols: num(e.target.value) })} />
        </div>
        <div>
          <FieldLabel htmlFor={`${uid}-rows`}>Rows</FieldLabel>
          <input id={`${uid}-rows`} type="number" min={1} max={12} className={inputClass} value={c.rows} onChange={e => updateControls(asset.id, { rows: num(e.target.value) })} />
        </div>
      </div>
      <p className="text-[10px] leading-snug text-neutral-500" data-testid="sheet-summary">
        {count} {count === 1 ? 'cell' : 'cells'} ·{' '}
        {asset.processed.usedGrid ? 'sliced on a uniform grid' : 'cells found from the gaps between sprites'}. Each cell is trimmed, re-centred and scaled
        together so the sprite keeps its size between frames.
      </p>
      <AnimationPreview asset={asset} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

type ExportStatus = { tone: 'ok' | 'error' | 'busy'; text: string } | null

export const ExportPanel: FC<{ asset: StudioAsset }> = ({ asset }) => {
  const settings = useGameAssetStore(s => s.settings)
  const updateSettings = useGameAssetStore(s => s.updateSettings)
  const addToGallery = useGalleryStore(s => s.addImage)
  const addObject = useCanvasStore(s => s.addObject)
  const [status, setStatus] = useState<ExportStatus>(null)
  const uid = useId()

  useEffect(() => setStatus(null), [asset.id])

  const processed = asset.processed
  const scale = effectiveExportScale(asset.controls, processed.width, processed.height)
  const format = getAtlasFormat(settings.atlasFormat)
  const busy = status?.tone === 'busy'

  const exportedPng = () => {
    const out = renderExportImage(processed.image, scale)
    return { dataUrl: pixelImageToDataUrl(out.image), width: out.image.width, height: out.image.height }
  }

  const saveToFolder = async () => {
    const save = window.forgeAPI?.assets?.saveFiles
    if (!save) {
      setStatus({ tone: 'error', text: 'Saving files is not available in this build.' })
      return
    }
    setStatus({ tone: 'busy', text: 'Writing files…' })
    try {
      const bundle = buildExportFiles({
        subject: asset.subject,
        styleId: asset.styleId,
        image: processed.image,
        scale,
        atlas: processed.atlas,
        atlasFormat: processed.atlas ? settings.atlasFormat : undefined,
        rawDataUrl: asset.rawDataUrl,
        includeRaw: settings.includeRaw,
      })
      const result = await save({ files: bundle.files, suggestedFolderName: bundle.folderName })
      if (result?.canceled) setStatus(null)
      else if (!result?.success) setStatus({ tone: 'error', text: result?.error || 'The files could not be written.' })
      else setStatus({ tone: 'ok', text: `Saved ${result.written?.length ?? bundle.files.length} file(s)${result.directory ? ` to ${result.directory}` : ''}` })
    } catch (err) {
      setStatus({ tone: 'error', text: err instanceof Error ? err.message : 'Export failed.' })
    }
  }

  const saveToGallery = async () => {
    setStatus({ tone: 'busy', text: 'Saving to gallery…' })
    try {
      const png = exportedPng()
      const saved = await addToGallery({
        prompt: asset.subject,
        negativePrompt: '',
        provider: 'comfyui',
        mode: 'creative',
        deviceSize: 'desktop',
        width: png.width,
        height: png.height,
        imageUrl: png.dataUrl,
        cost: null,
      })
      setStatus(saved ? { tone: 'ok', text: 'Saved to the gallery.' } : { tone: 'error', text: 'The gallery did not accept the image.' })
    } catch (err) {
      setStatus({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save to the gallery.' })
    }
  }

  const addToCanvas = () => {
    try {
      const png = exportedPng()
      addObject({
        id: uuidv4(),
        type: 'image',
        name: asset.subject.slice(0, 40) || 'Game asset',
        x: 100,
        y: 100,
        width: png.width,
        height: png.height,
        rotation: 0,
        fill: 'transparent',
        stroke: 'transparent',
        strokeWidth: 0,
        opacity: 1,
        visible: true,
        locked: false,
        src: png.dataUrl,
      })
      setStatus({ tone: 'ok', text: 'Added to the canvas.' })
    } catch (err) {
      setStatus({ tone: 'error', text: err instanceof Error ? err.message : 'Could not add to the canvas.' })
    }
  }

  return (
    <div className="space-y-2.5">
      {processed.atlas && (
        <div>
          <FieldLabel htmlFor={`${uid}-atlas`} hint={`${processed.atlas.frames.length} frames`}>
            Atlas format
          </FieldLabel>
          <select
            id={`${uid}-atlas`}
            className={inputClass}
            value={settings.atlasFormat}
            title={format.hint}
            onChange={e => updateSettings({ atlasFormat: e.target.value as AtlasFormat })}
          >
            {ATLAS_FORMATS.map(f => (
              <option key={f.id} value={f.id} title={f.hint}>
                {f.label}
                {f.untested ? ' — untested in engine' : ''}
              </option>
            ))}
          </select>
          {format.untested && (
            <p className="mt-1 flex items-start gap-1.5 text-[10px] leading-snug text-amber-300/90" title={format.hint}>
              <Badge tone="amber" title={format.hint}>
                Untested in engine
              </Badge>
              <span className="text-neutral-500">Written to the documented format, never imported into the engine itself.</span>
            </p>
          )}
        </div>
      )}
      <Check
        label="Include the original image"
        checked={settings.includeRaw}
        onChange={v => updateSettings({ includeRaw: v })}
        title="Also write the untouched source image into a source/ subfolder"
      />
      <button
        type="button"
        onClick={saveToFolder}
        disabled={busy}
        className="flex w-full items-center justify-center gap-1.5 rounded bg-blue-600 px-2 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <FolderDown size={13} /> Export to folder…
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={saveToGallery}
          disabled={busy}
          className="flex items-center justify-center gap-1.5 rounded bg-neutral-800 px-2 py-1.5 text-xs text-neutral-200 hover:bg-neutral-700 disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
        >
          <Images size={12} /> Save to gallery
        </button>
        <button
          type="button"
          onClick={addToCanvas}
          disabled={busy}
          className="flex items-center justify-center gap-1.5 rounded bg-neutral-800 px-2 py-1.5 text-xs text-neutral-200 hover:bg-neutral-700 disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
        >
          <ImagePlus size={12} /> Add to canvas
        </button>
      </div>
      <p
        role="status"
        className={`flex min-h-[28px] items-start gap-1.5 break-words text-[10px] leading-snug ${
          status?.tone === 'error' ? 'text-red-300' : status?.tone === 'ok' ? 'text-emerald-300' : 'text-neutral-500'
        }`}
      >
        {status?.tone === 'busy' && <Loader2 size={11} className="mt-px shrink-0 animate-spin" />}
        {status?.tone === 'ok' && <CheckIcon size={11} className="mt-px shrink-0" />}
        <span className="min-w-0">
          {status?.text ?? `PNG ${processed.width * scale}×${processed.height * scale}${processed.atlas ? ` + ${format.suffix} atlas` : ''}, transparent where the background was removed.`}
        </span>
      </p>
    </div>
  )
}
