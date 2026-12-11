/**
 * Game Asset Studio — the sidebar tab. Pick a style and an asset type, describe the subject,
 * generate, then clean the result into a game-ready asset and export it.
 *
 * Generation is done by the Studio engine (window.forgeAPI.comfyui.generateStudio) and all pixel
 * work by @/lib/gameassets; this file is layout and wiring only. State lives in gameAssetStore.
 */
import { FC, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ChevronDown, ChevronRight, Clock, Gamepad2, Info, Loader2, Lock, RefreshCw, Sparkles, Unlock, Upload, WifiOff } from 'lucide-react'
import {
  ANIMATION_ACTIONS,
  ASSET_CATEGORIES,
  GAME_ART_STYLES,
  GAME_ASSET_TYPES,
  STYLE_CATEGORIES,
  buildGameAssetRequest,
  getAnimationAction,
  getAssetType,
  getStyle,
  searchAssetTypes,
  searchStyles,
  type AssetView,
} from '@/lib/gameassets'
import type { StudioModelFamily, StudioQuality } from '../../../shared/studio'
import { useConnectionStore } from '../../stores'
import {
  FAMILY_LABELS,
  assetUsesView,
  availableFamilies,
  buildStudioInput,
  matchingLoras,
  resolveFamily,
  useGameAssetStore,
} from '../../stores/gameAssetStore'
import type { GenerationProgress } from '../../types/global'
import { Messages } from './AssetControls'
import { AssetWorkspace, HistoryStrip, WorkspaceDialog } from './AssetWorkspace'
import { Badge, CatalogPicker, FieldLabel, Section, Segmented, inputClass, type PickerItem } from './ui'

const STYLE_ITEMS: PickerItem[] = GAME_ART_STYLES.map(s => ({
  id: s.id,
  name: s.name,
  description: s.description,
  tag: s.era.split('·')[0].trim(),
  group: s.category,
}))

const gridTag = (rows: number, cols: number) => `${cols}×${rows} grid`
const TYPE_ITEMS: PickerItem[] = GAME_ASSET_TYPES.map(t => ({
  id: t.id,
  name: t.name,
  description: t.description,
  tag: t.grid ? gridTag(t.grid.rows, t.grid.cols) : t.tileable ? 'tileable' : undefined,
  badge: t.experimental ? 'Experimental' : undefined,
  group: t.category,
}))

const VIEWS: Array<{ value: AssetView; label: string }> = [
  { value: 'front', label: 'Front' },
  { value: 'side', label: 'Side (facing right)' },
  { value: 'three-quarter', label: 'Three-quarter' },
  { value: 'back', label: 'Back' },
  { value: 'top-down', label: 'Top-down' },
  { value: 'isometric', label: 'Isometric' },
]
const viewLabel = (v: AssetView) => VIEWS.find(x => x.value === v)?.label ?? v

const QUALITIES: Array<{ value: StudioQuality; label: string; title: string }> = [
  { value: 'draft', label: 'Draft', title: 'Seconds per image, for trying ideas' },
  { value: 'standard', label: 'Standard', title: 'The default balance of speed and quality' },
  { value: 'high', label: 'High', title: 'More steps; slower' },
  { value: 'ultra', label: 'Ultra', title: 'The best this machine can do; slowest' },
]

function progressText(progress: GenerationProgress | null): string {
  if (!progress) return 'Starting…'
  const batch = progress.batchTotal && progress.batchTotal > 1 ? `Image ${(progress.batchIndex ?? 0) + 1} of ${progress.batchTotal} · ` : ''
  if (progress.status === 'queued') return `${batch}Queued…`
  if (progress.status === 'error') return `${batch}Error`
  if (progress.currentStep !== undefined && progress.totalSteps) return `${batch}Sampling ${progress.currentStep}/${progress.totalSteps}`
  if (progress.status === 'completed') return `${batch}Finishing…`
  return `${batch}Working…`
}

function progressFraction(progress: GenerationProgress | null): number | null {
  if (!progress || progress.currentStep === undefined || !progress.totalSteps) return null
  const within = Math.max(0, Math.min(1, progress.currentStep / progress.totalSteps))
  const total = progress.batchTotal && progress.batchTotal > 1 ? progress.batchTotal : 1
  return ((progress.batchIndex ?? 0) + within) / total
}

const HowItWorks: FC<{ connected: boolean }> = ({ connected }) => (
  <div className="mx-3 mb-3 rounded border border-neutral-800 bg-neutral-800/40 p-3">
    <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-neutral-300">
      <Gamepad2 size={13} className="text-blue-400" /> How this works
    </div>
    <ol className="space-y-1.5 text-[11px] leading-snug text-neutral-400">
      <li>
        <span className="text-neutral-200">1. Generate.</span> Your subject is combined with the style and the asset type's framing, on a flat key-colour
        background.
      </li>
      <li>
        <span className="text-neutral-200">2. Clean up.</span> The image is snapped to a true pixel grid, reduced to a limited palette, and its background made
        transparent. Every step stays adjustable without regenerating.
      </li>
      <li>
        <span className="text-neutral-200">3. Export.</span> A PNG at a whole-number scale, plus an atlas for sprite sheets.
      </li>
    </ol>
    {!connected && <p className="mt-2 text-[10px] text-neutral-500">Already have art? Use Import above to run steps 2 and 3 on your own image.</p>}
  </div>
)

export const GameAssetStudio: FC = () => {
  const settings = useGameAssetStore(s => s.settings)
  const updateSettings = useGameAssetStore(s => s.updateSettings)
  const capabilities = useGameAssetStore(s => s.capabilities)
  const capabilitiesLoading = useGameAssetStore(s => s.capabilitiesLoading)
  const loadCapabilities = useGameAssetStore(s => s.loadCapabilities)
  const generate = useGameAssetStore(s => s.generate)
  const importImage = useGameAssetStore(s => s.importImage)
  const isGenerating = useGameAssetStore(s => s.isGenerating)
  const progress = useGameAssetStore(s => s.progress)
  const error = useGameAssetStore(s => s.error)
  const lastRun = useGameAssetStore(s => s.lastRun)
  const assets = useGameAssetStore(s => s.assets)
  const selectedId = useGameAssetStore(s => s.selectedId)
  const comfyuiConnected = useConnectionStore(s => s.comfyuiConnected)
  const checkConnections = useConnectionStore(s => s.checkConnections)

  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [showExtra, setShowExtra] = useState(() => settings.extra.trim().length > 0)
  const [showSent, setShowSent] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void loadCapabilities()
  }, [loadCapabilities, comfyuiConnected])

  useEffect(() => {
    if (!isGenerating) return
    const started = Date.now()
    setElapsed(0)
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [isGenerating])

  const connected = capabilities ? capabilities.connected : comfyuiConnected
  const style = getStyle(settings.styleId) ?? GAME_ART_STYLES[0]
  const assetType = getAssetType(settings.assetTypeId) ?? GAME_ASSET_TYPES[0]
  const asset = assets.find(a => a.id === selectedId) ?? null
  const families = availableFamilies(capabilities)
  const resolved = resolveFamily(settings, capabilities)
  const loras = matchingLoras(style, capabilities)
  const usesView = assetUsesView(assetType.id)
  const action = getAnimationAction(settings.action) ?? ANIMATION_ACTIONS[1]

  // Live preview of what the library will do with the current form (cheap and pure).
  const preview = useMemo(() => {
    try {
      const built = buildStudioInput(settings, capabilities)
      const result = buildGameAssetRequest(built.input)
      return { notes: built.familyNote ? [built.familyNote, ...result.notes] : result.notes, sheet: result.sheet, size: `${result.request.width}×${result.request.height}` }
    } catch {
      return { notes: [] as string[], sheet: undefined, size: '' }
    }
  }, [settings, capabilities])
  // The experimental caveat gets its own callout under the type picker, so it is not repeated in the notes.
  const notes = preview.notes.filter(n => !(assetType.caveat && n.includes(assetType.caveat)))

  const canGenerate = connected && !isGenerating && settings.prompt.trim().length > 0
  const generateTitle = !connected ? 'ComfyUI is not connected' : !settings.prompt.trim() ? 'Describe the subject first' : 'Generate (Ctrl+Enter)'

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (canGenerate) void generate()
    }
  }

  const onFile = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') void importImage(reader.result, file.name)
    }
    reader.readAsDataURL(file)
  }

  const retry = async () => {
    await checkConnections()
    await loadCapabilities()
  }

  const num = (v: string, max: number): number | null => {
    if (v.trim() === '') return null
    const n = Math.floor(Number(v))
    return Number.isFinite(n) ? Math.max(1, Math.min(max, n)) : null
  }
  const fraction = progressFraction(progress)
  const modelSummary = `${settings.family === 'auto' ? `Auto (${FAMILY_LABELS[resolved.family]})` : FAMILY_LABELS[resolved.family]} · ${settings.quality} · ${settings.count}×`

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
      {/* header */}
      <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2">
        <Gamepad2 size={14} className="shrink-0 text-blue-400" />
        <h2 className="min-w-0 flex-1 truncate text-xs font-semibold text-neutral-200">Game Asset Studio</h2>
        <span
          className={`flex items-center gap-1 text-[10px] ${connected ? 'text-emerald-400' : 'text-neutral-500'}`}
          title={connected ? 'ComfyUI is connected' : 'ComfyUI is not connected'}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-neutral-600'}`} />
          {connected ? 'Ready' : 'Offline'}
        </span>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          title="Clean up an existing image with the current style's recipe (no generation)"
          className="flex items-center gap-1 rounded bg-neutral-800 px-1.5 py-1 text-[11px] text-neutral-300 hover:bg-neutral-700 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
        >
          <Upload size={11} /> Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
          aria-label="Import an image"
          className="hidden"
          onChange={e => {
            onFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>

      {/* body */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!connected && (
          <div className="m-3 mb-0 flex items-start gap-2 rounded border border-neutral-700 bg-neutral-800/60 p-2.5" role="status">
            <WifiOff size={13} className="mt-0.5 shrink-0 text-neutral-400" />
            <div className="min-w-0 flex-1 text-[11px] leading-snug text-neutral-400">
              <span className="text-neutral-200">ComfyUI is not connected.</span> Start ComfyUI to generate. You can still import an image and clean it up.
            </div>
            <button
              type="button"
              onClick={() => void retry()}
              disabled={capabilitiesLoading}
              className="flex shrink-0 items-center gap-1 rounded bg-neutral-700 px-1.5 py-1 text-[10px] text-neutral-200 hover:bg-neutral-600 disabled:opacity-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400"
            >
              <RefreshCw size={10} className={capabilitiesLoading ? 'animate-spin' : ''} /> Retry
            </button>
          </div>
        )}

        {/* setup */}
        <div className="space-y-3 p-3">
          <CatalogPicker
            label="Art style"
            items={STYLE_ITEMS}
            groups={STYLE_CATEGORIES}
            value={style.id}
            onChange={id => updateSettings({ styleId: id })}
            search={q => searchStyles(q).map(s => s.id)}
            searchPlaceholder="Search: 8 bit, n64, ghibli, unreal…"
          />

          <div>
            <CatalogPicker
              label="Asset type"
              items={TYPE_ITEMS}
              groups={ASSET_CATEGORIES}
              value={assetType.id}
              onChange={id => updateSettings({ assetTypeId: id })}
              search={q => searchAssetTypes(q).map(t => t.id)}
              searchPlaceholder="Search: sprite, tile, icon, portrait…"
            />
            {assetType.caveat && (
              <div
                data-testid="asset-caveat"
                className={`mt-1.5 flex items-start gap-1.5 rounded border px-2 py-1.5 text-[10px] leading-snug ${
                  assetType.experimental ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-neutral-700 bg-neutral-800/60 text-neutral-400'
                }`}
              >
                {assetType.experimental ? <Badge tone="amber">Experimental</Badge> : <Info size={11} className="mt-px shrink-0" />}
                <span>{assetType.caveat}</span>
              </div>
            )}
          </div>

          <div>
            <FieldLabel htmlFor="gas-subject" hint="Ctrl+Enter to generate">
              Subject
            </FieldLabel>
            <textarea
              id="gas-subject"
              rows={2}
              value={settings.prompt}
              onChange={e => updateSettings({ prompt: e.target.value })}
              placeholder="a knight with a blue cape"
              className={`${inputClass} resize-none leading-snug`}
            />
            <p className="mt-1 text-[10px] text-neutral-600">Just the subject. Style, framing and background are added for you.</p>
            <button
              type="button"
              aria-expanded={showExtra}
              onClick={() => setShowExtra(s => !s)}
              className="mt-1 flex items-center gap-1 text-[10px] text-neutral-500 hover:text-neutral-300 focus:outline-none focus-visible:text-blue-400"
            >
              {showExtra ? <ChevronDown size={10} /> : <ChevronRight size={10} />} Extra details
            </button>
            {showExtra && (
              <input
                type="text"
                aria-label="Extra details"
                value={settings.extra}
                onChange={e => updateSettings({ extra: e.target.value })}
                placeholder="glowing eyes, rusty armour, holding a lantern"
                className={`${inputClass} mt-1`}
              />
            )}
          </div>

          {/* contextual options */}
          {usesView && (
            <div>
              <FieldLabel htmlFor="gas-view">View angle</FieldLabel>
              {style.view ? (
                <p className="text-[11px] text-neutral-400">
                  {viewLabel(style.view)} <span className="text-neutral-600">— set by the style</span>
                </p>
              ) : (
                <select id="gas-view" className={inputClass} value={settings.view} onChange={e => updateSettings({ view: e.target.value as 'auto' | AssetView })}>
                  <option value="auto">Default ({viewLabel(assetType.defaultView ?? 'front')})</option>
                  {VIEWS.map(v => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {assetType.grid && (
            <div className="grid grid-cols-2 gap-2">
              {assetType.id === 'sprite-sheet' && (
                <div className="col-span-2">
                  <FieldLabel htmlFor="gas-action">Animation</FieldLabel>
                  <select id="gas-action" className={inputClass} value={action.id} onChange={e => updateSettings({ action: e.target.value })}>
                    {ANIMATION_ACTIONS.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.frames} frames)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <FieldLabel htmlFor="gas-cols">{assetType.grid.rows === 1 ? 'Frames' : 'Columns'}</FieldLabel>
                <input
                  id="gas-cols"
                  type="number"
                  min={1}
                  max={12}
                  className={inputClass}
                  value={settings.cols ?? ''}
                  placeholder={String(preview.sheet?.cols ?? assetType.grid.cols)}
                  onChange={e => updateSettings({ cols: num(e.target.value, 12) })}
                />
              </div>
              <div>
                <FieldLabel htmlFor="gas-rows">Rows</FieldLabel>
                <input
                  id="gas-rows"
                  type="number"
                  min={1}
                  max={12}
                  className={inputClass}
                  value={settings.rows ?? ''}
                  placeholder={String(preview.sheet?.rows ?? assetType.grid.rows)}
                  onChange={e => updateSettings({ rows: num(e.target.value, 12) })}
                />
              </div>
            </div>
          )}

          {assetType.tileable && (
            <p className="flex items-start gap-1.5 text-[10px] leading-snug text-neutral-500">
              <Info size={11} className="mt-px shrink-0" />
              Tileable: generated to wrap at the edges, then checked for seams. The result has a 3×3 tiled preview and a seam score.
            </p>
          )}
        </div>

        {/* generation settings */}
        <Section title="Model & quality" summary={modelSummary}>
          <div>
            <FieldLabel htmlFor="gas-family">Model</FieldLabel>
            <select
              id="gas-family"
              className={inputClass}
              value={settings.family}
              onChange={e => updateSettings({ family: e.target.value as 'auto' | StudioModelFamily })}
            >
              <option value="auto">Auto — {FAMILY_LABELS[resolveFamily({ family: 'auto', styleId: style.id }, capabilities).family]} for this style</option>
              {families.map(f => (
                <option key={f} value={f}>
                  {FAMILY_LABELS[f]}
                </option>
              ))}
              {settings.family !== 'auto' && !families.includes(settings.family) && (
                <option value={settings.family} disabled>
                  {FAMILY_LABELS[settings.family]} (not installed)
                </option>
              )}
            </select>
            {capabilities && families.length === 0 && connected && (
              <p className="mt-1 text-[10px] text-amber-300">No supported model was found in ComfyUI (FLUX, SDXL, Illustrious or SDXL Lightning).</p>
            )}
          </div>
          <div>
            <FieldLabel>Quality</FieldLabel>
            <Segmented label="Quality" value={settings.quality} options={QUALITIES} onChange={v => updateSettings({ quality: v })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <FieldLabel>Images</FieldLabel>
              <Segmented
                label="Number of images"
                value={settings.count}
                options={[1, 2, 3, 4].map(n => ({ value: n, label: String(n) }))}
                onChange={v => updateSettings({ count: v })}
              />
            </div>
            <div>
              <FieldLabel htmlFor="gas-seed" hint={settings.seedLocked ? 'locked' : 'random'}>
                Seed
              </FieldLabel>
              <div className="flex gap-1">
                <input
                  id="gas-seed"
                  type="number"
                  min={0}
                  className={`${inputClass} tabular-nums ${settings.seedLocked ? '' : 'text-neutral-500'}`}
                  value={settings.seed}
                  title={settings.seedLocked ? 'This seed is reused for every generation' : 'The last seed used. Edit or lock it to reuse it.'}
                  onChange={e => updateSettings({ seed: Math.max(0, Math.floor(Number(e.target.value)) || 0), seedLocked: true })}
                />
                <button
                  type="button"
                  aria-pressed={settings.seedLocked}
                  aria-label={settings.seedLocked ? 'Unlock seed (use a random seed)' : 'Lock seed (reuse this seed)'}
                  title={settings.seedLocked ? 'Unlock: use a random seed each time' : 'Lock: reuse this seed'}
                  onClick={() => updateSettings({ seedLocked: !settings.seedLocked })}
                  className={`shrink-0 rounded border px-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 ${
                    settings.seedLocked ? 'border-blue-500 bg-blue-500/15 text-blue-300' : 'border-neutral-700 bg-neutral-800 text-neutral-500 hover:text-neutral-300'
                  }`}
                >
                  {settings.seedLocked ? <Lock size={11} /> : <Unlock size={11} />}
                </button>
              </div>
            </div>
          </div>
          {style.recommendedLoras && style.recommendedLoras.length > 0 && (
            <div>
              {loras.length > 0 ? (
                <>
                  <FieldLabel htmlFor="gas-lora" hint="optional">
                    Style LoRA
                  </FieldLabel>
                  <select id="gas-lora" className={inputClass} value={loras.includes(settings.lora) ? settings.lora : ''} onChange={e => updateSettings({ lora: e.target.value })}>
                    <option value="">None</option>
                    {loras.map(l => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-neutral-600">Matched by file name; it must be made for the model above or generation will fail.</p>
                </>
              ) : (
                <p className="text-[10px] leading-snug text-neutral-600" data-testid="lora-hint">
                  Optional: install a LoRA for better results ({style.recommendedLoras.map(l => `“${l}”`).join(', ')}). Nothing here depends on one.
                </p>
              )}
            </div>
          )}
          {preview.size && <p className="text-[10px] text-neutral-600">Generates at {preview.size}.</p>}
        </Section>

        {/* notes from the library */}
        {notes.length > 0 && (
          <div className="border-t border-neutral-800 px-3 py-2">
            <ul className="space-y-1" aria-label="Notes">
              {notes.map((n, i) => (
                <li key={i} className="flex items-start gap-1.5 text-[10px] leading-snug text-neutral-500">
                  <Info size={10} className="mt-0.5 shrink-0 text-neutral-600" />
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* what was sent */}
        {lastRun && (lastRun.positive || lastRun.warnings.length > 0) && (
          <div className="border-t border-neutral-800 px-3 py-2">
            {lastRun.warnings.length > 0 && (
              <div className="mb-2">
                <Messages items={lastRun.warnings} />
              </div>
            )}
            {lastRun.positive && (
              <>
                <button
                  type="button"
                  aria-expanded={showSent}
                  onClick={() => setShowSent(s => !s)}
                  className="flex w-full items-center gap-1 text-left text-[10px] text-neutral-500 hover:text-neutral-300 focus:outline-none focus-visible:text-blue-400"
                >
                  {showSent ? <ChevronDown size={10} /> : <ChevronRight size={10} />} Exact prompt sent
                  {lastRun.model && <span className="ml-auto text-neutral-600">{FAMILY_LABELS[lastRun.model]}</span>}
                </button>
                {showSent && (
                  <div className="mt-1.5 space-y-1.5 text-[10px] leading-snug">
                    <div>
                      <div className="text-neutral-600">Positive</div>
                      <p className="select-text whitespace-pre-wrap break-words rounded bg-neutral-800 p-1.5 font-mono text-neutral-300">{lastRun.positive}</p>
                    </div>
                    <div>
                      <div className="text-neutral-600">Negative</div>
                      <p className="select-text whitespace-pre-wrap break-words rounded bg-neutral-800 p-1.5 font-mono text-neutral-300">
                        {lastRun.negative || <span className="text-neutral-600">(none — this model does not use one)</span>}
                      </p>
                    </div>
                    {lastRun.checkpoint && <div className="truncate text-neutral-600" title={lastRun.checkpoint}>Checkpoint: {lastRun.checkpoint}</div>}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* result */}
        <div className="border-t border-neutral-800 pt-3">
          {asset ? <AssetWorkspace asset={asset} onExpand={() => setWorkspaceOpen(true)} /> : <HowItWorks connected={connected} />}
          <HistoryStrip className="border-t border-neutral-800 px-3 py-2" />
        </div>
      </div>

      {/* footer: generate + progress + error */}
      <div className="border-t border-neutral-800 p-2">
        {error && (
          <div role="alert" className="mb-2 flex max-h-32 items-start gap-2 overflow-y-auto rounded border border-red-700 bg-red-900/50 p-2 text-[11px] text-red-200">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1 whitespace-pre-line break-words">{error}</div>
            <button type="button" onClick={() => useGameAssetStore.getState().clearError()} className="shrink-0 text-red-300 hover:text-white" aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}
        {isGenerating && (
          <div className="mb-2" role="status" aria-live="polite">
            <div className="mb-1 flex items-center justify-between text-[11px] text-neutral-300">
              <span className="flex items-center gap-1.5">
                <Loader2 size={12} className="animate-spin text-blue-400" />
                {progressText(progress)}
              </span>
              <span className="flex items-center gap-1 tabular-nums text-neutral-500">
                <Clock size={10} />
                {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-neutral-700">
              <div
                className={`h-full bg-blue-500 transition-all duration-300 ease-out ${fraction === null ? 'w-1/3 animate-pulse' : ''}`}
                style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
              />
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => void generate()}
          disabled={!canGenerate}
          title={generateTitle}
          className="flex w-full items-center justify-center gap-2 rounded bg-blue-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        >
          {isGenerating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
          {isGenerating ? 'Generating…' : settings.count > 1 ? `Generate ${settings.count} assets` : 'Generate asset'}
        </button>
      </div>

      <WorkspaceDialog asset={asset} open={workspaceOpen} onClose={() => setWorkspaceOpen(false)} />
    </div>
  )
}
