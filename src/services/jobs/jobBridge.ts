/**
 * Job folder: the round trip between the main process and the app window.
 *
 * main sends 'jobs:run' with a JobRunPayload; the window runs it through the Generate
 * panel's session and answers on 'jobs:result' with the same requestId. Whatever comes back
 * is reduced to the JobRunOutcome shape before the queue sees it.
 */
import { randomUUID } from 'node:crypto'
import type { JobOutputImage, JobRunOutcome, JobRunPayload } from '../../shared/jobs'
import { STUDIO_ERROR_CODES, type StudioModelFamily } from '../../shared/studio'

export interface JobRunTarget {
  send: (channel: 'jobs:run', payload: JobRunPayload) => void
}

const FAMILIES: readonly StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']
const str = (value: unknown, max: number): string | undefined => (typeof value === 'string' ? value.slice(0, max) : undefined)
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/** Keeps only the fields of a JobRunOutcome, with the right types. Anything else is an error outcome. */
export function sanitizeOutcome(raw: unknown): JobRunOutcome {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  if (o.ok !== true) {
    const errorCode = STUDIO_ERROR_CODES.find(code => code === o.errorCode)
    return { ok: false, error: str(o.error, 4000) || 'The job failed without an error message.', ...(errorCode ? { errorCode } : {}) }
  }
  const images: JobOutputImage[] = (Array.isArray(o.images) ? o.images : []).slice(0, 4).flatMap(item => {
    const i = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
    const url = str(i.url, 64 * 1024 * 1024)
    const width = num(i.width)
    const height = num(i.height)
    if (!url || width === undefined || height === undefined) return []
    const image: JobOutputImage = { url, width, height }
    const seed = num(i.seed)
    if (seed !== undefined) image.seed = seed
    const galleryId = str(i.galleryId, 200)
    if (galleryId) image.galleryId = galleryId
    const localPath = str(i.localPath, 2000)
    if (localPath) image.localPath = localPath
    return [image]
  })
  if (images.length === 0) return { ok: false, error: 'The job finished without an image.' }
  const model = FAMILIES.find(f => f === o.model)
  const inc = (typeof o.incomplete === 'object' && o.incomplete !== null ? o.incomplete : null) as Record<string, unknown> | null
  const missing = num(inc?.missing)
  const total = num(inc?.total)
  const incomplete =
    inc?.errorCode === 'comfy-restarted' && missing !== undefined && total !== undefined && Number.isInteger(missing) && Number.isInteger(total) && missing >= 1 && missing <= 4 && total >= missing && total <= 4
      ? { missing, total, errorCode: 'comfy-restarted' as const }
      : undefined
  return {
    ok: true,
    images,
    prompt: str(o.prompt, 20000) ?? '',
    ...(str(o.negativePrompt, 20000) ? { negativePrompt: str(o.negativePrompt, 20000) } : {}),
    ...(model ? { model } : {}),
    ...(str(o.checkpoint, 500) ? { checkpoint: str(o.checkpoint, 500) } : {}),
    warnings: (Array.isArray(o.warnings) ? o.warnings : []).flatMap(w => (typeof w === 'string' ? [w.slice(0, 2000)] : [])).slice(0, 50),
    durationMs: num(o.durationMs) ?? 0,
    ...(incomplete ? { incomplete } : {}),
  }
}

export class JobBridge {
  private pending = new Map<string, (outcome: JobRunOutcome) => void>()

  constructor(
    private readonly target: () => JobRunTarget | null,
    private readonly newId: () => string = randomUUID
  ) {}

  /** Sends the job to the window and waits for its answer. */
  run(payload: Omit<JobRunPayload, 'requestId'>): Promise<JobRunOutcome> {
    const target = this.target()
    if (!target) return Promise.resolve({ ok: false, error: 'The ForgeUI window is not open.' })
    const requestId = this.newId()
    return new Promise(resolve => {
      this.pending.set(requestId, resolve)
      try {
        target.send('jobs:run', { ...payload, requestId })
      } catch (err) {
        this.pending.delete(requestId)
        resolve({ ok: false, error: `Could not reach the ForgeUI window: ${err instanceof Error ? err.message : String(err)}` })
      }
    })
  }

  /** An answer from the window. Unknown or repeated request ids are ignored. */
  settle(requestId: unknown, outcome: unknown): boolean {
    if (typeof requestId !== 'string') return false
    const resolve = this.pending.get(requestId)
    if (!resolve) return false
    this.pending.delete(requestId)
    resolve(sanitizeOutcome(outcome))
    return true
  }

  /** The window reloaded or closed: every job it was running has failed. */
  failAll(error: string): void {
    const waiting = [...this.pending.values()]
    this.pending.clear()
    for (const resolve of waiting) resolve({ ok: false, error })
  }

  get size(): number {
    return this.pending.size
  }
}
