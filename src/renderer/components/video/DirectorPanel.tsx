import { FC, useState } from 'react'
import {
  Clapperboard, Loader2, AlertCircle, CheckCircle2, RefreshCw,
  ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ZoomIn, ZoomOut, RotateCcw, RotateCw,
  ChevronsLeft, ChevronsRight,
} from 'lucide-react'
import { useVideoStore } from '../../stores'
import type { DirectorShot, DirectorProgress, GeneratedVideoSummary, CameraMove } from '../../types/global'
import { VideoPlayer } from './VideoPlayer'

const SHOT_COUNT_OPTIONS = [2, 3, 4, 5, 6]

const CAMERA_MOVE_ICONS: Record<CameraMove, typeof ArrowLeft> = {
  'truck-left': ArrowLeft,
  'truck-right': ArrowRight,
  'pan-left': ChevronsLeft,
  'pan-right': ChevronsRight,
  'tilt-up': ArrowUp,
  'tilt-down': ArrowDown,
  'zoom-in': ZoomIn,
  'zoom-out': ZoomOut,
  'orbit-left': RotateCcw,
  'orbit-right': RotateCw,
}

type ShotStatus = 'pending' | 'generating' | 'done' | 'error'

export const DirectorPanel: FC = () => {
  const [concept, setConcept] = useState('')
  const [shotCount, setShotCount] = useState(4)
  const [isPlanning, setIsPlanning] = useState(false)
  const [planError, setPlanError] = useState<string | null>(null)
  const [shots, setShots] = useState<DirectorShot[] | null>(null)

  const [isGenerating, setIsGenerating] = useState(false)
  const [shotStatuses, setShotStatuses] = useState<ShotStatus[]>([])
  const [genError, setGenError] = useState<string | null>(null)
  const [result, setResult] = useState<GeneratedVideoSummary | null>(null)

  const { addVideo } = useVideoStore()

  const handlePlan = async () => {
    if (!concept.trim()) return
    setIsPlanning(true)
    setPlanError(null)
    setResult(null)
    try {
      const planned = await window.forgeAPI?.director.planShots(concept.trim(), shotCount)
      if (planned && planned.length > 0) {
        setShots(planned)
        setShotStatuses(planned.map(() => 'pending'))
      } else {
        setPlanError('Director returned no shots — try rephrasing the concept.')
      }
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Failed to plan shots')
    } finally {
      setIsPlanning(false)
    }
  }

  const handleGenerate = async () => {
    if (!shots || shots.length === 0 || isGenerating) return
    setIsGenerating(true)
    setGenError(null)
    setResult(null)
    setShotStatuses(shots.map(() => 'pending'))

    const unsubscribe = window.forgeAPI?.director.onProgress((p: DirectorProgress) => {
      setShotStatuses(prev => {
        const next = [...prev]
        if (p.status === 'generating' && p.shotIndex < next.length) next[p.shotIndex] = 'generating'
        if (p.status === 'stitching') {
          for (let i = 0; i < next.length; i++) if (next[i] !== 'error') next[i] = 'done'
        }
        if (p.status === 'error' && p.shotIndex < next.length) next[p.shotIndex] = 'error'
        return next
      })
      if (p.status === 'error' && p.error) setGenError(p.error)
    })

    try {
      const video = await window.forgeAPI?.director.generate(concept.trim(), shots)
      if (video) {
        const summary: GeneratedVideoSummary = {
          id: video.id,
          prompt: video.prompt,
          model: video.model,
          filePath: video.filePath,
          thumbnailPath: video.thumbnailPath,
          videoUrl: video.videoUrl,
          timestamp: video.timestamp,
          favorite: video.favorite,
          width: video.width,
          height: video.height,
          duration: video.duration,
          fps: video.fps,
        }
        addVideo(summary)
        setResult(summary)
      } else if (!genError) {
        setGenError('Director failed to combine the shots — check ComfyUI logs.')
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Director generation failed')
    } finally {
      unsubscribe?.()
      setIsGenerating(false)
    }
  }

  const updateShotPrompt = (index: number, prompt: string) => {
    setShots(prev => prev ? prev.map((s, i) => i === index ? { ...s, prompt } : s) : prev)
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="px-3 py-3 space-y-3">
        <div className="flex items-center gap-1.5 text-xs text-neutral-300">
          <Clapperboard size={13} />
          <span className="font-medium">Director</span>
          <span className="text-[10px] text-neutral-500">— break one concept into a multi-shot sequence</span>
        </div>

        {/* Concept input */}
        <div className="space-y-1.5">
          <textarea
            value={concept}
            onChange={e => setConcept(e.target.value)}
            placeholder="Describe the overall concept — e.g. 'a fox exploring an abandoned neon-lit city at night'"
            rows={3}
            disabled={isGenerating}
            className="w-full bg-neutral-800 text-neutral-300 text-xs rounded-lg px-3 py-2 border border-neutral-700 focus:outline-none focus:border-neutral-500 resize-none placeholder-neutral-600 disabled:opacity-60"
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] text-neutral-500">Shots</label>
              <div className="flex gap-1">
                {SHOT_COUNT_OPTIONS.map(n => (
                  <button
                    key={n}
                    onClick={() => setShotCount(n)}
                    disabled={isPlanning || isGenerating}
                    className={`w-6 h-6 rounded text-[11px] transition-colors ${
                      shotCount === n ? 'bg-blue-600 text-white' : 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'
                    } disabled:opacity-50`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <button
              onClick={handlePlan}
              disabled={!concept.trim() || isPlanning || isGenerating}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-neutral-800 text-neutral-300 hover:bg-neutral-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isPlanning ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              {shots ? 'Re-plan' : 'Plan Shots'}
            </button>
          </div>
        </div>

        {planError && (
          <div className="flex items-start gap-2 bg-red-900/20 border border-red-800/40 rounded p-2">
            <AlertCircle size={12} className="text-red-400 mt-0.5 flex-shrink-0" />
            <p className="text-[11px] text-red-400">{planError}</p>
          </div>
        )}

        {/* Shot list */}
        {shots && (
          <div className="space-y-2">
            {shots.map((shot, i) => {
              const status = shotStatuses[i] ?? 'pending'
              return (
                <div key={i} className="rounded-lg border border-neutral-700 bg-neutral-800/50 p-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-neutral-500 font-medium">Shot {i + 1}</span>
                    <div className="flex items-center gap-1.5">
                      {shot.cameraMoves.map(move => {
                        const Icon = CAMERA_MOVE_ICONS[move]
                        return Icon ? <span key={move} title={move}><Icon size={10} className="text-neutral-500" /></span> : null
                      })}
                      {status === 'generating' && <Loader2 size={11} className="animate-spin text-blue-400" />}
                      {status === 'done' && <CheckCircle2 size={11} className="text-green-500" />}
                      {status === 'error' && <AlertCircle size={11} className="text-red-400" />}
                    </div>
                  </div>
                  <textarea
                    value={shot.prompt}
                    onChange={e => updateShotPrompt(i, e.target.value)}
                    disabled={isGenerating}
                    rows={2}
                    className="w-full bg-neutral-900 text-neutral-300 text-[11px] rounded px-2 py-1.5 border border-neutral-700 focus:outline-none focus:border-neutral-500 resize-none disabled:opacity-60"
                  />
                </div>
              )
            })}

            <button
              onClick={handleGenerate}
              disabled={isGenerating}
              className={`w-full py-2.5 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                isGenerating
                  ? 'bg-neutral-800 text-neutral-600 cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-500 text-white'
              }`}
            >
              {isGenerating ? <Loader2 size={14} className="animate-spin" /> : <Clapperboard size={14} />}
              {isGenerating ? 'Generating sequence...' : `Generate ${shots.length} Shots`}
            </button>
            {isGenerating && (
              <p className="text-[10px] text-neutral-500 text-center">
                Each shot is a full video generation — this can take a while for {shots.length} shots.
              </p>
            )}
          </div>
        )}

        {genError && (
          <div className="flex items-start gap-2 bg-red-900/20 border border-red-800/40 rounded p-2">
            <AlertCircle size={12} className="text-red-400 mt-0.5 flex-shrink-0" />
            <p className="text-[11px] text-red-400 whitespace-pre-wrap">{genError}</p>
          </div>
        )}

        {result && !isGenerating && (
          <div className="space-y-1.5">
            <p className="text-[10px] text-neutral-500">Combined sequence</p>
            <VideoPlayer video={result} compact autoPlay />
          </div>
        )}
      </div>
    </div>
  )
}
