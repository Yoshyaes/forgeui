import { FC, useEffect, useRef, useState } from 'react'
import { X, Clock, Loader2 } from 'lucide-react'
import { useVideoStore } from '../../stores'

const NODE_LABELS: Record<string, string> = {
  'WanVideoModelLoader': 'Loading Wan 2.6 model...',
  'WanVideoTextEncode': 'Encoding prompts...',
  'WanEmptyLatentVideo': 'Creating latent space...',
  'WanVideoSampler': 'Sampling video frames...',
  'WanImageToVideoSampler': 'Animating image...',
  'WanVideoVAEDecode': 'Decoding frames...',
  'LTXVLoader': 'Loading LTX model...',
  'LTXVTextEncode': 'Encoding prompts...',
  'LTXVEmptyLatentVideo': 'Creating latent space...',
  'LTXVSampler': 'Sampling frames...',
  'LTXVDecode': 'Decoding frames...',
  'VHS_VideoCombine': 'Encoding video...',
  'CLIPTextEncode': 'Encoding prompts...',
  'LoadImage': 'Loading reference image...',
}

export const VideoGenerationProgress: FC = () => {
  const { currentProgress, isGenerating } = useVideoStore()
  const [elapsed, setElapsed] = useState(0)
  const startTimeRef = useRef<number | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (isGenerating && !startTimeRef.current) {
      startTimeRef.current = Date.now()
      timerRef.current = setInterval(() => {
        setElapsed(Math.floor((Date.now() - startTimeRef.current!) / 1000))
      }, 1000)
    }

    if (!isGenerating) {
      if (timerRef.current) clearInterval(timerRef.current)
      startTimeRef.current = null
      setElapsed(0)
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [isGenerating])

  if (!isGenerating && !currentProgress) return null

  const progress = currentProgress
  const stepPercent = progress?.totalSteps && progress.currentStep
    ? Math.round((progress.currentStep / progress.totalSteps) * 100)
    : 0

  const nodeLabel = progress?.currentNode
    ? (NODE_LABELS[progress.currentNode] ?? `Processing ${progress.currentNode}...`)
    : (progress?.status === 'queued' ? 'Queued...' : 'Initializing...')

  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0')
  const ss = String(elapsed % 60).padStart(2, '0')

  const handleCancel = async () => {
    // Attempt to interrupt via ComfyUI if the API is available
    try {
      const comfyui = window.forgeAPI?.comfyui as any
      await comfyui?.interruptGeneration?.()
    } catch { /* ignore */ }
    useVideoStore.getState().setIsGenerating(false)
    useVideoStore.getState().setProgress(null)
  }

  return (
    <div className="bg-neutral-800/60 border border-neutral-700 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Loader2 size={14} className="text-blue-400 animate-spin" />
          <span className="text-xs text-neutral-300 font-medium">{nodeLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 text-neutral-500">
            <Clock size={11} />
            <span className="text-[10px]">{mm}:{ss}</span>
          </div>
          <button
            onClick={handleCancel}
            className="text-neutral-600 hover:text-red-400 transition-colors"
            title="Cancel generation"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-neutral-700 rounded-full overflow-hidden">
        <div
          className="h-full bg-blue-500 rounded-full transition-all duration-500"
          style={{ width: stepPercent > 0 ? `${stepPercent}%` : '15%' }}
        />
      </div>

      {progress?.currentStep && progress.totalSteps && (
        <p className="text-[10px] text-neutral-500 text-right">
          Step {progress.currentStep} / {progress.totalSteps}
        </p>
      )}
    </div>
  )
}
