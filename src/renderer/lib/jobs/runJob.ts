/**
 * Job folder: runs one job in the app window, through the Generate panel's session.
 *
 * The job waits for any generation the user started, then runs exactly like a click on
 * Generate: same engine call, same gallery save, and the run appears in the panel's results.
 * gameAsset jobs also get the Game Asset Studio's clean-up (background removal, pixel grid,
 * palette) before the images are shown and saved.
 */
import type { JobRunOutcome, JobRunPayload } from '../../../shared/jobs'
import type { StudioImage } from '../../../shared/studio'
import { useStudioSession } from '../../components/ai/generate/studioSession'
import type { StudioCaps } from '../../components/ai/generate/studioOptions'
import {
  controlsFromRecipe,
  effectiveExportScale,
  processAsset,
} from '../../components/gameassets/studioRecipe'
import { kebab, renderExportImage } from '../../components/gameassets/exportFiles'
import { loadPixelImage, pixelImageToDataUrl } from '../gameassets'
import { buildJobRequest, type JobBuild } from './buildJobRequest'

/** Resolves once the panel is not generating (a user's own run finishes first). */
export function waitForPanelIdle(): Promise<void> {
  if (!useStudioSession.getState().isGenerating) return Promise.resolve()
  return new Promise(resolve => {
    const unsubscribe = useStudioSession.subscribe(state => {
      if (!state.isGenerating) {
        unsubscribe()
        resolve()
      }
    })
  })
}

/** The Game Asset Studio's default clean-up, applied to each generated image. */
function gameAssetTransform(gameAsset: NonNullable<JobBuild['gameAsset']>, subject: string) {
  return async (images: StudioImage[]): Promise<{ images: StudioImage[]; warnings: string[] }> => {
    const api = window.forgeAPI?.comfyui
    const out: StudioImage[] = []
    const warnings: string[] = []
    const { build, tileable } = gameAsset
    for (const [i, image] of images.entries()) {
      try {
        // ComfyUI refuses cross-site image loads from the window, so read it through the main process.
        const dataUrl = /^https?:/i.test(image.url) ? await api?.fetchImageAsDataUrl?.(image.url) : image.url
        if (!dataUrl) throw new Error('could not read the image from ComfyUI')
        const raw = await loadPixelImage(dataUrl)
        const controls = controlsFromRecipe(build.postProcess, build.sheet)
        const processed = processAsset(raw, build.postProcess, controls, {
          sheet: build.sheet,
          tileable,
          name: kebab(subject, 24) || 'frame',
        })
        const scale = effectiveExportScale(controls, processed.width, processed.height)
        const final = renderExportImage(processed.image, scale).image
        out.push({ url: pixelImageToDataUrl(final), seed: image.seed, width: final.width, height: final.height })
        for (const w of processed.warnings) warnings.push(images.length > 1 ? `Image ${i + 1}: ${w}` : w)
      } catch (err) {
        warnings.push(`Image ${i + 1} could not be cleaned up: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    return { images: out, warnings }
  }
}

export async function runJobInPanel(
  payload: Pick<JobRunPayload, 'job' | 'initImageDataUrl' | 'referenceImageDataUrl'> & { attempt?: number }
): Promise<JobRunOutcome> {
  const { job, initImageDataUrl, referenceImageDataUrl, attempt } = payload
  try {
    await waitForPanelIdle()

    let capabilities: StudioCaps | null = null
    try {
      capabilities = ((await window.forgeAPI?.comfyui?.getStudioCapabilities?.()) as StudioCaps | undefined) ?? null
    } catch {
      capabilities = null
    }

    const built = buildJobRequest(job, capabilities, initImageDataUrl, referenceImageDataUrl)
    // The user may have started a generation while capabilities loaded.
    while (useStudioSession.getState().isGenerating) await waitForPanelIdle()

    const outcome = await useStudioSession.getState().generate(built.request, {
      jobId: job.id,
      jobAttempt: attempt ?? 1,
      ...(built.gameAsset ? { transformImages: gameAssetTransform(built.gameAsset, job.prompt) } : {}),
    })
    const run = outcome.run
    if (!run) {
      if (outcome.cancelled) return { ok: false, error: 'The job was cancelled in ForgeUI.' }
      return { ok: false, error: outcome.error ?? 'ComfyUI produced no image.', ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}) }
    }

    return {
      ok: true,
      images: run.images.map(img => ({
        url: img.url,
        width: img.width,
        height: img.height,
        ...(img.seed !== undefined ? { seed: img.seed } : {}),
        ...(img.galleryId ? { galleryId: img.galleryId } : {}),
        ...(img.localPath ? { localPath: img.localPath } : {}),
      })),
      prompt: run.result?.positive ?? built.request.prompt,
      ...(run.result?.negative ? { negativePrompt: run.result.negative } : {}),
      ...(run.result?.model ? { model: run.result.model } : {}),
      ...(run.result?.checkpoint ? { checkpoint: run.result.checkpoint } : {}),
      warnings: [...built.notes, ...(run.result?.warnings ?? [])],
      durationMs: run.durationMs ?? 0,
      // A restart cut the batch short: the job folder generates the rest once ComfyUI is back.
      ...(outcome.incomplete ? { incomplete: outcome.incomplete } : {}),
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
