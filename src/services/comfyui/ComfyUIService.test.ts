import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// --- node:http mock: a path-keyed responder table the tests populate ---------
const httpMock = vi.hoisted(() => ({ responders: new Map<string, { statusCode: number; body: string }>() }))

vi.mock('node:http', () => {
  const { EventEmitter } = require('node:events')
  return {
    default: {
      request: (options: any, cb: (res: any) => void) => {
        const req: any = new EventEmitter()
        req.end = () => {
          const r = httpMock.responders.get(options.path)
          if (!r) {
            setTimeout(() => req.emit('error', new Error('ECONNREFUSED')), 0)
            return
          }
          const res: any = new EventEmitter()
          res.statusCode = r.statusCode
          cb(res)
          setTimeout(() => {
            if (r.body) res.emit('data', r.body)
            res.emit('end')
          }, 0)
        }
        req.destroy = () => {}
        return req
      },
    },
  }
})

import { comfyuiService, detectModelType, getModelDefaults, buildQualityPrompts } from './ComfyUIService'

// --- fake global WebSocket ---------------------------------------------------
class FakeWebSocket {
  static OPEN = 1
  static last: FakeWebSocket | null = null
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  onclose: (() => void) | null = null
  constructor(public url: string) {
    FakeWebSocket.last = this
    // Open on the next tick, after the service attaches its handlers.
    setTimeout(() => {
      this.readyState = FakeWebSocket.OPEN
      this.onopen?.()
    }, 0)
  }
  send() {}
  close() {
    this.readyState = 3
    this.onclose?.()
  }
}

const svc = comfyuiService as any

function okJson(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}
function notOk() {
  return { ok: false, status: 404, json: async () => ({}) }
}

beforeEach(() => {
  // The service logs verbosely; keep test output readable.
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'debug').mockImplementation(() => {})
  httpMock.responders.clear()
  vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)
  vi.stubGlobal('fetch', vi.fn())
  // Reset singleton state between tests.
  svc.ws = null
  svc.wsConnected = false
  svc.progressCallbacks.clear()
  svc.promptErrors.clear()
  svc.wsReconnectAttempts = 0
  if (svc.wsReconnectTimer) {
    clearTimeout(svc.wsReconnectTimer)
    svc.wsReconnectTimer = null
  }
  svc.baseUrl = 'http://127.0.0.1:8188'
  comfyuiService.invalidateCapabilityCache()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('detectModelType', () => {
  it('classifies FLUX, SDXL, and SD1.5 checkpoint names', () => {
    expect(detectModelType('flux1-schnell-fp8.safetensors')).toBe('flux-schnell')
    expect(detectModelType('flux1-dev-fp8.safetensors')).toBe('flux-dev')
    expect(detectModelType('myFlux.safetensors')).toBe('flux-dev') // bare flux defaults to dev
    expect(detectModelType('sdxl_lightning_8step.safetensors')).toBe('sdxl-lightning')
    expect(detectModelType('sd_xl_base.safetensors')).toBe('sdxl')
    expect(detectModelType('v1-5-pruned.ckpt')).toBe('sd15')
    expect(detectModelType('mystery.ckpt')).toBe('unknown')
  })
})

describe('getModelDefaults', () => {
  it('returns flow-matching settings for FLUX and higher CFG for SD', () => {
    expect(getModelDefaults('flux-dev')).toEqual({ steps: 20, cfg: 1.0, sampler: 'euler', scheduler: 'simple' })
    expect(getModelDefaults('flux-schnell').steps).toBe(4)
    expect(getModelDefaults('sdxl-lightning').scheduler).toBe('sgm_uniform')
    expect(getModelDefaults('sd15').cfg).toBe(7.5)
    expect(getModelDefaults('unknown').cfg).toBe(7.0)
  })
})

describe('buildQualityPrompts (literal prompt by default)', () => {
  const UI_SUFFIX = ', UI design mockup, high fidelity prototype, professional design'
  const sdxlMode = { model: 'sdxl-lightning', promptSuffix: UI_SUFFIX, negativePromptSuffix: ', blurry, watermark' }
  const fluxMode = { model: 'flux-dev', promptSuffix: UI_SUFFIX, negativePromptSuffix: '' }

  it('sends the prompt verbatim when exactPrompt is true — no UI-design keywords appended', () => {
    const { positive, negative } = buildQualityPrompts('a wolf in a forest', 'ugly', sdxlMode, true)
    expect(positive).toBe('a wolf in a forest')
    expect(positive).not.toContain('UI design mockup')
    expect(negative).toBe('ugly')
  })

  it('appends the UI-design suffix only when enhancement is explicitly enabled', () => {
    const { positive, negative } = buildQualityPrompts('a wolf in a forest', 'ugly', sdxlMode, false)
    expect(positive).toBe('a wolf in a forest' + UI_SUFFIX)
    expect(negative).toContain('blurry')
  })

  it('forces an empty negative prompt for FLUX regardless of enhancement (flow-matching ignores it)', () => {
    expect(buildQualityPrompts('cat', 'ugly', fluxMode, true).negative).toBe('')
    expect(buildQualityPrompts('cat', 'ugly', fluxMode, false).negative).toBe('')
  })
})

describe('checkConnection', () => {
  it('connects to the first reachable host and returns its checkpoints', async () => {
    httpMock.responders.set('/system_stats', { statusCode: 200, body: '' })
    httpMock.responders.set('/object_info/CheckpointLoaderSimple', {
      statusCode: 200,
      body: JSON.stringify({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['model-a.safetensors', 'model-b.safetensors']] } } } }),
    })

    const result = await comfyuiService.checkConnection()
    expect(result.connected).toBe(true)
    expect(result.models).toEqual(['model-a.safetensors', 'model-b.safetensors'])
    expect(comfyuiService.getBaseUrl()).toBe('http://127.0.0.1:8188')
  })

  it('reports not connected when no host responds', async () => {
    const result = await comfyuiService.checkConnection()
    expect(result.connected).toBe(false)
    expect(result.error).toBeTruthy()
  })
})

describe('object_info fetches', () => {
  it('parses checkpoint and sampler lists, returning [] on failure', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce(okJson({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a.safetensors']] } } } }))
    expect(await comfyuiService.getCheckpoints()).toEqual(['a.safetensors'])

    fetchMock.mockResolvedValueOnce(okJson({ KSampler: { input: { required: { sampler_name: [['euler', 'dpmpp_2m']] } } } }))
    expect(await comfyuiService.getSamplers()).toEqual(['euler', 'dpmpp_2m'])

    fetchMock.mockResolvedValueOnce(notOk())
    expect(await comfyuiService.getLoRAs()).toEqual([])
  })
})

describe('capability cache', () => {
  it('caches getFluxCapabilities and re-fetches only after invalidation', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValue(okJson({}))

    const first = await comfyuiService.getFluxCapabilities()
    expect(first.fluxGuidance).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(6) // one probe per FLUX node

    await comfyuiService.getFluxCapabilities()
    expect(fetchMock).toHaveBeenCalledTimes(6) // served from cache

    comfyuiService.invalidateCapabilityCache()
    await comfyuiService.getFluxCapabilities()
    expect(fetchMock).toHaveBeenCalledTimes(12) // probed again
  })

  it('expires the cache after the TTL elapses', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValue(okJson({}))

    await comfyuiService.getFluxCapabilities()
    expect(fetchMock).toHaveBeenCalledTimes(6)

    vi.setSystemTime(61_000) // > 60s TTL
    await comfyuiService.getFluxCapabilities()
    expect(fetchMock).toHaveBeenCalledTimes(12)

    vi.useRealTimers()
  })
})

describe('WebSocket connection', () => {
  it('connects via the fake socket and reports connected', async () => {
    expect(comfyuiService.isWebSocketConnected()).toBe(false)
    await svc.connectWebSocket()
    expect(comfyuiService.isWebSocketConnected()).toBe(true)
    expect(FakeWebSocket.last?.url).toContain('ws://127.0.0.1:8188/ws?clientId=')
  })
})

describe('progress message handling', () => {
  function deliver(message: object) {
    svc.handleWebSocketMessage(JSON.stringify(message))
  }

  it('drives a registered progress callback through the generation lifecycle', () => {
    const updates: any[] = []
    const dispose = comfyuiService.onProgress('p1', (p) => updates.push(p))

    deliver({ type: 'execution_start', data: { prompt_id: 'p1' } })
    deliver({ type: 'progress', data: { prompt_id: 'p1', value: 5, max: 20 } })
    deliver({ type: 'executing', data: { prompt_id: 'p1', node: null } })

    expect(updates[0]).toMatchObject({ status: 'running', currentStep: 0 })
    expect(updates[1]).toMatchObject({ status: 'running', currentStep: 5, totalSteps: 20 })
    expect(updates[2]).toMatchObject({ status: 'completed' })

    dispose()
    deliver({ type: 'execution_start', data: { prompt_id: 'p1' } })
    expect(updates).toHaveLength(3) // no more after unsubscribe
  })

  it('captures execution errors and reports an error status', () => {
    const updates: any[] = []
    comfyuiService.onProgress('p2', (p) => updates.push(p))

    deliver({ type: 'execution_error', data: { prompt_id: 'p2', exception_message: 'CUDA OOM' } })

    expect(updates.at(-1)).toMatchObject({ status: 'error' })
    expect(svc.promptErrors.get('p2')).toBe('CUDA OOM')
  })

  it('ignores non-JSON messages without throwing', () => {
    expect(() => deliver('not json' as never)).not.toThrow()
  })
})
