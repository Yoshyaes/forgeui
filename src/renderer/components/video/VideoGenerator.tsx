import { FC, useState, useEffect, useCallback, useRef } from 'react'
import {
  Film, Zap, FastForward, Sparkles, ChevronDown, ChevronUp,
  Image, X, AlertTriangle, CheckCircle2, AlertCircle, Info, Maximize2, Clapperboard,
  ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ZoomIn, ZoomOut, RotateCcw, RotateCw, Wand2,
  ChevronsLeft, ChevronsRight
} from 'lucide-react'
import { useVideoStore } from '../../stores'
import type { VideoModel, VideoModelStatus, GeneratedVideoSummary, CameraMove } from '../../types/global'
import { VideoGenerationProgress } from './VideoGenerationProgress'
import { VideoPlayer } from './VideoPlayer'
import { VideoGallery } from './VideoGallery'
import { VideoUpscaleDialog } from './VideoUpscaleDialog'
import { DirectorPanel } from './DirectorPanel'
import {
  VIDEO_EFFECT_PRESETS,
  VideoEffectPreset,
  applyPresetToPrompt,
  applyPresetToNegativePrompt,
} from '../../lib/videoEffectPresets'

// ---------------------------------------------------------------------------
// Presets (parallel to QUALITY_MODES in ImageGenerator)
// ---------------------------------------------------------------------------
interface VideoPreset {
  id: string
  name: string
  description: string
  estimatedTime: string
  icon: typeof Zap
  steps: number
  numFrames: number
  width: number
  height: number
}

const VIDEO_PRESETS: VideoPreset[] = [
  {
    id: 'preview',
    name: 'Preview',
    description: '1.7s draft',
    estimatedTime: '2 min',
    icon: Zap,
    steps: 10,
    numFrames: 25,
    width: 512,
    height: 320,
  },
  {
    id: 'fast',
    name: 'Fast',
    description: '5.4s at 480p',
    estimatedTime: '8-15 min',
    icon: FastForward,
    steps: 20,
    numFrames: 81,
    width: 832,
    height: 480,
  },
  {
    id: 'quality',
    name: 'Quality',
    description: '8s at 480p',
    estimatedTime: '25-40 min',
    icon: Sparkles,
    steps: 30,
    numFrames: 121,
    width: 832,
    height: 480,
  },
  {
    id: 'cinema',
    name: 'Cinema',
    description: '5.4s at 720p',
    estimatedTime: '35-55 min',
    icon: Clapperboard,
    steps: 30,
    numFrames: 81,
    width: 1280,
    height: 720,
  },
]

// 720p+ decode requires tiled VAE decode to avoid VRAM OOM on 16GB cards.
const needsVaeTiling = (preset: VideoPreset) => preset.width > 832 || preset.height > 480

// ---------------------------------------------------------------------------
// Camera control
// ---------------------------------------------------------------------------
// ATI Tracks' internal resampling is only calibrated for an 81-frame generation
// (see CameraControlWorkflow.ts) — that's Fast and Cinema, not Preview or Quality.
const CAMERA_CONTROL_FRAME_COUNT = 81
const MAX_SIMULTANEOUS_CAMERA_MOVES = 3

const CAMERA_MOVES: { id: CameraMove; label: string; icon: typeof ArrowLeft }[] = [
  { id: 'truck-left', label: 'Truck left', icon: ArrowLeft },
  { id: 'truck-right', label: 'Truck right', icon: ArrowRight },
  { id: 'pan-left', label: 'Pan left', icon: ChevronsLeft },
  { id: 'pan-right', label: 'Pan right', icon: ChevronsRight },
  { id: 'tilt-up', label: 'Tilt up', icon: ArrowUp },
  { id: 'tilt-down', label: 'Tilt down', icon: ArrowDown },
  { id: 'zoom-in', label: 'Zoom in', icon: ZoomIn },
  { id: 'zoom-out', label: 'Zoom out', icon: ZoomOut },
  { id: 'orbit-left', label: 'Orbit left', icon: RotateCcw },
  { id: 'orbit-right', label: 'Orbit right', icon: RotateCw },
]

// ---------------------------------------------------------------------------
// Model display info
// ---------------------------------------------------------------------------
const MODEL_INFO: Record<VideoModel, { label: string; description: string }> = {
  'wan-t2v': { label: 'Wan 2.1', description: '14B · 480p–720p · 15fps' },
  'wan-i2v': { label: 'Wan I2V', description: '14B · animate an image' },
  'ltx-t2v': { label: 'LTX Video', description: '2B · fast · 768p' },
  'ltx-i2v': { label: 'LTX Video I2V', description: '2B · animate an image' },
}

// ---------------------------------------------------------------------------
// Install guide shown when no extensions are detected
// ---------------------------------------------------------------------------
const InstallGuide: FC = () => (
  <div className="p-3 space-y-3">
    <div className="flex items-start gap-2 bg-amber-900/20 border border-amber-800/40 rounded-lg p-3">
      <AlertTriangle size={14} className="text-amber-400 mt-0.5 flex-shrink-0" />
      <div>
        <p className="text-xs text-amber-300 font-medium">ComfyUI extensions required</p>
        <p className="text-[11px] text-amber-400/70 mt-0.5">
          Video generation requires additional nodes not yet detected in your ComfyUI.
        </p>
      </div>
    </div>

    <div className="space-y-2">
      <p className="text-xs text-neutral-300 font-medium">Install via ComfyUI Manager:</p>
      {[
        { name: 'ComfyUI-WanVideoWrapper', desc: 'Wan 2.6 text-to-video + image-to-video', color: 'blue' },
        { name: 'ComfyUI-LTXVideo', desc: 'LTX-2.3 fast video generation', color: 'purple' },
        { name: 'ComfyUI-VideoHelperSuite', desc: 'Video encoding output (required for both)', color: 'green' },
      ].map(ext => (
        <div key={ext.name} className="bg-neutral-800 rounded p-2">
          <p className="text-[11px] text-neutral-200 font-mono">{ext.name}</p>
          <p className="text-[10px] text-neutral-500 mt-0.5">{ext.desc}</p>
        </div>
      ))}
    </div>

    <p className="text-[10px] text-neutral-500">
      After installing, restart ComfyUI then refresh the model check below.
    </p>
  </div>
)

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
type SubTab = 'generate' | 'director' | 'gallery'

export const VideoGenerator: FC = () => {
  // Sub-tab navigation
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('generate')

  // Model availability
  const [modelStatus, setModelStatus] = useState<VideoModelStatus | null>(null)
  const [checkingModels, setCheckingModels] = useState(false)

  // Form state
  const [selectedModel, setSelectedModel] = useState<VideoModel>('wan-t2v')
  const [mode, setMode] = useState<'t2v' | 'i2v'>('t2v')
  const [prompt, setPrompt] = useState('')
  const [negativePrompt, setNegativePrompt] = useState('')
  const [showNegative, setShowNegative] = useState(false)
  const [selectedPreset, setSelectedPreset] = useState<string>('fast')
  const [showAdvanced, setShowAdvanced] = useState(false)

  // Advanced settings
  const [steps, setSteps] = useState(20)
  const [seed, setSeed] = useState<number | ''>('')
  const [motionStrength, setMotionStrength] = useState(0.5)
  const [teaCache, setTeaCache] = useState(true)
  const [autoUpscale, setAutoUpscale] = useState(false)
  const [cameraMoves, setCameraMoves] = useState<CameraMove[]>([])
  const [showEffects, setShowEffects] = useState(false)
  const [activeEffectId, setActiveEffectId] = useState<string | null>(null)
  const [referenceImage, setReferenceImage] = useState<string | null>(null)
  const referenceFileInputRef = useRef<HTMLInputElement>(null)

  // Generation state
  const [error, setError] = useState<string | null>(null)
  const [lastVideo, setLastVideo] = useState<GeneratedVideoSummary | null>(null)

  // Upscale dialog state
  const [isUpscaleOpen, setIsUpscaleOpen] = useState(false)

  const {
    isGenerating,
    setIsGenerating,
    setProgress,
    addVideo,
    initImageForVideo,
    setInitImageForVideo,
  } = useVideoStore()

  // ---------------------------------------------------------------------------
  // Check models on mount
  // ---------------------------------------------------------------------------
  const checkModels = useCallback(async () => {
    setCheckingModels(true)
    try {
      const status = await window.forgeAPI?.video.checkModels()
      if (status) {
        setModelStatus(status)
        // Auto-select best available model
        if (status.ltx.t2v && selectedModel === 'wan-t2v' && !status.wan.t2v) {
          setSelectedModel('ltx-t2v')
        }
      }
    } catch {
      setModelStatus(null)
    } finally {
      setCheckingModels(false)
    }
  }, [])

  useEffect(() => { checkModels() }, [])

  // Sync mode when initImage is set/cleared
  useEffect(() => {
    if (initImageForVideo) setMode('i2v')
  }, [initImageForVideo])

  // Sync steps with preset
  useEffect(() => {
    const preset = VIDEO_PRESETS.find(p => p.id === selectedPreset)
    if (preset) setSteps(preset.steps)
  }, [selectedPreset])

  // Clear camera moves when they'd no longer apply, so a stale selection doesn't
  // silently do nothing after switching to an ineligible preset/model.
  useEffect(() => {
    const preset = VIDEO_PRESETS.find(p => p.id === selectedPreset)
    const eligible = selectedModel !== 'ltx-t2v' && preset?.numFrames === CAMERA_CONTROL_FRAME_COUNT
    if (!eligible) setCameraMoves([])
  }, [selectedPreset, selectedModel])

  // Reference image ("character lock") only applies to T2V generation (both models).
  useEffect(() => {
    if (mode === 'i2v') setReferenceImage(null)
  }, [mode])

  const handleReferenceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = event => setReferenceImage(event.target?.result as string)
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  // ---------------------------------------------------------------------------
  // Effect presets
  // ---------------------------------------------------------------------------
  const applyEffectPreset = (preset: VideoEffectPreset) => {
    setPrompt(p => applyPresetToPrompt(preset, p))
    if (preset.negativePromptSuffix) {
      setNegativePrompt(n => applyPresetToNegativePrompt(preset, n))
      setShowNegative(true)
    }
    if (preset.cameraMoves && preset.cameraMoves.length > 0 && selectedModel !== 'ltx-t2v') {
      // Camera control only wires in at 81 frames (Fast/Cinema) — jump there so the
      // move the user just picked actually takes effect instead of silently no-op'ing.
      if (selectedPreset !== 'fast' && selectedPreset !== 'cinema') setSelectedPreset('fast')
      setCameraMoves(preset.cameraMoves)
    }
    setActiveEffectId(preset.id)
    setShowEffects(false)
  }

  // ---------------------------------------------------------------------------
  // Generate
  // ---------------------------------------------------------------------------
  const handleGenerate = async () => {
    if (!prompt.trim()) return
    if (isGenerating) return

    const preset = VIDEO_PRESETS.find(p => p.id === selectedPreset) ?? VIDEO_PRESETS[1]

    setError(null)
    setIsGenerating(true)
    setProgress(null)

    // Subscribe to progress events. Capture any execution/OOM error reported mid-run so a
    // failed generation surfaces the real cause instead of a silent "check the logs".
    let lastProgressError: string | null = null
    const unsubscribe = window.forgeAPI?.video.onProgress((rawProgress) => {
      const p = rawProgress as import('../../types/global').VideoGenerationProgress
      setProgress(p)
      if (p.status === 'error' && p.error) lastProgressError = p.error
    })

    try {
      const options = {
        model: mode === 'i2v' ? (selectedModel === 'ltx-t2v' ? 'ltx-i2v' : 'wan-i2v') as VideoModel : selectedModel,
        width: preset.width,
        height: preset.height,
        numFrames: preset.numFrames,
        fps: selectedModel === 'ltx-t2v' ? 24 : 15,
        steps,
        seed: seed !== '' ? seed : undefined,
        teaCache: selectedModel !== 'ltx-t2v' ? teaCache : undefined,
        motionStrength: mode === 'i2v' ? motionStrength : undefined,
        enableVaeTiling: needsVaeTiling(preset),
        cameraMoves: selectedModel !== 'ltx-t2v' && preset.numFrames === CAMERA_CONTROL_FRAME_COUNT && cameraMoves.length > 0
          ? cameraMoves
          : undefined,
        referenceImage: mode === 't2v' && referenceImage
          ? referenceImage
          : undefined,
      }

      let result
      if (mode === 'i2v' && initImageForVideo) {
        result = await window.forgeAPI?.video.generateImageToVideo(
          prompt.trim(),
          negativePrompt,
          initImageForVideo,
          options
        )
      } else {
        result = await window.forgeAPI?.video.generateTextToVideo(
          prompt.trim(),
          negativePrompt,
          options
        )
      }

      if (result && autoUpscale) {
        setProgress({ promptId: result.id, status: 'running', currentNode: 'Upscaling (Cinema)...' } as any)
        const upscaled = await window.forgeAPI?.video.upscaleVideoById(result.id, { scale: 2 })
        if (upscaled) result = upscaled
      }

      if (result) {
        const summary = {
          id: result.id,
          prompt: result.prompt,
          model: result.model,
          filePath: result.filePath,
          thumbnailPath: result.thumbnailPath,
          videoUrl: result.videoUrl,
          timestamp: result.timestamp,
          favorite: result.favorite,
          width: result.width,
          height: result.height,
          duration: result.duration,
          fps: result.fps,
        }
        addVideo(summary)
        setLastVideo(summary)
        setActiveSubTab('generate')
      } else if (lastProgressError) {
        // A ComfyUI crash/restart, a node-schema mismatch or a validation error already says
        // what happened and what to do; only a raw execution error gets the VRAM hint.
        const explained = /^(ComfyUI restarted|ForgeUI's .* does not match|Could not (reach|upload))/.test(lastProgressError)
        const oom = !explained && /out of memory|cuda|oom|alloc|vram/i.test(lastProgressError)
        setError(explained ? lastProgressError : oom
          ? `Video generation ran out of GPU memory (VRAM):\n${lastProgressError}\n\nClose other GPU apps (e.g. Ollama), lower resolution/frames, or use a lighter model.`
          : `Video generation failed:\n${lastProgressError}`)
      } else {
        setError('Generation failed — most likely GPU memory (VRAM). Wan 2.1 needs ~10GB+ free; close other GPU apps (e.g. Ollama), lower resolution/frames, or check ComfyUI logs.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed')
    } finally {
      unsubscribe?.()
      setIsGenerating(false)
      setProgress(null)
    }
  }

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------
  const noModels = modelStatus && !modelStatus.wan.t2v && !modelStatus.ltx.t2v

  const modelAvailable = (m: VideoModel): boolean => {
    if (!modelStatus) return false
    if (m === 'wan-t2v') return modelStatus.wan.t2v
    if (m === 'wan-i2v') return modelStatus.wan.i2v
    if (m === 'ltx-t2v') return modelStatus.ltx.t2v
    if (m === 'ltx-i2v') return modelStatus.ltx.i2v
    return false
  }

  const i2vModel: VideoModel = selectedModel === 'ltx-t2v' ? 'ltx-i2v' : 'wan-i2v'
  const canGenerate = prompt.trim().length > 0 && !isGenerating && modelAvailable(mode === 'i2v' ? i2vModel : selectedModel)

  const activePreset = VIDEO_PRESETS.find(p => p.id === selectedPreset) ?? VIDEO_PRESETS[1]
  // Camera control is Wan-only (via ATI Tracks) and only calibrated for 81 frames — see
  // CameraControlWorkflow.ts. That's Fast/Cinema; Preview and Quality don't qualify.
  const cameraControlEligible = selectedModel !== 'ltx-t2v' && activePreset.numFrames === CAMERA_CONTROL_FRAME_COUNT

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="flex flex-col h-full">
      {/* Sub-tab strip */}
      <div className="flex border-b border-neutral-800">
        {(['generate', 'director', 'gallery'] as SubTab[]).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveSubTab(tab)}
            className={`flex-1 py-2 text-xs font-medium transition-colors capitalize ${
              activeSubTab === tab
                ? 'text-blue-400 border-b-2 border-blue-500'
                : 'text-neutral-500 hover:text-neutral-300'
            }`}
          >
            {tab}
          </button>
        ))}
        <button
          onClick={() => setIsUpscaleOpen(true)}
          className="px-3 py-2 text-[10px] font-medium text-neutral-500 hover:text-neutral-300 transition-colors flex items-center gap-1"
          title="Upscale a video file"
        >
          <Maximize2 size={11} />
          Upscale
        </button>
      </div>

      {/* Director tab */}
      {activeSubTab === 'director' && <DirectorPanel />}

      {/* Gallery tab */}
      {activeSubTab === 'gallery' && (
        <div className="flex-1 overflow-hidden">
          <VideoGallery />
        </div>
      )}

      {/* Generate tab */}
      {activeSubTab === 'generate' && (
        <div className="flex-1 overflow-y-auto">
          {/* No models installed */}
          {noModels && !checkingModels && <InstallGuide />}

          {/* VRAM warning */}
          {modelStatus?.vramWarning && (
            <div className="mx-3 mt-3 flex items-start gap-2 bg-amber-900/20 border border-amber-800/40 rounded p-2">
              <AlertTriangle size={12} className="text-amber-400 mt-0.5 flex-shrink-0" />
              <p className="text-[10px] text-amber-400/80">{modelStatus.vramWarning}</p>
            </div>
          )}

          {/* Model status row */}
          <div className="px-3 pt-3 pb-1 flex items-center justify-between">
            <span className="text-[10px] text-neutral-600">
              {checkingModels ? 'Checking models...' : modelStatus ? 'Models' : 'Model status unknown'}
            </span>
            <button onClick={checkModels} disabled={checkingModels} className="text-[10px] text-neutral-600 hover:text-neutral-400 transition-colors">
              Refresh
            </button>
          </div>

          <div className="px-3 space-y-3 pb-3">
            {/* Mode toggle (T2V / I2V) */}
            <div className="flex items-center gap-1 bg-neutral-800 rounded-lg p-0.5">
              <button
                onClick={() => { setMode('t2v'); if (!initImageForVideo) setSelectedModel('wan-t2v') }}
                className={`flex-1 py-1.5 text-xs rounded-md transition-colors ${
                  mode === 't2v' ? 'bg-neutral-700 text-neutral-100' : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Text to Video
              </button>
              <button
                onClick={() => { setMode('i2v') }}
                className={`flex-1 py-1.5 text-xs rounded-md transition-colors ${
                  mode === 'i2v' ? 'bg-neutral-700 text-neutral-100' : 'text-neutral-500 hover:text-neutral-300'
                }`}
              >
                Animate Image
              </button>
            </div>

            {/* Init image preview (I2V mode) */}
            {mode === 'i2v' && (
              <div className="border border-neutral-700 rounded-lg overflow-hidden">
                {initImageForVideo ? (
                  <div className="relative">
                    <img src={initImageForVideo} alt="Init" className="w-full max-h-28 object-cover" />
                    <button
                      onClick={() => { setInitImageForVideo(null); setMode('t2v') }}
                      className="absolute top-1.5 right-1.5 p-1 bg-black/60 rounded hover:bg-black/80"
                    >
                      <X size={12} className="text-white" />
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1.5 py-5 bg-neutral-800/50">
                    <Image size={20} className="text-neutral-600" />
                    <p className="text-[11px] text-neutral-500">
                      Click "Animate" on a gallery image to use it here
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Model selector (T2V only) */}
            {mode === 't2v' && (
              <div className="flex gap-1.5">
                {(['wan-t2v', 'ltx-t2v'] as VideoModel[]).map(m => {
                  const info = MODEL_INFO[m]
                  const available = modelAvailable(m)
                  return (
                    <button
                      key={m}
                      onClick={() => available && setSelectedModel(m)}
                      disabled={!available}
                      className={`flex-1 text-left p-2 rounded-lg border text-xs transition-colors ${
                        selectedModel === m && available
                          ? 'border-blue-600 bg-blue-900/20 text-blue-300'
                          : available
                          ? 'border-neutral-700 bg-neutral-800/50 text-neutral-400 hover:border-neutral-600'
                          : 'border-neutral-800 bg-neutral-900/30 text-neutral-600 cursor-not-allowed opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-medium">{info.label}</span>
                        {available ? (
                          <CheckCircle2 size={11} className="text-green-500" />
                        ) : (
                          <span title="Extension not installed"><AlertCircle size={11} className="text-neutral-600" /></span>
                        )}
                      </div>
                      <p className="text-[10px] opacity-70">{info.description}</p>
                    </button>
                  )
                })}
              </div>
            )}

            {/* Reference image / "character lock" (T2V only, both models) */}
            {mode === 't2v' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] text-neutral-400">Lock character</label>
                    <span title="Upload a reference photo to keep the subject consistent across the generation"><Info size={10} className="text-neutral-600" /></span>
                  </div>
                  {!(selectedModel === 'ltx-t2v' ? modelStatus?.ltx.reference : modelStatus?.wan.reference) && (
                    <span className="text-[10px] text-neutral-600">Not available</span>
                  )}
                </div>
                {referenceImage ? (
                  <div className="relative inline-block">
                    <img src={referenceImage} alt="Reference" className="h-16 w-16 object-cover rounded border border-neutral-700" />
                    <button
                      onClick={() => setReferenceImage(null)}
                      className="absolute -top-1.5 -right-1.5 p-0.5 bg-black/70 rounded-full hover:bg-black/90"
                    >
                      <X size={10} className="text-white" />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => referenceFileInputRef.current?.click()}
                    disabled={!(selectedModel === 'ltx-t2v' ? modelStatus?.ltx.reference : modelStatus?.wan.reference)}
                    className="w-full py-2 rounded-lg border border-dashed border-neutral-700 text-[10px] text-neutral-500 hover:border-neutral-600 hover:text-neutral-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    Upload a reference photo
                  </button>
                )}
                <input
                  ref={referenceFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleReferenceFileChange}
                />
              </div>
            )}

            {/* Prompt */}
            <div className="space-y-1.5">
              <textarea
                value={prompt}
                onChange={e => setPrompt(e.target.value)}
                placeholder="Describe the video you want to generate..."
                rows={3}
                className="w-full bg-neutral-800 text-neutral-300 text-xs rounded-lg px-3 py-2 border border-neutral-700 focus:outline-none focus:border-neutral-500 resize-none placeholder-neutral-600"
              />
              <button
                onClick={() => setShowNegative(v => !v)}
                className="flex items-center gap-1 text-[10px] text-neutral-600 hover:text-neutral-400 transition-colors"
              >
                {showNegative ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                Negative prompt
              </button>
              {showNegative && (
                <textarea
                  value={negativePrompt}
                  onChange={e => setNegativePrompt(e.target.value)}
                  placeholder="What to avoid..."
                  rows={2}
                  className="w-full bg-neutral-800 text-neutral-400 text-xs rounded-lg px-3 py-2 border border-neutral-700 focus:outline-none focus:border-neutral-500 resize-none placeholder-neutral-600"
                />
              )}
            </div>

            {/* Effect presets */}
            <div className="space-y-1.5">
              <button
                onClick={() => setShowEffects(v => !v)}
                className="flex items-center gap-1.5 text-[11px] text-neutral-500 hover:text-neutral-300 transition-colors"
              >
                {showEffects ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                <Wand2 size={12} />
                Effects
                {activeEffectId && (
                  <span className="text-blue-400">
                    · {VIDEO_EFFECT_PRESETS.find(p => p.id === activeEffectId)?.name}
                  </span>
                )}
              </button>
              {showEffects && (
                <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                  {VIDEO_EFFECT_PRESETS.map(preset => (
                    <button
                      key={preset.id}
                      onClick={() => applyEffectPreset(preset)}
                      className={`text-left p-2 rounded-lg border text-xs transition-colors ${
                        activeEffectId === preset.id
                          ? 'border-blue-600 bg-blue-900/20 text-blue-300'
                          : 'border-neutral-700 bg-neutral-800/50 text-neutral-400 hover:border-neutral-600'
                      }`}
                    >
                      <p className="font-medium text-[11px]">{preset.name}</p>
                      <p className="text-[10px] opacity-60 mt-0.5">{preset.description}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Video presets */}
            <div className="grid grid-cols-2 gap-1.5">
              {VIDEO_PRESETS.map(preset => {
                const Icon = preset.icon
                return (
                  <button
                    key={preset.id}
                    onClick={() => setSelectedPreset(preset.id)}
                    className={`text-left p-2 rounded-lg border text-xs transition-colors ${
                      selectedPreset === preset.id
                        ? 'border-blue-600 bg-blue-900/20 text-blue-300'
                        : 'border-neutral-700 bg-neutral-800/50 text-neutral-400 hover:border-neutral-600'
                    }`}
                  >
                    <Icon size={12} className="mb-1" />
                    <p className="font-medium text-[11px]">{preset.name}</p>
                    <p className="text-[10px] opacity-60 mt-0.5">{preset.estimatedTime}</p>
                  </button>
                )
              })}
            </div>

            {/* Advanced options */}
            <button
              onClick={() => setShowAdvanced(v => !v)}
              className="flex items-center gap-1.5 text-[11px] text-neutral-500 hover:text-neutral-300 transition-colors"
            >
              {showAdvanced ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              Advanced
            </button>

            {showAdvanced && (
              <div className="space-y-2.5 bg-neutral-800/40 rounded-lg p-2.5 border border-neutral-800">
                {/* Steps */}
                <div className="flex items-center justify-between">
                  <label className="text-[11px] text-neutral-400">Steps</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={1}
                      max={50}
                      value={steps}
                      onChange={e => setSteps(Number(e.target.value))}
                      className="w-20 accent-blue-500"
                    />
                    <span className="text-[11px] text-neutral-400 w-6 text-right">{steps}</span>
                  </div>
                </div>

                {/* Seed */}
                <div className="flex items-center justify-between">
                  <label className="text-[11px] text-neutral-400">Seed</label>
                  <input
                    type="number"
                    value={seed}
                    onChange={e => setSeed(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="Random"
                    className="w-24 bg-neutral-800 text-neutral-300 text-[11px] rounded px-2 py-1 border border-neutral-700 focus:outline-none focus:border-neutral-500"
                  />
                </div>

                {/* Motion strength (I2V only) */}
                {mode === 'i2v' && (
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] text-neutral-400">Motion strength</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={motionStrength}
                        onChange={e => setMotionStrength(Number(e.target.value))}
                        className="w-20 accent-blue-500"
                      />
                      <span className="text-[11px] text-neutral-400 w-8 text-right">{motionStrength.toFixed(2)}</span>
                    </div>
                  </div>
                )}

                {/* Auto-upscale (Cinema finishing pass) */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] text-neutral-400">Auto-upscale 2x</label>
                    <span title="Runs the built-in upscaler on the result before saving it to the gallery"><Info size={10} className="text-neutral-600" /></span>
                  </div>
                  <button
                    onClick={() => setAutoUpscale(v => !v)}
                    className={`w-8 h-4 rounded-full transition-colors relative ${autoUpscale ? 'bg-blue-600' : 'bg-neutral-700'}`}
                  >
                    <span className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-transform ${autoUpscale ? 'translate-x-4' : 'translate-x-0.5'}`} />
                  </button>
                </div>

                {/* TeaCache (Wan only) */}
                {selectedModel !== 'ltx-t2v' && mode !== 'i2v' && (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <label className="text-[11px] text-neutral-400">TeaCache</label>
                      <span title="Speeds up Wan generation by ~30% with minimal quality impact"><Info size={10} className="text-neutral-600" /></span>
                    </div>
                    <button
                      onClick={() => setTeaCache(v => !v)}
                      className={`w-8 h-4 rounded-full transition-colors relative ${teaCache ? 'bg-blue-600' : 'bg-neutral-700'}`}
                    >
                      <span className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-transform ${teaCache ? 'translate-x-4' : 'translate-x-0.5'}`} />
                    </button>
                  </div>
                )}

                {/* Camera control (Wan only, 81-frame presets only — Fast/Cinema) */}
                {selectedModel !== 'ltx-t2v' && (
                  <div className="space-y-1.5 pt-1.5 border-t border-neutral-800">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <label className="text-[11px] text-neutral-400">Camera moves</label>
                        <span title="Up to 3 at once. Needs the Fast or Cinema preset (81 frames)."><Info size={10} className="text-neutral-600" /></span>
                      </div>
                      {cameraMoves.length > 0 && (
                        <span className="text-[10px] text-neutral-500">{cameraMoves.length}/{MAX_SIMULTANEOUS_CAMERA_MOVES}</span>
                      )}
                    </div>

                    {!cameraControlEligible ? (
                      <p className="text-[10px] text-neutral-600">Needs the Fast or Cinema preset (81 frames).</p>
                    ) : !modelStatus?.wan.camera ? (
                      <p className="text-[10px] text-neutral-600">Requires a newer ComfyUI-WanVideoWrapper (WanVideoATITracks node not found).</p>
                    ) : (
                      <div className="grid grid-cols-4 gap-1">
                        {CAMERA_MOVES.map(({ id, label, icon: Icon }) => {
                          const active = cameraMoves.includes(id)
                          const disabled = !active && cameraMoves.length >= MAX_SIMULTANEOUS_CAMERA_MOVES
                          return (
                            <button
                              key={id}
                              type="button"
                              title={label}
                              disabled={disabled}
                              onClick={() => setCameraMoves(prev =>
                                prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]
                              )}
                              className={`flex flex-col items-center gap-0.5 py-1.5 rounded border text-[9px] transition-colors ${
                                active
                                  ? 'border-blue-600 bg-blue-900/20 text-blue-300'
                                  : disabled
                                  ? 'border-neutral-800 text-neutral-700 cursor-not-allowed opacity-50'
                                  : 'border-neutral-700 bg-neutral-800/50 text-neutral-400 hover:border-neutral-600'
                              }`}
                            >
                              <Icon size={12} />
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Error */}
            {error && (
              <div className="flex items-start gap-2 bg-red-900/20 border border-red-800/40 rounded p-2">
                <AlertCircle size={12} className="text-red-400 mt-0.5 flex-shrink-0" />
                <p className="text-[11px] text-red-400">{error}</p>
              </div>
            )}

            {/* Progress */}
            {isGenerating && <VideoGenerationProgress />}

            {/* Generate button */}
            <button
              onClick={handleGenerate}
              disabled={!canGenerate}
              className={`w-full py-2.5 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                canGenerate
                  ? 'bg-blue-600 hover:bg-blue-500 text-white'
                  : 'bg-neutral-800 text-neutral-600 cursor-not-allowed'
              }`}
            >
              <Film size={14} />
              {isGenerating ? 'Generating...' : 'Generate Video'}
            </button>

            {/* Last generated video (inline preview) */}
            {lastVideo && !isGenerating && (
              <div className="space-y-1.5">
                <p className="text-[10px] text-neutral-500">Last generated</p>
                <VideoPlayer video={lastVideo} compact autoPlay />
                <button
                  onClick={() => setActiveSubTab('gallery')}
                  className="text-[10px] text-blue-400 hover:text-blue-300 transition-colors"
                >
                  View all videos →
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Video Upscale Dialog */}
      <VideoUpscaleDialog
        isOpen={isUpscaleOpen}
        onClose={() => setIsUpscaleOpen(false)}
        onUpscaleComplete={(video) => {
          setLastVideo(video)
          setActiveSubTab('gallery')
        }}
      />
    </div>
  )
}
