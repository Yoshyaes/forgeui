import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { GAME_ART_STYLES, getStyle } from '@/lib/gameassets'
import {
  DEFAULT_SETTINGS,
  LORA_STRENGTH,
  MAX_HISTORY,
  REPROCESS_DEBOUNCE_MS,
  assetUsesView,
  availableFamilies,
  buildStudioInput,
  loadStoredSettings,
  matchingLoras,
  resolveFamily,
  useGameAssetStore,
} from './gameAssetStore'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../test/mocks/forgeAPI'
import { dataUrlOf, resetGameAssetStore, sheetImage, spriteImage, studioResult } from '../components/gameassets/testFixtures'
import type { StudioCapabilities } from '../../shared/studio'

let api: ForgeAPIMock
let fetchImageAsDataUrl: ReturnType<typeof vi.fn>
const store = () => useGameAssetStore.getState()

const caps = (available: Partial<Record<'flux' | 'sdxl' | 'illustrious' | 'sdxl-lightning', boolean>>, loras: string[] = []): StudioCapabilities => ({
  connected: true,
  families: {
    flux: { available: !!available.flux },
    sdxl: { available: !!available.sdxl },
    illustrious: { available: !!available.illustrious },
    'sdxl-lightning': { available: !!available['sdxl-lightning'] },
  },
  loras,
  upscaleModels: [],
  pag: false,
  ollama: false,
})

beforeEach(() => {
  api = installForgeAPIMock()
  fetchImageAsDataUrl = vi.fn().mockResolvedValue(dataUrlOf(spriteImage(96)))
  ;(api.comfyui as Record<string, unknown>).fetchImageAsDataUrl = fetchImageAsDataUrl
  resetGameAssetStore({ styleId: 'pixel-8bit', assetTypeId: 'character-sprite', prompt: 'a knight with a blue cape' })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('request built from the form', () => {
  it('Auto compiles for the style\'s preferred family and leaves the seed random', () => {
    const { input, familyNote } = buildStudioInput(store().settings, caps({ flux: true, sdxl: true }))
    expect(input).toMatchObject({ prompt: 'a knight with a blue cape', styleId: 'pixel-8bit', assetTypeId: 'character-sprite', family: 'flux', quality: 'standard', batchSize: 1 })
    expect(input.seed).toBeUndefined()
    expect(input.overrides).toEqual({})
    expect(familyNote).toBeUndefined()
  })

  it('falls back to an installed family and says so when the preferred one is missing', () => {
    expect(getStyle('pixel-8bit')!.preferredFamily).toBe('flux')
    const r = resolveFamily({ family: 'auto', styleId: 'pixel-8bit' }, caps({ sdxl: true, illustrious: true }))
    expect(r.family).toBe('sdxl')
    expect(r.note).toMatch(/FLUX, which is not installed; using SDXL/)
    expect(resolveFamily({ family: 'illustrious', styleId: 'pixel-8bit' }, caps({ flux: true })).note).toMatch(/Illustrious is not installed; using FLUX/)
    // no report yet: nothing is assumed missing
    expect(resolveFamily({ family: 'illustrious', styleId: 'pixel-8bit' }, null)).toEqual({ family: 'illustrious' })
  })

  it('lists only the families the engine reports as available', () => {
    expect(availableFamilies(caps({ flux: true, 'sdxl-lightning': true }))).toEqual(['flux', 'sdxl-lightning'])
    expect(availableFamilies(caps({}))).toEqual([])
    expect(availableFamilies(null)).toHaveLength(4)
  })

  it('passes seed, quality, count, view, extra details and sheet layout through as overrides', () => {
    store().updateSettings({ seed: 42, seedLocked: true, quality: 'high', count: 3, view: 'side', extra: ' glowing eyes ', family: 'sdxl' })
    let { input } = buildStudioInput(store().settings, null)
    expect(input).toMatchObject({ seed: 42, quality: 'high', batchSize: 3, family: 'sdxl' })
    expect(input.overrides).toEqual({ view: 'side', extraPositive: 'glowing eyes' })

    store().updateSettings({ assetTypeId: 'sprite-sheet', action: 'run', cols: 5 })
    input = buildStudioInput(store().settings, null).input
    expect(input.overrides).toMatchObject({ action: 'run', cols: 5 })
    expect(input.overrides?.rows).toBeUndefined()
  })

  it('does not send a view when the style fixes the camera or the type has no view', () => {
    expect(assetUsesView('seamless-texture')).toBe(false)
    expect(assetUsesView('character-sprite')).toBe(true)
    const noView = buildStudioInput({ ...store().settings, view: 'side', assetTypeId: 'seamless-texture' }, null)
    expect(noView.input.overrides?.view).toBeUndefined()
    const cameraStyle = GAME_ART_STYLES.find(s => s.view)!
    const fixed = buildStudioInput({ ...store().settings, view: 'side', styleId: cameraStyle.id }, null)
    expect(fixed.input.overrides?.view).toBeUndefined()
  })

  it('resets layout overrides when the asset type or animation changes, and the LoRA when the style changes', () => {
    store().updateSettings({ assetTypeId: 'sprite-sheet', cols: 7, rows: 2, lora: 'x.safetensors' })
    store().updateSettings({ action: 'idle' })
    expect(store().settings).toMatchObject({ cols: null, rows: 2 })
    store().updateSettings({ assetTypeId: 'icon-set' })
    expect(store().settings).toMatchObject({ cols: null, rows: null })
    store().updateSettings({ styleId: 'pixel-16bit' })
    expect(store().settings.lora).toBe('')
    store().updateSettings({ count: 9 })
    expect(store().settings.count).toBe(4)
  })

  it('matches installed LoRAs to a style by keyword in the file name', () => {
    const style = getStyle('pixel-8bit')
    expect(matchingLoras(style, caps({ flux: true }, ['Pixel_Art-XL.safetensors', 'anime-lineart.safetensors', 'flux/8bit-nes_style.safetensors']))).toEqual([
      'Pixel_Art-XL.safetensors',
      'flux/8bit-nes_style.safetensors',
    ])
    expect(matchingLoras(style, null)).toEqual([])
  })
})

describe('persistence', () => {
  it('writes settings to localStorage and reads them back, ignoring junk', () => {
    store().updateSettings({ styleId: 'pixel-16bit', quality: 'draft', previewBackground: 'light' })
    expect(loadStoredSettings()).toMatchObject({ styleId: 'pixel-16bit', quality: 'draft', previewBackground: 'light' })

    localStorage.setItem('forgeui-game-asset-studio', JSON.stringify({ styleId: 'no-such-style', count: 99, quality: 7, cols: 'x' }))
    expect(loadStoredSettings()).toMatchObject({ styleId: DEFAULT_SETTINGS.styleId, count: 4, quality: 'standard', cols: null })
    localStorage.setItem('forgeui-game-asset-studio', '{not json')
    expect(loadStoredSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('survives localStorage throwing', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => store().updateSettings({ quality: 'ultra' })).not.toThrow()
    expect(store().settings.quality).toBe('ultra')
    spy.mockRestore()
  })
})

describe('generate', () => {
  it('sends the library request, loads each image through fetchImageAsDataUrl and keeps the raw image', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(2))
    store().updateSettings({ count: 2 })
    await store().generate()

    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
    const request = api.comfyui.generateStudio.mock.calls[0][0]
    expect(request).toMatchObject({ promptMode: 'literal', model: 'flux', quality: 'standard', batchSize: 2, hiresFix: false, upscale: 'none' })
    expect(request.prompt).toContain('a knight with a blue cape')
    expect(request.prompt).toContain('8-bit pixel art')
    expect(request.seed).toBeUndefined()
    expect(fetchImageAsDataUrl).toHaveBeenCalledTimes(2)

    const s = store()
    expect(s.error).toBeNull()
    expect(s.isGenerating).toBe(false)
    expect(s.assets).toHaveLength(2)
    expect(s.selectedId).toBe(s.assets[0].id)
    const a = s.assets[0]
    expect(a).toMatchObject({ source: 'generated', subject: 'a knight with a blue cape', styleId: 'pixel-8bit', seed: 1000, model: 'flux', tileable: false })
    expect([a.raw.width, a.raw.height]).toEqual([96, 96])
    expect([a.processed.width, a.processed.height]).toEqual([96, 96])
    expect(a.processed.image.data[3]).toBe(0)
    expect(a.rawDataUrl).toMatch(/^data:image\/png/)
    expect(s.lastRun).toMatchObject({ positive: 'POSITIVE SENT', model: 'flux', checkpoint: 'flux1-dev-fp8.safetensors' })
    expect(s.lastRun!.notes.join(' ')).toMatch(/Pixel grid: 96px/)
    // the seed that was used is remembered so it can be locked
    expect(s.settings.seed).toBe(1000)
    expect(s.settings.seedLocked).toBe(false)
  })

  it('sends a locked seed and an opted-in LoRA', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    useGameAssetStore.setState({ capabilities: caps({ flux: true }, ['pixel-art-flux.safetensors']) })
    store().updateSettings({ seed: 7, seedLocked: true, lora: 'pixel-art-flux.safetensors' })
    await store().generate()
    const request = api.comfyui.generateStudio.mock.calls[0][0]
    expect(request.seed).toBe(7)
    expect(request.loras).toEqual([{ name: 'pixel-art-flux.safetensors', strength: LORA_STRENGTH }])
    expect(store().settings.seed).toBe(7)
  })

  it('does not send a LoRA that is no longer installed', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    useGameAssetStore.setState({ capabilities: caps({ flux: true }, []) })
    store().updateSettings({ lora: 'pixel-art-flux.safetensors' })
    await store().generate()
    expect(api.comfyui.generateStudio.mock.calls[0][0].loras).toBeUndefined()
  })

  it('builds a sheet asset with an atlas for sprite sheets', async () => {
    fetchImageAsDataUrl.mockResolvedValue(dataUrlOf(sheetImage(4, 64)))
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    store().updateSettings({ assetTypeId: 'sprite-sheet', action: 'idle' })
    await store().generate()
    const a = store().assets[0]
    expect(a.sheet).toMatchObject({ rows: 1, cols: 4 })
    expect(a.controls).toMatchObject({ rows: 1, cols: 4, fps: 6 })
    expect(a.processed.atlas?.frames).toHaveLength(4)
    expect(a.processed.atlas?.frames[0].name).toBe('a-knight-with-a-blue_0') // frame names use a short slug of the subject
  })

  it('reports progress while running and unsubscribes afterwards', async () => {
    const unsubscribe = vi.fn()
    let emit: (p: unknown) => void = () => {}
    api.comfyui.onProgress.mockImplementation(((cb: (p: unknown) => void) => {
      emit = cb
      return unsubscribe
    }) as never)
    let resolve: (v: unknown) => void = () => {}
    api.comfyui.generateStudio.mockReturnValue(new Promise(r => (resolve = r)))
    const running = store().generate()
    expect(store().isGenerating).toBe(true)
    emit({ promptId: 'p', status: 'running', currentStep: 3, totalSteps: 20, batchIndex: 1, batchTotal: 2 })
    expect(store().progress).toMatchObject({ currentStep: 3, batchIndex: 1 })
    // a second click while running is ignored
    await store().generate()
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
    resolve(studioResult(1))
    await running
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(store().isGenerating).toBe(false)
    expect(store().progress).toBeNull()
  })

  it('shows result.error, keeps earlier assets, and adds a VRAM hint for out-of-memory failures', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'Checkpoint not found: flux1-dev-fp8.safetensors', warnings: ['flux not installed'] })
    await store().generate()
    expect(store().error).toBe('Checkpoint not found: flux1-dev-fp8.safetensors')
    expect(store().lastRun?.warnings).toEqual(['flux not installed'])
    expect(store().assets).toHaveLength(0)

    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'CUDA out of memory. Tried to allocate 2.00 GiB' })
    await store().generate()
    expect(store().error).toMatch(/ran out of GPU memory/)
    expect(store().error).toMatch(/CUDA out of memory/)
    expect(store().error).toMatch(/Ollama/)
  })

  it('turns a thrown error and an empty prompt into messages instead of throwing', async () => {
    api.comfyui.generateStudio.mockRejectedValue(new Error('fetch failed'))
    await store().generate()
    expect(store().error).toMatch(/Could not reach ComfyUI/)
    expect(store().isGenerating).toBe(false)

    store().updateSettings({ prompt: '   ' })
    api.comfyui.generateStudio.mockClear()
    await store().generate()
    expect(api.comfyui.generateStudio).not.toHaveBeenCalled()
    expect(store().error).toMatch(/Describe the subject/)
  })

  it('reports images that cannot be loaded', async () => {
    fetchImageAsDataUrl.mockResolvedValue('data:image/png;base64,AAAA')
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await store().generate()
    expect(store().assets).toHaveLength(0)
    expect(store().error).toMatch(/could not be loaded for clean-up/)
  })

  it('caps the session history', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(4))
    for (let i = 0; i < 7; i++) await store().generate()
    expect(store().assets).toHaveLength(MAX_HISTORY)
  })
})

describe('re-running the clean-up', () => {
  beforeEach(async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await store().generate()
    api.comfyui.generateStudio.mockClear()
    fetchImageAsDataUrl.mockClear()
  })

  it('re-processes the kept raw image after a debounce, without generating again', () => {
    vi.useFakeTimers()
    const id = store().assets[0].id
    const raw = store().assets[0].raw
    store().updateControls(id, { pixelGrid: 32 })
    store().updateControls(id, { pixelGrid: 64 })
    expect(store().assets[0].pending).toBe(true)
    expect(store().assets[0].processed.width).toBe(96) // previous result stays until the run finishes
    vi.advanceTimersByTime(REPROCESS_DEBOUNCE_MS + 1)
    const a = store().assets[0]
    expect(a.pending).toBe(false)
    expect(a.processed.width).toBe(64)
    expect(a.revision).toBe(1) // two changes, one run
    expect(a.raw).toBe(raw)
    expect(api.comfyui.generateStudio).not.toHaveBeenCalled()
    expect(fetchImageAsDataUrl).not.toHaveBeenCalled()
  })

  it('changing only the export scale does not re-run anything', () => {
    const id = store().assets[0].id
    const before = store().assets[0].processed
    store().updateControls(id, { exportScale: 2 })
    expect(store().assets[0].pending).toBe(false)
    expect(store().assets[0].processed).toBe(before)
    expect(store().assets[0].controls.exportScale).toBe(2)
  })

  it('resets to the style defaults', () => {
    const id = store().assets[0].id
    store().updateControls(id, { removeBackground: false, maxColors: 16 })
    store().reprocessNow(id)
    expect(store().assets[0].processed.image.data[3]).toBe(255)
    store().resetControls(id)
    const a = store().assets[0]
    expect(a.controls).toEqual(a.baseControls)
    expect(a.processed.image.data[3]).toBe(0)
    expect(api.comfyui.generateStudio).not.toHaveBeenCalled()
  })

  it('selects and removes assets', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await store().generate()
    const [newer, older] = store().assets
    expect(store().selectedId).toBe(newer.id)
    store().selectAsset(older.id)
    expect(store().selectedId).toBe(older.id)
    store().removeAsset(older.id)
    expect(store().assets.map(a => a.id)).toEqual([newer.id])
    expect(store().selectedId).toBe(newer.id)
  })
})

describe('import', () => {
  it('runs the current style recipe on a local image without touching ComfyUI', async () => {
    const asset = await store().importImage(dataUrlOf(spriteImage(96)), 'my hero.png')
    expect(asset).not.toBeNull()
    expect(api.comfyui.generateStudio).not.toHaveBeenCalled()
    expect(store().assets[0]).toMatchObject({ source: 'imported', subject: 'a knight with a blue cape', styleId: 'pixel-8bit' })
    expect(store().assets[0].processed.width).toBe(96)

    store().updateSettings({ prompt: '' })
    await store().importImage(dataUrlOf(spriteImage(96)), 'my hero.png')
    expect(store().assets[0].subject).toBe('my hero')
  })

  it('reports an unreadable file', async () => {
    expect(await store().importImage('data:image/png;base64,AAAA')).toBeNull()
    expect(store().error).toMatch(/Could not import/)
  })
})

describe('capabilities', () => {
  it('loads them from the engine and tolerates failure', async () => {
    await store().loadCapabilities()
    expect(store().capabilities?.connected).toBe(true)
    api.comfyui.getStudioCapabilities.mockRejectedValue(new Error('down'))
    await store().loadCapabilities()
    expect(store().capabilities).toBeNull()
    expect(store().capabilitiesLoading).toBe(false)
  })
})
