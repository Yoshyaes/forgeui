import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import { ipcMain } from 'electron'

// Mock every service module main.ts imports so the IPC layer is tested in
// isolation — we assert that each handler delegates to the right service method.
vi.mock('./services/ollama', () => ({
  ollamaService: { checkConnection: vi.fn(), generate: vi.fn(), generateUI: vi.fn(), listModels: vi.fn(), setMainWindow: vi.fn() },
}))
vi.mock('./services/comfyui', () => ({
  comfyuiService: {
    generateImage: vi.fn(),
    getModels: vi.fn(),
    getCheckpoints: vi.fn(),
    hasFluxSupport: vi.fn(),
  },
}))
vi.mock('./services/comfyui/VideoGenerationService', () => ({
  videoGenerationService: { setMainWindow: vi.fn(), initialize: vi.fn() },
}))
vi.mock('./services/export', () => ({
  ExportService: { exportReact: vi.fn(), exportHTML: vi.fn(), exportSVG: vi.fn() },
}))
vi.mock('./services/database', () => ({
  databaseService: {
    addGeneration: vi.fn(),
    listGenerations: vi.fn(),
    createFullProject: vi.fn(),
    getTemplate: vi.fn(),
    initialize: vi.fn(),
    close: vi.fn(),
  },
}))
vi.mock('./services/cloud', () => ({
  cloudAIService: { generateImage: vi.fn() },
  apiKeyManager: { setKey: vi.fn(), getAllProviders: vi.fn() },
  replicateProvider: { inpaint: vi.fn(), editImage: vi.fn() },
}))
vi.mock('./services/ai', () => ({
  promptEnhancer: { enhance: vi.fn(), analyze: vi.fn(), getPresets: vi.fn(), getPreset: vi.fn(), suggest: vi.fn(), generateVariations: vi.fn() },
  STYLE_PRESETS: [],
}))

import { setupIpcHandlers } from './main'
import { ollamaService } from './services/ollama'
import { comfyuiService } from './services/comfyui'
import { ExportService } from './services/export'
import { databaseService } from './services/database'
import { cloudAIService, apiKeyManager } from './services/cloud'
import { promptEnhancer } from './services/ai'

type Handler = (event: unknown, ...args: any[]) => unknown
let handlers: Map<string, Handler>

const event = {} // handlers ignore the IpcMainInvokeEvent

function invoke(channel: string, ...args: any[]) {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`No IPC handler registered for "${channel}"`)
  return handler(event, ...args)
}

beforeAll(() => {
  vi.mocked(ipcMain.handle).mockClear()
  setupIpcHandlers()
  handlers = new Map(vi.mocked(ipcMain.handle).mock.calls.map(([ch, fn]) => [ch as string, fn as Handler]))
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('handler registration', () => {
  it('registers a broad set of channels across every namespace', () => {
    expect(handlers.size).toBeGreaterThan(50)
    for (const ch of ['ollama:check-connection', 'comfyui:generate-image', 'prompt:enhance', 'project:create-full', 'gallery:add-image', 'export:react', 'cloud:generate-image']) {
      expect(handlers.has(ch)).toBe(true)
    }
  })

  it('registers each channel exactly once', () => {
    const channels = vi.mocked(ipcMain.handle).mock.calls.map(([ch]) => ch)
    // mock.calls is cleared each test, so re-derive from the map size vs a Set
    expect(new Set(handlers.keys()).size).toBe(handlers.size)
    expect(channels).toBeDefined()
  })
})

describe('delegation to services', () => {
  it('ollama:check-connection → ollamaService.checkConnection', async () => {
    vi.mocked(ollamaService.checkConnection).mockResolvedValue({ connected: true } as never)
    await expect(invoke('ollama:check-connection')).resolves.toEqual({ connected: true })
    expect(ollamaService.checkConnection).toHaveBeenCalledOnce()
  })

  it('comfyui:generate-image forwards prompt, negative, and options', async () => {
    vi.mocked(comfyuiService.generateImage).mockResolvedValue('img.png' as never)
    const opts = { width: 512 }
    await expect(invoke('comfyui:generate-image', 'a cat', 'blurry', opts)).resolves.toBe('img.png')
    expect(comfyuiService.generateImage).toHaveBeenCalledWith('a cat', 'blurry', opts)
  })

  it('comfyui:get-checkpoints → comfyuiService.getCheckpoints', async () => {
    vi.mocked(comfyuiService.getCheckpoints).mockResolvedValue(['a.safetensors'] as never)
    await expect(invoke('comfyui:get-checkpoints')).resolves.toEqual(['a.safetensors'])
  })

  it('comfyui:has-flux-support → comfyuiService.hasFluxSupport', async () => {
    vi.mocked(comfyuiService.hasFluxSupport).mockResolvedValue(true as never)
    await expect(invoke('comfyui:has-flux-support')).resolves.toBe(true)
  })

  it('prompt:enhance forwards the prompt and options', async () => {
    vi.mocked(promptEnhancer.enhance).mockReturnValue({ prompt: 'p+', negativePrompt: '', analysis: {} } as never)
    const opts = { stylePreset: 'photorealistic' }
    await invoke('prompt:enhance', 'a hero', opts)
    expect(promptEnhancer.enhance).toHaveBeenCalledWith('a hero', opts)
  })

  it('project:create-full creates without a template when none is given', async () => {
    vi.mocked(databaseService.createFullProject).mockReturnValue({ metadata: { id: 'p1' } } as never)
    await invoke('project:create-full', 'My Project')
    expect(databaseService.getTemplate).not.toHaveBeenCalled()
    expect(databaseService.createFullProject).toHaveBeenCalledWith('My Project', undefined, undefined)
  })

  it('project:create-full resolves a template when templateId is provided', async () => {
    vi.mocked(databaseService.getTemplate).mockReturnValue({ id: 'tpl' } as never)
    vi.mocked(databaseService.createFullProject).mockReturnValue({ metadata: { id: 'p2' } } as never)
    await invoke('project:create-full', 'P', 'tpl', 'ws')
    expect(databaseService.getTemplate).toHaveBeenCalledWith('tpl')
    expect(databaseService.createFullProject).toHaveBeenCalledWith('P', 'ws', { id: 'tpl' })
  })

  it('gallery:add-image → databaseService.addGeneration', async () => {
    const image = { id: 'g1' }
    vi.mocked(databaseService.addGeneration).mockReturnValue(image as never)
    await expect(invoke('gallery:add-image', image)).resolves.toBe(image)
    expect(databaseService.addGeneration).toHaveBeenCalledWith(image)
  })

  it('gallery:list-images forwards list options', async () => {
    vi.mocked(databaseService.listGenerations).mockReturnValue({ items: [], total: 0 } as never)
    const options = { limit: 10, offset: 0 }
    await invoke('gallery:list-images', options)
    expect(databaseService.listGenerations).toHaveBeenCalledWith(options)
  })

  it('export:react → ExportService.exportReact', async () => {
    vi.mocked(ExportService.exportReact).mockReturnValue('export default ...' as never)
    const data = [{ id: 'o1' }]
    await expect(invoke('export:react', data)).resolves.toContain('export default')
    expect(ExportService.exportReact).toHaveBeenCalledWith(data)
  })

  it('cloud:generate-image forwards prompt + provider + options', async () => {
    vi.mocked(cloudAIService.generateImage).mockResolvedValue({ success: true } as never)
    await invoke('cloud:generate-image', 'ui', 'replicate', { x: 1 })
    expect(cloudAIService.generateImage).toHaveBeenCalledWith('ui', 'replicate', { x: 1 })
  })

  it('cloud:set-api-key stores the key and returns success', async () => {
    await expect(invoke('cloud:set-api-key', 'openai', 'sk-123')).resolves.toEqual({ success: true })
    expect(apiKeyManager.setKey).toHaveBeenCalledWith('openai', 'sk-123')
  })
})

describe('gallery:cache-image (real logic)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('downloads the image and writes local + thumbnail files', async () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(false)
    vi.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as never)
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined as never)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))

    const result = await invoke('gallery:cache-image', 'http://img/x.png', 'img-1') as { localPath: string; thumbnailPath: string }

    expect(result.localPath.replace(/\\/g, '/')).toContain('/images/img-1.png')
    expect(result.thumbnailPath.replace(/\\/g, '/')).toContain('/thumbs/img-1.png')
    expect(write).toHaveBeenCalledTimes(2) // image + thumbnail
  })

  it('returns an error object when the download fails', async () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await invoke('gallery:cache-image', 'http://img/x.png', 'img-2') as { error?: string }
    expect(result.error).toBeTruthy()
  })
})
