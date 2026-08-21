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
