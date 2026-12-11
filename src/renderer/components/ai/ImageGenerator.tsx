import { FC, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, ArrowDown, Cloud, HardDrive, Loader2, Lock, Maximize2, RefreshCw, Shuffle, Sparkles, X } from 'lucide-react'
import { getStudioStyle } from '../../../services/ai/StudioStyles'
import { UpscaleDialog, type UpscaleResult } from './UpscaleDialog'
import { AdvancedSettings } from './generate/AdvancedSettings'
import { AspectRatioPicker } from './generate/AspectRatioPicker'
import { CloudGeneratePanel } from './generate/CloudGeneratePanel'
import { GenerationError, GenerationProgressPanel } from './generate/GenerationStatus'
import { PromptExtras, PromptSection, type InitImageState } from './generate/PromptSection'
import { ResultGrid } from './generate/ResultGrid'
import { RunThumbnail } from './generate/RunThumbnail'
import { StylePicker } from './generate/StylePicker'
import { addImageToCanvas } from './generate/addToCanvas'
import {
  DEFAULT_STUDIO_ADVANCED,
  STUDIO_FAMILY_INFO,
  STUDIO_QUALITY_TIERS,
  availableFamilies,
  buildStudioRequest,
  effectiveChoices,
  formatDuration,
  loadStudioSettings,
  negativeIsIgnored,
  parseSeed,
  predictFamily,
  saveStudioSettings,
  type ModelChoice,
  type StudioAdvanced,
  type StudioSettings,
} from './generate/studioOptions'
import type { RunImage, StudioRun } from './generate/studioSession'
import { Segmented, focusRing, inputClass, labelClass, quietButtonClass } from './generate/ui'
import { useStudioGeneration } from './generate/useStudioGeneration'

type ImageProvider = 'comfyui' | 'openai' | 'replicate'

export const ImageGenerator: FC = () => {
  const studio = useStudioGeneration()
  const { capabilities, online, isGenerating, prompt, negativePrompt, runs } = studio

  const [selectedProvider, setSelectedProvider] = useState<ImageProvider>('comfyui')
  const providerPicked = useRef(false)
  const [cloudProviders, setCloudProviders] = useState<string[]>([])

  const [settings, setSettings] = useState<StudioSettings>(loadStudioSettings)
  const [advanced, setAdvanced] = useState<StudioAdvanced>({ ...DEFAULT_STUDIO_ADVANCED })
  const [seed, setSeed] = useState('')
  const [seedLocked, setSeedLocked] = useState(false)
  const [initImage, setInitImage] = useState<InitImageState | null>(null)
  const [upscale, setUpscale] = useState<{ url?: string; localPath?: string; prompt: string } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)
  /** Older runs the user unfolded; the newest run is always shown in full. */
  const [expandedRuns, setExpandedRuns] = useState<ReadonlySet<string>>(new Set())
  const [newResult, setNewResult] = useState(false)

  const update = (patch: Partial<StudioSettings>) => setSettings(current => ({ ...current, ...patch }))
  useEffect(() => saveStudioSettings(settings), [settings])

  useEffect(() => {
    let cancelled = false
    Promise.resolve(window.forgeAPI?.cloud?.getAvailableProviders?.())
      .then(providers => {
        if (!cancelled && providers) setCloudProviders(providers.image ?? [])
      })
      .catch(err => console.error('Failed to load providers:', err))
    return () => {
      cancelled = true
    }
  }, [])

  // With ComfyUI down and a cloud key configured, start on the provider that can actually generate.
  useEffect(() => {
    if (providerPicked.current || studio.capabilitiesLoading || online || selectedProvider !== 'comfyui') return
    const firstCloud = (['openai', 'replicate'] as const).find(p => cloudProviders.includes(p))
    if (firstCloud) setSelectedProvider(firstCloud)
  }, [online, studio.capabilitiesLoading, cloudProviders, selectedProvider])

  // A new run never scrolls the panel (the prompt must stay where the user, or an agent, left it).
  // If the results are out of view, a "New result" pill offers to go there instead.
  const resultsInView = () => {
    const scroller = scrollRef.current?.getBoundingClientRect()
    const results = resultsRef.current?.getBoundingClientRect()
    if (!scroller || !results || scroller.height === 0) return false
    return results.top < scroller.bottom - 24 && results.bottom > scroller.top
  }
  const latestRunId = runs[0]?.id
  const seenRunId = useRef(latestRunId)
  useEffect(() => {
    if (latestRunId === seenRunId.current) return
    seenRunId.current = latestRunId
    setExpandedRuns(new Set())
    setNewResult(latestRunId !== undefined && !resultsInView())
  }, [latestRunId])

  const showResults = () => {
    resultsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    setNewResult(false)
  }

  const focusPrompt = () => window.setTimeout(() => document.getElementById('studio-prompt')?.focus(), 0)
  const changeInitImage = (next: InitImageState | null) => {
    setInitImage(next)
    if (!next) focusPrompt()
  }

  const providers = [
    { id: 'comfyui' as const, name: 'Local', fullName: 'ComfyUI (Local)', icon: HardDrive, cost: null as number | null, available: online, offLabel: 'Offline' },
    { id: 'openai' as const, name: 'DALL-E 3', fullName: 'DALL-E 3', icon: Cloud, cost: 0.04, available: cloudProviders.includes('openai'), offLabel: 'No API key' },
    { id: 'replicate' as const, name: 'Replicate', fullName: 'Replicate', icon: Cloud, cost: 0.004, available: cloudProviders.includes('replicate'), offLabel: 'No API key' },
  ]
  const currentProvider = providers.find(p => p.id === selectedProvider)!

  // --- Derived Studio state -------------------------------------------------
  const { promptMode, model } = effectiveChoices(settings, capabilities)
  const families = useMemo(() => availableFamilies(capabilities), [capabilities])
  const family = predictFamily(model, settings.styleId, capabilities)
  const autoFamily = predictFamily('auto', settings.styleId, capabilities)
  const style = getStudioStyle(settings.styleId)
  const negativeIgnored = negativeIsIgnored(family, advanced.cfg) && !advanced.checkpoint
  const seedInvalid = seedLocked && parseSeed(seed) === undefined
  const noModels = online && !!capabilities && families.length === 0
  const canGenerate = online && !isGenerating && prompt.trim().length > 0 && !seedInvalid && !noModels
  const tier = STUDIO_QUALITY_TIERS.find(t => t.id === settings.quality)!
  const lastTimed = runs.find(r => r.request?.quality === settings.quality && r.durationMs !== undefined && r.result)

  const handleGenerate = () => {
    if (!canGenerate) return
    void studio.generate(
      buildStudioRequest({
        prompt,
        negativePrompt,
        settings,
        advanced,
        seed,
        seedLocked,
        initImage: initImage ? { image: initImage.url, denoise: initImage.denoise } : null,
        capabilities,
      })
    )
  }

  const handleVariations = (run: StudioRun) => {
    if (!run.request || isGenerating) return
    const { seed: _previousSeed, ...request } = run.request
    void studio.generate(request)
  }

  const toggleSeedLock = () => {
    if (!seedLocked && parseSeed(seed) === undefined) {
      const lastSeed = runs.find(r => r.images[0]?.seed !== undefined)?.images[0].seed
      setSeed(String(lastSeed ?? Math.floor(Math.random() * 0xffffffff)))
    }
    setSeedLocked(locked => !locked)
  }

  const handleUpscaleComplete = (result: UpscaleResult) => {
    const source = upscale
    setUpscale(null)
    void studio.addUpscaledImage({ url: result.url, width: result.outputWidth, height: result.outputHeight, prompt: source?.prompt ?? '', scale: result.scale })
  }

  return (
    <div
      className="flex-1 flex flex-col overflow-hidden"
      onKeyDown={e => {
        // Events from portalled dialogs (style picker, upscale) bubble here through React; ignore those.
        if (selectedProvider !== 'comfyui' || !e.currentTarget.contains(e.target as Node)) return
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          handleGenerate()
        } else if (e.key === 'Escape' && initImage && !e.defaultPrevented) {
          e.preventDefault()
          changeInitImage(null)
        }
      }}
    >
      {/* Header */}
      <div className="p-2 border-b border-neutral-800 flex items-center gap-2">
        <Sparkles size={14} className="text-blue-400" />
        <span className="text-xs text-neutral-300 flex-1">Generate</span>
        <button type="button" onClick={() => setUpscale({ prompt: '' })} className={quietButtonClass} title="Upscale an image from a file">
          <Maximize2 size={12} />
          Upscale file
        </button>
      </div>

      {/* Provider */}
      <div className="p-2 border-b border-neutral-800">
        <div role="radiogroup" aria-label="Image provider" className="grid grid-cols-3 gap-1">
          {providers.map(provider => {
            const Icon = provider.icon
            const selected = selectedProvider === provider.id
            return (
              <button
                key={provider.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={provider.fullName}
                title={`${provider.fullName} — ${provider.available ? (provider.cost === null ? 'free, unlimited' : `about $${provider.cost.toFixed(3)} per image`) : provider.offLabel}`}
                disabled={isGenerating || (!provider.available && provider.id !== 'comfyui')}
                onClick={() => {
                  providerPicked.current = true
                  setSelectedProvider(provider.id)
                }}
                className={`rounded px-1.5 py-1 text-left border transition-colors disabled:cursor-not-allowed ${focusRing} ${
                  selected ? 'border-blue-500 bg-blue-600/15 text-white' : 'border-transparent bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700 disabled:opacity-50 disabled:hover:bg-neutral-800 disabled:hover:text-neutral-400'
                }`}
              >
                <span className="flex items-center gap-1 text-xs">
                  <Icon size={12} className="flex-shrink-0" />
                  <span className="truncate">{provider.name}</span>
                </span>
                <span className={`block text-[10px] ${provider.available ? 'text-green-400' : 'text-neutral-500'}`}>
                  {provider.available ? (provider.cost === null ? 'Free' : `$${provider.cost.toFixed(3)}`) : provider.offLabel}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {selectedProvider !== 'comfyui' ? (
        <CloudGeneratePanel provider={selectedProvider} providerName={currentProvider.fullName} costPerImage={currentProvider.cost ?? 0} canUpscale={online} />
      ) : (
        <>
          {/* Pinned: the prompt never scrolls away. */}
          <div className="flex-shrink-0 p-2 border-b border-neutral-800">
            <PromptSection
              prompt={prompt}
              onPromptChange={studio.setPrompt}
              promptMode={promptMode}
              magicAvailable={!!capabilities?.ollama}
              onPromptModeChange={mode => update({ promptMode: mode })}
              style={style}
              initImage={initImage}
              onInitImageChange={changeInitImage}
              disabled={isGenerating}
            />
          </div>

          {/* Only settings and results scroll. */}
          <div className="relative flex-1 min-h-0">
            <div ref={scrollRef} onScroll={() => newResult && resultsInView() && setNewResult(false)} className="h-full overflow-y-auto">
              <div className="p-2 space-y-3">
              {!online && !studio.capabilitiesLoading && (
                <div className="p-2 bg-amber-900/30 border border-amber-800 rounded text-amber-200 text-xs flex items-start gap-2">
                  <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p>ComfyUI is not running. Start it to generate locally — your settings stay as they are.</p>
                    {!providers.some(p => p.available) && <p className="mt-1 text-amber-200/70">Or add an API key in Settings → Keys to use a cloud provider.</p>}
                  </div>
                  <button type="button" onClick={() => void studio.refreshCapabilities()} className={`${quietButtonClass} text-amber-200`}>
                    <RefreshCw size={10} />
                    Retry
                  </button>
                </div>
              )}
              {noModels && (
                <div className="p-2 bg-amber-900/30 border border-amber-800 rounded text-amber-200 text-xs flex items-start gap-2">
                  <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
                  <p>ComfyUI is running but no usable image model was found (FLUX in models/unet, or an SDXL checkpoint in models/checkpoints).</p>
                </div>
              )}

              <PromptExtras
                onPromptChange={studio.setPrompt}
                negativePrompt={negativePrompt}
                onNegativePromptChange={studio.setNegativePrompt}
                style={style}
                family={family}
                negativeIgnored={negativeIgnored}
              />

              <StylePicker value={settings.styleId} onChange={styleId => update({ styleId })} family={family} disabled={isGenerating} />

              <AspectRatioPicker
                value={settings.ratio}
                onChange={ratio => update({ ratio })}
                family={family}
                recommended={style?.recommended?.aspectRatios}
                recommendedBy={style?.name}
                disabled={isGenerating}
              />

              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <label htmlFor="studio-model" className={`${labelClass} mb-1`}>
                    Model
                  </label>
                  <select
                    id="studio-model"
                    value={model}
                    onChange={e => update({ model: e.target.value as ModelChoice })}
                    disabled={isGenerating}
                    className={inputClass}
                    title={advanced.checkpoint ? `Overridden by the checkpoint chosen in Advanced: ${advanced.checkpoint}` : family ? capabilities?.families[family]?.checkpoint : undefined}
                  >
                    <option value="auto">
                      Auto{autoFamily && online ? ` → ${STUDIO_FAMILY_INFO[autoFamily].label}` : ''}
                    </option>
                    {families.map(f => (
                      <option key={f} value={f}>
                        {STUDIO_FAMILY_INFO[f].label} — {STUDIO_FAMILY_INFO[f].hint}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-0">
                  <span className={`${labelClass} mb-1`}>Images</span>
                  <Segmented
                    label="Number of images"
                    value={settings.count}
                    onChange={count => update({ count })}
                    disabled={isGenerating}
                    options={[1, 2, 3, 4].map(n => ({ value: n, label: n, ariaLabel: `Image count ${n}` }))}
                  />
                </div>
              </div>

              <div>
                <span className={`${labelClass} mb-1`}>Quality</span>
                <Segmented
                  label="Quality"
                  value={settings.quality}
                  onChange={quality => update({ quality })}
                  disabled={isGenerating}
                  options={STUDIO_QUALITY_TIERS.map(t => ({ value: t.id, label: t.label, ariaLabel: `Quality ${t.label}`, title: t.hint }))}
                />
                <p className="mt-1 text-[10px] leading-snug text-neutral-500">
                  {tier.hint}
                  {lastTimed && (
                    <span className="text-neutral-400">
                      {' '}
                      Last {tier.label} run took {formatDuration(lastTimed.durationMs!)} for {lastTimed.images.length} image{lastTimed.images.length > 1 ? 's' : ''}.
                    </span>
                  )}
                </p>
              </div>

              <div>
                <label htmlFor="studio-seed" className={`${labelClass} mb-1`}>
                  Seed
                </label>
                <div className="flex gap-1">
                  <input
                    id="studio-seed"
                    aria-label="Seed"
                    type="text"
                    inputMode="numeric"
                    value={seedLocked ? seed : ''}
                    onChange={e => {
                      const digits = e.target.value.replace(/[^\d]/g, '')
                      setSeed(digits)
                      setSeedLocked(digits.length > 0)
                    }}
                    placeholder="Random every run"
                    aria-invalid={seedInvalid}
                    disabled={isGenerating}
                    className={`${inputClass} tabular-nums ${seedInvalid ? 'border-red-700' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={toggleSeedLock}
                    aria-pressed={seedLocked}
                    aria-label={seedLocked ? 'Seed locked. Switch to random seeds' : 'Seeds are random. Lock the seed'}
                    title={seedLocked ? 'Locked: every run uses this seed (a batch counts up from it). Click for random seeds.' : 'Random: each run gets a new seed. Click to lock one.'}
                    disabled={isGenerating}
                    className={`flex items-center gap-1 px-2 rounded text-[10px] border transition-colors disabled:opacity-50 ${focusRing} ${
                      seedLocked ? 'border-blue-500 bg-blue-600/15 text-white' : 'border-neutral-700 bg-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    {seedLocked ? <Lock size={12} /> : <Shuffle size={12} />}
                    {seedLocked ? 'Locked' : 'Random'}
                  </button>
                </div>
                {seedInvalid && <p className="mt-0.5 text-[10px] text-red-300">Enter a whole number, or switch back to random.</p>}
              </div>
            </div>

              <AdvancedSettings value={advanced} onChange={setAdvanced} capabilities={capabilities} family={advanced.checkpoint ? null : family} disabled={isGenerating} />

              {/* Results */}
              <div ref={resultsRef} className="p-2 space-y-2 border-t border-neutral-800">
                <div className="flex items-center justify-between gap-2">
                  <h3 className={labelClass}>
                    Results{runs.length > 0 && <span className="normal-case tracking-normal text-neutral-600"> · {runs.length}</span>}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      studio.clearRuns()
                      setNewResult(false)
                    }}
                    disabled={runs.length === 0}
                    aria-label="Clear results"
                    title="Clear this list. Every image stays in the Gallery and on disk."
                    className={quietButtonClass}
                  >
                    <X size={10} />
                    Clear results
                  </button>
                </div>
                {runs.length === 0 ? (
                  <p className="py-4 text-center text-[10px] leading-relaxed text-neutral-600">
                    Results appear here and are saved to the Gallery.
                    <br />
                    Each one shows its seed and exactly what was sent.
                  </p>
                ) : (
                  runs.map((run, index) =>
                    index === 0 || expandedRuns.has(run.id) ? (
                      <ResultGrid
                        key={run.id}
                        run={run}
                        busy={isGenerating || !online}
                        canUpscale={online}
                        onAddToCanvas={(image: RunImage) => void addImageToCanvas(image)}
                        onSave={i => void studio.saveImage(run.id, i)}
                        onUpscale={image => setUpscale({ url: image.url, localPath: image.localPath, prompt: run.request?.prompt ?? '' })}
                        onVariations={handleVariations}
                        onUseAsInit={image => setInitImage({ url: image.url, localPath: image.localPath, denoise: 0.6 })}
                        onReuseSeed={value => {
                          setSeed(String(value))
                          setSeedLocked(true)
                        }}
                        onCollapse={
                          index === 0
                            ? undefined
                            : () =>
                                setExpandedRuns(current => {
                                  const next = new Set(current)
                                  next.delete(run.id)
                                  return next
                                })
                        }
                      />
                    ) : (
                      <RunThumbnail key={run.id} run={run} onExpand={() => setExpandedRuns(current => new Set(current).add(run.id))} />
                    )
                  )
                )}
              </div>
            </div>

            {newResult && (
              <button
                type="button"
                onClick={showResults}
                aria-label="New result"
                title="Scroll to the newest result"
                className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[11px] shadow-lg shadow-black/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
              >
                <ArrowDown size={12} />
                New result
              </button>
            )}
          </div>

          {/* Status + Generate: always in reach */}
          <div className="p-2 border-t border-neutral-800 space-y-2">
            {isGenerating && (
              <GenerationProgressPanel
                progress={studio.progress}
                elapsedSeconds={studio.elapsedSeconds}
                notice={studio.loadingNotice}
                summary={`${STUDIO_QUALITY_TIERS.find(t => t.id === studio.activeRequest?.quality)?.label ?? 'Standard'} quality · ${studio.activeRequest?.batchSize ?? 1} image${(studio.activeRequest?.batchSize ?? 1) > 1 ? 's' : ''}`}
                onCancel={studio.cancel}
              />
            )}
            {!isGenerating && studio.error && (
              <GenerationError
                error={studio.error}
                errorCode={studio.errorCode}
                onDismiss={studio.dismissError}
                onRetry={studio.retryRequest ? () => void studio.retry() : undefined}
                retryDisabled={!online}
                failedJob={studio.failedJob}
              />
            )}
            {!isGenerating && !studio.error && studio.notice && <p className="text-[10px] text-neutral-500" role="status">{studio.notice}</p>}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!canGenerate}
              aria-label="Generate"
              aria-keyshortcuts="Control+Enter"
              aria-busy={isGenerating}
              title={!online ? 'ComfyUI is not running' : noModels ? 'No image model is installed' : !prompt.trim() ? 'Enter a prompt first' : 'Generate (Ctrl+Enter)'}
              className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-800 disabled:text-neutral-500 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              {isGenerating ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  Generating…
                </>
              ) : !online ? (
                'ComfyUI offline'
              ) : (
                <>
                  <Sparkles size={16} />
                  {initImage ? 'Generate from image' : settings.count > 1 ? `Generate ${settings.count} images` : 'Generate'}
                  <kbd className="ml-1 px-1 rounded bg-black/20 text-[10px] font-sans font-normal opacity-80">Ctrl ↵</kbd>
                </>
              )}
            </button>
          </div>
        </>
      )}

      <UpscaleDialog isOpen={upscale !== null} onClose={() => setUpscale(null)} imageUrl={upscale?.url} imageLocalPath={upscale?.localPath} prompt={upscale?.prompt ?? prompt} onUpscaleComplete={handleUpscaleComplete} />
    </div>
  )
}
