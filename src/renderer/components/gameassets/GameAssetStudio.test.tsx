import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import { GAME_ASSET_TYPES, getAssetType, getStyle } from '@/lib/gameassets'
import { GameAssetStudio } from './GameAssetStudio'
import { useGameAssetStore, REPROCESS_DEBOUNCE_MS } from '../../stores/gameAssetStore'
import { useConnectionStore } from '../../stores/connectionStore'
import { useCanvasStore } from '../../stores/canvasStore'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../../test/mocks/forgeAPI'
import { dataUrlOf, resetGameAssetStore, sheetImage, spriteImage, studioResult, textureImage } from './testFixtures'

let api: ForgeAPIMock
let fetchImageAsDataUrl: ReturnType<typeof vi.fn>
const store = () => useGameAssetStore.getState()

beforeEach(() => {
  api = installForgeAPIMock()
  fetchImageAsDataUrl = vi.fn().mockResolvedValue(dataUrlOf(spriteImage(96)))
  ;(api.comfyui as Record<string, unknown>).fetchImageAsDataUrl = fetchImageAsDataUrl
  ;(api.comfyui as Record<string, unknown>).checkConnection = vi.fn().mockResolvedValue({ connected: false })
  resetGameAssetStore({ styleId: 'pixel-8bit', assetTypeId: 'character-sprite' })
  useConnectionStore.setState({ comfyuiConnected: false, comfyuiError: null })
  useCanvasStore.setState({ objects: new Map() })
})

/** Render and wait for the capability report to land. */
async function renderStudio() {
  render(<GameAssetStudio />)
  await waitFor(() => expect(api.comfyui.getStudioCapabilities).toHaveBeenCalled())
  await waitFor(() => expect(store().capabilitiesLoading).toBe(false))
}

const typeSubject = (text: string) => fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: text } })

async function generateOne(subject = 'a knight') {
  typeSubject(subject)
  fireEvent.click(screen.getByRole('button', { name: /Generate asset/ }))
  await waitFor(() => expect(store().assets.length).toBeGreaterThan(0))
}

describe('setup', () => {
  it('finds styles by alias and selects one', async () => {
    await renderStudio()
    fireEvent.click(screen.getByRole('button', { name: /^Art style:/ }))
    const list = screen.getByRole('listbox', { name: 'Art style' })
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(20)
    expect(within(list).getByRole('group', { name: 'Retro pixel (8/16/32-bit)' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search art style'), { target: { value: 'ghibli' } })
    const hits = within(screen.getByRole('listbox', { name: 'Art style' })).getAllByRole('option')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.length).toBeLessThan(6)
    fireEvent.click(hits[0])

    expect(screen.queryByRole('listbox', { name: 'Art style' })).not.toBeInTheDocument()
    expect(getStyle(store().settings.styleId)!.aliases).toContain('ghibli')
    expect(screen.getByRole('button', { name: /^Art style:/ })).toHaveTextContent(getStyle(store().settings.styleId)!.name)
  })

  it('says so when nothing matches a search', async () => {
    await renderStudio()
    fireEvent.click(screen.getByRole('button', { name: /^Art style:/ }))
    fireEvent.change(screen.getByLabelText('Search art style'), { target: { value: 'zzzz-nothing' } })
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument()
  })

  it('badges experimental asset types in the list and shows the caveat once chosen', async () => {
    await renderStudio()
    expect(screen.queryByTestId('asset-caveat')).not.toBeInTheDocument() // character sprite has no caveat

    fireEvent.click(screen.getByRole('button', { name: /^Asset type:/ }))
    const list = screen.getByRole('listbox', { name: 'Asset type' })
    const experimental = GAME_ASSET_TYPES.filter(t => t.experimental)
    expect(within(list).getAllByText('Experimental')).toHaveLength(experimental.length)

    const sheet = getAssetType('sprite-sheet')!
    fireEvent.click(within(list).getByRole('option', { name: new RegExp(sheet.name.replace(/[/]/g, '\\/')) }))
    const caveat = screen.getByTestId('asset-caveat')
    expect(caveat).toHaveTextContent('Experimental')
    expect(caveat).toHaveTextContent(sheet.caveat!)
    // the caveat is not repeated in the notes
    expect(screen.getAllByText(sheet.caveat!, { exact: false })).toHaveLength(1)
  })

  it('shows contextual options: view for sprites, animation + frames for sheets, tiling info for textures', async () => {
    await renderStudio()
    expect(screen.getByLabelText('View angle')).toBeInTheDocument()
    expect(screen.queryByLabelText('Animation')).not.toBeInTheDocument()

    act(() => store().updateSettings({ assetTypeId: 'sprite-sheet' }))
    fireEvent.change(screen.getByLabelText('Animation'), { target: { value: 'run' } })
    expect(store().settings.action).toBe('run')
    expect(screen.getByLabelText('Frames')).toHaveAttribute('placeholder', '6')
    fireEvent.change(screen.getByLabelText('Frames'), { target: { value: '8' } })
    expect(store().settings.cols).toBe(8)

    act(() => store().updateSettings({ assetTypeId: 'seamless-texture' }))
    expect(screen.queryByLabelText('View angle')).not.toBeInTheDocument()
    expect(screen.getByText(/3×3 tiled preview and a seam score/)).toBeInTheDocument()
  })

  it('shows the library notes for the current choice', async () => {
    await renderStudio()
    expect(within(screen.getByRole('list', { name: 'Notes' })).getByText(/Pixel grid: 96px on the longest side/)).toBeInTheDocument()
  })
})

describe('model family list', () => {
  it('offers Auto plus only the families the capabilities report as available', async () => {
    api.comfyui.getStudioCapabilities.mockResolvedValue({
      connected: true,
      families: { flux: { available: false }, sdxl: { available: true }, illustrious: { available: false }, 'sdxl-lightning': { available: true } },
      loras: [],
      upscaleModels: [],
      pag: false,
      ollama: false,
    })
    await renderStudio()
    fireEvent.click(screen.getByRole('button', { name: /Model & quality/ }))
    const select = screen.getByLabelText('Model') as HTMLSelectElement
    expect(Array.from(select.options).map(o => o.textContent)).toEqual(['Auto — SDXL for this style', 'SDXL', 'SDXL Lightning'])
    // the style prefers FLUX, which is missing: the user is told what happens instead
    expect(screen.getByText(/FLUX, which is not installed; using SDXL instead/)).toBeInTheDocument()

    fireEvent.change(select, { target: { value: 'sdxl-lightning' } })
    expect(store().settings.family).toBe('sdxl-lightning')
  })

  it('shows the optional LoRA hint when none is installed and a picker when one matches', async () => {
    await renderStudio()
    fireEvent.click(screen.getByRole('button', { name: /Model & quality/ }))
    expect(screen.getByTestId('lora-hint')).toHaveTextContent(/Optional: install a LoRA for better results/)
    expect(screen.getByTestId('lora-hint')).toHaveTextContent('pixel art')

    act(() => useGameAssetStore.setState({ capabilities: { ...store().capabilities!, loras: ['pixel-art-xl.safetensors'] } }))
    expect(screen.queryByTestId('lora-hint')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Style LoRA/), { target: { value: 'pixel-art-xl.safetensors' } })
    expect(store().settings.lora).toBe('pixel-art-xl.safetensors')
  })

  it('locks the seed when it is edited', async () => {
    await renderStudio()
    fireEvent.click(screen.getByRole('button', { name: /Model & quality/ }))
    fireEvent.change(screen.getByLabelText(/Seed/), { target: { value: '1234' } })
    expect(store().settings).toMatchObject({ seed: 1234, seedLocked: true })
    fireEvent.click(screen.getByRole('button', { name: /Unlock seed/ }))
    expect(store().settings.seedLocked).toBe(false)
  })
})

describe('offline and empty states', () => {
  it('explains that ComfyUI is offline, disables Generate and still allows import', async () => {
    api.comfyui.getStudioCapabilities.mockResolvedValue({
      connected: false,
      families: { flux: { available: false }, sdxl: { available: false }, illustrious: { available: false }, 'sdxl-lightning': { available: false } },
      loras: [],
      upscaleModels: [],
      pag: false,
      ollama: false,
    })
    await renderStudio()
    expect(screen.getByText('ComfyUI is not connected.')).toBeInTheDocument()
    typeSubject('a knight')
    expect(screen.getByRole('button', { name: /Generate asset/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Import/ })).toBeEnabled()
    expect(screen.getByText('How this works')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Retry/ }))
    await waitFor(() => expect(api.comfyui.getStudioCapabilities).toHaveBeenCalledTimes(2))
  })

  it('shows how it works before the first result and disables Generate until there is a subject', async () => {
    await renderStudio()
    expect(screen.getByText('How this works')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Generate asset/ })).toBeDisabled()
    typeSubject('a knight')
    expect(screen.getByRole('button', { name: /Generate asset/ })).toBeEnabled()
  })
})

describe('generation', () => {
  it('generates from the form, shows the result, and discloses the exact prompt and warnings', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1, { warnings: ['PAG unavailable, skipped'] }))
    await renderStudio()
    await generateOne('a knight with a blue cape')

    const request = api.comfyui.generateStudio.mock.calls[0][0]
    expect(request.prompt).toContain('a knight with a blue cape')
    expect(request.model).toBe('flux')

    expect(screen.queryByText('How this works')).not.toBeInTheDocument()
    expect(screen.getByTestId('asset-readout')).toHaveTextContent(/96×96 px · \d+ colours? · exports 480×480/)
    expect(screen.getByRole('img', { name: /Cleaned a knight with a blue cape/ })).toHaveAttribute('data-native-size', '96x96')
    expect(within(screen.getByRole('list', { name: 'Palette' })).getAllByRole('listitem').length).toBeGreaterThan(0)
    expect(screen.getByText('PAG unavailable, skipped')).toBeInTheDocument()

    expect(screen.queryByText('POSITIVE SENT')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Exact prompt sent/ }))
    expect(screen.getByText('POSITIVE SENT')).toBeInTheDocument()
    expect(screen.getByText(/this model does not use one/)).toBeInTheDocument()
  })

  it('Ctrl+Enter generates from the subject field', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    typeSubject('a slime')
    fireEvent.keyDown(screen.getByLabelText(/Subject/), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(store().assets).toHaveLength(1))
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
  })

  it('shows progress with the batch position while running', async () => {
    let emit: (p: unknown) => void = () => {}
    api.comfyui.onProgress.mockImplementation(((cb: (p: unknown) => void) => {
      emit = cb
      return () => {}
    }) as never)
    let resolve: (v: unknown) => void = () => {}
    api.comfyui.generateStudio.mockReturnValue(new Promise(r => (resolve = r)))
    await renderStudio()
    typeSubject('a knight')
    fireEvent.click(screen.getByRole('button', { name: /Generate asset/ }))
    expect(await screen.findByText('Starting…')).toBeInTheDocument()
    act(() => emit({ promptId: 'p', status: 'running', currentStep: 5, totalSteps: 20, batchIndex: 1, batchTotal: 2 }))
    expect(screen.getByText('Image 2 of 2 · Sampling 5/20')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Generating/ })).toBeDisabled()
    await act(async () => {
      resolve(studioResult(1))
    })
    await waitFor(() => expect(store().isGenerating).toBe(false))
  })

  it('displays result.error, with the VRAM hint for out-of-memory, and can dismiss it', async () => {
    api.comfyui.generateStudio.mockResolvedValue({ success: false, images: [], error: 'CUDA out of memory. Tried to allocate 2.00 GiB' })
    await renderStudio()
    typeSubject('a knight')
    fireEvent.click(screen.getByRole('button', { name: /Generate asset/ }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('CUDA out of memory. Tried to allocate 2.00 GiB')
    expect(alert).toHaveTextContent(/Try Draft quality or a smaller size/)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('result workspace', () => {
  it('re-runs the clean-up when a control changes, without a second generateStudio call', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne()
    expect(screen.getByTestId('asset-readout')).toHaveTextContent('96×96 px')

    fireEvent.change(screen.getByLabelText('Pixel grid'), { target: { value: '64' } })
    await waitFor(() => expect(screen.getByTestId('asset-readout')).toHaveTextContent('64×64 px'), { timeout: REPROCESS_DEBOUNCE_MS + 2000 })

    fireEvent.click(screen.getByLabelText('Remove background'))
    await waitFor(() => expect(store().assets[0].processed.image.data[3]).toBe(255))
    expect(screen.getByLabelText('Tolerance')).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: /Reset to style defaults/ }))
    expect(screen.getByTestId('asset-readout')).toHaveTextContent('96×96 px')
    expect(screen.getByRole('button', { name: /Reset to style defaults/ })).toBeDisabled()

    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
    expect(fetchImageAsDataUrl).toHaveBeenCalledTimes(1)
  })

  it('toggles before / after and changes the export scale without re-processing', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne()
    fireEvent.click(screen.getByRole('radio', { name: 'Before' }))
    expect(screen.getByRole('img', { name: /Original a knight/ })).toHaveAttribute('data-native-size', '96x96')
    expect(screen.getByTestId('asset-readout')).toHaveTextContent('original 96×96 px')
    fireEvent.click(screen.getByRole('radio', { name: 'After' }))

    const revision = store().assets[0].revision
    fireEvent.change(screen.getByLabelText('Export scale'), { target: { value: '2' } })
    expect(screen.getByTestId('asset-readout')).toHaveTextContent('exports 192×192')
    expect(store().assets[0].revision).toBe(revision)
  })

  it('switches the preview backdrop', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne()
    fireEvent.click(screen.getByRole('radio', { name: 'Light background' }))
    expect(store().settings.previewBackground).toBe('light')
    expect(screen.getByTestId('asset-stage')).toHaveStyle({ backgroundColor: '#f5f5f5' })
  })

  it('tileable assets get a 3×3 preview and a seam score', async () => {
    fetchImageAsDataUrl.mockResolvedValue(dataUrlOf(textureImage(64)))
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    act(() => store().updateSettings({ assetTypeId: 'seamless-texture', styleId: 'pixel-16bit' }))
    await renderStudio()
    await generateOne('mossy stone')
    expect(api.comfyui.generateStudio.mock.calls[0][0].tileable).toBe(true)
    expect(screen.getByTestId('seam-score')).toHaveTextContent(/Seam score/)
    const native = store().assets[0].processed
    fireEvent.click(screen.getByRole('button', { name: /3×3/ }))
    expect(screen.getByRole('img', { name: /tiled 3 by 3/ })).toHaveAttribute('data-native-size', `${native.width * 3}x${native.height * 3}`)
  })

  it('sprite sheets show detected cells, re-slice on rows/cols, list warnings and preview the animation', async () => {
    fetchImageAsDataUrl.mockResolvedValue(dataUrlOf(sheetImage(4, 64)))
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    act(() => store().updateSettings({ assetTypeId: 'sprite-sheet', styleId: 'pixel-16bit', action: 'idle' }))
    await renderStudio()
    await generateOne('a knight')

    expect(screen.getAllByTestId('sheet-cell')).toHaveLength(4)
    expect(screen.getByTestId('sheet-summary')).toHaveTextContent('4 cells · cells found from the gaps between sprites')
    expect(screen.getByRole('img', { name: /Animation preview, frame \d of 4/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pause animation' }))
    expect(screen.getByRole('button', { name: 'Play animation' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Columns'), { target: { value: '3' } })
    // 4 clean sprites were drawn: asking for 3 keeps all 4 rather than cutting them on a 3x1 grid
    expect(await screen.findByText(/drew 4 sprites where 3 were requested/)).toBeInTheDocument()
    expect(screen.getAllByTestId('sheet-cell')).toHaveLength(4)
    expect(screen.getByTestId('sheet-summary')).toHaveTextContent('4 cells · cells found from the gaps between sprites')

    fireEvent.click(screen.getByRole('button', { name: /Cells/ }))
    expect(screen.queryAllByTestId('sheet-cell')).toHaveLength(0)
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
  })

  it('opens the large workspace dialog', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne()
    fireEvent.click(screen.getByRole('button', { name: 'Open the large workspace' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Asset workspace')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Pixel grid')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Export to folder/ })).toBeInTheDocument()
  })

  it('keeps a session history strip to flip between assets', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne('a knight')
    expect(screen.queryByRole('listbox', { name: 'Assets from this session' })).not.toBeInTheDocument()
    typeSubject('a slime')
    fireEvent.click(screen.getByRole('button', { name: /Generate asset/ }))
    await waitFor(() => expect(store().assets).toHaveLength(2))
    const options = within(screen.getByRole('listbox', { name: 'Assets from this session' })).getAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(options[1])
    expect(store().selectedId).toBe(store().assets[1].id)
    expect(screen.getByRole('img', { name: /Cleaned a knight/ })).toBeInTheDocument()
  })
})

describe('export', () => {
  it('single asset: writes the processed PNG (and the original when asked) into a folder named from the subject', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    api.assets.saveFiles.mockResolvedValue({ success: true, directory: 'C:/games/a-knight', written: ['a.png'] })
    await renderStudio()
    await generateOne('A Knight')
    expect(screen.queryByLabelText(/Atlas format/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Export to folder/ }))
    await waitFor(() => expect(api.assets.saveFiles).toHaveBeenCalledTimes(1))
    let payload = api.assets.saveFiles.mock.calls[0][0]
    expect(payload.suggestedFolderName).toBe('a-knight')
    expect(payload.files.map((f: { name: string }) => f.name)).toEqual(['a-knight-pixel-8bit-480x480.png'])
    expect(payload.files[0].dataUrl).toMatch(/^data:image\/png;base64,/)
    expect(await screen.findByText(/Saved 1 file\(s\) to C:\/games\/a-knight/)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Include the original image'))
    fireEvent.click(screen.getByRole('button', { name: /Export to folder/ }))
    await waitFor(() => expect(api.assets.saveFiles).toHaveBeenCalledTimes(2))
    payload = api.assets.saveFiles.mock.calls[1][0]
    expect(payload.files.map((f: { name: string }) => f.name)).toEqual(['a-knight-pixel-8bit-480x480.png', 'source/a-knight-pixel-8bit-480x480-original.png'])
    expect(payload.files[1].dataUrl).toBe(store().assets[0].rawDataUrl)
  })

  it('sheet: writes PNG + the chosen atlas format, and labels Godot / Unity as untested in engine', async () => {
    fetchImageAsDataUrl.mockResolvedValue(dataUrlOf(sheetImage(4, 64)))
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    act(() => store().updateSettings({ assetTypeId: 'sprite-sheet', styleId: 'pixel-16bit', action: 'idle' }))
    await renderStudio()
    await generateOne('a knight')

    const format = screen.getByLabelText(/Atlas format/) as HTMLSelectElement
    expect(Array.from(format.options).filter(o => /untested in engine/.test(o.textContent ?? '')).map(o => o.value)).toEqual(['godot', 'unity'])
    expect(screen.queryByText('Untested in engine')).not.toBeInTheDocument()

    fireEvent.change(format, { target: { value: 'godot' } })
    expect(screen.getByText('Untested in engine')).toHaveAttribute('title', expect.stringMatching(/never imported into Godot/))
    expect(format).toHaveAttribute('title', expect.stringMatching(/Untested in engine/))

    fireEvent.click(screen.getByRole('button', { name: /Export to folder/ }))
    await waitFor(() => expect(api.assets.saveFiles).toHaveBeenCalledTimes(1))
    const files = api.assets.saveFiles.mock.calls[0][0].files as Array<{ name: string; text?: string; dataUrl?: string }>
    expect(files).toHaveLength(2)
    expect(files[0].name).toMatch(/^a-knight-pixel-16bit-\d+x\d+\.png$/)
    expect(files[1].name).toBe(files[0].name.replace(/\.png$/, '.tres'))
    expect(files[1].text).toContain(`res://${files[0].name}`)
  })

  it('reports a failed or cancelled save', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne()
    api.assets.saveFiles.mockResolvedValue({ success: false, error: 'EACCES: permission denied' })
    fireEvent.click(screen.getByRole('button', { name: /Export to folder/ }))
    expect(await screen.findByText('EACCES: permission denied')).toBeInTheDocument()
    api.assets.saveFiles.mockResolvedValue({ success: false, canceled: true })
    fireEvent.click(screen.getByRole('button', { name: /Export to folder/ }))
    await waitFor(() => expect(screen.queryByText('EACCES: permission denied')).not.toBeInTheDocument())
  })

  it('saves the processed image to the gallery and adds it to the canvas as a data URL', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne('a knight')

    fireEvent.click(screen.getByRole('button', { name: /Save to gallery/ }))
    await waitFor(() => expect(api.gallery.addImage).toHaveBeenCalledTimes(1))
    const saved = api.gallery.addImage.mock.calls[0][0]
    expect(saved).toMatchObject({ prompt: 'a knight', provider: 'comfyui', mode: 'creative', width: 480, height: 480, cost: null })
    expect(saved.imageUrl).toMatch(/^data:image\/png;base64,/)
    expect(await screen.findByText('Saved to the gallery.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Add to canvas/ }))
    const objects = Array.from(useCanvasStore.getState().objects.values())
    expect(objects).toHaveLength(1)
    expect(objects[0]).toMatchObject({ type: 'image', width: 480, height: 480, name: 'a knight' })
    expect(objects[0].src).toMatch(/^data:image\/png;base64,/)
  })
})

describe('import', () => {
  it('cleans up a local image with the current recipe, without ComfyUI', async () => {
    await renderStudio()
    const bytes = Uint8Array.from(atob(dataUrlOf(spriteImage(96)).split(',')[1]), ch => ch.charCodeAt(0))
    const file = new File([bytes], 'hero.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('Import an image'), { target: { files: [file] } })
    await waitFor(() => expect(store().assets).toHaveLength(1), { timeout: 4000 })
    expect(store().assets[0]).toMatchObject({ source: 'imported', subject: 'hero' })
    expect(screen.getByText('Imported')).toBeInTheDocument()
    expect(screen.getByTestId('asset-readout')).toHaveTextContent('96×96 px')
    expect(api.comfyui.generateStudio).not.toHaveBeenCalled()
  })
})

describe('authentic pixel size', () => {
  it('switches to the era-authentic grid and colours and back to the default', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    await renderStudio()
    await generateOne()
    expect(screen.getByTestId('asset-readout')).toHaveTextContent('96×96 px')

    const authentic = screen.getByRole('button', { name: 'Authentic' })
    expect(authentic).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(authentic)
    expect(store().assets[0].controls).toMatchObject({ pixelGrid: 48, maxColors: 6 })
    await waitFor(() => expect(screen.getByTestId('asset-readout')).toHaveTextContent('48×48 px'), { timeout: REPROCESS_DEBOUNCE_MS + 2000 })
    expect(screen.getByRole('button', { name: 'Authentic' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Authentic' }))
    expect(store().assets[0].controls).toMatchObject({ pixelGrid: 96, maxColors: 10 })
    expect(api.comfyui.generateStudio).toHaveBeenCalledTimes(1)
  })
})
