import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import { videoGenerationService } from './VideoGenerationService'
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
