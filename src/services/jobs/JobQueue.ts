/**
 * Job folder: watches Documents\ForgeUI\jobs\inbox\ and runs one job at a time.
 *
 *   inbox\<anything>.json   a job (see jobs\README.md); every other file is ignored
 *   done\<id>\              <outName or id>_<n>.png (or .mp4 + _poster.png for a video job),
 *                           result.json and the job file
 *   failed\<id>.json        the job as written, plus an "error" field
 *
 * The queue only decides what runs and where files go. The generation itself is done by
 * `run`, which main.ts wires to the app window, so a job takes the same path as the
 * Generate panel and shows up in its results and in the Gallery.
 *
 * Safety: only regular .json files directly inside the inbox are read, with JSON.parse,
 * never executed or required. An init image is read only from inside the jobs folder or
 * ForgeUI's images folder (resolveAllowedPath, the same guard as local-file:).
 */
import fs from 'node:fs'
import path from 'node:path'
import { resolveAllowedPath } from '../files/localFileProtocol'
import { fallbackJobName, isSafeJobName, validateJob } from './jobSchema'
import { buildJobReadme, JOB_README_MARKER } from './jobReadme'
import {
  isVideoJob,
  JOB_MAX_FILE_BYTES,
  type JobFolderStatus,
  type JobOutputImage,
  type JobRunOutcome,
  type JobRunPayload,
  type JobSpec,
  type VideoJobOutcome,
  type VideoJobSpec,
} from '../../shared/jobs'

export interface JobPaths {
  root: string
  inbox: string
  done: string
  failed: string
}

export function jobPaths(documents: string): JobPaths {
  const root = path.join(documents, 'ForgeUI', 'jobs')
  return { root, inbox: path.join(root, 'inbox'), done: path.join(root, 'done'), failed: path.join(root, 'failed') }
}

/** Creates inbox, done and failed, and writes README.md unless the user has replaced it. */
export function ensureJobFolders(paths: JobPaths): void {
  for (const dir of [paths.inbox, paths.done, paths.failed]) fs.mkdirSync(dir, { recursive: true })
  const readmePath = path.join(paths.root, 'README.md')
  const readme = buildJobReadme(paths)
  let current: string | null = null
  try {
    current = fs.readFileSync(readmePath, 'utf8')
  } catch {
    current = null
  }
  // A README without the marker was edited by someone; leave it alone.
  if (current === null || (current.startsWith(JOB_README_MARKER) && current !== readme)) fs.writeFileSync(readmePath, readme)
}

/** Errors that mean ComfyUI went away (restart, crash, dropped connection), not that the job is bad. */
export function isComfyRestartError(message: string): boolean {
  return /disappeared from the ComfyUI queue|ComfyUI restarted|ECONNREFUSED|ECONNRESET|socket hang up|fetch failed|Could not reach ComfyUI|connection (was )?(lost|closed|refused|dropped)/i.test(
    message
  )
}

const INIT_IMAGE_MAX_BYTES = 32 * 1024 * 1024
/** An image read back from ComfyUI for the done folder; a 2048x2048 PNG is well under this. */
const OUTPUT_IMAGE_MAX_BYTES = 64 * 1024 * 1024

/** Image type from the first bytes; the extension is not trusted. */
export function sniffImageType(buffer: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export interface JobQueueOptions {
  paths: JobPaths
  /** Where initImagePath may point: the jobs folder and ForgeUI's images folder. */
  initImageRoots: string[]
  /** Where the gallery caches images; output files are only copied from here. */
  galleryRoots: string[]
  run: (payload: Omit<JobRunPayload, 'requestId'>) => Promise<JobRunOutcome>
  /**
   * Runs a `"kind": "video"` job in the main process (VideoGenerationService), through the same
   * one-at-a-time queue. Without it, video jobs fail with a clear message.
   */
  runVideo?: (job: VideoJobSpec, initImageDataUrl: string | undefined) => Promise<VideoJobOutcome>
  /** Where the video gallery caches files; video outputs are only copied from here. */
  videoRoots?: string[]
  isComfyConnected: () => Promise<boolean>
  onStatus?: (status: JobFolderStatus) => void
  /** A job file must be this old before it is read, so a half-written file is not picked up. */
  settleMs?: number
  reconnectPollMs?: number
  /** How long to wait for ComfyUI to come back after it dropped mid-job. */
  reconnectTimeoutMs?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  log?: Pick<Console, 'log' | 'warn' | 'error'>
  /**
   * Reads an image straight from ComfyUI. Used for an image the window could not save, e.g. one
   * that finished just before ComfyUI restarted. Only loopback ComfyUI /view URLs are passed.
   */
  fetchImage?: (url: string) => Promise<Buffer | null>
}

/** A ComfyUI output URL on this machine: http://127.0.0.1:<port>/view?... (or localhost). */
export function isLocalComfyViewUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) && u.pathname === '/view' && !u.username && !u.password
  } catch {
    return false
  }
}

type InboxEntry = { name: string; mtimeMs: number; size: number }

/**
 * The first attempt's images plus what the second attempt generated for the ones a restart
 * cut off. If the second attempt failed, the first attempt's images stand and say why.
 */
export function mergeAttempts(first: Extract<JobRunOutcome, { ok: true }>, second: JobRunOutcome): Extract<JobRunOutcome, { ok: true }> {
  const missing = first.incomplete?.missing ?? 0
  if (!second.ok) {
    return { ...first, warnings: [...first.warnings, `The ${missing} missing image(s) could not be generated again: ${second.error}`] }
  }
  const { incomplete: _done, ...base } = first
  return {
    ...base,
    images: [...first.images, ...second.images].slice(0, 4),
    warnings: [...new Set([...first.warnings, ...second.warnings])],
    durationMs: first.durationMs + second.durationMs,
    ...(second.incomplete ? { incomplete: second.incomplete } : {}),
  }
}

export class JobQueue {
  private readonly o: Required<Omit<JobQueueOptions, 'onStatus' | 'runVideo'>> & Pick<JobQueueOptions, 'onStatus' | 'runVideo'>
  private watching = false
  private draining: Promise<void> | null = null
  private followUp: Promise<void> | null = null
  private queued = 0
  private running: JobFolderStatus['running'] = null
  private waitingForComfy = false
  private last: JobFolderStatus['last']
  /** Files that could not be moved out of the inbox; skipped until they change. */
  private stuck = new Set<string>()
  /** The inbox file name of the job that is running. */
  private currentFile: string | null = null
  private watcher: fs.FSWatcher | null = null
  private poller: ReturnType<typeof setInterval> | null = null
  private settleTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: JobQueueOptions) {
    this.o = {
      settleMs: 750,
      reconnectPollMs: 5000,
      reconnectTimeoutMs: 10 * 60 * 1000,
      sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
      now: () => Date.now(),
      log: console,
      fetchImage: async () => null,
      videoRoots: [],
      ...options,
    }
  }

  getStatus(): JobFolderStatus {
    return {
      watching: this.watching,
      queued: this.queued,
      running: this.running,
      waitingForComfy: this.waitingForComfy,
      folder: this.o.paths.root,
      ...(this.last ? { last: this.last } : {}),
    }
  }

  isWatching(): boolean {
    return this.watching
  }

  /** On: watch the inbox and run what is there. Off: stop picking up jobs (a running job finishes). */
  setWatching(on: boolean): JobFolderStatus {
    if (on === this.watching) return this.getStatus()
    this.watching = on
    if (on) {
      try {
        ensureJobFolders(this.o.paths)
      } catch (err) {
        this.o.log.error('[jobs] could not create the jobs folder:', err)
      }
      this.startWatcher()
      this.kick()
    } else {
      this.stopWatcher()
    }
    this.emit()
    return this.getStatus()
  }

  /** Look at the inbox soon. Safe to call often. */
  kick(): void {
    void this.drain().catch(err => this.o.log.error('[jobs] queue failed:', err))
  }

  /** Runs every ready job in the inbox, oldest first, one at a time. Resolves when the inbox is idle. */
  drain(): Promise<void> {
    if (this.draining) {
      // One more pass after the current one, however many times this is called meanwhile.
      this.refreshQueued()
      this.followUp ??= this.draining.then(() => {
        this.followUp = null
        return this.drain()
      })
      return this.followUp
    }
    // .finally runs after the assignment below even when the loop finishes synchronously.
    const draining: Promise<void> = this.drainLoop().finally(() => {
      if (this.draining === draining) this.draining = null
      this.refreshQueued()
    })
    this.draining = draining
    return draining
  }

  private async drainLoop(): Promise<void> {
    while (this.watching) {
      const next = this.nextReady()
      if (!next) break
      await this.process(next)
    }
  }

  dispose(): void {
    this.watching = false
    this.stopWatcher()
  }

  // -------------------------------------------------------------------------
  // Inbox
  // -------------------------------------------------------------------------

  private listInbox(): InboxEntry[] {
    let dirents: fs.Dirent[]
    try {
      dirents = fs.readdirSync(this.o.paths.inbox, { withFileTypes: true })
    } catch {
      return []
    }
    const entries: InboxEntry[] = []
    for (const d of dirents) {
      // Regular files only: folders, links and junctions are never followed.
      if (!d.isFile() || !/\.json$/i.test(d.name)) continue
      try {
        const stat = fs.lstatSync(path.join(this.o.paths.inbox, d.name))
        if (!stat.isFile()) continue
        const key = `${d.name}:${stat.mtimeMs}:${stat.size}`
        if (this.stuck.has(key)) continue
        entries.push({ name: d.name, mtimeMs: stat.mtimeMs, size: stat.size })
      } catch {
        // Removed between readdir and stat.
      }
    }
    return entries.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name))
  }

  /** Counts waiting job files, not the one that is running. */
  private refreshQueued(): void {
    const queued = this.listInbox().filter(e => e.name !== this.currentFile).length
    if (queued !== this.queued) {
      this.queued = queued
      this.emit()
    }
  }

  private nextReady(): InboxEntry | null {
    const entries = this.listInbox()
    if (entries.length !== this.queued) {
      this.queued = entries.length
      this.emit()
    }
    const now = this.o.now()
    // A file's mtime can be a few ms ahead of Date.now(), so 0 means "ready now".
    const ready = this.o.settleMs <= 0 ? entries[0] : entries.find(e => now - e.mtimeMs >= this.o.settleMs)
    if (!ready && entries.length && !this.settleTimer) {
      // Still being written: look again once it has settled.
      this.settleTimer = setTimeout(() => {
        this.settleTimer = null
        this.kick()
      }, this.o.settleMs)
    }
    return ready ?? null
  }

  // -------------------------------------------------------------------------
  // One job
  // -------------------------------------------------------------------------

  private async process(entry: InboxEntry): Promise<void> {
    const file = path.join(this.o.paths.inbox, entry.name)
    const inside = resolveAllowedPath(file, [this.o.paths.inbox])
    if ('error' in inside) {
      this.o.log.warn(`[jobs] skipped ${entry.name}: ${inside.error}`)
      this.stuck.add(`${entry.name}:${entry.mtimeMs}:${entry.size}`)
      return
    }

    if (entry.size > JOB_MAX_FILE_BYTES) {
      this.fail(entry, null, null, `The job file is ${entry.size} bytes; the limit is ${JOB_MAX_FILE_BYTES}.`)
      return
    }

    let text: string
    try {
      text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '')
    } catch {
      return // Gone already.
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch (err) {
      this.fail(entry, null, text, `Not valid JSON: ${err instanceof Error ? err.message : String(err)}`)
      return
    }

    const checked = validateJob(parsed)
    if (!checked.ok) {
      const rawId = (parsed as { id?: unknown } | null)?.id
      this.fail(entry, parsed, text, checked.errors.join(' '), isSafeJobName(rawId) ? rawId : undefined)
      return
    }
    const job = checked.job

    if (fs.existsSync(path.join(this.o.paths.done, job.id))) {
      this.fail(entry, parsed, text, `A job with id "${job.id}" already ran (see jobs\\done\\${job.id}). Use a new id.`, job.id)
      return
    }

    let initImageDataUrl: string | undefined
    if (job.initImagePath) {
      const image = this.readJobImage(job.initImagePath)
      if ('error' in image) {
        this.fail(entry, parsed, text, image.error, job.id)
        return
      }
      initImageDataUrl = image.dataUrl
    }
    let referenceImageDataUrl: string | undefined
    if (!isVideoJob(job) && job.referenceImagePath) {
      const image = this.readJobImage(job.referenceImagePath, 'referenceImagePath')
      if ('error' in image) {
        this.fail(entry, parsed, text, image.error, job.id)
        return
      }
      referenceImageDataUrl = image.dataUrl
    }

    this.currentFile = entry.name
    this.refreshQueued()
    if (isVideoJob(job)) {
      try {
        await this.processVideo(entry, parsed, text, job, initImageDataUrl)
      } finally {
        this.currentFile = null
        this.running = null
        this.waitingForComfy = false
        this.emit()
        this.refreshQueued()
      }
      return
    }
    try {
      const outcome = await this.runWithRetry(job, initImageDataUrl, referenceImageDataUrl)
      if (outcome === 'stopped') return // Watching was turned off while waiting; the job stays in the inbox.
      if (!outcome.result.ok) {
        this.fail(entry, parsed, text, outcome.result.error, job.id, outcome.attempts, outcome.result.errorCode)
        return
      }
      const result = await this.recoverUnsavedImages(job.id, outcome.result)
      this.finish(entry, job, result, outcome.attempts, outcome.startedAt)
    } finally {
      this.currentFile = null
      this.running = null
      this.waitingForComfy = false
      this.emit()
      this.refreshQueued()
    }
  }

  /**
   * A video job. It goes through the same one-at-a-time queue as images. Unlike an image job it
   * is not run again after ComfyUI restarted mid-run: a Wan run that crashed ComfyUI would most
   * likely crash it again and take everyone else's queued work with it. It is run again once
   * only when ComfyUI could not be reached before the video started.
   */
  private async processVideo(entry: InboxEntry, parsed: unknown, text: string, job: VideoJobSpec, initImageDataUrl: string | undefined): Promise<void> {
    if (!this.o.runVideo) {
      this.fail(entry, parsed, text, 'This ForgeUI cannot run video jobs.', job.id)
      return
    }
    const startedAt = this.o.now()
    if (!(await this.waitForComfy(Infinity))) return // Watching was turned off; the job stays in the inbox.

    let attempt = 1
    const runOnce = async (): Promise<VideoJobOutcome> => {
      this.running = { id: job.id, attempt, startedAt: this.o.now() }
      this.emit()
      try {
        return await this.o.runVideo!(job, initImageDataUrl)
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }

    let result = await runOnce()
    if (!result.ok && result.errorCode === 'comfy-offline') {
      this.o.log.warn(`[jobs] ${job.id}: ComfyUI could not be reached before the video started (${result.error}); trying again once it is back.`)
      const back = await this.waitForComfy(this.o.reconnectTimeoutMs)
      if (!back && !this.watching) return
      if (back) {
        attempt++
        result = await runOnce()
      }
    }

    if (!result.ok) {
      this.fail(entry, parsed, text, result.error, job.id, attempt, result.errorCode)
      return
    }
    this.finishVideo(entry, job, result, attempt, startedAt)
  }

  private finishVideo(entry: InboxEntry, job: VideoJobSpec, result: Extract<VideoJobOutcome, { ok: true }>, attempts: number, startedAt: number): void {
    const dir = path.join(this.o.paths.done, job.id)
    try {
      fs.mkdirSync(dir) // Not recursive: an existing folder is never written into.
    } catch (err) {
      this.fail(entry, null, null, `Could not create jobs\\done\\${job.id}: ${err instanceof Error ? err.message : String(err)}`, job.id, attempts)
      return
    }

    const base = job.outName ?? job.id
    const files: string[] = []
    const warnings = [...result.warnings]

    const copyIn = (source: string, name: string, what: string): boolean => {
      const allowed = resolveAllowedPath(source, this.o.videoRoots)
      if ('error' in allowed) {
        warnings.push(`The ${what} was not copied: it is not in ForgeUI's video folder.`)
        return false
      }
      try {
        fs.copyFileSync(allowed.path, path.join(dir, name), fs.constants.COPYFILE_EXCL)
        files.push(name)
        return true
      } catch (err) {
        warnings.push(`The ${what} was not copied: ${err instanceof Error ? err.message : String(err)}`)
        return false
      }
    }

    const videoName = `${base}.mp4`
    const videoOk = copyIn(result.videoPath, videoName, 'video')
    if (result.posterPath) copyIn(result.posterPath, `${base}_poster.png`, 'poster image')
    else warnings.push('No poster image: ffmpeg could not read the first frame (is ffmpeg on PATH?).')

    const report = {
      id: job.id,
      kind: 'video',
      status: videoOk ? 'done' : 'failed',
      model: result.model,
      prompt: result.prompt,
      ...(result.negativePrompt ? { negativePrompt: result.negativePrompt } : {}),
      seed: result.seed ?? null,
      size: { width: result.width, height: result.height },
      frames: result.frames,
      fps: result.fps,
      steps: result.steps,
      seconds: Math.round((result.frames / result.fps) * 100) / 100,
      durationMs: result.durationMs,
      totalMs: this.o.now() - startedAt,
      attempts,
      galleryId: result.galleryId,
      files,
      warnings,
      finishedAt: new Date(this.o.now()).toISOString(),
      job,
    }
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(report, null, 2))

    if (!videoOk) {
      this.fail(entry, null, null, `The video was generated but could not be written to jobs\\done\\${job.id}. ${warnings.join(' ')}`, job.id, attempts)
      return
    }
    const jobFileName = entry.name.toLowerCase() === 'result.json' ? 'job.json' : entry.name
    this.moveOut(entry, path.join(dir, jobFileName))
    this.last = { id: job.id, ok: true, at: this.o.now() }
    this.o.log.log(`[jobs] ${job.id}: done, ${videoName} in ${dir}`)
  }

  private readJobImage(requested: string, field: 'initImagePath' | 'referenceImagePath' = 'initImagePath'): { dataUrl: string } | { error: string } {
    const absolute = path.isAbsolute(requested) ? requested : path.resolve(this.o.paths.root, requested)
    const allowed = resolveAllowedPath(absolute, this.o.initImageRoots)
    const where = `inside ${this.o.initImageRoots.join(' or ')}`
    if ('error' in allowed) return { error: `${field} must be ${where}; "${requested}" is not.` }
    let stat: fs.Stats
    try {
      stat = fs.statSync(allowed.path)
    } catch {
      return { error: `${field}: "${requested}" does not exist.` }
    }
    if (!stat.isFile()) return { error: `${field}: "${requested}" is not a file.` }
    if (stat.size > INIT_IMAGE_MAX_BYTES) return { error: `${field}: the image is larger than ${INIT_IMAGE_MAX_BYTES / 1024 / 1024} MB.` }
    const buffer = fs.readFileSync(allowed.path)
    const type = sniffImageType(buffer)
    if (!type) return { error: `${field}: "${requested}" is not a PNG, JPEG or WebP image.` }
    return { dataUrl: `data:${type};base64,${buffer.toString('base64')}` }
  }

  private async runWithRetry(
    job: JobSpec,
    initImageDataUrl: string | undefined,
    referenceImageDataUrl?: string
  ): Promise<{ result: JobRunOutcome; attempts: number; startedAt: number } | 'stopped'> {
    const startedAt = this.o.now()
    // Waiting for ComfyUI to start is not a retry: the job has not run yet.
    if (!(await this.waitForComfy(Infinity))) return 'stopped'

    let attempt = 1
    const runOnce = async (): Promise<JobRunOutcome> => {
      this.running = { id: job.id, attempt, startedAt: this.o.now() }
      this.emit()
      try {
        return await this.o.run({
          job,
          attempt,
          ...(initImageDataUrl ? { initImageDataUrl } : {}),
          ...(referenceImageDataUrl ? { referenceImageDataUrl } : {}),
        })
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
    for (;;) {
      const result = await runOnce()

      // A restart cut the batch short. Keep what came back, and once ComfyUI is back run the job
      // again: the window reuses the job's resume key, so only the missing images are generated.
      if (result.ok && result.incomplete && attempt < 2) {
        const { missing, total } = result.incomplete
        this.o.log.warn(`[jobs] ${job.id}: ComfyUI restarted mid-batch; ${missing} of ${total} image(s) missing. Generating them once it is back.`)
        const back = await this.waitForComfy(this.o.reconnectTimeoutMs)
        if (!back) {
          const why = this.watching
            ? `ComfyUI did not come back within ${Math.round(this.o.reconnectTimeoutMs / 60000)} min`
            : 'watching the job folder was turned off'
          return { result: { ...result, warnings: [...result.warnings, `The ${missing} missing image(s) were not generated: ${why}.`] }, attempts: attempt, startedAt }
        }
        attempt++
        return { result: mergeAttempts(result, await runOnce()), attempts: attempt, startedAt }
      }

      if (result.ok || attempt >= 2) return { result, attempts: attempt, startedAt }

      // Out of memory is not a dropped connection: running it again would fail the same way.
      const code = result.errorCode
      const dropped =
        code === 'comfy-restarted' ||
        code === 'comfy-offline' ||
        (code !== 'out-of-memory' && (isComfyRestartError(result.error) || !(await this.safeIsConnected())))
      if (!dropped) return { result, attempts: attempt, startedAt }

      this.o.log.warn(`[jobs] ${job.id}: ComfyUI dropped during the job (${result.error}); retrying once it is back.`)
      const back = await this.waitForComfy(this.o.reconnectTimeoutMs)
      if (back === false && !this.watching) return 'stopped'
      if (!back) {
        const minutes = Math.round(this.o.reconnectTimeoutMs / 60000)
        return {
          result: {
            ok: false,
            error: `ComfyUI restarted during this job and did not come back within ${minutes} min. First error: ${result.error}`,
            errorCode: 'comfy-restarted',
          },
          attempts: attempt,
          startedAt,
        }
      }
      attempt++
    }
  }

  private async safeIsConnected(): Promise<boolean> {
    try {
      return await this.o.isComfyConnected()
    } catch {
      return false
    }
  }

  /** true once ComfyUI answers; false on timeout or when watching is turned off. */
  private async waitForComfy(timeoutMs: number): Promise<boolean> {
    const until = this.o.now() + timeoutMs
    let first = true
    for (;;) {
      if (!this.watching) return false
      if (await this.safeIsConnected()) {
        if (this.waitingForComfy) {
          this.waitingForComfy = false
          this.emit()
        }
        return true
      }
      if (first) {
        this.waitingForComfy = true
        this.emit()
        first = false
      }
      if (this.o.now() >= until) return false
      await this.o.sleep(this.o.reconnectPollMs)
    }
  }

  // -------------------------------------------------------------------------
  // Results
  // -------------------------------------------------------------------------

  /**
   * An image the window could not save (ComfyUI went away before it could be downloaded) is read
   * again from ComfyUI, now that it is back, so the done folder still gets it.
   */
  private async recoverUnsavedImages(id: string, result: Extract<JobRunOutcome, { ok: true }>): Promise<Extract<JobRunOutcome, { ok: true }>> {
    const images: JobOutputImage[] = []
    for (const image of result.images) {
      if (this.hasLocalCopy(image) || image.url.startsWith('data:') || !isLocalComfyViewUrl(image.url)) {
        images.push(image)
        continue
      }
      let buffer: Buffer | null = null
      try {
        buffer = await this.o.fetchImage(image.url)
      } catch (err) {
        this.o.log.warn(`[jobs] ${id}: could not read an unsaved image from ComfyUI:`, err)
      }
      if (buffer && buffer.length <= OUTPUT_IMAGE_MAX_BYTES && sniffImageType(buffer) === 'image/png') {
        this.o.log.log(`[jobs] ${id}: read an image the gallery did not keep from ComfyUI.`)
        images.push({ ...image, url: `data:image/png;base64,${buffer.toString('base64')}` })
      } else {
        images.push(image)
      }
    }
    return { ...result, images }
  }

  private hasLocalCopy(image: JobOutputImage): boolean {
    if (!image.localPath) return false
    const allowed = resolveAllowedPath(image.localPath, this.o.galleryRoots)
    return !('error' in allowed) && fs.existsSync(allowed.path)
  }

  private finish(entry: InboxEntry, job: JobSpec, result: Extract<JobRunOutcome, { ok: true }>, attempts: number, startedAt: number): void {
    const dir = path.join(this.o.paths.done, job.id)
    try {
      fs.mkdirSync(dir) // Not recursive: an existing folder is never written into.
    } catch (err) {
      this.fail(entry, null, null, `Could not create jobs\\done\\${job.id}: ${err instanceof Error ? err.message : String(err)}`, job.id, attempts)
      return
    }

    const base = job.outName ?? job.id
    const files: string[] = []
    const warnings = [...result.warnings]
    if (result.incomplete) {
      warnings.push(`${result.incomplete.missing} of ${result.incomplete.total} images are missing: ComfyUI restarted during the job.`)
    }
    result.images.forEach((image, i) => {
      const name = `${base}_${i + 1}.png`
      const written = this.writeOutput(path.join(dir, name), image)
      if (written === true) files.push(name)
      else warnings.push(`Image ${i + 1} was not written: ${written}`)
    })

    const first = result.images[0]
    const report = {
      id: job.id,
      status: files.length ? 'done' : 'failed',
      prompt: result.prompt,
      ...(result.negativePrompt ? { negativePrompt: result.negativePrompt } : {}),
      seed: first?.seed ?? null,
      seeds: result.images.map(img => img.seed ?? null),
      model: result.model ?? null,
      ...(result.checkpoint ? { checkpoint: result.checkpoint } : {}),
      size: first ? { width: first.width, height: first.height } : null,
      durationMs: result.durationMs,
      totalMs: this.o.now() - startedAt,
      attempts,
      ...(result.incomplete ? { missing: result.incomplete.missing } : {}),
      galleryIds: result.images.map(img => img.galleryId ?? null),
      files,
      warnings,
      finishedAt: new Date(this.o.now()).toISOString(),
      job,
    }
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(report, null, 2))

    if (!files.length) {
      // Keep the folder (result.json says what happened) but report the job as failed.
      this.fail(entry, null, null, `The images were generated but none could be written to jobs\\done\\${job.id}. ${warnings.join(' ')}`, job.id, attempts)
      return
    }

    const jobFileName = entry.name.toLowerCase() === 'result.json' ? 'job.json' : entry.name
    this.moveOut(entry, path.join(dir, jobFileName))
    this.last = { id: job.id, ok: true, at: this.o.now() }
    this.o.log.log(`[jobs] ${job.id}: done, ${files.length} image(s) in ${dir}`)
  }

  /** true, or why the image could not be written. */
  private writeOutput(target: string, image: JobOutputImage): true | string {
    if (image.localPath) {
      const allowed = resolveAllowedPath(image.localPath, this.o.galleryRoots)
      if (!('error' in allowed) && fs.existsSync(allowed.path)) {
        try {
          fs.copyFileSync(allowed.path, target, fs.constants.COPYFILE_EXCL)
          return true
        } catch (err) {
          return err instanceof Error ? err.message : String(err)
        }
      }
    }
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(image.url)
    if (match) {
      try {
        fs.writeFileSync(target, Buffer.from(match[1], 'base64'), { flag: 'wx' })
        return true
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    }
    return 'the gallery did not keep a local copy of it.'
  }

  private fail(entry: InboxEntry, parsed: unknown, text: string | null, error: string, id?: string, attempts?: number, errorCode?: string): void {
    const name = id ?? fallbackJobName(entry.name)
    let target = path.join(this.o.paths.failed, `${name}.json`)
    if (fs.existsSync(target)) target = path.join(this.o.paths.failed, `${name}-${this.o.now()}.json`)

    const isObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    const body = isObject
      ? {
          ...(parsed as Record<string, unknown>),
          error,
          ...(errorCode ? { errorCode } : {}),
          failedAt: new Date(this.o.now()).toISOString(),
          ...(attempts ? { attempts } : {}),
        }
      : { error, failedAt: new Date(this.o.now()).toISOString(), file: entry.name, ...(text !== null ? { source: text.slice(0, 64 * 1024) } : {}) }
    try {
      fs.writeFileSync(target, JSON.stringify(body, null, 2), { flag: 'wx' })
    } catch (err) {
      this.o.log.error(`[jobs] could not write ${target}:`, err)
    }
    this.removeFromInbox(entry)
    this.last = { id: name, ok: false, error, at: this.o.now() }
    this.o.log.warn(`[jobs] ${name}: failed: ${error}`)
  }

  private moveOut(entry: InboxEntry, target: string): void {
    const source = path.join(this.o.paths.inbox, entry.name)
    try {
      fs.renameSync(source, target)
    } catch {
      try {
        fs.copyFileSync(source, target)
      } catch {
        // The result is already written; losing the copy of the job file is not fatal.
      }
      this.removeFromInbox(entry)
    }
  }

  private removeFromInbox(entry: InboxEntry): void {
    try {
      fs.unlinkSync(path.join(this.o.paths.inbox, entry.name))
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return
      // Locked by another program: do not run it again until it changes.
      this.stuck.add(`${entry.name}:${entry.mtimeMs}:${entry.size}`)
      this.o.log.warn(`[jobs] could not remove ${entry.name} from the inbox:`, err)
    }
  }

  // -------------------------------------------------------------------------
  // Watching
  // -------------------------------------------------------------------------

  private startWatcher(): void {
    this.stopWatcher()
    try {
      this.watcher = fs.watch(this.o.paths.inbox, () => this.kick())
      this.watcher.on('error', () => this.stopFsWatch())
    } catch {
      this.watcher = null
    }
    // fs.watch can miss events (network drives, some editors); a slow poll covers that.
    this.poller = setInterval(() => this.kick(), 3000)
  }

  private stopFsWatch(): void {
    try {
      this.watcher?.close()
    } catch {
      // Already closed.
    }
    this.watcher = null
  }

  private stopWatcher(): void {
    this.stopFsWatch()
    if (this.poller) clearInterval(this.poller)
    this.poller = null
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = null
  }

  private emit(): void {
    this.o.onStatus?.(this.getStatus())
  }
}
