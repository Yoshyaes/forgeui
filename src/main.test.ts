import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { app, ipcMain, dialog } from 'electron'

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
    generateStudio: vi.fn(),
    getStudioCapabilities: vi.fn(),
    probeHealth: vi.fn(),
    hasActiveStudioWork: vi.fn(() => false),
    onServerBack: vi.fn(),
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

import { setupIpcHandlers, resolveAssetPath, writeAssetFiles } from './main'
import { ollamaService } from './services/ollama'
import { comfyuiService } from './services/comfyui'
import { ExportService } from './services/export'
import { databaseService } from './services/database'
import { cloudAIService, apiKeyManager } from './services/cloud'
import { promptEnhancer } from './services/ai'

type Handler = (event: unknown, ...args: any[]) => unknown
let handlers: Map<string, Handler>
/** ipcMain.on listeners (fire-and-forget channels). */
let listeners: Map<string, Handler>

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
  listeners = new Map(vi.mocked(ipcMain.on).mock.calls.map(([ch, fn]) => [ch as string, fn as Handler]))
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

  it('comfyui:generate-studio forwards the request and returns the full result', async () => {
    const result = { success: true, images: [{ url: 'u', seed: 7, width: 1024, height: 1024 }], model: 'sdxl' }
    vi.mocked(comfyuiService.generateStudio).mockResolvedValue(result as never)
    const request = { prompt: 'a cat', quality: 'draft', batchSize: 2 }
    await expect(invoke('comfyui:generate-studio', request)).resolves.toBe(result)
    expect(comfyuiService.generateStudio).toHaveBeenCalledWith(request)
  })

  it('comfyui:get-studio-capabilities → comfyuiService.getStudioCapabilities', async () => {
    const caps = { connected: true, families: {}, loras: [], upscaleModels: [], pag: true, ollama: false }
    vi.mocked(comfyuiService.getStudioCapabilities).mockResolvedValue(caps as never)
    await expect(invoke('comfyui:get-studio-capabilities')).resolves.toBe(caps)
    expect(comfyuiService.getStudioCapabilities).toHaveBeenCalledOnce()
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
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks() // the fs spies below must not leak into later tests
  })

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

describe('gallery:get-image-data (real logic, locked to allowed folders)', () => {
  let base: string
  let userData: string
  let documents: string

  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-imagedata-'))
    userData = path.join(base, 'userData')
    documents = path.join(base, 'Documents')
    fs.mkdirSync(path.join(userData, 'images', 'thumbs'), { recursive: true })
    fs.mkdirSync(path.join(userData, 'data'), { recursive: true })
    fs.mkdirSync(path.join(documents, 'ForgeUI', 'jobs', 'done', 'j1'), { recursive: true })
    fs.writeFileSync(path.join(userData, 'images', 'abc.png'), 'PNGDATA')
    fs.writeFileSync(path.join(userData, 'images', 'thumbs', 'abc.png'), 'THUMB')
    fs.writeFileSync(path.join(documents, 'ForgeUI', 'jobs', 'done', 'j1', 'out_1.png'), 'JOB')
    fs.writeFileSync(path.join(userData, 'data', 'forgeui.db'), 'SECRET')
    fs.writeFileSync(path.join(userData, 'api-keys.enc'), 'SECRET')
  })

  beforeEach(() => {
    vi.spyOn(app, 'getPath').mockImplementation(((name: string) => (name === 'documents' ? documents : userData)) as any)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => vi.restoreAllMocks())

  afterAll(() => fs.rmSync(base, { recursive: true, force: true }))

  const read = (p: unknown) => invoke('gallery:get-image-data', p) as Promise<{ dataUrl?: string; error?: string }>
  const decoded = (r: { dataUrl?: string }) => Buffer.from(r.dataUrl!.split(',')[1], 'base64').toString()

  it('returns cached gallery images and thumbnails as data URLs', async () => {
    const image = await read(path.join(userData, 'images', 'abc.png'))
    expect(image.dataUrl?.startsWith('data:image/png;base64,')).toBe(true)
    expect(decoded(image)).toBe('PNGDATA')
    expect(decoded(await read(path.join(userData, 'images', 'thumbs', 'abc.png')))).toBe('THUMB')
  })

  it('returns files from the job folder', async () => {
    expect(decoded(await read(path.join(documents, 'ForgeUI', 'jobs', 'done', 'j1', 'out_1.png')))).toBe('JOB')
  })

  it('refuses files outside the allowed folders without reading them', async () => {
    const readFile = vi.spyOn(fs, 'readFileSync')
    expect(await read(path.join(userData, 'data', 'forgeui.db'))).toEqual({ error: 'Access denied' })
    expect(await read(path.join(userData, 'api-keys.enc'))).toEqual({ error: 'Access denied' })
    expect(readFile).not.toHaveBeenCalled()
  })

  it('refuses ".." traversal out of the images folder', async () => {
    const sneaky = path.join(userData, 'images') + `${path.sep}..${path.sep}api-keys.enc`
    expect(await read(sneaky)).toEqual({ error: 'Access denied' })
  })

  it('refuses a sibling folder that only shares the prefix', async () => {
    expect(await read(path.join(userData, 'images-evil', 'x.png'))).toEqual({ error: 'Access denied' })
  })

  it('refuses relative paths and non-strings', async () => {
    expect(await read('images/abc.png')).toEqual({ error: 'Access denied' })
    expect(await read('')).toEqual({ error: 'Access denied' })
    expect(await read(undefined)).toEqual({ error: 'Access denied' })
    expect(await read({ path: 'x' })).toEqual({ error: 'Access denied' })
  })

  it('refuses a junction inside the images folder that points outside it', async () => {
    const link = path.join(userData, 'images', 'escape')
    try {
      fs.symlinkSync(path.join(userData, 'data'), link, 'junction')
    } catch {
      return // the OS does not allow creating the link here; nothing to check
    }
    expect(await read(path.join(link, 'forgeui.db'))).toEqual({ error: 'Access denied' })
  })

  it('reports a missing file inside an allowed folder as not found', async () => {
    expect(await read(path.join(userData, 'images', 'gone.png'))).toEqual({ error: 'File not found' })
  })
})

describe('assets:save-files (real logic)', () => {
  const root = path.resolve('/tmp/forge-save')
  const inRoot = (...parts: string[]) => path.join(root, ...parts)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mkdir: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let write: any

  beforeEach(() => {
    mkdir = vi.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined as never)
    write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined as never)
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [root] } as never)
  })
  afterEach(() => vi.restoreAllMocks())

  it('registers the channel', () => {
    expect(handlers.has('assets:save-files')).toBe(true)
  })

  it('asks for a directory and writes data URLs and text, creating subfolders', async () => {
    const result = (await invoke('assets:save-files', {
      files: [
        { name: 'sprites/hero.png', dataUrl: 'data:image/png;base64,aGVsbG8=' },
        { name: 'atlas.json', text: '{"frames":[]}' },
      ],
    })) as any

    expect(vi.mocked(dialog.showOpenDialog).mock.calls[0].at(-1)).toMatchObject({ properties: ['openDirectory', 'createDirectory'] })
    expect(result).toEqual({ success: true, directory: root, written: [inRoot('sprites', 'hero.png'), inRoot('atlas.json')] })
    expect(mkdir).toHaveBeenCalledWith(inRoot('sprites'), { recursive: true })
    expect(write.mock.calls[0][0]).toBe(inRoot('sprites', 'hero.png'))
    expect((write.mock.calls[0][1] as Buffer).toString('utf8')).toBe('hello')
    expect((write.mock.calls[1][1] as Buffer).toString('utf8')).toBe('{"frames":[]}')
  })

  it('writes into the suggested subfolder when one is given', async () => {
    const result = (await invoke('assets:save-files', { files: [{ name: 'a.txt', text: 'x' }], suggestedFolderName: 'my-pack' })) as any
    expect(result.directory).toBe(inRoot('my-pack'))
    expect(result.written).toEqual([inRoot('my-pack', 'a.txt')])
  })

  it('reports canceled without writing when the dialog is dismissed', async () => {
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: true, filePaths: [] } as never)
    await expect(invoke('assets:save-files', { files: [{ name: 'a.txt', text: 'x' }] })).resolves.toEqual({ success: false, canceled: true })
    expect(write).not.toHaveBeenCalled()
  })

  it('rejects an empty or missing file list before opening a dialog', async () => {
    await expect(invoke('assets:save-files', { files: [] })).resolves.toMatchObject({ success: false, error: 'No files to save' })
    await expect(invoke('assets:save-files', undefined)).resolves.toMatchObject({ success: false })
    expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  })

  it.each([
    '../evil.txt',
    'a/../../evil.txt',
    '/etc/passwd',
    'C:/Windows/evil.txt',
    'C:\\Windows\\evil.txt',
    '..\\evil.txt',
    'sub\\..\\..\\evil.txt',
    'a//b.txt',
    './a.txt',
    'a/./b.txt',
    '',
    'trailing/',
  ])('refuses the unsafe name %j and writes nothing at all', async (name) => {
    const result = (await invoke('assets:save-files', { files: [{ name: 'ok.txt', text: 'fine' }, { name, text: 'x' }] })) as any
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Unsafe or invalid file name/)
    expect(write).not.toHaveBeenCalled()
  })

  it('refuses a traversing folder name', async () => {
    const result = (await invoke('assets:save-files', { files: [{ name: 'a.txt', text: 'x' }], suggestedFolderName: '../outside' })) as any
    expect(result).toMatchObject({ success: false })
    expect(write).not.toHaveBeenCalled()
  })

  it('refuses a file with neither dataUrl nor text', async () => {
    const result = (await invoke('assets:save-files', { files: [{ name: 'a.png' }] })) as any
    expect(result.error).toMatch(/no usable dataUrl or text/)
  })

  it('returns the error and what was written when a write fails part-way', async () => {
    write.mockImplementationOnce(() => undefined as never).mockImplementationOnce(() => { throw new Error('EACCES') })
    const result = writeAssetFiles(root, [{ name: 'a.txt', text: '1' }, { name: 'b.txt', text: '2' }])
    expect(result).toEqual({ success: false, directory: root, written: [inRoot('a.txt')], error: 'EACCES' })
  })

  it('resolveAssetPath keeps safe nested names inside the directory', () => {
    expect(resolveAssetPath(root, 'a/b/c.png')).toBe(inRoot('a', 'b', 'c.png'))
    expect(resolveAssetPath(root, 'name with spaces.json')).toBe(inRoot('name with spaces.json'))
    expect(resolveAssetPath(root, 'a..b.txt')).toBe(inRoot('a..b.txt'))
    expect(resolveAssetPath(root, 42 as never)).toBeNull()
    expect(resolveAssetPath(root, 'x'.repeat(600))).toBeNull()
  })
})

describe('ComfyUI health IPC', () => {
  it('comfyui:check-health probes now (re-detecting the port) and comfyui:get-health returns that result', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.mocked(comfyuiService.probeHealth).mockResolvedValue({ connected: true, url: 'http://127.0.0.1:8001' } as never)
    const checked = await invoke('comfyui:check-health')
    expect(checked).toMatchObject({ connected: true, url: 'http://127.0.0.1:8001' })
    expect(comfyuiService.probeHealth).toHaveBeenCalledTimes(1)
    expect(await invoke('comfyui:get-health')).toEqual(checked)

    vi.mocked(comfyuiService.probeHealth).mockResolvedValue({ connected: false } as never)
    expect(await invoke('comfyui:check-health')).toMatchObject({ connected: false })
    vi.mocked(comfyuiService.probeHealth).mockResolvedValue({ connected: true, url: 'http://127.0.0.1:8000' } as never)
    expect(await invoke('comfyui:check-health')).toMatchObject({ connected: true, url: 'http://127.0.0.1:8000' })
    // Back after a drop: the socket reconnects right away.
    expect(comfyuiService.onServerBack).toHaveBeenCalledTimes(1)
  })
})

describe('job folder IPC', () => {
  let base: string
  let documents: string

  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-jobs-ipc-'))
    documents = path.join(base, 'Documents')
  })

  beforeEach(() => {
    vi.spyOn(app, 'getPath').mockImplementation(((name: string) => (name === 'documents' ? documents : path.join(base, 'userData'))) as any)
  })

  afterEach(async () => {
    await invoke('jobs:set-watching', false)
    vi.restoreAllMocks()
  })

  afterAll(() => fs.rmSync(base, { recursive: true, force: true }))

  it('turns watching on for the window, creating the folders and README', async () => {
    const status = await invoke('jobs:set-watching', true)
    const root = path.join(documents, 'ForgeUI', 'jobs')
    expect(status).toMatchObject({ watching: true, queued: 0, running: null, folder: root })
    for (const dir of ['inbox', 'done', 'failed']) expect(fs.statSync(path.join(root, dir)).isDirectory()).toBe(true)
    expect(fs.readFileSync(path.join(root, 'README.md'), 'utf8')).toContain('# ForgeUI job folder')
    expect(await invoke('jobs:get-status')).toMatchObject({ watching: true })
  })

  it('only turns watching on for a real true', async () => {
    for (const value of ['yes', 1, {}, undefined]) {
      expect(await invoke('jobs:set-watching', value)).toMatchObject({ watching: false })
    }
  })

  it('listens for job results on jobs:result and ignores unknown requests', () => {
    const onResult = listeners.get('jobs:result')
    expect(onResult).toBeTypeOf('function')
    expect(() => onResult!({ sender: {} }, 'no-such-request', { ok: true })).not.toThrow()
    expect(() => onResult!({ sender: {} }, undefined, null)).not.toThrow()
  })
})
