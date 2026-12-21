/**
 * Job folder: runs a validated `"kind": "video"` job through VideoGenerationService, the same
 * path as the Video tab (node-schema check, safe Wan settings, ComfyUI-restart detection).
 */
import { applyUnbranded, type VideoJobOutcome, type VideoJobSpec } from '../../shared/jobs'
import type { ImageToVideoOptions, VideoRunResult } from '../comfyui/VideoGenerationService'

/** The default negative prompt for video jobs that do not give one. */
export const VIDEO_JOB_DEFAULT_NEGATIVE =
  'static, frozen, morphing bodies, extra limbs, distorted faces, text, watermark, flicker, low quality, blurry'

export interface VideoJobRunner {
  generateTextToVideoDetailed: (prompt: string, negativePrompt: string, options: ImageToVideoOptions) => Promise<VideoRunResult>
  generateImageToVideoDetailed: (prompt: string, negativePrompt: string, initImage: string, options: ImageToVideoOptions) => Promise<VideoRunResult>
}

/** The options VideoGenerationService gets for a job. */
export function videoJobOptions(job: VideoJobSpec, hasImage: boolean): ImageToVideoOptions {
  const model = job.model === 'ltx' ? (hasImage ? 'ltx-i2v' : 'ltx-t2v') : job.model
  return {
    model,
    width: job.width,
    height: job.height,
    numFrames: job.frames,
    fps: job.fps,
    steps: job.steps,
    ...(job.seed !== undefined ? { seed: job.seed } : {}),
  }
}

export async function runVideoJob(
  runner: VideoJobRunner,
  job: VideoJobSpec,
  initImageDataUrl: string | undefined
): Promise<VideoJobOutcome> {
  const prompt = applyUnbranded(job.prompt, job.unbranded)
  const negative = job.negativePrompt ?? VIDEO_JOB_DEFAULT_NEGATIVE
  const options = videoJobOptions(job, !!initImageDataUrl)
  const result =
    initImageDataUrl && job.model !== 'wan-t2v'
      ? await runner.generateImageToVideoDetailed(prompt, negative, initImageDataUrl, options)
      : await runner.generateTextToVideoDetailed(prompt, negative, options)

  if (!result.ok) return { ok: false, error: result.error, ...(result.errorCode ? { errorCode: result.errorCode } : {}) }
  const { video } = result
  if (!video.filePath) {
    return { ok: false, error: 'The video was made but ForgeUI could not download it from ComfyUI.' }
  }
  return {
    ok: true,
    videoPath: video.filePath,
    ...(video.thumbnailPath ? { posterPath: video.thumbnailPath } : {}),
    prompt,
    negativePrompt: negative,
    model: video.model,
    ...(typeof video.metadata?.seed === 'number' ? { seed: video.metadata.seed } : {}),
    width: video.width,
    height: video.height,
    frames: result.numFrames,
    fps: video.fps,
    steps: job.steps,
    galleryId: video.id,
    warnings: result.warnings,
    durationMs: result.durationMs,
  }
}
