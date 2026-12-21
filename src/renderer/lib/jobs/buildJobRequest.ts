/**
 * Job folder: turns a validated job into the request the Generate panel would send.
 *
 * Plain jobs go through buildStudioRequest with the panel's defaults (literal prompt mode, no
 * style, no advanced overrides). gameAsset jobs go through buildGameAssetRequest, the Game Asset
 * Studio's builder, and carry its clean-up recipe for after generation.
 */
import type { JobSpec } from '../../../shared/jobs'
import { applyUnbranded, JOB_DEFAULT_DENOISE } from '../../../shared/jobs'
import type { StudioGenerateRequest } from '../../../shared/studio'
import {
  buildStudioRequest,
  DEFAULT_STUDIO_ADVANCED,
  effectiveChoices,
  resolveSize,
  STUDIO_FAMILY_INFO,
  type StudioCaps,
} from '../../components/ai/generate/studioOptions'
import { buildGameAssetRequest, getAssetType, getStyle, type GameAssetBuildResult } from '../gameassets'
import { resolveFamily } from '../../stores/gameAssetStore'

export interface JobBuild {
  request: StudioGenerateRequest
  /** Present for gameAsset jobs: the recipe to apply to each image. */
  gameAsset?: { build: GameAssetBuildResult; tileable: boolean }
  /** Things worth knowing in result.json (a model that is not installed, an experimental asset type). */
  notes: string[]
}

const round64 = (n: number) => Math.max(256, Math.round(n / 64) * 64)

export function buildJobRequest(job: JobSpec, capabilities: StudioCaps | null, initImageDataUrl?: string, referenceImageDataUrl?: string): JobBuild {
  const notes: string[] = []
  const initImage = initImageDataUrl ? { image: initImageDataUrl, denoise: job.denoise ?? JOB_DEFAULT_DENOISE } : null
  const reference: StudioGenerateRequest['reference'] = referenceImageDataUrl
    ? {
        image: referenceImageDataUrl,
        ...(job.referenceWeight !== undefined ? { weight: job.referenceWeight } : {}),
        ...(job.referenceStart !== undefined ? { start: job.referenceStart } : {}),
        ...(job.referenceEnd !== undefined ? { end: job.referenceEnd } : {}),
        ...(job.referenceFocus ? { focus: job.referenceFocus } : {}),
      }
    : undefined
  // "unbranded": FLUX ignores negative prompts, so plain uniforms are asked for in the prompt itself.
  const prompt = applyUnbranded(job.prompt, job.unbranded)

  if (!job.gameAsset) {
    const settings = { styleId: null, ratio: job.aspectRatio, quality: job.quality, count: job.count, promptMode: 'literal' as const, model: job.model }
    const { model } = effectiveChoices(settings, capabilities)
    if (job.model !== 'auto' && model === 'auto') notes.push(`${STUDIO_FAMILY_INFO[job.model].label} is not installed; Auto picked the model instead.`)
    const request = buildStudioRequest({
      prompt,
      negativePrompt: job.negativePrompt ?? '',
      settings,
      advanced: DEFAULT_STUDIO_ADVANCED,
      seed: job.seed !== undefined ? String(job.seed) : '',
      seedLocked: job.seed !== undefined,
      initImage,
      capabilities,
    })
    if (reference) request.reference = reference
    return { request, notes }
  }

  const { assetType: assetTypeId, style: styleId, removeBackground } = job.gameAsset
  const style = getStyle(styleId)
  const assetType = getAssetType(assetTypeId)
  if (!style || !assetType) throw new Error(`Unknown game asset type or style: ${assetTypeId} / ${styleId}`)

  const resolved = resolveFamily({ family: job.model, styleId }, capabilities)
  if (resolved.note) notes.push(resolved.note)
  if (assetType.experimental && assetType.caveat) notes.push(assetType.caveat)

  // The job's aspect ratio, at the style's working size (pixel styles generate smaller).
  const size = resolveSize(job.aspectRatio, resolved.family)
  const scale = style.baseSize / 1024
  const build = buildGameAssetRequest({
    prompt,
    styleId,
    assetTypeId,
    family: resolved.family,
    quality: job.quality,
    batchSize: job.count,
    ...(job.seed !== undefined ? { seed: job.seed } : {}),
    overrides: {
      width: round64(size.width * scale),
      height: round64(size.height * scale),
      ...(removeBackground !== undefined ? { removeBackground } : {}),
      ...(job.negativePrompt?.trim() ? { extraNegative: job.negativePrompt.trim() } : {}),
    },
  })
  notes.push(...build.notes)
  const request: StudioGenerateRequest = { ...build.request }
  if (initImage) request.initImage = initImage
  if (reference) request.reference = reference
  return { request, gameAsset: { build, tileable: !!assetType.tileable }, notes }
}
