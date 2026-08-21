import { FC, useState, useEffect } from 'react'
import { X, Maximize2, Loader2, AlertCircle, Upload, Volume2, VolumeX } from 'lucide-react'
import { useVideoStore } from '../../stores'
import type { GeneratedVideoSummary } from '../../types/global'

type UpscaleScale = 2 | 4

interface UpscaleModel {
  key: string
  name: string
  filename: string
  description: string
}

const UPSCALE_MODELS: UpscaleModel[] = [
  { key: 'ultrasharp', name: 'UltraSharp', filename: '4x-UltraSharp.pth', description: 'Best for sharp detail' },
  { key: 'realesrgan', name: 'RealESRGAN', filename: 'RealESRGAN_x4plus.pth', description: 'Best for photos' },
  { key: 'anime', name: 'Anime', filename: 'RealESRGAN_x4plus_anime_6B.pth', description: 'Best for illustrations' },
]

interface VideoUpscaleDialogProps {
  isOpen: boolean
  onClose: () => void
  videoId?: string | null
  onUpscaleComplete?: (video: GeneratedVideoSummary) => void
}

export const VideoUpscaleDialog: FC<VideoUpscaleDialogProps> = ({
  isOpen,
  onClose,
  videoId,
  onUpscaleComplete,
}) => {
  const [scale, setScale] = useState<UpscaleScale>(2)
  const [selectedModel, setSelectedModel] = useState('4x-UltraSharp.pth')
  const [showModelSelect, setShowModelSelect] = useState(false)
  const [preserveAudio, setPreserveAudio] = useState(true)
  const [isUpscaling, setIsUpscaling] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [availableModels, setAvailableModels] = useState<string[]>([])

  // Source info
  const [sourceFilePath, setSourceFilePath] = useState<string | null>(null)
  const [sourceLabel, setSourceLabel] = useState<string>('')

  const { addVideo } = useVideoStore()

  // Load available upscale models
  useEffect(() => {
    if (!isOpen) return
    const loadModels = async () => {
      try {
        const models = await window.forgeAPI?.comfyui.getUpscaleModels()
        if (models && Array.isArray(models) && models.length > 0) {
          setAvailableModels(models)
          if (!models.includes(selectedModel)) {
            setSelectedModel(models[0])
          }
        }
      } catch {
        // Use default models
      }
    }
    loadModels()
  }, [isOpen])

  // Load source video info if videoId is provided
  useEffect(() => {
    if (!isOpen) return
    if (videoId) {
      const loadVideo = async () => {
        const video = await window.forgeAPI?.video.getVideo(videoId)
        if (video) {
          setSourceFilePath(video.filePath)
          setSourceLabel(`${video.width}x${video.height} · ${video.duration.toFixed(1)}s`)
        }
      }
      loadVideo()
    }
  }, [isOpen, videoId])

  // Reset state when dialog opens
  useEffect(() => {
    if (isOpen) {
      setError(null)
      setStatusMessage('')
      setIsUpscaling(false)
      setShowModelSelect(false)
      if (!videoId) {
        setSourceFilePath(null)
        setSourceLabel('')
      }
    }
  }, [isOpen, videoId])

  const handlePickFile = async () => {
    try {
      const filePath = await window.forgeAPI?.dialog.openFile({
        title: 'Select Video to Upscale',
        filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'avi', 'mov', 'mkv'] }],
      })
      if (!filePath || typeof filePath !== 'string') return
      setSourceFilePath(filePath)
      const fileName = filePath.split(/[\\/]/).pop() || 'Video'
      setSourceLabel(fileName)
      setError(null)
    } catch {
      setError('Failed to open file picker')
    }
  }

  const handleUpscale = async () => {
    setIsUpscaling(true)
    setError(null)
    setStatusMessage('Starting video upscale...')

    try {
      let result: any = null

      if (videoId) {
        setStatusMessage('Upscaling gallery video...')
        result = await window.forgeAPI?.video.upscaleVideoById(videoId, {
          model: selectedModel,
          scale,
          preserveAudio,
        })
      } else if (sourceFilePath) {
        setStatusMessage('Uploading and upscaling video...')
        result = await window.forgeAPI?.video.upscaleVideo(sourceFilePath, {
          model: selectedModel,
          scale,
          preserveAudio,
        })
      } else {
        throw new Error('No video selected')
      }

      if (result) {
        setStatusMessage('Complete!')
        const summary: GeneratedVideoSummary = {
          id: result.id,
          prompt: result.prompt,
          model: result.model,
          filePath: result.filePath,
          thumbnailPath: result.thumbnailPath,
          videoUrl: result.videoUrl,
          timestamp: result.timestamp,
          favorite: result.favorite,
          width: result.width,
          height: result.height,
          duration: result.duration,
          fps: result.fps,
        }
        addVideo(summary)
        onUpscaleComplete?.(summary)
        onClose()
      } else {
        throw new Error('Upscale returned no result. Check ComfyUI console for errors.')
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Video upscale failed'
      setError(message)
      setStatusMessage('')
    } finally {
      setIsUpscaling(false)
    }
  }

  if (!isOpen) return null

  const getModelInfo = (filename: string): UpscaleModel | undefined => {
    return UPSCALE_MODELS.find(m => m.filename === filename)
  }

  const hasSource = !!videoId || !!sourceFilePath

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl w-[420px] max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-700">
          <div className="flex items-center gap-2">
            <Maximize2 size={16} className="text-blue-400" />
            <h3 className="text-sm font-medium text-white">Upscale Video</h3>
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
          {/* Source video info or file picker */}
          {hasSource ? (
            <div className="flex items-center gap-3 p-3 bg-neutral-800 rounded-lg border border-neutral-700">
              <div className="w-10 h-10 rounded bg-neutral-700 flex items-center justify-center flex-shrink-0">
                <Maximize2 size={16} className="text-neutral-400" />
              </div>
              <div className="flex-1 min-w-0 text-xs">
                <p className="text-neutral-300 font-medium truncate">
                  {videoId ? 'Gallery video' : sourceLabel}
                </p>
                {sourceLabel && videoId && (
                  <p className="text-neutral-500 mt-0.5">{sourceLabel}</p>
                )}
              </div>
              {!videoId && (
                <button
                  onClick={handlePickFile}
                  disabled={isUpscaling}
                  className="text-blue-400 hover:text-blue-300 text-[10px] disabled:opacity-50"
                >
                  Change
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={handlePickFile}
              disabled={isUpscaling}
              className="w-full p-6 border-2 border-dashed border-neutral-600 rounded-lg hover:border-blue-500 hover:bg-blue-500/5 transition-all text-center disabled:opacity-50"
            >
              <Upload size={24} className="mx-auto mb-2 text-neutral-500" />
              <p className="text-xs text-neutral-300 font-medium">Select Video to Upscale</p>
              <p className="text-[10px] text-neutral-500 mt-1">MP4, WebM, AVI, MOV, MKV</p>
            </button>
          )}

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

          {/* Audio toggle */}
          <div className="flex items-center justify-between">
            <label className="text-xs text-neutral-400">Preserve Audio</label>
            <button
              onClick={() => setPreserveAudio(!preserveAudio)}
              disabled={isUpscaling}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs transition-colors ${
                preserveAudio
                  ? 'bg-blue-600/20 text-blue-400 border border-blue-500/50'
                  : 'bg-neutral-800 text-neutral-500 border border-neutral-700'
              } disabled:opacity-50`}
            >
              {preserveAudio ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {preserveAudio ? 'On' : 'Off'}
            </button>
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
                {(availableModels.length > 0 ? availableModels : UPSCALE_MODELS.map(m => m.filename)).map((modelName) => {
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
                })}
              </div>
            )}
          </div>

          {/* VRAM warning for 4x */}
          {scale === 4 && (
            <div className="p-2 bg-amber-900/20 border border-amber-800/40 rounded text-[10px] text-amber-400/80 flex items-start gap-2">
              <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
              <span>4x upscaling produces very large frames. For long videos, this may take significant time and memory.</span>
            </div>
          )}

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
              <p className="text-[10px] text-neutral-500 mt-2">
                Video upscaling processes each frame. This can take several minutes for longer videos.
              </p>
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
            disabled={isUpscaling || !hasSource}
            className="flex-1 py-2 rounded text-xs font-medium text-white transition-all disabled:opacity-50 flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400"
          >
            {isUpscaling ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Upscaling...
              </>
            ) : (
              <>
                <Maximize2 size={14} />
                Upscale {scale}x
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
