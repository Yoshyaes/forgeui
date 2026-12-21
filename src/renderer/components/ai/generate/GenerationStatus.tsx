import { FC } from 'react'
import { AlertCircle, Clock, Loader2, RotateCcw, Square, X } from 'lucide-react'
import { COMFY_RESTARTED_MESSAGE, type StudioErrorCode } from '../../../../shared/studio'
import type { GenerationProgress } from '../../../types/global'
import { OUT_OF_MEMORY_HINT, isOutOfMemoryError } from './studioOptions'
import { focusRing } from './ui'

const NODE_STATUS_MESSAGES: Record<string, string> = {
  CheckpointLoaderSimple: 'Loading model...',
  UNETLoader: 'Loading FLUX UNET...',
  DualCLIPLoader: 'Loading CLIP encoders...',
  VAELoader: 'Loading VAE...',
  LoraLoader: 'Loading LoRA...',
  CLIPTextEncode: 'Encoding prompts...',
  EmptyLatentImage: 'Creating latent image...',
  EmptySD3LatentImage: 'Creating latent image...',
  FluxGuidance: 'Applying guidance...',
  KSampler: 'Sampling...',
  VAEEncode: 'Encoding source image...',
  VAEDecode: 'Decoding image...',
  UpscaleModelLoader: 'Loading upscale model...',
  ImageUpscaleWithModel: 'Upscaling...',
  SaveImage: 'Saving image...',
}

export function progressMessage(progress: GenerationProgress | null): string {
  if (!progress) return 'Starting...'
  if (progress.status === 'queued') return 'Queued, waiting...'
  if (progress.status === 'error') return 'Error occurred'
  if (progress.status === 'completed') return 'Completed!'
  if (progress.currentStep !== undefined && progress.totalSteps !== undefined) {
    return `Sampling... (${progress.currentStep}/${progress.totalSteps})`
  }
  // Studio workflows name their nodes ("unet", "sample"), so the class is what says what is happening.
  const type = progress.currentNodeType ?? progress.currentNode
  if (type && NODE_STATUS_MESSAGES[type]) return NODE_STATUS_MESSAGES[type]
  if (progress.currentNode && !progress.currentNodeType) return `Processing ${progress.currentNode}...`
  return 'Processing...'
}

/** "Image 2 of 4" for Studio batches; null for single images or events without batch info. */
export function batchLabel(progress: GenerationProgress | null): string | null {
  if (!progress || progress.batchIndex === undefined || progress.batchTotal === undefined || progress.batchTotal <= 1) return null
  return `Image ${Math.min(progress.batchIndex + 1, progress.batchTotal)} of ${progress.batchTotal}`
}

const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`

interface GenerationProgressPanelProps {
  progress: GenerationProgress | null
  elapsedSeconds: number
  /** One line about what is running, e.g. "Standard · 4 images". */
  summary?: string
  /** A note under the bar, e.g. "Loading model, first run is slow". */
  notice?: string | null
  onCancel?: () => void
}

export const GenerationProgressPanel: FC<GenerationProgressPanelProps> = ({ progress, elapsedSeconds, summary, notice, onCancel }) => {
  const hasSteps = progress?.currentStep !== undefined && progress?.totalSteps !== undefined && progress.totalSteps > 0
  const percent = hasSteps ? Math.min(100, Math.round((progress!.currentStep! / progress!.totalSteps!) * 100)) : undefined
  const batch = batchLabel(progress)

  return (
    <div className="p-2 bg-neutral-800 border border-neutral-700 rounded" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 text-xs text-neutral-300 min-w-0">
          <Loader2 size={14} className="animate-spin text-blue-400 flex-shrink-0" />
          <span className="truncate">
            {batch && <span className="text-white font-medium">{batch} · </span>}
            {progressMessage(progress)}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="flex items-center gap-1 text-xs text-neutral-500 tabular-nums">
            <Clock size={12} />
            {formatTime(elapsedSeconds)}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              title="Stop this generation. Other jobs in the ComfyUI queue are left alone."
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-neutral-300 bg-neutral-700 hover:bg-red-900/60 hover:text-red-100 transition-colors ${focusRing}`}
            >
              <Square size={9} />
              Cancel
            </button>
          )}
        </div>
      </div>

      <div
        className="w-full bg-neutral-700 rounded-full h-1.5 overflow-hidden"
        role="progressbar"
        aria-label="Generation progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        {percent !== undefined ? (
          <div className="bg-blue-500 h-full transition-all duration-300 ease-out" style={{ width: `${percent}%` }} />
        ) : (
          <div className="bg-blue-500 h-full w-1/3 animate-pulse" />
        )}
      </div>

      {notice && <p className="text-[10px] text-amber-300/90 mt-1.5">{notice}</p>}
      {summary && <p className="text-[10px] text-neutral-500 mt-1.5">{summary}</p>}
    </div>
  )
}

interface GenerationErrorProps {
  error: string
  errorCode?: StudioErrorCode | null
  onDismiss?: () => void
  /** Shown as a Retry button for a restart or an offline ComfyUI. */
  onRetry?: () => void
  /** Retry waits for ComfyUI: the button is disabled until it is back. */
  retryDisabled?: boolean
  /** The failed run came from the job folder, which does its own retry. */
  failedJob?: { id: string; attempt: number; partial?: boolean } | null
}

function errorTitle(error: string, errorCode: StudioErrorCode | null | undefined): string {
  if (errorCode === 'comfy-restarted') return 'ComfyUI restarted during this job'
  if (errorCode === 'comfy-offline') return 'ComfyUI is not reachable'
  if (errorCode === 'out-of-memory' || isOutOfMemoryError(error)) return 'Generation ran out of GPU memory (VRAM)'
  return 'Generation failed'
}

export const GenerationError: FC<GenerationErrorProps> = ({ error, errorCode, onDismiss, onRetry, retryDisabled, failedJob }) => {
  const outOfMemory = errorCode === 'out-of-memory' || isOutOfMemoryError(error)
  // The engine appends its own advice to OOM errors; do not say it twice.
  const showHint = outOfMemory && !/try draft quality/i.test(error)
  const restarted = errorCode === 'comfy-restarted'
  // The title already says it; repeat the message only when it adds something.
  const showMessage = !(restarted && error.trim() === COMFY_RESTARTED_MESSAGE)
  return (
    <div className="p-2 bg-red-900/40 border border-red-800 rounded text-red-200 text-xs" role="alert">
      <div className="flex items-start gap-2">
        <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-medium text-red-100">{errorTitle(error, errorCode)}</p>
          {showMessage && <p className="whitespace-pre-line break-words mt-0.5">{error}</p>}
          {showHint && <p className="mt-1 text-red-200/80">{OUT_OF_MEMORY_HINT}</p>}
          {failedJob && (restarted || errorCode === 'comfy-offline') && (
            <p className="mt-1 text-red-200/80">
              {failedJob.partial
                ? failedJob.attempt < 2
                  ? `Job ${failedJob.id} generates the missing images once ComfyUI is back.`
                  : `Job ${failedJob.id} finished with the images it has. Its result.json lists what is missing.`
                : failedJob.attempt < 2
                  ? `Job ${failedJob.id} runs again automatically once ComfyUI is back.`
                  : `Job ${failedJob.id} failed after its automatic retry. It is in jobs\\failed.`}
            </p>
          )}
          {onRetry && (
            <div className="mt-1.5 flex items-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                disabled={retryDisabled}
                aria-label="Retry generation"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-800/70 text-red-50 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed ${focusRing}`}
              >
                <RotateCcw size={10} aria-hidden="true" />
                Retry
              </button>
              {retryDisabled && <span className="text-red-200/70">Waiting for ComfyUI…</span>}
            </div>
          )}
        </div>
        {onDismiss && (
          <button type="button" onClick={onDismiss} aria-label="Dismiss error" className={`p-0.5 rounded text-red-300 hover:text-white ${focusRing}`}>
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  )
}
