/**
 * Generate tab — session state that must outlive the panel.
 *
 * The right sidebar unmounts the Generate tab when another tab is opened, and an Ultra
 * batch can run for minutes. Keeping the prompt, the in-flight generation and its results
 * here means switching tabs neither loses the batch nor skips saving it to the gallery.
 */
import { create } from 'zustand'
import type { StudioErrorCode, StudioGenerateRequest, StudioGenerateResult, StudioImage, StudioIncomplete, StudioQuality } from '../../../../shared/studio'
import type { GenerationProgress } from '../../../types/global'
import { getStudioStyle } from '../../../../services/ai/StudioStyles'
import { useGalleryStore } from '../../../stores/galleryStore'
import { galleryDeviceSize } from './studioOptions'
import { trackModelLoading } from './modelLoading'

export type SaveState = 'saving' | 'saved' | 'unsaved'

export interface RunImage {
  url: string
  /** Absent for images that did not come from a seeded generation (e.g. an upscaled file). */
  seed?: number
  width: number
  height: number
  saveState: SaveState
  /** The gallery's cached copy on disk, once saved. Previews and downloads prefer it. */
  localPath?: string
  /** The gallery record, once saved. */
  galleryId?: string
}

export interface StudioRun {
  id: string
  /** The request that was sent — reused for "variations". */
  request?: StudioGenerateRequest
  result?: StudioGenerateResult
  images: RunImage[]
  /** Short heading override (used for upscales). */
  label?: string
  durationMs?: number
  /** Set when the run came from the job folder. */
  jobId?: string
  /** The logical run this belongs to; a retry after a restart shares it. Not part of `request`. */
  resumeKey?: string
}

export interface GenerateOptions {
  /** Marks the run as coming from the job folder. */
  jobId?: string
  /** Which try of the job this is (1, or 2 after ComfyUI restarted). */
  jobAttempt?: number
  /**
   * Runs on the engine's images before they are shown and saved (game asset clean-up).
   * Returns the images to keep, plus any warnings to add to the run.
   */
  transformImages?: (images: StudioImage[], result: StudioGenerateResult) => Promise<{ images: StudioImage[]; warnings: string[] }>
}

/** What a generate() call produced. The run is null when nothing came back. */
export interface GenerateOutcome {
  run: StudioRun | null
  error?: string
  errorCode?: StudioErrorCode
  cancelled?: boolean
  /** A ComfyUI restart cut the batch short: `run` has the images that came back. */
  incomplete?: StudioIncomplete
}

/** A job-folder run that ComfyUI going away cut off. `partial`: some images came back, the rest are missing. */
export interface FailedJob {
  id: string
  attempt: number
  partial?: boolean
}

/** Errors the user can fix by running the same request again once ComfyUI is back. */
const RETRYABLE: ReadonlySet<StudioErrorCode> = new Set(['comfy-restarted', 'comfy-offline'])

const MAX_RUNS = 20
let runCounter = 0
const nextRunId = () => `run-${Date.now()}-${++runCounter}`

interface StudioSessionState {
  prompt: string
  negativePrompt: string
  runs: StudioRun[]
  isGenerating: boolean
  startedAt: number | null
  /** Identifies the generation the UI is waiting on; 0 when idle or cancelled. */
  activeToken: number
  activeRequest: StudioGenerateRequest | null
  progress: GenerationProgress | null
  error: string | null
  /** What kind of failure `error` is, when the engine said. */
  errorCode: StudioErrorCode | null
  /** The request behind a failure that Retry can run again; null when Retry does not apply. */
  retryRequest: StudioGenerateRequest | null
  /** Set when the failed run came from the job folder: the job folder retries it, not the panel. */
  failedJob: FailedJob | null
  /** When the running generation started loading a model; null outside a loading phase. */
  loadingSince: number | null
  notice: string | null

  setPrompt: (prompt: string) => void
  setNegativePrompt: (negativePrompt: string) => void
  setProgress: (progress: GenerationProgress | null) => void
  dismissError: () => void
  /** Runs the failed request again (after ComfyUI restarted or was offline). */
  retry: () => Promise<GenerateOutcome | null>
  generate: (request: StudioGenerateRequest, options?: GenerateOptions) => Promise<GenerateOutcome>
  cancel: () => void
  saveImage: (runId: string, index: number) => Promise<void>
  addUpscaledImage: (image: { url: string; width: number; height: number; prompt: string; scale: number }) => Promise<void>
  /** Empties the panel's result list. Never touches the gallery or files on disk. */
  clearRuns: () => void
  reset: () => void
}

const initialState = {
  prompt: '',
  negativePrompt: '',
  runs: [] as StudioRun[],
  isGenerating: false,
  startedAt: null as number | null,
  activeToken: 0,
  activeRequest: null as StudioGenerateRequest | null,
  progress: null as GenerationProgress | null,
  error: null as string | null,
  errorCode: null as StudioErrorCode | null,
  retryRequest: null as StudioGenerateRequest | null,
  failedJob: null as FailedJob | null,
  loadingSince: null as number | null,
  notice: null as string | null,
}

const clearedFailure = { error: null, errorCode: null, retryRequest: null, failedJob: null }

let tokenCounter = 0

/** Seed, model and style have no dedicated gallery columns, so they travel as tags. */
function galleryTags(run: StudioRun, image: RunImage): string[] {
  const tags: string[] = []
  if (image.seed !== undefined) tags.push(`seed:${image.seed}`)
  if (run.result?.model) tags.push(`model:${run.result.model}`)
  if (run.result?.checkpoint) tags.push(`checkpoint:${run.result.checkpoint}`)
  if (run.request?.styleId) tags.push(`style:${run.request.styleId}`)
  const quality: StudioQuality | undefined = run.request?.quality
  if (quality) tags.push(`quality:${quality}`)
  return tags
}

/** Saves the image to the gallery. Returns null on failure, else the record id and where the gallery cached the file (if it did). */
async function saveToGallery(run: StudioRun, image: RunImage, promptOverride?: string): Promise<{ id: string; localPath?: string } | null> {
  const gallery = useGalleryStore.getState()
  const record = await gallery.addImage({
    prompt: promptOverride ?? run.request?.prompt ?? '',
    negativePrompt: run.request?.negativePrompt ?? '',
    provider: 'comfyui',
    mode: getStudioStyle(run.request?.styleId)?.id === 'ui-mockup' ? 'ui-design' : 'creative',
    deviceSize: galleryDeviceSize(image.width, image.height),
    width: image.width,
    height: image.height,
    imageUrl: image.url,
    cost: null,
  })
  if (!record) return null
  const tags = galleryTags(run, image)
  if (tags.length > 0) await gallery.updateImage(record.id, { tags })
  return { id: record.id, localPath: record.localPath || undefined }
}

export const useStudioSession = create<StudioSessionState>((set, get) => {
  const setSaveState = (runId: string, index: number, saveState: SaveState, saved?: { id: string; localPath?: string } | null) =>
    set(state => ({
      runs: state.runs.map(run =>
        run.id === runId
          ? {
              ...run,
              images: run.images.map((img, i) =>
                i === index
                  ? { ...img, saveState, ...(saved?.localPath ? { localPath: saved.localPath } : {}), ...(saved?.id ? { galleryId: saved.id } : {}) }
                  : img
              ),
            }
          : run
      ),
    }))

  const saveOne = async (runId: string, index: number, promptOverride?: string) => {
    const run = get().runs.find(r => r.id === runId)
    const image = run?.images[index]
    if (!run || !image || image.saveState === 'saved') return
    setSaveState(runId, index, 'saving')
    let saved: { id: string; localPath?: string } | null = null
    try {
      saved = await saveToGallery(run, image, promptOverride)
    } catch (err) {
      console.error('[Generate] Failed to save image to gallery:', err)
    }
    setSaveState(runId, index, saved ? 'saved' : 'unsaved', saved)
  }

  /** Caches a saved image whose download failed (ComfyUI was down), and records where it went. */
  const recacheOne = async (runId: string, index: number) => {
    const image = get().runs.find(r => r.id === runId)?.images[index]
    if (!image?.galleryId || image.localPath || image.saveState !== 'saved') return
    try {
      const cached = await window.forgeAPI?.gallery?.cacheImage?.(image.url, image.galleryId)
      if (!cached?.localPath) return
      await useGalleryStore.getState().updateImage(image.galleryId, { localPath: cached.localPath, thumbnailPath: cached.thumbnailPath })
      setSaveState(runId, index, 'saved', { id: image.galleryId, localPath: cached.localPath })
    } catch (err) {
      console.error('[Generate] Failed to cache an earlier image:', err)
    }
  }

  /**
   * An image that finished just before ComfyUI restarted could not be downloaded while it was
   * down: the gallery record has no local copy (or the save failed). Once a retry of the same
   * run has come back, ComfyUI is up again, so finish those saves.
   */
  const saveEarlierImages = async (exceptRunId: string, resumeKey: string) => {
    for (const earlier of get().runs) {
      if (earlier.id === exceptRunId || earlier.resumeKey !== resumeKey) continue
      for (let i = 0; i < earlier.images.length; i++) {
        if (earlier.images[i].saveState === 'unsaved') await saveOne(earlier.id, i)
        else await recacheOne(earlier.id, i)
      }
    }
  }

  const addRun = (run: StudioRun) => set(state => ({ runs: [run, ...state.runs].slice(0, MAX_RUNS) }))

  return {
    ...initialState,

    setPrompt: prompt => set({ prompt }),
    setNegativePrompt: negativePrompt => set({ negativePrompt }),
    setProgress: progress => {
      if (!get().isGenerating) return
      set({ progress, loadingSince: trackModelLoading(get().loadingSince, progress, Date.now()) })
    },
    dismissError: () => set({ ...clearedFailure, notice: null }),

    retry: async () => {
      const request = get().retryRequest
      if (!request || get().isGenerating) return null
      return get().generate(request)
    },

    generate: async (request, options = {}) => {
      if (get().isGenerating) return { run: null, error: 'Another generation is running.' }
      const api = window.forgeAPI?.comfyui
      const token = ++tokenCounter
      const startedAt = Date.now()
      set({ isGenerating: true, startedAt, activeToken: token, activeRequest: request, progress: null, loadingSince: null, ...clearedFailure, notice: null })

      // One key per logical run, kept across retries: a job's retry and the panel's Retry reuse it,
      // so the engine can collect images ComfyUI finished before it went away.
      const resumeKey = request.resumeKey ?? (options.jobId ? `job:${options.jobId}` : `run:${startedAt}-${token}`)
      let sent: StudioGenerateRequest = { ...request, resumeKey }
      let result: StudioGenerateResult
      try {
        if (!api?.generateStudio) throw new Error('The generation engine is not available in this window.')
        // The engine takes a data URL or a file in ComfyUI's input folder; a previous result is neither.
        if (sent.initImage && !/^data:/i.test(sent.initImage.image) && /^https?:/i.test(sent.initImage.image)) {
          const dataUrl = await api.fetchImageAsDataUrl?.(sent.initImage.image)
          if (!dataUrl) throw new Error('Could not load the source image for image-to-image. It may no longer exist in ComfyUI.')
          sent = { ...sent, initImage: { ...sent.initImage, image: dataUrl } }
        }
        result = await api.generateStudio(sent)
      } catch (err) {
        result = { success: false, images: [], error: err instanceof Error ? err.message : String(err) }
      }

      let images = Array.isArray(result?.images) ? result.images : []
      if (images.length > 0 && options.transformImages) {
        try {
          const transformed = await options.transformImages(images, result)
          images = transformed.images
          if (transformed.warnings.length) result = { ...result, warnings: [...(result.warnings ?? []), ...transformed.warnings] }
          if (images.length === 0) result = { ...result, success: false, error: transformed.warnings[0] ?? 'The clean-up step produced no image.' }
        } catch (err) {
          images = []
          result = { ...result, success: false, error: `The clean-up step failed: ${err instanceof Error ? err.message : String(err)}` }
        }
      }

      // A cancelled generation no longer owns the UI, but images that finished before
      // the cancel are still real results and are kept.
      const stillActive = get().activeToken === token

      if (images.length > 0) {
        // Variations of this run are new runs: they must not carry its resume key.
        const { resumeKey: _resumeKey, ...runRequest } = sent
        const run: StudioRun = {
          id: nextRunId(),
          request: runRequest,
          result,
          images: images.map(img => ({ url: img.url, seed: img.seed, width: img.width, height: img.height, saveState: 'unsaved' as SaveState })),
          durationMs: Date.now() - startedAt,
          ...(options.jobId ? { jobId: options.jobId } : {}),
          resumeKey,
        }
        addRun(run)
        // A restart cut the batch short: keep what came back and offer the rest. Retry (or the
        // job's automatic retry) reuses the resume key, so only the missing images are generated.
        const incomplete = result.incomplete
        const partial = incomplete
          ? {
              error: `${incomplete.missing} of ${incomplete.total} images are missing.${options.jobId ? '' : ' Retry generates only those.'}`,
              errorCode: incomplete.errorCode,
              retryRequest: options.jobId ? null : { ...request, resumeKey },
              failedJob: options.jobId ? { id: options.jobId, attempt: options.jobAttempt ?? 1, partial: true } : null,
            }
          : {}
        if (stillActive) set({ isGenerating: false, startedAt: null, activeToken: 0, activeRequest: null, progress: null, loadingSince: null, ...partial })
        for (let i = 0; i < run.images.length; i++) await saveOne(run.id, i)
        // ComfyUI is back: finish saving images of this run's earlier tries.
        if (request.resumeKey || (options.jobAttempt ?? 1) > 1) await saveEarlierImages(run.id, resumeKey)
        return { run: get().runs.find(r => r.id === run.id) ?? run, ...(incomplete ? { incomplete } : {}) }
      }

      const error = result?.error || 'ComfyUI produced no image.'
      const errorCode = result?.errorCode
      if (stillActive) {
        set({
          isGenerating: false,
          startedAt: null,
          activeToken: 0,
          activeRequest: null,
          progress: null,
          loadingSince: null,
          error,
          errorCode: errorCode ?? null,
          // A job's retry belongs to the job folder; a second, manual run would duplicate it.
          retryRequest: errorCode && RETRYABLE.has(errorCode) && !options.jobId ? { ...request, resumeKey } : null,
          failedJob: options.jobId ? { id: options.jobId, attempt: options.jobAttempt ?? 1 } : null,
        })
        return { run: null, error, ...(errorCode ? { errorCode } : {}) }
      }
      return { run: null, error: 'The generation was cancelled.', cancelled: true }
    },

    cancel: () => {
      if (!get().isGenerating) return
      set({ isGenerating: false, startedAt: null, activeToken: 0, activeRequest: null, progress: null, loadingSince: null, notice: 'Generation cancelled.' })
      // Cancels only this engine's own jobs; anything else in ComfyUI's queue (e.g. a video) keeps running.
      void Promise.resolve(window.forgeAPI?.comfyui?.cancelStudio?.()).catch(err => {
        console.error('[Generate] Failed to cancel in ComfyUI:', err)
      })
    },

    saveImage: (runId, index) => saveOne(runId, index),

    addUpscaledImage: async image => {
      const run: StudioRun = {
        id: nextRunId(),
        label: `Upscaled ${image.scale}×`,
        images: [{ url: image.url, width: image.width, height: image.height, saveState: 'unsaved' }],
      }
      addRun(run)
      await saveOne(run.id, 0, image.prompt ? `${image.prompt} (${image.scale}x upscaled)` : `Upscaled image (${image.scale}x)`)
    },

    clearRuns: () => set({ runs: [] }),

    reset: () => set({ ...initialState, runs: [] }),
  }
})
