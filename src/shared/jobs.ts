/**
 * Job folder contract, shared by the main process (which watches and validates) and the
 * renderer (which runs a validated job through the Generate panel's own path).
 *
 * A job is a JSON file dropped into Documents\ForgeUI\jobs\inbox\. See jobs\README.md.
 */
import type { StudioErrorCode, StudioIncomplete, StudioModelFamily, StudioQuality, StudioReferenceFocus } from './studio'

export interface JobGameAsset {
  /** An asset type id from src/renderer/lib/gameassets/assetTypes.ts, e.g. "character-sprite". */
  assetType: string
  /** A style id from src/renderer/lib/gameassets/styles.ts, e.g. "pixel-16bit". */
  style: string
  /** Force background removal on or off for isolated assets. Omit to use the style's default. */
  removeBackground?: boolean
}

/** A job after validation. Only these keys are accepted in a job file. */
export interface JobSpec {
  /** Omitted or "image". */
  kind?: 'image'
  id: string
  prompt: string
  negativePrompt?: string
  /** A label from STUDIO_ASPECT_RATIOS, e.g. "16:9". */
  aspectRatio: string
  /** 1 to 4. */
  count: number
  quality: StudioQuality
  /** Defaults to "auto". */
  model: 'auto' | StudioModelFamily
  seed?: number
  /** Absolute, or relative to the jobs folder. Must be inside the jobs folder or ForgeUI's images folder. */
  initImagePath?: string
  /** Image-to-image strength, 0.05 to 1. Only with initImagePath. */
  denoise?: number
  /** Identity reference (IP-Adapter): same folder rules as initImagePath. SDXL families only. */
  referenceImagePath?: string
  /** 0.05 to 1.5. Only with referenceImagePath. Default: the engine's (0.7). */
  referenceWeight?: number
  /** The part of sampling the reference steers, 0 to 1, start below end. Default: the engine's (0.2 to 0.65). */
  referenceStart?: number
  referenceEnd?: number
  /** "face" (default) or "subject". Only with referenceImagePath. */
  referenceFocus?: StudioReferenceFocus
  gameAsset?: JobGameAsset
  /** Output file base name. Defaults to the id. */
  outName?: string
  /** Append UNBRANDED_PROMPT_SUFFIX: plain uniforms with no logos (FLUX ignores "no logo" negatives). */
  unbranded?: boolean
}

export type VideoJobModel = 'wan-i2v' | 'wan-t2v' | 'ltx'

/** A video job after validation (`"kind": "video"`). Defaults are filled in. */
export interface VideoJobSpec {
  kind: 'video'
  id: string
  model: VideoJobModel
  prompt: string
  negativePrompt?: string
  /** Required for wan-i2v; with ltx it makes an image-to-video run; not allowed for wan-t2v. */
  initImagePath?: string
  width: number
  height: number
  frames: number
  fps: number
  steps: number
  seed?: number
  outName?: string
  unbranded?: boolean
}

export type AnyJobSpec = JobSpec | VideoJobSpec

export const isVideoJob = (job: AnyJobSpec): job is VideoJobSpec => job.kind === 'video'

/** Main process: how a video job went. */
export type VideoJobOutcome =
  | {
      ok: true
      /** The gallery's cached MP4, copied into done\<id>\. */
      videoPath: string
      /** The first frame as PNG, when ffmpeg could extract it. */
      posterPath?: string
      prompt: string
      negativePrompt?: string
      model: string
      seed?: number
      width: number
      height: number
      frames: number
      fps: number
      steps: number
      galleryId: string
      warnings: string[]
      durationMs: number
    }
  | { ok: false; error: string; errorCode?: string }

/**
 * Positive wording that keeps logos off uniforms. FLUX ignores negative prompts, so "no
 * logos" in a negative did nothing; spelling out the plain version in the prompt does.
 */
export const UNBRANDED_PROMPT_SUFFIX =
  'plain unbranded jersey with no manufacturer logo, no league shield, no patches, solid helmet with no stripe and no decal'

export function applyUnbranded(prompt: string, unbranded: boolean | undefined): string {
  if (!unbranded) return prompt
  const trimmed = prompt.trim().replace(/[\s,.;]+$/, '')
  return `${trimmed}, ${UNBRANDED_PROMPT_SUFFIX}`
}

/** Main to renderer: run this job now. */
export interface JobRunPayload {
  requestId: string
  job: JobSpec
  attempt: number
  /** The init image, read by the main process after the folder check. */
  initImageDataUrl?: string
  /** The reference image, read the same way. */
  referenceImageDataUrl?: string
}

export interface JobOutputImage {
  url: string
  seed?: number
  width: number
  height: number
  galleryId?: string
  /** The gallery's cached copy, which the main process copies into done\<id>\. */
  localPath?: string
}

/** Renderer to main: how the run went. */
export type JobRunOutcome =
  | {
      ok: true
      images: JobOutputImage[]
      /** The prompt that was really sent to the model. */
      prompt: string
      negativePrompt?: string
      model?: StudioModelFamily
      checkpoint?: string
      warnings: string[]
      durationMs: number
      /** A ComfyUI restart cut the batch short; the job generates the missing images once it is back. */
      incomplete?: StudioIncomplete
    }
  | { ok: false; error: string; errorCode?: StudioErrorCode }

export interface JobFolderStatus {
  /** The watcher is on (the Settings toggle) and the app window is ready to run jobs. */
  watching: boolean
  /** Job files waiting in the inbox, not counting the one that is running. */
  queued: number
  running: { id: string; attempt: number; startedAt: number } | null
  /** A job is waiting for ComfyUI to come (back) online. */
  waitingForComfy: boolean
  /** Absolute path of the jobs folder. */
  folder: string
  /** The last job that finished, for the chip's tooltip. */
  last?: { id: string; ok: boolean; error?: string; at: number }
}

export const JOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
export const JOB_MAX_FILE_BYTES = 256 * 1024
export const JOB_MAX_PROMPT_CHARS = 4000
export const JOB_DEFAULT_DENOISE = 0.6
