/**
 * "Loading model, first run is slow": shown once a generation has spent more than a minute
 * before its first sampling step. That time goes on reading the model files and moving
 * them to the GPU (the loaders, the text encoder, and the sampler before step 1).
 */
import { MODEL_LOADING_NOTICE, MODEL_LOADING_NOTICE_AFTER_MS } from '../../../../shared/studio'
import type { GenerationProgress } from '../../../types/global'

/** Nodes during which ComfyUI may still be loading weights. */
const LOADING_NODE_TYPES = new Set([
  'CheckpointLoaderSimple',
  'UNETLoader',
  'DualCLIPLoader',
  'CLIPLoader',
  'VAELoader',
  'LoraLoader',
  'UpscaleModelLoader',
  // The text encoder (T5 for FLUX) is loaded when the prompt is first encoded.
  'CLIPTextEncode',
  // Models move to the GPU when sampling starts, before the first step is reported.
  'KSampler',
  'KSamplerAdvanced',
  'SamplerCustom',
  'SamplerCustomAdvanced',
])

/**
 * When the current loading phase started, given the previous value and the latest progress
 * event. null when the run is not in a loading phase.
 */
export function trackModelLoading(since: number | null, progress: GenerationProgress | null, now: number): number | null {
  if (!progress || progress.status !== 'running') return null
  // A sampling step means the model is loaded.
  if (progress.totalSteps !== undefined) return null
  if (progress.currentNodeType && !LOADING_NODE_TYPES.has(progress.currentNodeType)) return null
  return since ?? now
}

/** The notice to show, or null. */
export function modelLoadingNotice(since: number | null, now: number): string | null {
  return since !== null && now - since >= MODEL_LOADING_NOTICE_AFTER_MS ? MODEL_LOADING_NOTICE : null
}
