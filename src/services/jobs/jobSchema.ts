/**
 * Job folder: validation of a parsed job file.
 *
 * Every field is checked and any key that is not part of the contract is rejected, so a typo
 * fails loudly instead of being ignored. Nothing in a job is ever executed or required: the
 * file is read with JSON.parse and the result goes through validateJob only.
 */
import { STUDIO_ASPECT_RATIOS } from '../ai/StudioStyles'
import { getAssetType } from '../../renderer/lib/gameassets/assetTypes'
import { getStyle } from '../../renderer/lib/gameassets/styles'
import {
  JOB_DEFAULT_DENOISE,
  JOB_ID_PATTERN,
  JOB_MAX_PROMPT_CHARS,
  type AnyJobSpec,
  type JobGameAsset,
  type JobSpec,
  type VideoJobModel,
  type VideoJobSpec,
} from '../../shared/jobs'
import type { StudioModelFamily, StudioQuality, StudioReferenceFocus } from '../../shared/studio'

export const JOB_KEYS = [
  'kind',
  'id',
  'prompt',
  'negativePrompt',
  'aspectRatio',
  'count',
  'quality',
  'model',
  'seed',
  'initImagePath',
  'denoise',
  'referenceImagePath',
  'referenceWeight',
  'referenceStart',
  'referenceEnd',
  'referenceFocus',
  'gameAsset',
  'outName',
  'unbranded',
] as const

export const JOB_REFERENCE_FOCUSES: readonly StudioReferenceFocus[] = ['face', 'subject']

/** Keys a `"kind": "video"` job may have. */
export const VIDEO_JOB_KEYS = [
  'kind',
  'id',
  'model',
  'prompt',
  'negativePrompt',
  'initImagePath',
  'width',
  'height',
  'frames',
  'fps',
  'steps',
  'seed',
  'outName',
  'unbranded',
] as const

export const VIDEO_JOB_MODELS: readonly VideoJobModel[] = ['wan-i2v', 'wan-t2v', 'ltx']

/**
 * Defaults and limits per video model. Wan's are the safe settings for a 16 GB GPU with 32 GB
 * of RAM (see WAN_SAFE_DEFAULTS in VideoGenerationService.ts): 49 frames unless asked, 81 at most.
 * Wan frame counts are 4n+1 and LTX's 8n+1 (the models' latent time steps).
 */
export const VIDEO_JOB_LIMITS = {
  wan: { width: 832, height: 480, frames: 49, fps: 16, steps: 25, maxFrames: 81, minFrames: 17, frameStep: 4, maxSide: 1280, maxSteps: 40 },
  ltx: { width: 768, height: 512, frames: 97, fps: 24, steps: 30, maxFrames: 161, minFrames: 9, frameStep: 8, maxSide: 1280, maxSteps: 50 },
} as const

export const GAME_ASSET_KEYS = ['assetType', 'style', 'removeBackground'] as const

export const JOB_QUALITIES: readonly StudioQuality[] = ['draft', 'standard', 'high', 'ultra']
export const JOB_MODELS: ReadonlyArray<'auto' | StudioModelFamily> = ['auto', 'flux', 'sdxl', 'illustrious', 'sdxl-lightning']
export const JOB_ASPECT_RATIOS: readonly string[] = STUDIO_ASPECT_RATIOS.map(r => r.label)

/** Names Windows will not create as files or folders, whatever the extension. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i
const MAX_PATH_CHARS = 1024

export type JobValidation = { ok: true; job: AnyJobSpec } | { ok: false; errors: string[] }

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype

/** A value that is safe as a file or folder name: the rules for id and outName. */
export const isSafeJobName = (value: unknown): value is string =>
  typeof value === 'string' && JOB_ID_PATTERN.test(value) && !WINDOWS_RESERVED.test(value)

const list = (values: readonly string[]) => values.map(v => `"${v}"`).join(', ')

/** Checks a parsed job file. Returns every problem at once, so one round trip fixes them all. */
export function validateJob(raw: unknown): JobValidation {
  if (!isPlainObject(raw)) return { ok: false, errors: ['The job must be a JSON object.'] }
  if (raw.kind === 'video') return validateVideoJob(raw)
  if (raw.kind !== undefined && raw.kind !== 'image') {
    return { ok: false, errors: ['kind: "image" (the default) or "video".'] }
  }
  const errors: string[] = []

  const unknown = Object.keys(raw).filter(k => !(JOB_KEYS as readonly string[]).includes(k))
  if (unknown.length) errors.push(`Unknown key${unknown.length > 1 ? 's' : ''}: ${list(unknown)}. Allowed keys: ${list(JOB_KEYS)}.`)

  const {
    id, prompt, negativePrompt, aspectRatio, count, quality, model, seed, initImagePath, denoise,
    referenceImagePath, referenceWeight, referenceStart, referenceEnd, referenceFocus, gameAsset, outName, unbranded,
  } = raw

  if (!isSafeJobName(id)) errors.push('id: required; 1-64 characters, letters, digits, "-" and "_", starting with a letter or digit.')

  if (typeof prompt !== 'string' || !prompt.trim()) errors.push('prompt: required, a non-empty string.')
  else if (prompt.length > JOB_MAX_PROMPT_CHARS) errors.push(`prompt: at most ${JOB_MAX_PROMPT_CHARS} characters.`)

  if (negativePrompt !== undefined) {
    if (typeof negativePrompt !== 'string') errors.push('negativePrompt: must be a string.')
    else if (negativePrompt.length > JOB_MAX_PROMPT_CHARS) errors.push(`negativePrompt: at most ${JOB_MAX_PROMPT_CHARS} characters.`)
  }

  if (typeof aspectRatio !== 'string' || !JOB_ASPECT_RATIOS.includes(aspectRatio)) {
    errors.push(`aspectRatio: required, one of ${list(JOB_ASPECT_RATIOS)}.`)
  }

  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 4) errors.push('count: required, a whole number from 1 to 4.')

  if (typeof quality !== 'string' || !(JOB_QUALITIES as readonly string[]).includes(quality)) {
    errors.push(`quality: required, one of ${list(JOB_QUALITIES)}.`)
  }

  if (model !== undefined && (typeof model !== 'string' || !(JOB_MODELS as readonly string[]).includes(model))) {
    errors.push(`model: one of ${list(JOB_MODELS)} (default "auto").`)
  }

  if (seed !== undefined && (typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < 0)) {
    errors.push('seed: a whole number, 0 or more.')
  }

  if (initImagePath !== undefined) {
    if (typeof initImagePath !== 'string' || !initImagePath.trim()) errors.push('initImagePath: must be a non-empty string.')
    else if (initImagePath.length > MAX_PATH_CHARS || initImagePath.includes('\0')) errors.push('initImagePath: not a usable path.')
  }

  if (denoise !== undefined) {
    if (initImagePath === undefined) errors.push('denoise: only allowed together with initImagePath.')
    else if (typeof denoise !== 'number' || !Number.isFinite(denoise) || denoise < 0.05 || denoise > 1) {
      errors.push('denoise: a number from 0.05 to 1.')
    }
  }

  if (referenceImagePath !== undefined) {
    if (typeof referenceImagePath !== 'string' || !referenceImagePath.trim()) errors.push('referenceImagePath: must be a non-empty string.')
    else if (referenceImagePath.length > MAX_PATH_CHARS || referenceImagePath.includes('\0')) errors.push('referenceImagePath: not a usable path.')
    if (model === 'flux') errors.push('referenceImagePath: needs an SDXL-family model; use model "sdxl", "illustrious" or "auto", not "flux".')
  }
  if (referenceWeight !== undefined) {
    if (referenceImagePath === undefined) errors.push('referenceWeight: only allowed together with referenceImagePath.')
    else if (typeof referenceWeight !== 'number' || !Number.isFinite(referenceWeight) || referenceWeight < 0.05 || referenceWeight > 1.5) {
      errors.push('referenceWeight: a number from 0.05 to 1.5.')
    }
  }
  const isFraction = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
  for (const [key, value] of [['referenceStart', referenceStart], ['referenceEnd', referenceEnd]] as const) {
    if (value === undefined) continue
    if (referenceImagePath === undefined) errors.push(`${key}: only allowed together with referenceImagePath.`)
    else if (!isFraction(value)) errors.push(`${key}: a number from 0 to 1.`)
  }
  if (isFraction(referenceStart) && isFraction(referenceEnd) && referenceEnd - referenceStart < 0.1) {
    errors.push('referenceEnd: must be at least 0.1 after referenceStart.')
  }
  if (referenceFocus !== undefined) {
    if (referenceImagePath === undefined) errors.push('referenceFocus: only allowed together with referenceImagePath.')
    else if (typeof referenceFocus !== 'string' || !(JOB_REFERENCE_FOCUSES as readonly string[]).includes(referenceFocus)) {
      errors.push(`referenceFocus: one of ${list(JOB_REFERENCE_FOCUSES)}.`)
    }
  }

  let asset: JobGameAsset | undefined
  if (gameAsset !== undefined) {
    const checked = validateGameAsset(gameAsset)
    if ('errors' in checked) errors.push(...checked.errors)
    else asset = checked.asset
  }

  if (outName !== undefined && !isSafeJobName(outName)) {
    errors.push('outName: 1-64 characters, letters, digits, "-" and "_", starting with a letter or digit.')
  }

  if (unbranded !== undefined && typeof unbranded !== 'boolean') errors.push('unbranded: must be true or false.')

  if (errors.length) return { ok: false, errors }

  const job: JobSpec = {
    id: id as string,
    prompt: prompt as string,
    aspectRatio: aspectRatio as string,
    count: count as number,
    quality: quality as StudioQuality,
    model: (model as JobSpec['model'] | undefined) ?? 'auto',
  }
  if (typeof negativePrompt === 'string' && negativePrompt.trim()) job.negativePrompt = negativePrompt
  if (seed !== undefined) job.seed = seed as number
  if (initImagePath !== undefined) {
    job.initImagePath = initImagePath as string
    job.denoise = (denoise as number | undefined) ?? JOB_DEFAULT_DENOISE
  }
  if (referenceImagePath !== undefined) {
    job.referenceImagePath = referenceImagePath as string
    if (referenceWeight !== undefined) job.referenceWeight = referenceWeight as number
    if (referenceStart !== undefined) job.referenceStart = referenceStart as number
    if (referenceEnd !== undefined) job.referenceEnd = referenceEnd as number
    if (referenceFocus !== undefined) job.referenceFocus = referenceFocus as StudioReferenceFocus
  }
  if (asset) job.gameAsset = asset
  if (outName !== undefined) job.outName = outName as string
  if (unbranded === true) job.unbranded = true
  return { ok: true, job }
}

const isWholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

/** A `"kind": "video"` job. Same rules as images: every problem at once, unknown keys fail. */
function validateVideoJob(raw: Record<string, unknown>): JobValidation {
  const errors: string[] = []
  const unknown = Object.keys(raw).filter(k => !(VIDEO_JOB_KEYS as readonly string[]).includes(k))
  if (unknown.length) {
    errors.push(`Unknown key${unknown.length > 1 ? 's' : ''} for a video job: ${list(unknown)}. Allowed keys: ${list(VIDEO_JOB_KEYS)}.`)
  }

  const { id, model, prompt, negativePrompt, initImagePath, width, height, frames, fps, steps, seed, outName, unbranded } = raw

  if (!isSafeJobName(id)) errors.push('id: required; 1-64 characters, letters, digits, "-" and "_", starting with a letter or digit.')

  const modelOk = typeof model === 'string' && (VIDEO_JOB_MODELS as readonly string[]).includes(model)
  if (!modelOk) errors.push(`model: required for a video job, one of ${list(VIDEO_JOB_MODELS)}.`)
  const limits = model === 'ltx' ? VIDEO_JOB_LIMITS.ltx : VIDEO_JOB_LIMITS.wan

  if (typeof prompt !== 'string' || !prompt.trim()) errors.push('prompt: required, a non-empty string.')
  else if (prompt.length > JOB_MAX_PROMPT_CHARS) errors.push(`prompt: at most ${JOB_MAX_PROMPT_CHARS} characters.`)

  if (negativePrompt !== undefined) {
    if (typeof negativePrompt !== 'string') errors.push('negativePrompt: must be a string.')
    else if (negativePrompt.length > JOB_MAX_PROMPT_CHARS) errors.push(`negativePrompt: at most ${JOB_MAX_PROMPT_CHARS} characters.`)
  }

  if (initImagePath !== undefined) {
    if (typeof initImagePath !== 'string' || !initImagePath.trim()) errors.push('initImagePath: must be a non-empty string.')
    else if (initImagePath.length > MAX_PATH_CHARS || initImagePath.includes('\0')) errors.push('initImagePath: not a usable path.')
    else if (model === 'wan-t2v') errors.push('initImagePath: not used by wan-t2v; use "wan-i2v" to animate an image.')
  } else if (model === 'wan-i2v') {
    errors.push('initImagePath: required for wan-i2v (the image to animate).')
  }

  for (const [key, value] of [['width', width], ['height', height]] as const) {
    if (value !== undefined && !(isWholeIn(value, 256, limits.maxSide) && value % 16 === 0)) {
      errors.push(`${key}: a multiple of 16 from 256 to ${limits.maxSide}.`)
    }
  }

  if (frames !== undefined) {
    const ok = isWholeIn(frames, limits.minFrames, limits.maxFrames) && (frames - 1) % limits.frameStep === 0
    if (!ok) {
      const examples = model === 'ltx' ? '9, 17, ... 97, ... 161' : '17, 33, 49, 65, 81'
      errors.push(`frames: ${limits.minFrames} to ${limits.maxFrames}, one more than a multiple of ${limits.frameStep} (${examples}).`)
    }
  }

  if (fps !== undefined && !isWholeIn(fps, 8, 30)) errors.push('fps: a whole number from 8 to 30.')
  if (steps !== undefined && !isWholeIn(steps, 4, limits.maxSteps)) errors.push(`steps: a whole number from 4 to ${limits.maxSteps}.`)

  if (seed !== undefined && (typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < 0)) {
    errors.push('seed: a whole number, 0 or more.')
  }
  if (outName !== undefined && !isSafeJobName(outName)) {
    errors.push('outName: 1-64 characters, letters, digits, "-" and "_", starting with a letter or digit.')
  }
  if (unbranded !== undefined && typeof unbranded !== 'boolean') errors.push('unbranded: must be true or false.')

  if (errors.length) return { ok: false, errors }

  const job: VideoJobSpec = {
    kind: 'video',
    id: id as string,
    model: model as VideoJobModel,
    prompt: prompt as string,
    width: (width as number | undefined) ?? limits.width,
    height: (height as number | undefined) ?? limits.height,
    frames: (frames as number | undefined) ?? limits.frames,
    fps: (fps as number | undefined) ?? limits.fps,
    steps: (steps as number | undefined) ?? limits.steps,
  }
  if (typeof negativePrompt === 'string' && negativePrompt.trim()) job.negativePrompt = negativePrompt
  if (initImagePath !== undefined) job.initImagePath = initImagePath as string
  if (seed !== undefined) job.seed = seed as number
  if (outName !== undefined) job.outName = outName as string
  if (unbranded === true) job.unbranded = true
  return { ok: true, job }
}

function validateGameAsset(value: unknown): { asset: JobGameAsset } | { errors: string[] } {
  if (!isPlainObject(value)) return { errors: ['gameAsset: must be an object with "assetType" and "style".'] }
  const errors: string[] = []
  const unknown = Object.keys(value).filter(k => !(GAME_ASSET_KEYS as readonly string[]).includes(k))
  if (unknown.length) errors.push(`gameAsset: unknown key${unknown.length > 1 ? 's' : ''}: ${list(unknown)}. Allowed keys: ${list(GAME_ASSET_KEYS)}.`)
  const { assetType, style, removeBackground } = value
  if (typeof assetType !== 'string' || !getAssetType(assetType)) errors.push('gameAsset.assetType: required, an asset type id (see jobs\\README.md).')
  if (typeof style !== 'string' || !getStyle(style)) errors.push('gameAsset.style: required, a style id (see jobs\\README.md).')
  if (removeBackground !== undefined && typeof removeBackground !== 'boolean') errors.push('gameAsset.removeBackground: must be true or false.')
  if (errors.length) return { errors }
  const asset: JobGameAsset = { assetType: assetType as string, style: style as string }
  if (removeBackground !== undefined) asset.removeBackground = removeBackground as boolean
  return { asset }
}

/** A safe file name for a job that failed before its id could be trusted. */
export function fallbackJobName(fileName: string): string {
  const base = fileName.replace(/\.json$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^[_-]+/, '').slice(0, 64)
  return base && !WINDOWS_RESERVED.test(base) ? base : 'job'
}
