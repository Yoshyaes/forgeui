/**
 * Test factory for `window.forgeAPI`.
 *
 * Renderer stores call IPC methods through `window.forgeAPI?.<ns>.<method>`.
 * This builds a `vi.fn()`-backed mock with sane default resolutions and installs
 * it on `window`. Tests grab the returned object to override per-method
 * (`api.gallery.listImages.mockResolvedValue(...)`) and to assert calls.
 *
 * NOTE: the method set here matches what the stores ACTUALLY call at runtime,
 * which is broader than the `ForgeAPI` type in global.d.ts (e.g. project.createFull,
 * workspace.*, template.* are called but not declared). The mock is intentionally
 * untyped (`any`) so it can expose those.
 */
import { vi } from 'vitest'

export function createForgeAPIMock() {
  return {
    gallery: {
      listImages: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      addImage: vi.fn(async (image: any) => image),
      getImage: vi.fn().mockResolvedValue(null),
      updateImage: vi.fn().mockResolvedValue(null),
      deleteImage: vi.fn().mockResolvedValue(true),
      bulkDelete: vi.fn().mockResolvedValue(0),
      createCollection: vi.fn(async (collection: any) => collection),
      listCollections: vi.fn().mockResolvedValue([]),
      deleteCollection: vi.fn().mockResolvedValue(true),
      cacheImage: vi.fn().mockResolvedValue({ localPath: undefined, thumbnailPath: undefined }),
      getImageData: vi.fn().mockResolvedValue({ error: 'File not found' }),
      getStats: vi.fn().mockResolvedValue(null),
    },
    project: {
      createFull: vi.fn().mockResolvedValue(null),
      getFull: vi.fn().mockResolvedValue(null),
      saveFull: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(true),
      duplicate: vi.fn().mockResolvedValue(null),
      getRecent: vi.fn().mockResolvedValue([]),
    },
    workspace: {
      list: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue(null),
      delete: vi.fn().mockResolvedValue(true),
    },
    template: {
      list: vi.fn().mockResolvedValue([]),
      createFromProject: vi.fn().mockResolvedValue(null),
    },
    comfyui: {
      getHealth: vi.fn().mockResolvedValue({ connected: false, checkedAt: 0, since: 0 }),
      checkHealth: vi.fn().mockResolvedValue({ connected: false, checkedAt: 1, since: 1 }),
      onHealth: vi.fn().mockReturnValue(() => {}),
      generateStudio: vi.fn().mockResolvedValue({ success: true, images: [], warnings: [] }),
      cancelStudio: vi.fn().mockResolvedValue({ success: true, cancelled: 0 }),
      getStudioCapabilities: vi.fn().mockResolvedValue({
        connected: true,
        families: {
          flux: { available: true, checkpoint: 'flux1-dev-fp8.safetensors' },
          sdxl: { available: true, checkpoint: 'Juggernaut_X_RunDiffusion.safetensors' },
          illustrious: { available: true, checkpoint: 'illustriousXL_v01.safetensors' },
          'sdxl-lightning': { available: true, checkpoint: 'sdxl_lightning_8step.safetensors' },
        },
        loras: [],
        upscaleModels: ['4x-UltraSharp.pth'],
        pag: true,
        ollama: false,
      }),
      onProgress: vi.fn(() => () => {}),
    },
    jobs: {
      setWatching: vi.fn(async (on: boolean) => ({ watching: on, queued: 0, running: null, waitingForComfy: false, folder: 'C:\\Docs\\ForgeUI\\jobs' })),
      getStatus: vi.fn().mockResolvedValue(null),
      openFolder: vi.fn().mockResolvedValue({ ok: true }),
      onStatus: vi.fn(() => () => {}),
      onRun: vi.fn(() => () => {}),
      reportResult: vi.fn(),
    },
    assets: {
      saveFiles: vi.fn().mockResolvedValue({ success: true, directory: '/tmp/forge-assets', written: [] }),
    },
  }
}

export type ForgeAPIMock = ReturnType<typeof createForgeAPIMock>

/** Build a fresh mock and install it on `window.forgeAPI`. Returns the mock. */
export function installForgeAPIMock(): ForgeAPIMock {
  const api = createForgeAPIMock()
  ;(globalThis as any).window.forgeAPI = api
  return api
}

export function clearForgeAPIMock() {
  delete (globalThis as any).window.forgeAPI
}
