import { useEffect, useCallback, useState } from 'react'
import { useGalleryStore, useCanvasStore, useImageEditStore, useConnectionStore } from '../../stores'
import {
  X,
  Heart,
  Copy,
  Download,
  Trash2,
  PlusSquare,
  ChevronLeft,
  ChevronRight,
  Check,
  Wand2,
  Maximize2,
} from 'lucide-react'
import { v4 as uuidv4 } from 'uuid'
import { UpscaleDialog, type UpscaleResult } from '../ai/UpscaleDialog'

const PROVIDER_LABELS: Record<string, string> = {
  comfyui: 'ComfyUI',
  openai: 'DALL-E 3',
  replicate: 'Replicate SDXL',
}

const MODE_LABELS: Record<string, string> = {
  'ui-design': 'UI Design',
  'creative': 'Creative',
}

export function ImageModal() {
  const {
    selectedImage,
    images,
    closeModal,
    toggleFavorite,
    deleteImage,
    openModal,
    addImage: addToGallery,
  } = useGalleryStore()
  const { addObject } = useCanvasStore()
  const [copied, setCopied] = useState(false)
  const [imageError, setImageError] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [imageSrc, setImageSrc] = useState<string | null>(null)

  const currentIndex = images.findIndex(img => img.id === selectedImage?.id)
  const hasPrev = currentIndex > 0
  const hasNext = currentIndex < images.length - 1

  // Load image data from local path if available
  useEffect(() => {
    const loadImage = async () => {
      if (!selectedImage) {
        setImageSrc(null)
        return
      }
      // Try localPath first, then thumbnailPath as fallback
      const pathToLoad = selectedImage.localPath || selectedImage.thumbnailPath
      console.log('[ImageModal] Loading image:', selectedImage.id, 'path:', pathToLoad)

      if (pathToLoad && window.forgeAPI?.gallery.getImageData) {
        const result = await window.forgeAPI.gallery.getImageData(pathToLoad)
        console.log('[ImageModal] IPC result for', selectedImage.id, ':', result.dataUrl ? 'has dataUrl' : result.error)

        if (result.dataUrl) {
          setImageSrc(result.dataUrl)
        } else {
          console.warn('[ImageModal] Failed to load local image:', pathToLoad, result.error)
          setImageSrc(null) // Show error state instead of broken URL
        }
      } else {
        console.log('[ImageModal] No local path or API not available for', selectedImage.id)
        setImageSrc(null) // Show error state
      }
    }
    loadImage()
  }, [selectedImage])

  const handlePrev = useCallback(() => {
    if (hasPrev) {
      openModal(images[currentIndex - 1].id)
    }
  }, [hasPrev, currentIndex, images, openModal])

  const handleNext = useCallback(() => {
    if (hasNext) {
      openModal(images[currentIndex + 1].id)
    }
  }, [hasNext, currentIndex, images, openModal])

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeModal()
      } else if (e.key === 'ArrowLeft') {
        handlePrev()
      } else if (e.key === 'ArrowRight') {
        handleNext()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [closeModal, handlePrev, handleNext])

  if (!selectedImage) return null

  const handleCopyPrompt = async () => {
    await navigator.clipboard.writeText(selectedImage.prompt)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleDownload = () => {
    const link = document.createElement('a')
    link.href = imageSrc || ''
    link.download = `forgeui-${selectedImage.id}.png`
    link.click()
  }

  const handleAddToCanvas = () => {
    if (!imageSrc) return
    const displayWidth = selectedImage.width > 600 ? 600 : selectedImage.width
    const displayHeight = selectedImage.width > 600
      ? Math.round(selectedImage.height * (600 / selectedImage.width))
      : selectedImage.height
    addObject({
      id: uuidv4(),
      type: 'image',
      name: 'Gallery Image',
      src: imageSrc,
      x: 100,
      y: 100,
      width: displayWidth,
      height: displayHeight,
      rotation: 0,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
    })
    closeModal()
  }

  const handleDelete = async () => {
    if (isDeleting) return

    if (confirm('Delete this image permanently?')) {
      setIsDeleting(true)
      await deleteImage(selectedImage.id)
    }
  }

  const handleFavorite = () => {
    toggleFavorite(selectedImage.id)
  }

  const { comfyuiConnected } = useConnectionStore()
  const [isUpscaleOpen, setIsUpscaleOpen] = useState(false)

  const handleUpscaleComplete = async (result: UpscaleResult) => {
    setIsUpscaleOpen(false)
    console.log('[ImageModal] Upscale complete, saving to gallery. URL:', result.url)
    if (selectedImage) {
      await addToGallery({
        prompt: selectedImage.prompt ? `${selectedImage.prompt} (${result.scale}x upscaled)` : `Upscaled image (${result.scale}x)`,
        negativePrompt: selectedImage.negativePrompt || '',
        provider: 'comfyui',
        mode: selectedImage.mode,
        deviceSize: selectedImage.deviceSize,
        width: result.outputWidth,
        height: result.outputHeight,
        imageUrl: result.url,
        cost: null,
      })
      console.log('[ImageModal] Upscaled image saved to gallery, closing modal')
      // Close the modal so the user sees the new image at the top of the gallery
      closeModal()
    }
  }

  const { startEditing } = useImageEditStore()
  const handleEditWithAI = useCallback(() => {
    if (!imageSrc || !selectedImage) return
    startEditing(
      selectedImage.id,
      imageSrc,
      selectedImage.width,
      selectedImage.height
    )
    closeModal()
  }, [imageSrc, selectedImage, startEditing, closeModal])

  const formatDate = (timestamp: string) => {
    return new Date(timestamp).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90"
      onClick={closeModal}
    >
      {/* Close button */}
      <button
        onClick={closeModal}
        className="absolute top-4 right-4 p-2 text-white/70 hover:text-white z-10"
      >
        <X className="w-6 h-6" />
      </button>

      {/* Navigation */}
      {hasPrev && (
        <button
          onClick={(e) => { e.stopPropagation(); handlePrev() }}
          className="absolute left-4 top-1/2 -translate-y-1/2 p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-full z-10"
        >
          <ChevronLeft className="w-8 h-8" />
        </button>
      )}
      {hasNext && (
        <button
          onClick={(e) => { e.stopPropagation(); handleNext() }}
          className="absolute right-4 top-1/2 -translate-y-1/2 p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-full z-10"
        >
          <ChevronRight className="w-8 h-8" />
        </button>
      )}

      {/* Content */}
      <div
        className="flex max-w-6xl max-h-[90vh] w-full mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Image */}
        <div className="flex-1 flex items-center justify-center min-w-0 p-4">
          {!imageError && imageSrc ? (
            <img
              src={imageSrc}
              alt=""
              onError={() => setImageError(true)}
              className="max-w-full max-h-[80vh] object-contain rounded-lg shadow-2xl"
            />
          ) : (
            <div className="w-96 h-96 flex items-center justify-center bg-neutral-800 rounded-lg text-neutral-500">
              Failed to load image
            </div>
          )}
        </div>

        {/* Metadata Panel */}
        <div className="w-80 flex-shrink-0 bg-neutral-900 rounded-lg p-4 overflow-y-auto">
          {/* Actions */}
          <div className="flex items-center gap-2 mb-4">
            <button
              onClick={handleFavorite}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg border transition-colors ${
                selectedImage.favorite
                  ? 'border-amber-500 bg-amber-500/10 text-amber-400'
                  : 'border-neutral-700 text-neutral-400 hover:border-neutral-600 hover:text-neutral-200'
              }`}
            >
              <Heart className={`w-4 h-4 ${selectedImage.favorite ? 'fill-current' : ''}`} />
              {selectedImage.favorite ? 'Favorited' : 'Favorite'}
            </button>
            <button
              onClick={handleAddToCanvas}
              className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg border border-neutral-700 text-neutral-400 hover:border-neutral-600 hover:text-neutral-200 transition-colors"
            >
              <PlusSquare className="w-4 h-4" />
              Canvas
            </button>
          </div>

          {/* Edit with AI button */}
          <button
            onClick={handleEditWithAI}
            disabled={!imageSrc}
            className="w-full flex items-center justify-center gap-2 py-2.5 mb-2 rounded-lg bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Wand2 className="w-4 h-4" />
            Edit with AI
          </button>

          {/* Upscale button */}
          {comfyuiConnected && (
            <button
              onClick={() => setIsUpscaleOpen(true)}
              disabled={!imageSrc}
              className="w-full flex items-center justify-center gap-2 py-2.5 mb-4 rounded-lg bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Maximize2 className="w-4 h-4" />
              Upscale
            </button>
          )}

          {/* Prompt */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-neutral-500 uppercase tracking-wider">
                Prompt
              </label>
              <button
                onClick={handleCopyPrompt}
                className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-300"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-green-400" />
                    <span className="text-green-400">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <p className="text-sm text-neutral-300 bg-neutral-800 rounded p-2 whitespace-pre-wrap">
              {selectedImage.prompt}
            </p>
          </div>

          {/* Negative Prompt */}
          {selectedImage.negativePrompt && (
            <div className="mb-4">
              <label className="text-xs text-neutral-500 uppercase tracking-wider mb-1 block">
                Negative Prompt
              </label>
              <p className="text-xs text-neutral-400 bg-neutral-800 rounded p-2">
                {selectedImage.negativePrompt}
              </p>
            </div>
          )}

          {/* Details */}
          <div className="space-y-2 mb-4">
            <DetailRow label="Provider" value={PROVIDER_LABELS[selectedImage.provider]} />
            <DetailRow label="Mode" value={MODE_LABELS[selectedImage.mode]} />
            <DetailRow label="Dimensions" value={`${selectedImage.width} × ${selectedImage.height}`} />
            <DetailRow label="Device" value={selectedImage.deviceSize} />
            <DetailRow label="Created" value={formatDate(selectedImage.timestamp)} />
            {selectedImage.cost !== null && selectedImage.cost > 0 && (
              <DetailRow label="Cost" value={`$${selectedImage.cost.toFixed(4)}`} />
            )}
          </div>

          {/* Tags */}
          {selectedImage.tags.length > 0 && (
            <div className="mb-4">
              <label className="text-xs text-neutral-500 uppercase tracking-wider mb-1 block">
                Tags
              </label>
              <div className="flex flex-wrap gap-1">
                {selectedImage.tags.map(tag => (
                  <span
                    key={tag}
                    className="px-2 py-0.5 text-xs bg-neutral-800 text-neutral-400 rounded"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Actions */}
          <div className="flex items-center gap-2 pt-4 border-t border-neutral-800">
            <button
              onClick={handleDownload}
              className="flex-1 flex items-center justify-center gap-2 py-2 text-sm rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors"
            >
              <Download className="w-4 h-4" />
              Download
            </button>
            <button
              onClick={handleDelete}
              disabled={isDeleting}
              className="p-2 rounded-lg border border-red-800 text-red-400 hover:bg-red-900/30 transition-colors"
              title="Delete image"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Upscale Dialog */}
      {isUpscaleOpen && imageSrc && selectedImage && (
        <UpscaleDialog
          isOpen={isUpscaleOpen}
          onClose={() => setIsUpscaleOpen(false)}
          imageUrl={imageSrc}
          prompt={selectedImage.prompt}
          onUpscaleComplete={handleUpscaleComplete}
        />
      )}
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-neutral-500">{label}</span>
      <span className="text-neutral-300 capitalize">{value}</span>
    </div>
  )
}
