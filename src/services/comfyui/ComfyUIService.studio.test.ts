import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// No real network: checkConnection() probes hosts through node:http — refuse them all.
vi.mock('node:http', () => {
  const { EventEmitter } = require('node:events')
  return {
    default: {
      request: () => {
        const req: any = new EventEmitter()
        req.end = () => setTimeout(() => req.emit('error', new Error('ECONNREFUSED')), 0)
        req.destroy = () => {}
        return req
      },
    },
  }
})

// The prompt compiler belongs to another module; the engine only has to call it correctly.
const promptMock = vi.hoisted(() => ({
  compileStudioPrompt: vi.fn(),
  expandPromptWithLLM: vi.fn(),
  getStylePreferredFamily: vi.fn(),
  getStudioStyle: vi.fn(),
}))
vi.mock('../ai/StudioPrompt', () => ({
  compileStudioPrompt: promptMock.compileStudioPrompt,
  expandPromptWithLLM: promptMock.expandPromptWithLLM,
  getStylePreferredFamily: promptMock.getStylePreferredFamily,
}))
vi.mock('../ai/StudioStyles', () => ({ getStudioStyle: promptMock.getStudioStyle }))

import { comfyuiService } from './ComfyUIService'
import { STUDIO_SAVE_NODE_ID } from './StudioWorkflow'

const svc = comfyuiService as any

class FakeWebSocket {
  static OPEN = 1
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  onclose: (() => void) | null = null
  constructor(public url: string) {
    setTimeout(() => {
      this.readyState = FakeWebSocket.OPEN
      this.onopen?.()
    }, 0)
  }
  send() {}
  close() {}
}

const OBJECT_INFO = {
  CheckpointLoaderSimple: {
    input: { required: { ckpt_name: [['Juggernaut_X_RunDiffusion.safetensors', 'illustriousXL_v01.safetensors', 'ltx-video-2b-v0.9.5.safetensors', 'sdxl_lightning_8step.safetensors']] } },
  },
  UNETLoader: { input: { required: { unet_name: [['Wan2_1-T2V-14B_fp8_e4m3fn.safetensors', 'flux1-dev-fp8.safetensors']] } } },
  DualCLIPLoader: { input: { required: { clip_name1: [['clip_l.safetensors', 't5xxl_fp8_e4m3fn.safetensors']] } } },
  VAELoader: { input: { required: { vae_name: [['ae.safetensors']] } } },
  LoraLoader: { input: { required: { lora_name: [[]] } } },
  UpscaleModelLoader: { input: { required: { model_name: ['COMBO', { options: ['4x-UltraSharp.pth'] }] } } },
  KSampler: { input: { required: { sampler_name: [['euler', 'euler_ancestral', 'dpmpp_2m_sde']], scheduler: [['simple', 'karras', 'normal', 'sgm_uniform']] } } },
  FluxGuidance: {}, ModelSamplingFlux: {}, EmptySD3LatentImage: {}, PerturbedAttentionGuidance: {},
  ImageCrop: {}, ImageStitch: {}, SolidMask: {}, MaskComposite: {}, MaskToImage: {}, ImageToMask: {}, ImageBlur: {},
  SetLatentNoiseMask: {}, ImageCompositeMasked: {},
}

interface Backend {
  objectInfo: unknown | null
  ollamaPs: unknown | null
  /** Response for the n-th POST /prompt. */
  onPrompt: (body: any, n: number) => { status: number; body: unknown }
  history: Record<string, unknown>
  prompts: any[]
  uploads: number
}

let backend: Backend

const json = (body: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
})

function success(promptId: string, filename: string) {
  return { [promptId]: { status: { status_str: 'success', completed: true, messages: [] }, outputs: { [STUDIO_SAVE_NODE_ID]: { images: [{ filename, subfolder: '', type: 'output' }] } } } }
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)

  backend = {
    objectInfo: OBJECT_INFO,
    ollamaPs: null,
    onPrompt: (_body, n) => ({ status: 200, body: { prompt_id: `p${n}`, number: n } }),
    history: {},
    prompts: [],
    uploads: 0,
  }

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: any) => {
      if (url.includes(':11434/')) {
        if (backend.ollamaPs === null) throw new Error('ECONNREFUSED')
        return json(backend.ollamaPs)
      }
      if (url.endsWith('/object_info')) return backend.objectInfo ? json(backend.objectInfo) : json({}, 500)
      if (url.endsWith('/prompt')) {
        const body = JSON.parse(init.body)
        backend.prompts.push(body)
        const n = backend.prompts.length
        const response = backend.onPrompt(body, n)
        if (response.status === 200) {
          const id = (response.body as any).prompt_id
          if (!(id in backend.history)) Object.assign(backend.history, success(id, `ForgeUI_studio_0000${n}_.png`))
        }
        return json(response.body, response.status)
      }
      if (url.includes('/history/')) {
        const id = url.split('/history/')[1]
        return json(id in backend.history && backend.history[id] ? { [id]: backend.history[id] } : {})
      }
      if (url.endsWith('/queue')) return json({ queue_running: [], queue_pending: [] })
      if (url.endsWith('/upload/image')) {
        backend.uploads++
        return json({ name: 'studio_init_uploaded.png' })
      }
      throw new Error('unexpected fetch: ' + url)
    })
  )

  promptMock.compileStudioPrompt.mockReset().mockImplementation((input: any) => ({ positive: input.prompt, negative: input.negativePrompt ?? '' }))
  promptMock.expandPromptWithLLM.mockReset().mockResolvedValue(null)
  promptMock.getStylePreferredFamily.mockReset().mockReturnValue(undefined)
  promptMock.getStudioStyle.mockReset().mockReturnValue(undefined)

  svc.discoverAddresses = () => []
  svc.studioOrphans.clear()
  svc.ws = null
  svc.wsConnected = false
  svc.promptErrors.clear()
  svc.studioBatch.clear()
  svc.studioPollMs = 1
  svc.baseUrl = 'http://127.0.0.1:8000'
  comfyuiService.invalidateCapabilityCache()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('getStudioCapabilities', () => {
  it('reports the installed families, upscalers, PAG and Ollama', async () => {
    backend.ollamaPs = { models: [] }
    const caps = await comfyuiService.getStudioCapabilities()
    expect(caps.connected).toBe(true)
    expect(caps.families.flux).toEqual({ available: true, checkpoint: 'flux1-dev-fp8.safetensors' })
    expect(caps.families.sdxl.checkpoint).toBe('Juggernaut_X_RunDiffusion.safetensors')
    expect(caps.families.illustrious.checkpoint).toBe('illustriousXL_v01.safetensors')
    expect(caps.families['sdxl-lightning'].checkpoint).toBe('sdxl_lightning_8step.safetensors')
    expect(caps.loras).toEqual([])
    expect(caps.upscaleModels).toEqual(['4x-UltraSharp.pth'])
    expect(caps.pag).toBe(true)
    expect(caps.ollama).toBe(true)
  })

  it('caches the result and re-probes after invalidation', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>
    const objectInfoCalls = () => fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/object_info')).length
    await comfyuiService.getStudioCapabilities()
    await comfyuiService.getStudioCapabilities()
    expect(objectInfoCalls()).toBe(1)
    comfyuiService.invalidateCapabilityCache()
    await comfyuiService.getStudioCapabilities()
    expect(objectInfoCalls()).toBe(2)
    await comfyuiService.getStudioCapabilities(true)
    expect(objectInfoCalls()).toBe(3)
  })

  it('reports disconnected (and does not cache it) when ComfyUI is down', async () => {
    backend.objectInfo = null
    const down = await comfyuiService.getStudioCapabilities()
    expect(down.connected).toBe(false)
    expect(down.families.flux.available).toBe(false)
    backend.objectInfo = OBJECT_INFO
    expect((await comfyuiService.getStudioCapabilities()).connected).toBe(true)
  })
})

describe('generateStudio', () => {
  it('returns the image with its seed, exact prompts, routed model and resolved settings', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'a red fox', negativePrompt: 'blurry', model: 'sdxl', quality: 'draft', seed: 99 })
    expect(result.success).toBe(true)
    expect(result.error).toBeUndefined()
    expect(result.images).toEqual([
      { url: 'http://127.0.0.1:8000/view?filename=ForgeUI_studio_00001_.png&subfolder=&type=output', seed: 99, width: 1024, height: 1024 },
    ])
    expect(result.model).toBe('sdxl')
    expect(result.checkpoint).toBe('Juggernaut_X_RunDiffusion.safetensors')
    expect(result.positive).toBe('a red fox')
    expect(result.negative).toBe('blurry')
    expect(result.settings).toMatchObject({ width: 1024, height: 1024, steps: 14, cfg: 4, sampler: 'dpmpp_2m_sde', scheduler: 'karras', hiresFix: false, upscale: 'none', pag: false })

    // What was queued is exactly what was reported.
    const sent = backend.prompts[0]
    expect(sent.client_id).toBe(comfyuiService.getClientId())
    expect(sent.prompt.positive.inputs.text).toBe('a red fox')
    expect(sent.prompt.negative.inputs.text).toBe('blurry')
    expect(sent.prompt.sample.inputs.seed).toBe(99)
    expect(sent.prompt.ckpt.inputs.ckpt_name).toBe('Juggernaut_X_RunDiffusion.safetensors')
  })

  it('auto routes to FLUX and does not send a negative prompt', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'a red fox', negativePrompt: 'blurry', quality: 'draft' })
    expect(result.model).toBe('flux')
    expect(result.negative).toBe('')
    expect(result.settings?.guidance).toBe(3.5)
    expect(result.warnings?.join(' ')).toMatch(/ignores negative prompts/)
    expect(backend.prompts[0].prompt.negative.inputs.text).toBe('')
    expect(backend.prompts[0].prompt.unet.inputs.unet_name).toBe('flux1-dev-fp8.safetensors')
  })

  it('auto follows the style-preferred family and applies style recommendations', async () => {
    promptMock.getStylePreferredFamily.mockReturnValue('illustrious')
    promptMock.getStudioStyle.mockReturnValue({ id: 'anime', recommended: { cfgNudge: -1 } })
    const result = await comfyuiService.generateStudio({ prompt: '1girl', styleId: 'anime' })
    expect(result.model).toBe('illustrious')
    expect(result.settings?.cfg).toBe(5)
    expect(promptMock.compileStudioPrompt).toHaveBeenCalledWith(expect.objectContaining({ styleId: 'anime', family: 'illustrious', promptMode: 'literal' }))
  })

  it('applies promptAffixes after compilation', async () => {
    const result = await comfyuiService.generateStudio({
      prompt: 'a knight', model: 'sdxl', quality: 'draft',
      promptAffixes: { prefix: 'pixel art', suffix: 'white background', negative: 'photo' },
    })
    expect(result.positive).toBe('pixel art, a knight, white background')
    expect(result.negative).toBe('photo')
  })

  it('batch: one prompt per image with consecutive seeds, all returned in order', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'a red fox', model: 'sdxl', quality: 'draft', seed: 500, batchSize: 3 })
    expect(result.success).toBe(true)
    expect(result.images.map((i) => i.seed)).toEqual([500, 501, 502])
    expect(new Set(result.images.map((i) => i.url)).size).toBe(3)
    expect(backend.prompts.map((p) => p.prompt.sample.inputs.seed)).toEqual([500, 501, 502])
    expect(backend.prompts.every((p) => p.prompt.latent.inputs.batch_size === 1)).toBe(true)
  })

  it('picks a random non-negative seed for -1 / undefined and reports it', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: -1 })
    const seed = result.images[0].seed
    expect(Number.isInteger(seed) && seed >= 0).toBe(true)
    expect(backend.prompts[0].prompt.sample.inputs.seed).toBe(seed)
  })

  it('keeps finished images when a later one fails, and says so', async () => {
    backend.history.p2 = {
      status: { status_str: 'error', completed: false, messages: [['execution_error', { node_type: 'KSampler', exception_type: 'torch.OutOfMemoryError', exception_message: 'Allocation on device' }]] },
      outputs: {},
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1, batchSize: 2 })
    expect(result.success).toBe(true)
    expect(result.images.map((i) => i.seed)).toEqual([1])
    expect(result.warnings?.join(' ')).toMatch(/1 of 2 images failed: KSampler: torch.OutOfMemoryError/)
  })

  it('surfaces the real execution error, with an out-of-memory hint', async () => {
    backend.history.p1 = {
      status: { status_str: 'error', completed: false, messages: [['execution_error', { node_type: 'KSampler', exception_type: 'torch.OutOfMemoryError', exception_message: 'Allocation on device' }]] },
      outputs: {},
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl' })
    expect(result.success).toBe(false)
    expect(result.images).toEqual([])
    expect(result.error).toMatch(/KSampler: torch.OutOfMemoryError Allocation on device/)
    expect(result.error).toMatch(/ran out of memory/)
    expect(result.error).toMatch(/Try Draft quality or a smaller size/)
    expect(result.errorCode).toBe('out-of-memory')
    // What was attempted is still reported.
    expect(result.checkpoint).toBe('Juggernaut_X_RunDiffusion.safetensors')
    expect(result.positive).toBe('x')
  })

  it('surfaces a WebSocket-reported error that never reaches history', async () => {
    backend.history.p1 = null
    svc.promptErrors.set('p1', 'CUDA error: out of memory')
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl' })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/CUDA error: out of memory/)
  })

  it("surfaces ComfyUI's validation error when the workflow is rejected", async () => {
    backend.onPrompt = () => ({
      status: 400,
      body: {
        error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation', details: '' },
        node_errors: { ckpt: { class_type: 'CheckpointLoaderSimple', errors: [{ message: 'Value not in list', details: 'ckpt_name' }] } },
      },
    })
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl' })
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Prompt outputs failed validation; CheckpointLoaderSimple \[ckpt\]: Value not in list/)
  })

  it('fails with a clear error when ComfyUI is not running', async () => {
    backend.objectInfo = null
    const result = await comfyuiService.generateStudio({ prompt: 'x' })
    expect(result).toMatchObject({ success: false, images: [] })
    expect(result.error).toMatch(/not reachable/)
    expect(result.errorCode).toBe('comfy-offline')
    expect(backend.prompts).toHaveLength(0)
  })

  it('rejects an empty prompt without queueing anything', async () => {
    const result = await comfyuiService.generateStudio({ prompt: '   ' })
    expect(result).toMatchObject({ success: false, error: 'The prompt is empty.' })
    expect(await comfyuiService.generateStudio(undefined as any)).toMatchObject({ success: false })
    expect(backend.prompts).toHaveLength(0)
  })

  it('never throws: unexpected failures land in result.error', async () => {
    promptMock.compileStudioPrompt.mockImplementation(() => { throw new Error('compiler exploded') })
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl' })
    expect(result).toMatchObject({ success: false, error: 'compiler exploded' })
  })

  it('magic mode falls back to enhanced with a warning when Ollama is down', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', promptMode: 'magic' })
    expect(result.success).toBe(true)
    expect(promptMock.expandPromptWithLLM).toHaveBeenCalledWith('x', 'sdxl', undefined)
    expect(promptMock.compileStudioPrompt).toHaveBeenCalledWith(expect.objectContaining({ promptMode: 'enhanced' }))
    expect(result.warnings?.join(' ')).toMatch(/Ollama was not available/)
  })

  it('warns when Ollama is holding a model in GPU memory', async () => {
    backend.ollamaPs = { models: [{ name: 'qwen2.5:7b', size_vram: 5986631680 }] }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft' })
    expect(result.warnings?.join(' ')).toMatch(/Ollama is holding qwen2.5:7b in GPU memory/)
  })

  it('uploads a data-URL init image and builds an img2img graph', async () => {
    const result = await comfyuiService.generateStudio({
      prompt: 'x', model: 'sdxl', quality: 'draft', initImage: { image: 'data:image/png;base64,AAAA', denoise: 0.4 },
    })
    expect(result.success).toBe(true)
    expect(backend.uploads).toBe(1)
    const graph = backend.prompts[0].prompt
    expect(graph.init_load.inputs.image).toBe('studio_init_uploaded.png')
    expect(graph.sample.inputs.denoise).toBe(0.4)
  })

  it('uses an already-uploaded filename as-is', async () => {
    await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', initImage: { image: 'existing.png' } })
    expect(backend.uploads).toBe(0)
    expect(backend.prompts[0].prompt.init_load.inputs.image).toBe('existing.png')
  })

  it('reports the final pixel size after hires and upscale', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'ultra', seed: 3 })
    expect(result.images[0]).toMatchObject({ width: 3072, height: 3072 })
    expect(result.settings).toMatchObject({ width: 1024, height: 1024, hiresFix: true, upscale: '2x', pag: true })
  })

  it('skips missing LoRAs with a warning instead of failing validation', async () => {
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', loras: [{ name: 'nope.safetensors', strength: 1 }] })
    expect(result.success).toBe(true)
    expect(result.warnings?.join(' ')).toMatch(/"nope.safetensors" is not installed/)
    expect(Object.values(backend.prompts[0].prompt).some((n: any) => n.class_type === 'LoraLoader')).toBe(false)
  })

  it('tags progress events with the batch position', async () => {
    const send = vi.fn()
    comfyuiService.setMainWindow({ isDestroyed: () => false, webContents: { send } } as any)
    await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, seed: 1 })
    comfyuiService.setMainWindow(null as any)
    expect(send).toHaveBeenCalledWith('comfyui:progress', { promptId: 'p1', status: 'queued', batchIndex: 0, batchTotal: 2 })
    expect(send).toHaveBeenCalledWith('comfyui:progress', { promptId: 'p2', status: 'queued', batchIndex: 1, batchTotal: 2 })
    expect(svc.studioBatch.size).toBe(0)
  })
})

describe('cancelStudio', () => {
  it('does nothing when no studio job is active', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    ;(comfyuiService as any).studioActive = new Set()
    expect(await comfyuiService.cancelStudio()).toEqual({ success: true, cancelled: 0 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes only its own prompts and does not interrupt a foreign running job', async () => {
    const calls: Array<{ url: string; body?: string }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
      calls.push({ url: String(url), body: init?.body })
      return { ok: true, json: async () => ({ queue_running: [[0, 'video-job']], queue_pending: [] }) }
    }))
    ;(comfyuiService as any).studioActive = new Set(['mine-1', 'mine-2'])
    const result = await comfyuiService.cancelStudio()
    expect(result).toEqual({ success: true, cancelled: 2 })
    expect(JSON.parse(calls[0].body!)).toEqual({ delete: ['mine-1', 'mine-2'] })
    expect(calls.some((c) => c.url.endsWith('/interrupt'))).toBe(false)
    ;(comfyuiService as any).studioActive = new Set()
    ;(comfyuiService as any).studioCancelled = new Set()
  })

  it('interrupts when the running job is its own', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(String(url))
      return { ok: true, json: async () => ({ queue_running: [[0, 'mine-1']], queue_pending: [] }) }
    }))
    ;(comfyuiService as any).studioActive = new Set(['mine-1'])
    await comfyuiService.cancelStudio()
    expect(urls.some((u) => u.endsWith('/interrupt'))).toBe(true)
    ;(comfyuiService as any).studioActive = new Set()
    ;(comfyuiService as any).studioCancelled = new Set()
  })
})

describe('ComfyUI restarts during a generation', () => {
  type Phase = 'running' | 'down' | 'back' | 'busy'
  let phase: Phase
  let calls: { history: number; queue: number }
  /** Called before each history/queue answer, so a test can move ComfyUI through its phases. */
  let onPoll: (kind: 'history' | 'queue') => void

  beforeEach(() => {
    phase = 'running'
    calls = { history: 0, queue: 0 }
    onPoll = () => {}
    backend.history.p1 = null // queued and not finished
    const base = fetch as unknown as (url: string, init?: any) => Promise<any>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: any) => {
        const kind = url.includes('/history/') ? 'history' : url.endsWith('/queue') ? 'queue' : null
        if (!kind) return base(url, init)
        calls[kind]++
        onPoll(kind)
        if (phase === 'down') throw new TypeError('fetch failed')
        if (phase === 'busy') return json({}, 500)
        if (kind === 'queue') {
          return json(phase === 'running' ? { queue_running: [[0, 'p1', {}]], queue_pending: [[1, 'p2', {}]] } : { queue_running: [], queue_pending: [] })
        }
        return base(url, init)
      })
    )
  })

  it('stops with "ComfyUI restarted during this job" once nothing is listening', async () => {
    onPoll = () => {
      if (calls.history === 4) phase = 'down'
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(result).toMatchObject({ success: false, error: 'ComfyUI restarted during this job.', errorCode: 'comfy-restarted' })
    // Three refused polls in a row, not the 10-minute timeout.
    expect(calls.history).toBe(6)
    expect(svc.studioActive.size).toBe(0)
    expect(svc.studioNodeTypes.size).toBe(0)
  })

  it('a quick restart: after the socket dropped, two misses are enough', async () => {
    onPoll = (kind) => {
      if (kind === 'history' && calls.history === 3) {
        svc.wsDrops++
        phase = 'back'
      }
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(result.errorCode).toBe('comfy-restarted')
    expect(calls.history).toBe(4)
  })

  it('a prompt that leaves the queue without a result counts as a restart too', async () => {
    onPoll = (kind) => {
      if (kind === 'history' && calls.history === 3) phase = 'back'
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(result.errorCode).toBe('comfy-restarted')
    expect(calls.history).toBe(10) // 2 while queued, then 8 misses
  })

  it('a busy or slow ComfyUI is not a restart', async () => {
    phase = 'busy'
    onPoll = (kind) => {
      if (kind === 'history' && calls.history === 25) {
        phase = 'running'
        Object.assign(backend.history, success('p1', 'ForgeUI_studio_00001_.png'))
      }
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(result.success).toBe(true)
    expect(result.images).toHaveLength(1)
  })

  it('keeps waiting while the prompt is still queued', async () => {
    onPoll = (kind) => {
      if (kind === 'history' && calls.history === 30) Object.assign(backend.history, success('p1', 'ForgeUI_studio_00001_.png'))
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(result.success).toBe(true)
  })

  it('does not wait for the rest of a batch once a restart lost it', async () => {
    backend.history.p2 = null
    onPoll = () => {
      if (calls.history === 2) phase = 'down'
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1, batchSize: 2 })
    expect(result).toMatchObject({ success: false, errorCode: 'comfy-restarted' })
    const historyUrls = vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/history/'))
    expect(historyUrls.every((url) => url.endsWith('/history/p1'))).toBe(true)
  })

  it('keeps images that finished before the restart, and says how many are missing', async () => {
    backend.history.p1 = success('p1', 'ForgeUI_studio_00001_.png').p1
    backend.history.p2 = null
    onPoll = (kind) => {
      if (kind === 'history' && calls.history === 2) phase = 'down'
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1, batchSize: 2 })
    expect(result.success).toBe(true)
    expect(result.images).toHaveLength(1)
    expect(result.incomplete).toEqual({ missing: 1, total: 2, errorCode: 'comfy-restarted' })
    // Missing images can be retried, so they are not reported as failures.
    expect(result.warnings?.join(' ') ?? '').not.toMatch(/images failed/)
    expect(result.errorCode).toBeUndefined()
  })

  it('follows ComfyUI to another port instead of calling it a restart when the prompt is still there', async () => {
    const probe = vi.spyOn(svc, 'probeHealth').mockImplementation(async () => {
      svc.baseUrl = 'http://127.0.0.1:8001'
      return { connected: true, url: svc.baseUrl }
    })
    onPoll = (kind) => {
      if (kind === 'history' && calls.history === 2) phase = 'down'
      // The old address keeps refusing; the new one has the prompt, which then finishes.
      if (svc.baseUrl.endsWith(':8001')) {
        phase = 'running'
        if (calls.history >= 8) Object.assign(backend.history, success('p1', 'ForgeUI_studio_00001_.png'))
      }
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(probe).toHaveBeenCalledTimes(1)
    expect(result.success).toBe(true)
    expect(result.images[0].url).toMatch(/^http:\/\/127\.0\.0\.1:8001\/view/)
  })

  it('still reports the restart when ComfyUI is nowhere to be found', async () => {
    const probe = vi.spyOn(svc, 'probeHealth').mockResolvedValue({ connected: false })
    onPoll = () => {
      if (calls.history === 2) phase = 'down'
    }
    const result = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(result.errorCode).toBe('comfy-restarted')
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('records node classes while the prompt runs, for progress events', async () => {
    let seen: Record<string, string> | undefined
    onPoll = () => {
      seen = svc.studioNodeTypes.get('p1')
      Object.assign(backend.history, success('p1', 'ForgeUI_studio_00001_.png'))
    }
    await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1 })
    expect(seen?.ckpt).toBe('CheckpointLoaderSimple')
    expect(seen?.sample).toBe('KSampler')
  })

  describe('the retry collects what ComfyUI finished instead of generating it again', () => {
    const seedOf = (posted: any): number | undefined => {
      for (const node of Object.values(posted.prompt) as any[]) {
        const v = node?.inputs?.seed ?? node?.inputs?.noise_seed
        if (typeof v === 'number') return v
      }
      return undefined
    }
    /** First try: both prompts queued, then ComfyUI goes away mid-job. */
    async function firstTryCutOff(resumeKey: string, seed = 100) {
      backend.history.p2 = null
      onPoll = () => {
        if (calls.history === 2) phase = 'down'
      }
      const first = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed, batchSize: 2, resumeKey })
      expect(first.errorCode).toBe('comfy-restarted')
      expect(backend.prompts).toHaveLength(2)
      onPoll = () => {}
    }

    it('ComfyUI kept or restored the queue and finished both: the retry collects them from /history and queues nothing', async () => {
      await firstTryCutOff('job:restart-test-02')
      phase = 'back'
      Object.assign(backend.history, success('p1', 'ForgeUI_studio_00071_.png'), success('p2', 'ForgeUI_studio_00072_.png'))

      // The retry asks for a random seed again; the images it gets back keep their real seeds.
      const retry = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:restart-test-02' })
      expect(retry.success).toBe(true)
      expect(backend.prompts).toHaveLength(2) // no new POST /prompt
      expect(retry.images.map((i) => [new URL(i.url).searchParams.get('filename'), i.seed])).toEqual([
        ['ForgeUI_studio_00071_.png', 100],
        ['ForgeUI_studio_00072_.png', 101],
      ])
      const historyUrls = vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/history/'))
      expect(historyUrls.slice(-2)).toEqual(['http://127.0.0.1:8000/history/p1', 'http://127.0.0.1:8000/history/p2'])
    })

    it('a prompt still in the queue is waited for, not queued twice', async () => {
      await firstTryCutOff('job:still-queued')
      phase = 'running' // /queue lists p1 (running) and p2 (pending)
      let polls = 0
      onPoll = (kind) => {
        if (kind === 'history' && ++polls === 6) {
          Object.assign(backend.history, success('p1', 'ForgeUI_studio_00071_.png'), success('p2', 'ForgeUI_studio_00072_.png'))
        }
      }
      const retry = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:still-queued' })
      expect(retry.success).toBe(true)
      expect(retry.images).toHaveLength(2)
      expect(backend.prompts).toHaveLength(2)
      expect(svc.studioActive.size).toBe(0)
    })

    it('only what is really lost is queued again, with its original seed', async () => {
      await firstTryCutOff('job:half', 100)
      phase = 'back'
      Object.assign(backend.history, success('p1', 'ForgeUI_studio_00071_.png')) // p2 is gone: a real restart
      const retry = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 555, batchSize: 2, resumeKey: 'job:half' })
      expect(retry.success).toBe(true)
      expect(backend.prompts).toHaveLength(3)
      expect(seedOf(backend.prompts[2])).toBe(101)
      expect(retry.images.map((i) => i.seed)).toEqual([100, 101])
    })

    it('a real restart lost everything: the retry generates both again with the original seeds', async () => {
      await firstTryCutOff('job:all-lost', 100)
      phase = 'back'
      const retry = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:all-lost' })
      expect(retry.success).toBe(true)
      expect(backend.prompts.slice(2).map(seedOf)).toEqual([100, 101])
    })

    it("another run never picks up this run's prompts, and a key is used once", async () => {
      await firstTryCutOff('run:A')
      phase = 'back'
      Object.assign(backend.history, success('p1', 'ForgeUI_studio_00071_.png'), success('p2', 'ForgeUI_studio_00072_.png'))
      await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'run:B' })
      expect(backend.prompts).toHaveLength(4)
      await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2 })
      expect(backend.prompts).toHaveLength(6)
      await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'run:A' })
      expect(backend.prompts).toHaveLength(6) // collected p1 and p2
      await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'run:A' })
      expect(backend.prompts).toHaveLength(8) // the key was used up
    })

    it('forgets cut-off prompts after an hour', async () => {
      await firstTryCutOff('job:old')
      svc.studioOrphans.get('job:old').savedAt -= 61 * 60 * 1000
      phase = 'back'
      Object.assign(backend.history, success('p1', 'ForgeUI_studio_00071_.png'), success('p2', 'ForgeUI_studio_00072_.png'))
      await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:old' })
      expect(backend.prompts).toHaveLength(4)
    })

    /** First try: image 1 of 2 finishes, then ComfyUI goes away and image 2 is lost. */
    async function firstTryHalfDone(resumeKey: string) {
      backend.history.p1 = success('p1', 'ForgeUI_studio_00001_.png').p1
      backend.history.p2 = null
      onPoll = (kind) => {
        if (kind === 'history' && calls.history === 2) phase = 'down'
      }
      const first = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 100, batchSize: 2, resumeKey })
      expect(first.success).toBe(true)
      expect(first.images.map((i) => i.seed)).toEqual([100])
      expect(first.incomplete).toEqual({ missing: 1, total: 2, errorCode: 'comfy-restarted' })
      onPoll = () => {}
    }

    it('a batch cut short: the retry generates only the missing image, with its original seed', async () => {
      await firstTryHalfDone('job:half-batch')
      phase = 'back' // a real restart: p2 is gone
      const historyBefore = vi.mocked(fetch).mock.calls.length
      const retry = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:half-batch' })
      expect(retry.success).toBe(true)
      expect(retry.incomplete).toBeUndefined()
      expect(backend.prompts).toHaveLength(3) // one new prompt, not two
      expect(seedOf(backend.prompts[2])).toBe(101)
      expect(retry.images.map((i) => i.seed)).toEqual([101])
      // The image that already came back is not looked up or fetched again.
      const urls = vi.mocked(fetch).mock.calls.slice(historyBefore).map(([url]) => String(url))
      expect(urls.some((u) => u.endsWith('/history/p1'))).toBe(false)
    })

    it('a batch cut short whose missing prompt ComfyUI still finished: the retry just collects it', async () => {
      await firstTryHalfDone('job:half-kept')
      phase = 'back'
      Object.assign(backend.history, success('p2', 'ForgeUI_studio_00002_.png'))
      const retry = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:half-kept' })
      expect(backend.prompts).toHaveLength(2)
      expect(retry.images.map((i) => [new URL(i.url).searchParams.get('filename'), i.seed])).toEqual([['ForgeUI_studio_00002_.png', 101]])
    })

    it('remembers what finished across tries: a retry that is cut off again still skips it next time', async () => {
      await firstTryHalfDone('job:twice')
      // Second try: ComfyUI goes away again before the requeued image finishes.
      phase = 'back'
      backend.onPrompt = (_body, n) => ({ status: 200, body: { prompt_id: `p${n}`, number: n } })
      onPoll = (kind) => {
        if (kind === 'history') {
          backend.history.p3 = null
          phase = 'down'
        }
      }
      const second = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:twice' })
      expect(second.errorCode).toBe('comfy-restarted')
      expect(svc.studioOrphans.get('job:twice')).toMatchObject({ done: [0], prompts: [{ index: 1, seed: 101, promptId: 'p3' }] })
      onPoll = () => {}
      phase = 'back'
      const third = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', batchSize: 2, resumeKey: 'job:twice' })
      expect(third.success).toBe(true)
      expect(backend.prompts.slice(3).map(seedOf)).toEqual([101])
    })

    it('a run that finished normally leaves nothing behind', async () => {
      Object.assign(backend.history, success('p1', 'ForgeUI_studio_00001_.png'))
      const ok = await comfyuiService.generateStudio({ prompt: 'x', model: 'sdxl', quality: 'draft', seed: 1, resumeKey: 'run:fine' })
      expect(ok.success).toBe(true)
      expect(svc.studioOrphans.size).toBe(0)
    })
  })
})
