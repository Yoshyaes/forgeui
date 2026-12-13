import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { videoGenerationService, WAN_SAFE_DEFAULTS } from './VideoGenerationService'
import { databaseService } from '../database/DatabaseService'
import { VIDEO_SNAPSHOT_PATH } from './videoSchemaSnapshot'
import { comfyuiService } from './ComfyUIService'
import { WAN_NODES } from './WanVideoWorkflow'
import { LTX_NODES } from './LTXVideoWorkflow'
import { CAMERA_ATI_NODE } from './CameraControlWorkflow'

const BASE = 'http://test:8188'

// Every node ForgeUI's video workflows depend on, present. WAN_NODES.vaceEncode is
// covered here too since it's one of Object.values(WAN_NODES).
const ALL_NODES = new Set<string>([
  ...Object.values(WAN_NODES),
  LTX_NODES.conditioning,
  LTX_NODES.modelSampling,
  LTX_NODES.emptyLatent,
  LTX_NODES.imgToVideo,
  LTX_NODES.addGuide,
  CAMERA_ATI_NODE,
])

function gb(n: number) {
  return n * 1024 ** 3
}

/**
 * fetch mock matching real ComfyUI behavior: /object_info/<node> always returns HTTP 200
 * — an unknown node type comes back as an empty `{}` body rather than a 404. checkNode()
 * has to parse the body and confirm the node name is a key, so the mock does the same.
 */
function stubFetch(present: Set<string>, sysStats?: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/system_stats')) {
        return sysStats !== undefined ? { ok: true, json: async () => sysStats } : { ok: false }
      }
      const node = url.split('/object_info/')[1]
      return { ok: true, json: async () => (present.has(node) ? { [node]: {} } : {}) }
    })
  )
}

beforeEach(() => {
  vi.spyOn(comfyuiService, 'getBaseUrl').mockReturnValue(BASE)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('initialize', () => {
  it('creates the video cache directory when missing', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(false)
    const mkdir = vi.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as never)

    videoGenerationService.initialize()

    expect(mkdir).toHaveBeenCalledTimes(1)
    const [dir, opts] = mkdir.mock.calls[0]
    expect(String(dir).replace(/\\/g, '/')).toContain('/videos')
    expect(opts).toMatchObject({ recursive: true })
  })

  it('does not recreate an existing cache directory', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    const mkdir = vi.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as never)
    videoGenerationService.initialize()
    expect(mkdir).not.toHaveBeenCalled()
  })
})

describe('checkVideoModels', () => {
  it('reports all capabilities available when every node is present', async () => {
    stubFetch(ALL_NODES, { devices: [{ vram_free: gb(16) }] })

    const status = await videoGenerationService.checkVideoModels()

    expect(status.vhs).toBe(true)
    expect(status.wan).toMatchObject({ t2v: true, i2v: true, lora: true, camera: true, reference: true, missingNodes: [] })
    expect(status.ltx).toMatchObject({ t2v: true, i2v: true, reference: true, missingNodes: [] })
    expect(status.vramWarning).toBeUndefined()
  })

  it('reports reference-image support unavailable when WanVideoVACEEncode is missing', async () => {
    const present = new Set(ALL_NODES)
    present.delete(WAN_NODES.vaceEncode)
    stubFetch(present, { devices: [{ vram_free: gb(16) }] })

    const status = await videoGenerationService.checkVideoModels()
    expect(status.wan.reference).toBe(false)
    expect(status.wan.t2v).toBe(true)
    expect(status.wan.i2v).toBe(true)
  })

  it('reports camera control unavailable when WanVideoATITracks is missing', async () => {
    const present = new Set(ALL_NODES)
    present.delete(CAMERA_ATI_NODE)
    stubFetch(present, { devices: [{ vram_free: gb(16) }] })

    const status = await videoGenerationService.checkVideoModels()
    expect(status.wan.camera).toBe(false)
    // Camera control is independent of core t2v/i2v readiness.
    expect(status.wan.t2v).toBe(true)
    expect(status.wan.i2v).toBe(true)
  })

  it('disables everything and lists VHS as missing when the video combine node is absent', async () => {
    const present = new Set(ALL_NODES)
    present.delete(WAN_NODES.videoOutput) // == LTX videoOutput; this is the VHS node
    stubFetch(present, { devices: [{ vram_free: gb(16) }] })

    const status = await videoGenerationService.checkVideoModels()

    expect(status.vhs).toBe(false)
    expect(status.wan.t2v).toBe(false)
    expect(status.wan.i2v).toBe(false)
    expect(status.ltx.t2v).toBe(false)
    expect(status.wan.missingNodes).toContain(WAN_NODES.videoOutput)
    expect(status.ltx.missingNodes).toContain(LTX_NODES.videoOutput)
  })

  it('keeps Wan i2v off (and reports the missing node) when the i2v encoder is absent, while t2v stays on', async () => {
    const present = new Set(ALL_NODES)
    present.delete(WAN_NODES.i2vEncode)
    stubFetch(present, { devices: [{ vram_free: gb(16) }] })

    const status = await videoGenerationService.checkVideoModels()
    expect(status.wan.t2v).toBe(true)
    expect(status.wan.i2v).toBe(false)
  })

  it('warns when free VRAM is below the 10GB threshold', async () => {
    stubFetch(ALL_NODES, { devices: [{ vram_free: gb(4) }] })
    const status = await videoGenerationService.checkVideoModels()
    expect(status.vramWarning).toBeDefined()
    expect(status.vramWarning).toContain('4.0GB')
  })

  it('omits the VRAM warning when system_stats is unavailable', async () => {
    stubFetch(ALL_NODES) // system_stats -> not ok
    const status = await videoGenerationService.checkVideoModels()
    expect(status.vramWarning).toBeUndefined()
  })

  it('treats a 200-with-empty-body node as missing, not present (real ComfyUI never 404s /object_info)', async () => {
    // Regression: ComfyUI returns HTTP 200 with `{}` for an unknown node type. A probe
    // that only checked resp.ok would report every node as available.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/system_stats')) return { ok: false }
        return { ok: true, json: async () => ({}) } // every node "exists" per HTTP status, none per body
      })
    )

    const status = await videoGenerationService.checkVideoModels()

    expect(status.vhs).toBe(false)
    expect(status.wan).toMatchObject({ t2v: false, i2v: false })
    expect(status.ltx.t2v).toBe(false)
  })
})

describe('runVideo: checks, ComfyUI memory and restarts', () => {
  const snapshot = JSON.parse(fs.readFileSync(path.resolve(VIDEO_SNAPSHOT_PATH), 'utf8')) as Record<string, unknown>

  function stubSchema(info: Record<string, unknown> = snapshot) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const node = decodeURIComponent(url.split('/object_info/')[1] ?? '')
        return { ok: true, json: async () => (info[node] ? { [node]: info[node] } : {}) }
      })
    )
  }

  function mockComfy(over: Partial<Record<'queue' | 'wait' | 'counts' | 'ram', unknown>> = {}) {
    vi.spyOn(comfyuiService, 'getClientId').mockReturnValue('client')
    vi.spyOn(comfyuiService, 'uploadImage').mockResolvedValue('init.png')
    const queue = vi.spyOn(comfyuiService, 'queueWorkflow').mockResolvedValue((over.queue as any) ?? { promptId: 'p1' })
    const wait = vi
      .spyOn(comfyuiService, 'waitForVideoFiles')
      .mockResolvedValue((over.wait as any) ?? { files: [{ filename: 'ForgeUI_wan_i2v_00001.mp4', subfolder: '', type: 'output' }] })
    const free = vi.spyOn(comfyuiService, 'freeMemory').mockResolvedValue(true)
    const counts = vi.spyOn(comfyuiService, 'getQueueCounts')
    if (Array.isArray(over.counts)) for (const c of over.counts) counts.mockResolvedValueOnce(c as any)
    counts.mockResolvedValue({ running: 0, pending: 0 })
    vi.spyOn(comfyuiService, 'getFreeRam').mockResolvedValue((over.ram as number | undefined) ?? gb(24))
    vi.spyOn(videoGenerationService as any, 'cacheVideoLocally').mockResolvedValue({ filePath: 'C:/v/x.mp4', thumbnailPath: 'C:/v/x_thumb.png' })
    vi.spyOn(databaseService, 'addVideo').mockImplementation((v) => v)
    videoGenerationService.idlePollMs = 1
    videoGenerationService.freeSettleMs = 0
    return { queue, wait, free, counts }
  }

  it('queues the fixed Wan I2V graph with the safe settings, frees memory before and after, and returns the video', async () => {
    stubSchema()
    const m = mockComfy()
    const result = await videoGenerationService.generateImageToVideoDetailed('push in', 'blurry', 'data:image/png;base64,AA', { model: 'wan-i2v', seed: 5 })
    expect(result.ok).toBe(true)
    const prompt = m.queue.mock.calls[0][0].prompt as Record<string, any>
    expect(prompt['8'].inputs).not.toHaveProperty('model')
    expect(prompt['8'].inputs.num_frames).toBe(WAN_SAFE_DEFAULTS.numFrames)
    expect(prompt['3'].inputs.blocks_to_swap).toBe(20)
    expect(prompt['10'].inputs.enable_vae_tiling).toBe(true)
    expect(prompt['9'].inputs.force_offload).toBe(false)
    expect(m.free).toHaveBeenCalledTimes(2)
    if (result.ok) {
      expect(result.video).toMatchObject({ model: 'wan-i2v', width: 832, height: 480, fps: 16, filePath: 'C:/v/x.mp4' })
      expect(result.numFrames).toBe(49)
      expect(result.video.metadata.seed).toBe(5)
    }
  })

  it('tiles the VAE for Wan even when the preset asked for no tiling', async () => {
    stubSchema()
    const m = mockComfy()
    await videoGenerationService.generateTextToVideoDetailed('waves', '', { model: 'wan-t2v', enableVaeTiling: false, numFrames: 81 })
    const prompt = m.queue.mock.calls[0][0].prompt as Record<string, any>
    expect(prompt['8'].inputs.enable_vae_tiling).toBe(true)
    expect(prompt['6'].inputs.num_frames).toBe(81)
  })

  it('refuses to queue a graph the installed nodes do not accept, naming the node and input', async () => {
    const drifted = JSON.parse(JSON.stringify(snapshot))
    delete drifted.WanVideoImageToVideoEncode.input.optional.clip_embeds
    stubSchema(drifted)
    const m = mockComfy()
    const result = await videoGenerationService.generateImageToVideoDetailed('p', '', 'data:x', { model: 'wan-i2v' })
    expect(m.queue).not.toHaveBeenCalled()
    expect(result).toMatchObject({ ok: false, errorCode: 'schema-mismatch' })
    if (!result.ok) expect(result.error).toContain('WanVideoImageToVideoEncode (node 8) has no input "clip_embeds"')
  })

  it('says ComfyUI could not be reached instead of queueing blind', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed') }))
    const m = mockComfy()
    const result = await videoGenerationService.generateTextToVideoDetailed('p', '', { model: 'ltx-t2v' })
    expect(m.queue).not.toHaveBeenCalled()
    expect(result).toMatchObject({ ok: false, errorCode: 'comfy-offline' })
  })

  it('reports a ComfyUI crash or restart clearly and does not hang', async () => {
    stubSchema()
    mockComfy({ wait: { error: 'ComfyUI restarted during this job.', restarted: true } })
    const sent: any[] = []
    videoGenerationService.setMainWindow({ isDestroyed: () => false, webContents: { send: (_c: string, p: unknown) => sent.push(p) } } as any)
    const result = await videoGenerationService.generateImageToVideoDetailed('p', '', 'data:x', { model: 'wan-i2v' })
    expect(result).toMatchObject({ ok: false, errorCode: 'comfy-restarted' })
    if (!result.ok) {
      expect(result.error).toMatch(/^ComfyUI restarted during this job\./)
      expect(result.error).toMatch(/not run again automatically/)
      expect(result.error).not.toMatch(/out of memory|cuda|oom|alloc|vram/i)
    }
    expect(sent.some((p) => p.status === 'error' && /ComfyUI restarted/.test(p.error))).toBe(true)
    videoGenerationService.setMainWindow(null as any)
  })

  it('waits for other ComfyUI jobs to finish before a Wan run, then frees memory', async () => {
    stubSchema()
    const m = mockComfy({ counts: [{ running: 1, pending: 2 }, { running: 1, pending: 0 }] })
    const order: string[] = []
    m.free.mockImplementation(async () => {
      order.push('free')
      return true
    })
    m.queue.mockImplementation(async () => {
      order.push('queue')
      return { promptId: 'p1' }
    })
    await videoGenerationService.generateImageToVideoDetailed('p', '', 'data:x', { model: 'wan-i2v' })
    expect(m.counts).toHaveBeenCalledTimes(3)
    expect(order.slice(0, 2)).toEqual(['free', 'queue'])
  })

  it('warns when RAM is low before a Wan run', async () => {
    stubSchema()
    mockComfy({ ram: gb(6) })
    const result = await videoGenerationService.generateImageToVideoDetailed('p', '', 'data:x', { model: 'wan-i2v' })
    expect(result.ok && result.warnings.join(' ')).toMatch(/Only 6\.0 GB of RAM is free/)
  })

  it('does not wait or free memory for LTX', async () => {
    stubSchema()
    const m = mockComfy()
    await videoGenerationService.generateTextToVideoDetailed('p', '', { model: 'ltx-t2v' })
    expect(m.counts).not.toHaveBeenCalled()
    expect(m.free).not.toHaveBeenCalled()
  })

  it('passes ComfyUI validation errors through', async () => {
    stubSchema()
    mockComfy({ queue: { error: 'LoadImage (node 7): Invalid image file' } })
    const result = await videoGenerationService.generateImageToVideoDetailed('p', '', 'data:x', { model: 'wan-i2v' })
    expect(result).toEqual({ ok: false, error: 'LoadImage (node 7): Invalid image file', errorCode: 'rejected' })
  })
})
