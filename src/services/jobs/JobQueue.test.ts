import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureJobFolders, isComfyRestartError, isLocalComfyViewUrl, jobPaths, JobQueue, mergeAttempts, sniffImageType, type JobPaths } from './JobQueue'
import { JOB_README_MARKER } from './jobReadme'
import { validateJob } from './jobSchema'
import type { JobFolderStatus, JobRunOutcome, JobRunPayload, VideoJobOutcome, VideoJobSpec } from '../../shared/jobs'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

let tmp: string
let paths: JobPaths
let images: string
let outside: string
let run: ReturnType<typeof vi.fn<(p: Omit<JobRunPayload, 'requestId'>) => Promise<JobRunOutcome>>>
let connected: ReturnType<typeof vi.fn<() => Promise<boolean>>>
let statuses: JobFolderStatus[]
let queue: JobQueue

const quietLog = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }

function makeQueue(extra: Partial<ConstructorParameters<typeof JobQueue>[0]> = {}) {
  return new JobQueue({
    paths,
    initImageRoots: [images, paths.root],
    galleryRoots: [images],
    run,
    isComfyConnected: connected,
    onStatus: s => statuses.push(s),
    settleMs: 0,
    reconnectPollMs: 1,
    sleep: () => Promise.resolve(),
    log: quietLog,
    ...extra,
  })
}

/** A cached gallery file, as gallery:cache-image would leave it. */
function galleryFile(id: string): string {
  const file = path.join(images, `${id}.png`)
  fs.writeFileSync(file, PNG)
  return file
}

function ok(n = 1, extra: Partial<Extract<JobRunOutcome, { ok: true }>> = {}): JobRunOutcome {
  return {
    ok: true,
    images: Array.from({ length: n }, (_, i) => ({
      url: `http://127.0.0.1:8000/view?filename=x_${i}.png`,
      seed: 100 + i,
      width: 1344,
      height: 768,
      galleryId: `g${i}`,
      localPath: galleryFile(`g${i}`),
    })),
    prompt: 'a red fox, final',
    model: 'flux',
    checkpoint: 'flux1-dev-fp8.safetensors',
    warnings: [],
    durationMs: 1234,
    ...extra,
  }
}

function writeJob(name: string, body: unknown, mtime?: number) {
  const file = path.join(paths.inbox, name)
  fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
  if (mtime) fs.utimesSync(file, mtime / 1000, mtime / 1000)
  return file
}

const job = (over: Record<string, unknown> = {}) => ({ id: 'fox-1', prompt: 'a red fox', aspectRatio: '16:9', count: 1, quality: 'draft', ...over })
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))
const inbox = () => fs.readdirSync(paths.inbox)

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-jobs-'))
  paths = jobPaths(path.join(tmp, 'Documents'))
  images = path.join(tmp, 'userData', 'images')
  outside = path.join(tmp, 'elsewhere')
  fs.mkdirSync(images, { recursive: true })
  fs.mkdirSync(outside, { recursive: true })
  ensureJobFolders(paths)
  run = vi.fn(async () => ok())
  connected = vi.fn(async () => true)
  statuses = []
  queue = makeQueue()
  queue.setWatching(true)
})

afterEach(() => {
  queue.dispose()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('job folders', () => {
  it('creates inbox, done, failed and a README with an example job', () => {
    expect(paths.root).toBe(path.join(tmp, 'Documents', 'ForgeUI', 'jobs'))
    for (const dir of [paths.inbox, paths.done, paths.failed]) expect(fs.statSync(dir).isDirectory()).toBe(true)
    const readme = fs.readFileSync(path.join(paths.root, 'README.md'), 'utf8')
    expect(readme.startsWith(JOB_README_MARKER)).toBe(true)
    expect(readme).toContain('"id": "castle-dawn-01"')
    expect(readme).toContain('`character-sprite`')
    expect(readme).toContain('`pixel-16bit`')
  })

  it('documents the reference fields, and every example job in the README is one the validator accepts', () => {
    const readme = fs.readFileSync(path.join(paths.root, 'README.md'), 'utf8')
    for (const key of ['referenceImagePath', 'referenceWeight', 'referenceStart', 'referenceEnd', 'referenceFocus']) expect(readme).toContain(`\`${key}\``)
    const examples = [...readme.matchAll(/```json\n([\s\S]*?)\n```/g)].map(m => JSON.parse(m[1]))
    expect(examples.length).toBeGreaterThanOrEqual(6)
    expect(examples.some(e => e.referenceImagePath)).toBe(true)
    for (const example of examples) expect(validateJob(example)).toMatchObject({ ok: true })
  })

  it('leaves a README alone once the marker line is removed', () => {
    const readmePath = path.join(paths.root, 'README.md')
    fs.writeFileSync(readmePath, '# my notes')
    ensureJobFolders(paths)
    expect(fs.readFileSync(readmePath, 'utf8')).toBe('# my notes')
  })
})

describe('JobQueue: picking up jobs', () => {
  it('runs a job and writes done\\<id> with the images, result.json and the job file', async () => {
    run.mockImplementation(async () => ok(2))
    writeJob('fox.json', job({ count: 2, outName: 'fox_out', seed: 100 }))
    await queue.drain()

    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0][0]).toEqual({ job: { ...job({ count: 2, outName: 'fox_out', seed: 100 }), model: 'auto' }, attempt: 1 })

    const dir = path.join(paths.done, 'fox-1')
    expect(fs.readdirSync(dir).sort()).toEqual(['fox.json', 'fox_out_1.png', 'fox_out_2.png', 'result.json'])
    expect(fs.readFileSync(path.join(dir, 'fox_out_1.png')).equals(PNG)).toBe(true)
    const result = readJson(path.join(dir, 'result.json'))
    expect(result).toMatchObject({
      id: 'fox-1',
      status: 'done',
      prompt: 'a red fox, final',
      seed: 100,
      seeds: [100, 101],
      model: 'flux',
      checkpoint: 'flux1-dev-fp8.safetensors',
      size: { width: 1344, height: 768 },
      durationMs: 1234,
      attempts: 1,
      galleryIds: ['g0', 'g1'],
      files: ['fox_out_1.png', 'fox_out_2.png'],
    })
    expect(inbox()).toEqual([])
    expect(statuses.at(-1)).toMatchObject({ watching: true, queued: 0, running: null, last: { id: 'fox-1', ok: true } })
  })

  it('names the files after the id when there is no outName', async () => {
    writeJob('a.json', job())
    await queue.drain()
    expect(fs.readdirSync(path.join(paths.done, 'fox-1'))).toContain('fox-1_1.png')
  })

  it('ignores files that are not .json, and folders', async () => {
    fs.writeFileSync(path.join(paths.inbox, 'notes.txt'), 'hello')
    fs.writeFileSync(path.join(paths.inbox, 'job.json.tmp'), JSON.stringify(job()))
    fs.writeFileSync(path.join(paths.inbox, 'evil.js'), 'require("child_process").exec("calc")')
    fs.mkdirSync(path.join(paths.inbox, 'folder.json'))
    await queue.drain()
    expect(run).not.toHaveBeenCalled()
    expect(inbox().sort()).toEqual(['evil.js', 'folder.json', 'job.json.tmp', 'notes.txt'])
    expect(fs.readdirSync(paths.failed)).toEqual([])
  })

  it('does nothing while watching is off, and picks the job up when it is turned on', async () => {
    queue.setWatching(false)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).not.toHaveBeenCalled()
    queue.setWatching(true)
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('runs one job at a time, oldest first', async () => {
    let active = 0
    let maxActive = 0
    const order: string[] = []
    run.mockImplementation(async ({ job }) => {
      active++
      maxActive = Math.max(maxActive, active)
      order.push(job.id)
      await new Promise(r => setTimeout(r, 5))
      active--
      return ok()
    })
    const now = Date.now()
    writeJob('b.json', job({ id: 'second' }), now - 1000)
    writeJob('a.json', job({ id: 'first' }), now - 5000)
    writeJob('c.json', job({ id: 'third' }), now - 500)
    await queue.drain()
    expect(order).toEqual(['first', 'second', 'third'])
    expect(maxActive).toBe(1)
  })

  it('counts queued jobs without the one that is running', async () => {
    let release!: () => void
    run.mockImplementationOnce(() => new Promise(resolve => (release = () => resolve(ok()))))
    const now = Date.now()
    writeJob('a.json', job({ id: 'a' }), now - 3000)
    writeJob('b.json', job({ id: 'b' }), now - 2000)
    writeJob('c.json', job({ id: 'c' }), now - 1000)
    const drained = queue.drain()
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    expect(queue.getStatus()).toMatchObject({ queued: 2, running: { id: 'a', attempt: 1 } })
    release()
    await drained
    expect(queue.getStatus()).toMatchObject({ queued: 0, running: null })
  })

  it('waits for a file that is still being written', async () => {
    queue.dispose()
    queue = makeQueue({ settleMs: 60_000 })
    queue.setWatching(true)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).not.toHaveBeenCalled()
    expect(queue.getStatus().queued).toBe(1)
  })
})

describe('JobQueue: rejecting jobs', () => {
  it('moves a job that is not JSON to failed\\ with the error and the original text', async () => {
    writeJob('broken job.json', 'module.exports = { id: "x" }')
    await queue.drain()
    const failed = readJson(path.join(paths.failed, 'broken_job.json'))
    expect(failed.error).toMatch(/^Not valid JSON/)
    expect(failed.source).toBe('module.exports = { id: "x" }')
    expect(run).not.toHaveBeenCalled()
    expect(inbox()).toEqual([])
  })

  it('keeps the job as written and adds the validation errors', async () => {
    writeJob('a.json', job({ steps: 40, count: 9 }))
    await queue.drain()
    const failed = readJson(path.join(paths.failed, 'fox-1.json'))
    expect(failed).toMatchObject({ id: 'fox-1', steps: 40, count: 9 })
    expect(failed.error).toMatch(/Unknown key: "steps"/)
    expect(failed.error).toMatch(/count:/)
    expect(run).not.toHaveBeenCalled()
  })

  it('rejects a __proto__ key without polluting objects', async () => {
    writeJob('a.json', '{"id":"p","prompt":"x","aspectRatio":"1:1","count":1,"quality":"draft","__proto__":{"polluted":true}}')
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'p.json')).error).toMatch(/Unknown key: "__proto__"/)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('rejects a file over the size limit without reading it', async () => {
    writeJob('big.json', JSON.stringify({ ...job(), prompt: 'x'.repeat(300 * 1024) }))
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'big.json')).error).toMatch(/limit/)
    expect(run).not.toHaveBeenCalled()
  })

  it('refuses to reuse the id of a job that already ran', async () => {
    fs.mkdirSync(path.join(paths.done, 'fox-1'))
    writeJob('a.json', job())
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/already ran/)
    expect(run).not.toHaveBeenCalled()
  })

  it('does not overwrite an earlier failure with the same id', async () => {
    writeJob('a.json', job({ count: 0 }))
    await queue.drain()
    writeJob('b.json', job({ count: 0 }))
    await queue.drain()
    expect(fs.readdirSync(paths.failed)).toHaveLength(2)
  })
})

describe('JobQueue: init images go through the allowed-folder guard', () => {
  it('reads an image inside the jobs folder, relative to it', async () => {
    fs.mkdirSync(path.join(paths.root, 'inputs'))
    fs.writeFileSync(path.join(paths.root, 'inputs', 'castle.png'), PNG)
    writeJob('a.json', job({ initImagePath: 'inputs/castle.png', denoise: 0.4 }))
    await queue.drain()
    expect(run.mock.calls[0][0].initImageDataUrl).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    expect(run.mock.calls[0][0].job).toMatchObject({ initImagePath: 'inputs/castle.png', denoise: 0.4 })
  })

  it("reads an image from ForgeUI's images folder by absolute path", async () => {
    writeJob('a.json', job({ initImagePath: galleryFile('source') }))
    await queue.drain()
    expect(run.mock.calls[0][0].initImageDataUrl).toMatch(/^data:image\/png;base64,/)
  })

  it.each([
    ['a file outside both folders', () => path.join(outside, 'secret.png')],
    ['a relative path that climbs out', () => '../../elsewhere/secret.png'],
    ['an absolute path with ..', () => path.join(paths.root, '..', '..', '..', 'elsewhere', 'secret.png')],
    ['a sibling folder with a shared prefix', () => `${paths.root}-evil${path.sep}secret.png`],
  ])('fails the job for %s without reading it', async (_label, requested) => {
    fs.writeFileSync(path.join(outside, 'secret.png'), PNG)
    fs.mkdirSync(`${paths.root}-evil`, { recursive: true })
    fs.writeFileSync(`${paths.root}-evil${path.sep}secret.png`, PNG)
    const readSpy = vi.spyOn(fs, 'readFileSync')
    writeJob('a.json', job({ initImagePath: requested() }))
    await queue.drain()
    const reads = readSpy.mock.calls.map(c => String(c[0]))
    readSpy.mockRestore()
    expect(reads.some(r => r.includes('secret.png'))).toBe(false)
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/initImagePath must be inside/)
    expect(run).not.toHaveBeenCalled()
  })

  it('fails the job when the image escapes through a junction', async () => {
    fs.writeFileSync(path.join(outside, 'secret.png'), PNG)
    fs.symlinkSync(outside, path.join(paths.root, 'link'), 'junction')
    writeJob('a.json', job({ initImagePath: 'link/secret.png' }))
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/initImagePath must be inside/)
    expect(run).not.toHaveBeenCalled()
  })

  it('fails the job when the file is missing or not an image', async () => {
    fs.writeFileSync(path.join(paths.root, 'fake.png'), 'not an image')
    writeJob('a.json', job({ id: 'missing', initImagePath: 'nope.png' }))
    writeJob('b.json', job({ id: 'fake', initImagePath: 'fake.png' }))
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'missing.json')).error).toMatch(/does not exist/)
    expect(readJson(path.join(paths.failed, 'fake.json')).error).toMatch(/not a PNG, JPEG or WebP/)
    expect(run).not.toHaveBeenCalled()
  })
})

describe('JobQueue: reference images go through the same guard', () => {
  it('reads a reference image inside the jobs folder and sends it with the job', async () => {
    fs.mkdirSync(path.join(paths.root, 'inputs'))
    fs.writeFileSync(path.join(paths.root, 'inputs', 'ingrid.png'), PNG)
    writeJob('a.json', job({ model: 'sdxl', referenceImagePath: 'inputs/ingrid.png', referenceWeight: 0.6 }))
    await queue.drain()
    expect(run.mock.calls[0][0].referenceImageDataUrl).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    expect(run.mock.calls[0][0].initImageDataUrl).toBeUndefined()
    expect(run.mock.calls[0][0].job).toMatchObject({ referenceImagePath: 'inputs/ingrid.png', referenceWeight: 0.6 })
  })

  it('fails the job, naming referenceImagePath, for a file outside the allowed folders', async () => {
    fs.writeFileSync(path.join(outside, 'secret.png'), PNG)
    const readSpy = vi.spyOn(fs, 'readFileSync')
    writeJob('a.json', job({ referenceImagePath: path.join(outside, 'secret.png') }))
    await queue.drain()
    const reads = readSpy.mock.calls.map(c => String(c[0]))
    readSpy.mockRestore()
    expect(reads.some(r => r.includes('secret.png'))).toBe(false)
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/referenceImagePath must be inside/)
    expect(run).not.toHaveBeenCalled()
  })

  it('fails the job when the reference is missing', async () => {
    writeJob('a.json', job({ referenceImagePath: 'nope.png' }))
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/referenceImagePath: "nope.png" does not exist/)
    expect(run).not.toHaveBeenCalled()
  })
})

describe('JobQueue: output files', () => {
  it('writes a processed image the gallery could not cache from its PNG data URL', async () => {
    run.mockResolvedValue({ ...(ok() as Extract<JobRunOutcome, { ok: true }>), images: [{ url: `data:image/png;base64,${PNG.toString('base64')}`, width: 1, height: 1 }] })
    writeJob('a.json', job())
    await queue.drain()
    expect(fs.readFileSync(path.join(paths.done, 'fox-1', 'fox-1_1.png')).equals(PNG)).toBe(true)
  })

  it('never copies a file from outside the gallery folder', async () => {
    const secret = path.join(outside, 'secret.png')
    fs.writeFileSync(secret, PNG)
    run.mockResolvedValue({ ...(ok() as Extract<JobRunOutcome, { ok: true }>), images: [{ url: 'http://x/y.png', width: 1, height: 1, localPath: secret }] })
    writeJob('a.json', job())
    await queue.drain()
    expect(fs.readdirSync(path.join(paths.done, 'fox-1'))).toEqual(['result.json'])
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/none could be written/)
  })
})

describe('JobQueue: ComfyUI restarts', () => {
  const restarted = { ok: false as const, error: 'The workflow disappeared from the ComfyUI queue without producing a result (was the queue cleared or ComfyUI restarted?).' }

  it('retries once after ComfyUI comes back, and says so in result.json', async () => {
    run.mockResolvedValueOnce(restarted)
    connected.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true)
    writeJob('a.json', job())
    await queue.drain()
    expect(run.mock.calls.map(c => c[0].attempt)).toEqual([1, 2])
    expect(readJson(path.join(paths.done, 'fox-1', 'result.json')).attempts).toBe(2)
    expect(statuses.some(s => s.waitingForComfy)).toBe(true)
  })

  it('fails after the single retry', async () => {
    run.mockResolvedValue(restarted)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(2)
    const failed = readJson(path.join(paths.failed, 'fox-1.json'))
    expect(failed).toMatchObject({ attempts: 2, error: restarted.error })
  })

  it('also retries when the error is unclear but ComfyUI is gone', async () => {
    run.mockResolvedValueOnce({ ok: false, error: 'Something odd happened.' })
    connected.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValue(true)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(2)
    expect(fs.existsSync(path.join(paths.done, 'fox-1'))).toBe(true)
  })

  it('does not retry a job that failed for its own reasons', async () => {
    run.mockResolvedValue({ ok: false, error: 'KSampler: CUDA error: out of memory' })
    writeJob('a.json', job())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(1)
    expect(readJson(path.join(paths.failed, 'fox-1.json'))).toMatchObject({ attempts: 1, error: 'KSampler: CUDA error: out of memory' })
  })

  it('gives up when ComfyUI does not come back in time', async () => {
    queue.dispose()
    let clock = 0
    queue = makeQueue({ now: () => clock, sleep: async ms => void (clock += ms), reconnectPollMs: 5000, reconnectTimeoutMs: 60_000 })
    queue.setWatching(true)
    run.mockResolvedValue(restarted)
    connected.mockResolvedValueOnce(true).mockResolvedValue(false)
    writeJob('a.json', job(), Date.now())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(1)
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toMatch(/did not come back within 1 min/)
  })

  it('keeps a job in the inbox while ComfyUI is offline, without using up the retry', async () => {
    let online = false
    connected.mockImplementation(async () => online)
    let polls = 0
    queue.dispose()
    queue = makeQueue({
      sleep: async () => {
        if (++polls === 3) online = true
      },
    })
    queue.setWatching(true)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0][0].attempt).toBe(1)
    expect(statuses.some(s => s.waitingForComfy)).toBe(true)
  })

  it('retries on the engine\'s restart code even when ComfyUI already answers again', async () => {
    run.mockResolvedValueOnce({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    writeJob('a.json', job())
    await queue.drain()
    expect(run.mock.calls.map(c => c[0].attempt)).toEqual([1, 2])
    expect(readJson(path.join(paths.done, 'fox-1', 'result.json')).attempts).toBe(2)
  })

  it('a restart in both attempts fails the job, with the code in the failed file', async () => {
    run.mockResolvedValue({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    writeJob('a.json', job())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(2)
    expect(readJson(path.join(paths.failed, 'fox-1.json'))).toMatchObject({
      attempts: 2,
      error: 'ComfyUI restarted during this job.',
      errorCode: 'comfy-restarted',
    })
  })

  it('never retries out of memory, even if ComfyUI went down with it', async () => {
    run.mockResolvedValue({ ok: false, error: 'CUDA out of memory — try Draft quality or a smaller size.', errorCode: 'out-of-memory' })
    connected.mockResolvedValueOnce(true).mockResolvedValue(false)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(1)
    expect(readJson(path.join(paths.failed, 'fox-1.json'))).toMatchObject({ attempts: 1, errorCode: 'out-of-memory' })
  })

  it('leaves the job in the inbox when watching is turned off while waiting for ComfyUI', async () => {
    connected.mockResolvedValue(false)
    queue.dispose()
    queue = makeQueue({ sleep: async () => void queue.setWatching(false) })
    queue.setWatching(true)
    writeJob('a.json', job())
    await queue.drain()
    expect(run).not.toHaveBeenCalled()
    expect(inbox()).toEqual(['a.json'])
  })
})

describe('isLocalComfyViewUrl', () => {
  it('accepts only http /view URLs on this machine', () => {
    expect(isLocalComfyViewUrl('http://127.0.0.1:8000/view?filename=a.png&type=output')).toBe(true)
    expect(isLocalComfyViewUrl('http://localhost:8188/view?filename=a.png')).toBe(true)
    expect(isLocalComfyViewUrl('http://[::1]:8000/view?filename=a.png')).toBe(true)
    expect(isLocalComfyViewUrl('https://127.0.0.1:8000/view?filename=a.png')).toBe(false)
    expect(isLocalComfyViewUrl('http://192.168.1.5:8000/view?filename=a.png')).toBe(false)
    expect(isLocalComfyViewUrl('http://127.0.0.1.example.com/view?filename=a.png')).toBe(false)
    expect(isLocalComfyViewUrl('http://user@127.0.0.1:8000/view')).toBe(false)
    expect(isLocalComfyViewUrl('http://127.0.0.1:8000/api/view')).toBe(false)
    expect(isLocalComfyViewUrl('file:///C:/view')).toBe(false)
    expect(isLocalComfyViewUrl('not a url')).toBe(false)
  })
})

describe('JobQueue: a restart cuts a batch short', () => {
  /** Images with the given gallery ids and seeds, as the window reports them. */
  const imgs = (ids: string[], seeds: number[]) =>
    ids.map((id, i) => ({ url: `http://127.0.0.1:8000/view?filename=${id}.png`, seed: seeds[i], width: 1344, height: 768, galleryId: id, localPath: galleryFile(id) }))
  const partial = (ids: string[], seeds: number[], missing: number) =>
    ok(0, { images: imgs(ids, seeds), warnings: ['note'], durationMs: 1000, incomplete: { missing, total: 4, errorCode: 'comfy-restarted' } })

  it('waits for ComfyUI, generates only the missing images, and writes all four to one done folder', async () => {
    run
      .mockResolvedValueOnce(partial(['g0', 'g1'], [100, 101], 2))
      .mockResolvedValueOnce(ok(0, { images: imgs(['g2', 'g3'], [102, 103]), warnings: ['note'], durationMs: 2000 }))
    connected.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValue(true)
    writeJob('a.json', job({ count: 4 }))
    await queue.drain()

    expect(run.mock.calls.map(c => c[0].attempt)).toEqual([1, 2])
    expect(statuses.some(s => s.waitingForComfy)).toBe(true)
    const dir = path.join(paths.done, 'fox-1')
    const report = readJson(path.join(dir, 'result.json'))
    expect(report).toMatchObject({ status: 'done', attempts: 2, seeds: [100, 101, 102, 103], galleryIds: ['g0', 'g1', 'g2', 'g3'], durationMs: 3000, warnings: ['note'] })
    expect(report.missing).toBeUndefined()
    expect(report.files).toEqual(['fox-1_1.png', 'fox-1_2.png', 'fox-1_3.png', 'fox-1_4.png'])
    for (const f of report.files) expect(fs.existsSync(path.join(dir, f))).toBe(true)
  })

  it('keeps the images it has when the retry fails, and says what is missing', async () => {
    run.mockResolvedValueOnce(partial(['g0'], [100], 3)).mockResolvedValueOnce({ ok: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    writeJob('a.json', job({ count: 4 }))
    await queue.drain()
    const report = readJson(path.join(paths.done, 'fox-1', 'result.json'))
    expect(report).toMatchObject({ status: 'done', attempts: 2, missing: 3, files: ['fox-1_1.png'] })
    expect(report.warnings).toEqual([
      'note',
      'The 3 missing image(s) could not be generated again: ComfyUI restarted during this job.',
      '3 of 4 images are missing: ComfyUI restarted during the job.',
    ])
    expect(fs.existsSync(path.join(paths.failed, 'fox-1.json'))).toBe(false)
  })

  it('finishes with what it has when ComfyUI does not come back in time', async () => {
    queue.dispose()
    let clock = 0
    queue = makeQueue({ now: () => clock, sleep: async ms => void (clock += ms), reconnectPollMs: 5000, reconnectTimeoutMs: 60_000 })
    queue.setWatching(true)
    run.mockResolvedValueOnce(partial(['g0', 'g1'], [100, 101], 2))
    connected.mockResolvedValueOnce(true).mockResolvedValue(false)
    writeJob('a.json', job({ count: 4 }), Date.now())
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(1)
    const report = readJson(path.join(paths.done, 'fox-1', 'result.json'))
    expect(report).toMatchObject({ attempts: 1, missing: 2, files: ['fox-1_1.png', 'fox-1_2.png'] })
    expect(report.warnings).toContain('The 2 missing image(s) were not generated: ComfyUI did not come back within 1 min.')
  })

  it('a partial batch is never treated as a failure: no third try', async () => {
    run.mockResolvedValueOnce(partial(['g0'], [100], 3)).mockResolvedValueOnce(partial(['g1'], [101], 2))
    writeJob('a.json', job({ count: 4 }))
    await queue.drain()
    expect(run).toHaveBeenCalledTimes(2)
    expect(readJson(path.join(paths.done, 'fox-1', 'result.json'))).toMatchObject({ attempts: 2, missing: 2, seeds: [100, 101] })
  })

  it('reads an image the window could not save from ComfyUI once it is back', async () => {
    // Image 1 finished just before the restart, so the window could not download it for the gallery.
    const unsaved = { url: 'http://127.0.0.1:8000/view?filename=ForgeUI_00001_.png&subfolder=&type=output', seed: 100, width: 1344, height: 768 }
    const fetchImage = vi.fn(async () => PNG)
    queue.dispose()
    queue = makeQueue({ fetchImage })
    queue.setWatching(true)
    run
      .mockResolvedValueOnce(ok(0, { images: [unsaved], warnings: [], durationMs: 1000, incomplete: { missing: 1, total: 2, errorCode: 'comfy-restarted' } }))
      .mockResolvedValueOnce(ok(0, { images: imgs(['g1'], [101]), warnings: [], durationMs: 1000 }))
    writeJob('a.json', job({ count: 2 }))
    await queue.drain()

    expect(fetchImage).toHaveBeenCalledTimes(1)
    expect(fetchImage).toHaveBeenCalledWith(unsaved.url)
    const dir = path.join(paths.done, 'fox-1')
    const report = readJson(path.join(dir, 'result.json'))
    expect(report).toMatchObject({ status: 'done', attempts: 2, files: ['fox-1_1.png', 'fox-1_2.png'], galleryIds: [null, 'g1'], warnings: [] })
    expect(fs.readFileSync(path.join(dir, 'fox-1_1.png')).equals(PNG)).toBe(true)
  })

  it('reads back only local ComfyUI images, and only PNGs', async () => {
    const fetchImage = vi.fn(async (url: string) => (url.includes('notpng') ? Buffer.from('<html>') : PNG))
    queue.dispose()
    queue = makeQueue({ fetchImage })
    queue.setWatching(true)
    const image = (url: string) => ({ url, seed: 1, width: 64, height: 64 })
    run.mockResolvedValueOnce(
      ok(0, {
        images: [image('https://example.com/view?filename=a.png'), image('http://127.0.0.1:8000/upload/a.png'), image('http://127.0.0.1:8000/view?filename=notpng.png')],
        warnings: [],
      })
    )
    writeJob('a.json', job({ count: 3 }))
    await queue.drain()

    expect(fetchImage.mock.calls.map(c => c[0])).toEqual(['http://127.0.0.1:8000/view?filename=notpng.png'])
    expect(fs.existsSync(path.join(paths.done, 'fox-1'))).toBe(true)
    expect(fs.readdirSync(path.join(paths.done, 'fox-1')).filter(f => f.endsWith('.png'))).toEqual([])
    expect(readJson(path.join(paths.failed, 'fox-1.json')).error).toContain('none could be written')
  })

  it('does not read back an image the gallery already has', async () => {
    const fetchImage = vi.fn(async () => PNG)
    queue.dispose()
    queue = makeQueue({ fetchImage })
    queue.setWatching(true)
    run.mockResolvedValueOnce(ok(2))
    writeJob('a.json', job({ count: 2 }))
    await queue.drain()
    expect(fetchImage).not.toHaveBeenCalled()
  })

  it('mergeAttempts adds the second attempt to the first', () => {
    const first = partial(['g0', 'g1'], [100, 101], 2) as Extract<JobRunOutcome, { ok: true }>
    const merged = mergeAttempts(first, ok(0, { images: imgs(['g2', 'g3'], [102, 103]), warnings: ['note', 'other'], durationMs: 5 }))
    expect(merged.images.map(i => i.seed)).toEqual([100, 101, 102, 103])
    expect(merged.warnings).toEqual(['note', 'other'])
    expect(merged.incomplete).toBeUndefined()
    expect(merged.durationMs).toBe(1005)
  })
})

describe('helpers', () => {
  it('recognises errors that mean ComfyUI went away', () => {
    for (const e of ['connect ECONNREFUSED 127.0.0.1:8000', 'fetch failed', 'socket hang up', 'The workflow disappeared from the ComfyUI queue', 'ComfyUI restarted during this job.']) {
      expect(isComfyRestartError(e)).toBe(true)
    }
    for (const e of ['CUDA out of memory', 'The prompt is empty.', 'Checkpoint not found']) expect(isComfyRestartError(e)).toBe(false)
  })

  it('sniffs image types from their bytes', () => {
    expect(sniffImageType(PNG)).toBe('image/png')
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffImageType(Buffer.from('RIFF....WEBPVP8 ', 'ascii'))).toBe('image/webp')
    expect(sniffImageType(Buffer.from('<svg/>'))).toBeNull()
  })
})

describe('video jobs', () => {
  let videos: string
  let runVideo: ReturnType<typeof vi.fn<(job: VideoJobSpec, init: string | undefined) => Promise<VideoJobOutcome>>>
  const videoJob = (over: Record<string, unknown> = {}) => ({
    kind: 'video',
    id: 'clip-1',
    model: 'wan-i2v',
    prompt: 'slow push in',
    initImagePath: path.join(images, 'still.png'),
    ...over,
  })
  const videoOk = (over: Partial<Extract<VideoJobOutcome, { ok: true }>> = {}): VideoJobOutcome => {
    const videoPath = path.join(videos, 'v1.mp4')
    const posterPath = path.join(videos, 'v1_thumb.png')
    fs.writeFileSync(videoPath, 'MP4DATA')
    fs.writeFileSync(posterPath, PNG)
    return {
      ok: true,
      videoPath,
      posterPath,
      prompt: 'slow push in',
      negativePrompt: 'blurry',
      model: 'wan-i2v',
      seed: 7,
      width: 832,
      height: 480,
      frames: 49,
      fps: 16,
      steps: 25,
      galleryId: 'v1',
      warnings: [],
      durationMs: 900_000,
      ...over,
    }
  }

  beforeEach(() => {
    videos = path.join(tmp, 'userData', 'videos')
    fs.mkdirSync(videos, { recursive: true })
    fs.writeFileSync(path.join(images, 'still.png'), PNG)
    runVideo = vi.fn(async () => videoOk())
    queue.dispose()
    queue = makeQueue({ runVideo, videoRoots: [videos] })
    queue.setWatching(true)
  })

  it('runs a video job through runVideo (not the image runner) with the init image and defaults', async () => {
    writeJob('clip.json', videoJob())
    await queue.drain()
    expect(run).not.toHaveBeenCalled()
    expect(runVideo).toHaveBeenCalledTimes(1)
    const [spec, init] = runVideo.mock.calls[0]
    expect(spec).toMatchObject({ kind: 'video', model: 'wan-i2v', width: 832, height: 480, frames: 49, fps: 16, steps: 25 })
    expect(init).toMatch(/^data:image\/png;base64,/)
  })

  it('writes the MP4, the poster PNG, result.json and the job file into done\\<id>\\', async () => {
    writeJob('clip.json', videoJob({ outName: 'menu-loop' }))
    await queue.drain()
    const dir = path.join(paths.done, 'clip-1')
    expect(fs.readdirSync(dir).sort()).toEqual(['clip.json', 'menu-loop.mp4', 'menu-loop_poster.png', 'result.json'])
    expect(fs.readFileSync(path.join(dir, 'menu-loop.mp4'), 'utf8')).toBe('MP4DATA')
    const result = readJson(path.join(dir, 'result.json'))
    expect(result).toMatchObject({
      id: 'clip-1',
      kind: 'video',
      status: 'done',
      model: 'wan-i2v',
      seed: 7,
      size: { width: 832, height: 480 },
      frames: 49,
      fps: 16,
      seconds: 3.06,
      attempts: 1,
      galleryId: 'v1',
      files: ['menu-loop.mp4', 'menu-loop_poster.png'],
    })
    expect(inbox()).toEqual([])
  })

  it('notes a missing poster instead of failing', async () => {
    runVideo.mockImplementation(async () => videoOk({ posterPath: undefined }))
    writeJob('clip.json', videoJob())
    await queue.drain()
    const result = readJson(path.join(paths.done, 'clip-1', 'result.json'))
    expect(result.files).toEqual(['clip-1.mp4'])
    expect(result.warnings.join(' ')).toMatch(/No poster image/)
  })

  it('does not copy a video from outside the video folder', async () => {
    const stray = path.join(outside, 'x.mp4')
    fs.writeFileSync(stray, 'x')
    runVideo.mockImplementation(async () => videoOk({ videoPath: stray }))
    writeJob('clip.json', videoJob())
    await queue.drain()
    const failed = readJson(path.join(paths.failed, 'clip-1.json'))
    expect(failed.error).toMatch(/could not be written/)
  })

  it('fails unknown keys before anything runs', async () => {
    writeJob('clip.json', videoJob({ blocks_to_swap: 30 }))
    await queue.drain()
    expect(runVideo).not.toHaveBeenCalled()
    expect(readJson(path.join(paths.failed, 'clip-1.json')).error).toMatch(/Unknown key for a video job: "blocks_to_swap"/)
  })

  it('does not run a video again after ComfyUI restarted mid-run, and says why', async () => {
    runVideo.mockImplementation(async () => ({ ok: false, error: 'ComfyUI restarted during this job. It stopped while making this video.', errorCode: 'comfy-restarted' }))
    writeJob('clip.json', videoJob())
    await queue.drain()
    expect(runVideo).toHaveBeenCalledTimes(1)
    const failed = readJson(path.join(paths.failed, 'clip-1.json'))
    expect(failed).toMatchObject({ errorCode: 'comfy-restarted', attempts: 1 })
    expect(failed.error).toMatch(/ComfyUI restarted during this job/)
    expect(inbox()).toEqual([])
  })

  it('tries once more when ComfyUI could not be reached before the video started', async () => {
    runVideo
      .mockImplementationOnce(async () => ({ ok: false, error: 'Could not reach ComfyUI', errorCode: 'comfy-offline' }))
      .mockImplementationOnce(async () => videoOk())
    writeJob('clip.json', videoJob())
    await queue.drain()
    expect(runVideo).toHaveBeenCalledTimes(2)
    expect(readJson(path.join(paths.done, 'clip-1', 'result.json')).attempts).toBe(2)
  })

  it('fails with a clear message when this ForgeUI has no video runner', async () => {
    queue.dispose()
    queue = makeQueue()
    queue.setWatching(true)
    writeJob('clip.json', videoJob())
    await queue.drain()
    expect(readJson(path.join(paths.failed, 'clip-1.json')).error).toBe('This ForgeUI cannot run video jobs.')
  })

  it('runs image and video jobs one at a time, oldest first', async () => {
    const order: string[] = []
    run.mockImplementation(async () => {
      order.push('image')
      return ok()
    })
    runVideo.mockImplementation(async () => {
      order.push('video')
      return videoOk()
    })
    const t = Date.now() - 10_000
    writeJob('a.json', videoJob(), t)
    writeJob('b.json', job(), t + 1000)
    await queue.drain()
    expect(order).toEqual(['video', 'image'])
  })
})
