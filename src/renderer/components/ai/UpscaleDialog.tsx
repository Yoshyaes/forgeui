import { FC, useState, useEffect, useCallback } from 'react'
import { X, Zap, Sparkles, Loader2, AlertCircle, Maximize2, Upload } from 'lucide-react'
import { usePreviewSource } from './generate/PreviewImage'

type UpscaleMode = 'fast' | 'enhanced'
type UpscaleScale = 2 | 4

interface UpscaleModel {
  key: string
  name: string
  filename: string
  description: string
}

const UPSCALE_MODELS: UpscaleModel[] = [
  { key: 'ultrasharp', name: 'UltraSharp', filename: '4x-UltraSharp.pth', description: 'Best for UI & text' },
  { key: 'realesrgan', name: 'RealESRGAN', filename: 'RealESRGAN_x4plus.pth', description: 'Best for photos' },
  { key: 'anime', name: 'Anime', filename: 'RealESRGAN_x4plus_anime_6B.pth', description: 'Best for illustrations' },
]

export interface UpscaleResult {
  url: string
  scale: UpscaleScale
  sourceWidth: number
  sourceHeight: number
  outputWidth: number
  outputHeight: number
  mode: UpscaleMode
}

interface UpscaleDialogProps {
  isOpen: boolean
  onClose: () => void
  imageUrl?: string
  /** The gallery's cached copy of imageUrl, preferred for the preview. */
  imageLocalPath?: string
  imageFilename?: string | null
  prompt?: string
  onUpscaleComplete: (result: UpscaleResult) => void
}

export const UpscaleDialog: FC<UpscaleDialogProps> = ({
  isOpen,
  onClose,
  imageUrl: imageUrlProp,
  imageLocalPath,
  imageFilename,
  prompt,
  onUpscaleComplete,
}) => {
  const [mode, setMode] = useState<UpscaleMode>('fast')
  const [scale, setScale] = useState<UpscaleScale>(4)
  const [selectedModel, setSelectedModel] = useState<string>('4x-UltraSharp.pth')
  const [showModelSelect, setShowModelSelect] = useState(false)
  const [isUpscaling, setIsUpscaling] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null)
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null)

  // Resolve the effective image URL (prop or uploaded)
  const imageUrl = imageUrlProp || uploadedImageUrl || ''
  // The renderer cannot load ComfyUI URLs itself (403); this resolves a loadable source.
  const preview = usePreviewSource(imageUrl, imageUrlProp ? imageLocalPath : undefined)
  const previewSrc = preview.src

  // Load available upscale models
  useEffect(() => {
    if (!isOpen) return
    const loadModels = async () => {
      try {
        const models = await window.forgeAPI?.comfyui.getUpscaleModels()
        if (models && Array.isArray(models) && models.length > 0) {
          setAvailableModels(models)
          // Auto-select first available model
          if (!models.includes(selectedModel)) {
            setSelectedModel(models[0])
          }
        } else {
          // No upscale models found - show error
          setError('No upscale models found in ComfyUI. Download a model (e.g. 4x-UltraSharp.pth) to ComfyUI/models/upscale_models/ and restart ComfyUI.')
        }
      } catch {
        // Models will be empty, user can still try default
      }
    }
    loadModels()
  }, [isOpen])

  // Get image dimensions
  useEffect(() => {
    if (!isOpen || !previewSrc) return
    const img = new Image()
    img.onload = () => {
      setImageDimensions({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.src = previewSrc
  }, [isOpen, previewSrc])

  // Reset state when dialog opens
  useEffect(() => {
    if (isOpen) {
      setError(null)
      setStatusMessage('')
      setIsUpscaling(false)
      setShowModelSelect(false)
      setUploadedImageUrl(null)
    }
  }, [isOpen])

  const handlePickFile = async () => {
    try {
      const filePath = await window.forgeAPI?.dialog.openFile({
        title: 'Select Image to Upscale',
        filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }],
      })
      if (!filePath || typeof filePath !== 'string') return
      const dataUrl = await window.forgeAPI?.file.readAsBase64(filePath)
      if (dataUrl) {
        setUploadedImageUrl(dataUrl)
        setError(null)
      } else {
        setError('Failed to read selected file')
      }
    } catch {
      setError('Failed to open file picker')
    }
  }

  const getOutputDimensions = useCallback(() => {
    if (!imageDimensions) return null
    return {
      width: imageDimensions.width * scale,
      height: imageDimensions.height * scale,
    }
  }, [imageDimensions, scale])

  const handleUpscale = async () => {
    setIsUpscaling(true)
    setError(null)
    setStatusMessage('Preparing upscale...')
    console.log('[UpscaleDialog] Starting upscale. Mode:', mode, 'Scale:', scale, 'Model:', selectedModel)
    console.log('[UpscaleDialog] Image URL type:', imageUrl.startsWith('data:') ? 'data URL' : imageUrl.startsWith('file:') ? 'file URL' : 'remote URL', 'Length:', imageUrl.length)

    try {
      let filename = imageFilename || null
      console.log('[UpscaleDialog] Initial filename:', filename)

      // If we don't have a ComfyUI filename, upload the image first
      if (!filename) {
        setStatusMessage('Uploading image to ComfyUI...')

        let imageData = imageUrl

        // If it's a remote URL (not data: or file:), fetch it as data URL first
        if (!imageUrl.startsWith('data:') && !imageUrl.startsWith('file:')) {
          console.log('[UpscaleDialog] Fetching remote URL as data URL...')
          const dataUrl = await window.forgeAPI.comfyui.fetchImageAsDataUrl(imageUrl)
          if (dataUrl) {
            imageData = dataUrl
            console.log('[UpscaleDialog] Fetched data URL, length:', dataUrl.length)
          } else {
            throw new Error('Failed to fetch image for upload')
          }
        }

        console.log('[UpscaleDialog] Uploading to ComfyUI, data length:', imageData.length)
        const uploadResult = await window.forgeAPI.comfyui.uploadImage(imageData)
        console.log('[UpscaleDialog] Upload result:', uploadResult)
        if (!uploadResult) {
          throw new Error('Failed to upload image to ComfyUI')
        }
        filename = uploadResult
      }

      if (!filename) {
        throw new Error('No filename available for upscaling')
      }

      let upscaledUrl: string | null = null

      if (mode === 'fast') {
        setStatusMessage('Upscaling image...')
        console.log('[UpscaleDialog] Calling upscaleImage with filename:', filename)
        upscaledUrl = await window.forgeAPI.comfyui.upscaleImage(filename, {
          model: selectedModel,
          scale,
        }) ?? null
      } else {
        setStatusMessage('Enhancing with AI (tiled processing)...')
        console.log('[UpscaleDialog] Calling upscaleWithRefinement with filename:', filename)
        upscaledUrl = await window.forgeAPI.comfyui.upscaleWithRefinement(
          filename,
          prompt || 'high quality, sharp details, crisp edges, crystal clear, enhanced, 4k',
          'blurry, low quality, artifacts, noise, fuzzy, soft, out of focus',
          {
            scale,
            model: selectedModel,
            refine: true,
            refineDenoise: 0.12,
          }
        ) ?? null
      }

      console.log('[UpscaleDialog] Upscale result URL:', upscaledUrl)

      if (upscaledUrl) {
        setStatusMessage('Complete!')
        const srcW = imageDimensions?.width || 0
        const srcH = imageDimensions?.height || 0
        console.log('[UpscaleDialog] Success! Source:', srcW, 'x', srcH, '-> Output:', srcW * scale, 'x', srcH * scale)
        onUpscaleComplete({
          url: upscaledUrl,
          scale,
          sourceWidth: srcW,
          sourceHeight: srcH,
          outputWidth: srcW * scale,
          outputHeight: srcH * scale,
          mode,
        })
      } else {
        throw new Error('Upscale returned no result. Check ComfyUI console for errors.')
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upscale failed'
      console.error('[UpscaleDialog] Error:', message, err)
      setError(message)
      setStatusMessage('')
    } finally {
      setIsUpscaling(false)
    }
  }

  if (!isOpen) return null

  const outputDims = getOutputDimensions()

  // Check if the selected model matches a known model for highlighting
  const getModelInfo = (filename: string): UpscaleModel | undefined => {
    return UPSCALE_MODELS.find(m => m.filename === filename)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl w-[420px] max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-700">
          <div className="flex items-center gap-2">
            <Maximize2 size={16} className="text-blue-400" />
            <h3 className="text-sm font-medium text-white">Upscale Image</h3>
          </div>
          <button
            onClick={onClose}
            disabled={isUpscaling}
            className="text-neutral-400 hover:text-white transition-colors disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-4">
          {/* Image preview and info */}
          {imageUrl ? (
            <div className="flex gap-3">
              <div className="w-20 h-20 rounded overflow-hidden bg-neutral-800 flex-shrink-0">
                <img
                  src={previewSrc ?? undefined}
                  onError={preview.onError}
                  alt="Source"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 text-xs">
                <div className="flex items-center gap-2">
                  <p className="text-neutral-300 font-medium">Source Image</p>
                  {!imageUrlProp && (
                    <button
                      onClick={handlePickFile}
                      disabled={isUpscaling}
                      className="text-blue-400 hover:text-blue-300 text-[10px] disabled:opacity-50"
                    >
                      Change
                    </button>
                  )}
                </div>
                {imageDimensions && (
                  <p className="text-neutral-500 mt-1">
                    {imageDimensions.width} x {imageDimensions.height}
                  </p>
                )}
                {outputDims && (
                  <p className="text-blue-400 mt-0.5">
                    Output: {outputDims.width} x {outputDims.height}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <button
              onClick={handlePickFile}
              disabled={isUpscaling}
              className="w-full p-6 border-2 border-dashed border-neutral-600 rounded-lg hover:border-blue-500 hover:bg-blue-500/5 transition-all text-center disabled:opacity-50"
            >
              <Upload size={24} className="mx-auto mb-2 text-neutral-500" />
              <p className="text-xs text-neutral-300 font-medium">Select Image to Upscale</p>
              <p className="text-[10px] text-neutral-500 mt-1">JPG, PNG, WebP, BMP</p>
            </button>
          )}

          {/* Mode selection */}
          <div>
            <label className="block text-xs text-neutral-400 mb-2">Upscale Mode</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setMode('fast')}
                disabled={isUpscaling}
                className={`p-3 rounded-lg border text-left transition-all ${
                  mode === 'fast'
                    ? 'border-blue-500 bg-blue-600/20 text-white'
                    : 'border-neutral-700 bg-neutral-800 text-neutral-300 hover:border-neutral-500'
                } disabled:opacity-50`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Zap size={14} className={mode === 'fast' ? 'text-blue-400' : 'text-neutral-500'} />
                  <span className="text-xs font-medium">Fast</span>
                </div>
                <p className="text-[10px] text-neutral-400">
                  {scale}x upscale using ESRGAN. Sharp and fast.
                </p>
              </button>
              <button
                onClick={() => setMode('enhanced')}
                disabled={isUpscaling}
                className={`p-3 rounded-lg border text-left transition-all ${
                  mode === 'enhanced'
                    ? 'border-purple-500 bg-purple-600/20 text-white'
                    : 'border-neutral-700 bg-neutral-800 text-neutral-300 hover:border-neutral-500'
                } disabled:opacity-50`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles size={14} className={mode === 'enhanced' ? 'text-purple-400' : 'text-neutral-500'} />
                  <span className="text-xs font-medium">Enhanced</span>
                </div>
                <p className="text-[10px] text-neutral-400">
                  {scale}x upscale + AI clarity enhancement. Makes fuzzy images sharp.
                </p>
              </button>
            </div>
          </div>

          {/* Scale selection */}
          <div>
            <label className="block text-xs text-neutral-400 mb-2">Scale Factor</label>
            <div className="flex gap-2">
              {([2, 4] as UpscaleScale[]).map((s) => (
                <button
                  key={s}
                  onClick={() => setScale(s)}
                  disabled={isUpscaling}
                  className={`flex-1 py-2 rounded text-xs font-medium transition-colors ${
                    scale === s
                      ? 'bg-blue-600 text-white'
                      : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                  } disabled:opacity-50`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>

          {/* Model selection (collapsible) */}
          <div>
            <button
              onClick={() => setShowModelSelect(!showModelSelect)}
              disabled={isUpscaling}
              className="text-xs text-neutral-500 hover:text-neutral-300 transition-colors disabled:opacity-50"
            >
              Model: {getModelInfo(selectedModel)?.name || selectedModel}
              <span className="ml-1">{showModelSelect ? '\u25B2' : '\u25BC'}</span>
            </button>
            {showModelSelect && (
              <div className="mt-2 space-y-1">
                {availableModels.length > 0 ? (
                  availableModels.map((modelName) => {
                    const info = UPSCALE_MODELS.find(m => m.filename === modelName)
                    return (
                      <button
                        key={modelName}
                        onClick={() => {
                          setSelectedModel(modelName)
                          setShowModelSelect(false)
                        }}
                        className={`w-full text-left px-3 py-2 rounded text-xs transition-colors ${
                          selectedModel === modelName
                            ? 'bg-blue-600/30 text-white border border-blue-500/50'
                            : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                        }`}
                      >
                        <span className="font-medium">{info?.name || modelName}</span>
                        {info && <span className="text-neutral-500 ml-2">{info.description}</span>}
                      </button>
                    )
                  })
                ) : (
                  UPSCALE_MODELS.map((model) => (
                    <button
                      key={model.key}
                      onClick={() => {
                        setSelectedModel(model.filename)
                        setShowModelSelect(false)
                      }}
                      className={`w-full text-left px-3 py-2 rounded text-xs transition-colors ${
                        selectedModel === model.filename
                          ? 'bg-blue-600/30 text-white border border-blue-500/50'
                          : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                      }`}
                    >
                      <span className="font-medium">{model.name}</span>
                      <span className="text-neutral-500 ml-2">{model.description}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Progress / Status */}
          {isUpscaling && (
            <div className="p-3 bg-neutral-800 border border-neutral-700 rounded">
              <div className="flex items-center gap-2 text-xs text-neutral-300">
                <Loader2 size={14} className="animate-spin text-blue-400" />
                <span>{statusMessage}</span>
              </div>
              <div className="mt-2 w-full bg-neutral-700 rounded-full h-1.5 overflow-hidden">
                <div className="bg-gradient-to-r from-blue-500 to-purple-500 h-full w-1/3 animate-pulse" />
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="p-3 bg-red-900/50 border border-red-700 rounded text-xs text-red-200 flex items-start gap-2">
              <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-neutral-700 flex gap-2">
          <button
            onClick={onClose}
            disabled={isUpscaling}
            className="flex-1 py-2 rounded text-xs font-medium bg-neutral-800 text-neutral-300 hover:bg-neutral-700 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleUpscale}
            disabled={isUpscaling || !imageUrl}
            className={`flex-1 py-2 rounded text-xs font-medium text-white transition-all disabled:opacity-50 flex items-center justify-center gap-2 ${
              mode === 'fast'
                ? 'bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400'
                : 'bg-gradient-to-r from-purple-600 to-pink-500 hover:from-purple-500 hover:to-pink-400'
            }`}
          >
            {isUpscaling ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Upscaling...
              </>
            ) : (
              <>
                {mode === 'fast' ? <Zap size={14} /> : <Sparkles size={14} />}
                Upscale {scale}x
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
