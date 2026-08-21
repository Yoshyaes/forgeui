import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useGalleryStore, useCanvasStore, useConnectionStore, useVideoStore, useUIStore } from '../../stores'
import type { GeneratedImageSummary } from '../../stores'
import {
  Heart,
  Download,
  Copy,
  Trash2,
  PlusSquare,
  Maximize2,
  Clapperboard,
} from 'lucide-react'
import { v4 as uuidv4 } from 'uuid'
import { UpscaleDialog, type UpscaleResult } from '../ai/UpscaleDialog'

interface ImageCardProps {
  image: GeneratedImageSummary
  variant: 'grid' | 'list'
}

const PROVIDER_COLORS: Record<string, string> = {
  comfyui: 'bg-green-500',
  openai: 'bg-violet-500',
  replicate: 'bg-orange-500',
}

const PROVIDER_LABELS: Record<string, string> = {
  comfyui: 'ComfyUI',
  openai: 'DALL-E',
  replicate: 'Replicate',
}

export function ImageCard({ image, variant }: ImageCardProps) {
  const { openModal, toggleFavorite, deleteImage, toggleSelection, selectedImageIds, addImage: addToGallery } = useGalleryStore()
  const { addObject } = useCanvasStore()
  const { comfyuiConnected } = useConnectionStore()
  const { setInitImageForVideo } = useVideoStore()
  const { focusRightSidebarTab } = useUIStore()
  const [showActions, setShowActions] = useState(false)
  const [imageError, setImageError] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [imageSrc, setImageSrc] = useState<string>(image.imageUrl)
  const [isUpscaleOpen, setIsUpscaleOpen] = useState(false)

  const isSelected = selectedImageIds.includes(image.id)

  // Load image data from local path if available
  useEffect(() => {
    const loadImage = async () => {
      const pathToLoad = image.localPath || image.thumbnailPath
      console.log('[ImageCard] Loading image:', image.id)
      console.log('[ImageCard] localPath:', image.localPath)
      console.log('[ImageCard] thumbnailPath:', image.thumbnailPath)
      console.log('[ImageCard] pathToLoad:', pathToLoad)
      console.log('[ImageCard] forgeAPI exists:', !!window.forgeAPI)
      console.log('[ImageCard] gallery exists:', !!window.forgeAPI?.gallery)
      console.log('[ImageCard] getImageData exists:', !!window.forgeAPI?.gallery?.getImageData)

      if (pathToLoad && window.forgeAPI?.gallery?.getImageData) {
        try {
          console.log('[ImageCard] Calling getImageData with path:', pathToLoad)
          const result = await window.forgeAPI.gallery.getImageData(pathToLoad)
          console.log('[ImageCard] IPC result:', JSON.stringify(result).substring(0, 200))

          if (result.dataUrl) {
            console.log('[ImageCard] Setting imageSrc, dataUrl length:', result.dataUrl.length)
            setImageSrc(result.dataUrl)
            setImageError(false)
          } else {
            console.warn('[ImageCard] Failed - no dataUrl, error:', result.error)
            setImageError(true)
          }
        } catch (err) {
          console.error('[ImageCard] Exception calling getImageData:', err)
          setImageError(true)
        }
      } else {
        console.log('[ImageCard] Skipping IPC call - pathToLoad:', !!pathToLoad, 'API available:', !!window.forgeAPI?.gallery?.getImageData)
        setImageError(true)
      }
    }
    loadImage()
  }, [image.localPath, image.thumbnailPath, image.imageUrl, image.id])

  const handleCopyPrompt = async (e: React.MouseEvent) => {
    e.stopPropagation()
    await navigator.clipboard.writeText(image.prompt)
  }

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const link = document.createElement('a')
    link.href = imageSrc
    link.download = `forgeui-${image.id}.png`
    link.click()
  }

  const handleAddToCanvas = (e: React.MouseEvent) => {
    e.stopPropagation()
    const displayWidth = image.width > 400 ? 400 : image.width
    const displayHeight = image.width > 400 ? Math.round(image.height * (400 / image.width)) : image.height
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
  }

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (isDeleting) return

    if (confirm('Delete this image?')) {
      setIsDeleting(true)
      await deleteImage(image.id)
    }
  }

  const handleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation()
    await toggleFavorite(image.id)
  }

  const handleUpscale = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIsUpscaleOpen(true)
  }

  const handleUpscaleComplete = async (result: UpscaleResult) => {
    setIsUpscaleOpen(false)
    console.log('[ImageCard] Upscale complete, saving to gallery. URL:', result.url)
    await addToGallery({
      prompt: image.prompt ? `${image.prompt} (${result.scale}x upscaled)` : `Upscaled image (${result.scale}x)`,
      negativePrompt: '',
      provider: 'comfyui',
      mode: image.mode,
      deviceSize: 'desktop',
      width: result.outputWidth,
      height: result.outputHeight,
      imageUrl: result.url,
      cost: null,
    })
    console.log('[ImageCard] Upscaled image saved to gallery')
  }

  const handleAnimate = async (e: React.MouseEvent) => {
    e.stopPropagation()
    // Pass current image data to VideoGenerator for image-to-video
    const result = await window.forgeAPI?.gallery?.getImageData(image.localPath || image.thumbnailPath || '')
    const dataUrl = result?.dataUrl || (imageSrc.startsWith('data:') ? imageSrc : null)
    if (dataUrl) {
      setInitImageForVideo(dataUrl)
      focusRightSidebarTab('video')
    }
  }

  const handleClick = () => {
    openModal(image.id)
  }

  const handleSelect = (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.stopPropagation()
      toggleSelection(image.id)
    } else {
      handleClick()
    }
  }

  const formatDate = (timestamp: string) => {
    const date = new Date(timestamp)
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  if (variant === 'list') {
    return (
      <div
        onClick={handleSelect}
        className={`flex items-center gap-3 p-2 rounded-lg border cursor-pointer transition-colors ${
          isSelected
            ? 'border-blue-500 bg-blue-500/10'
            : 'border-neutral-800 hover:border-neutral-700 bg-neutral-900/50'
        }`}
      >
        {/* Thumbnail */}
        <div className="relative w-14 h-14 flex-shrink-0 rounded overflow-hidden bg-neutral-800">
          {!imageError ? (
            <img
              src={imageSrc}
              alt=""
              onError={() => setImageError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-neutral-600 text-xs">
              Error
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <p className="text-xs text-neutral-300 truncate">{image.prompt}</p>
          <div className="flex items-center gap-2 mt-1">
            <span className={`w-1.5 h-1.5 rounded-full ${PROVIDER_COLORS[image.provider]}`} />
            <span className="text-[10px] text-neutral-500">
              {PROVIDER_LABELS[image.provider]}
            </span>
            <span className="text-[10px] text-neutral-600">
              {image.width}x{image.height}
            </span>
            <span className="text-[10px] text-neutral-600">
              {formatDate(image.timestamp)}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1">
          <button
            onClick={handleFavorite}
            className={`p-1.5 rounded hover:bg-neutral-800 ${
              image.favorite ? 'text-amber-400' : 'text-neutral-500'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${image.favorite ? 'fill-current' : ''}`} />
          </button>
          <button
            onClick={handleCopyPrompt}
            className="p-1.5 rounded text-neutral-500 hover:text-neutral-300 hover:bg-neutral-800"
            title="Copy prompt"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleDelete}
            disabled={isDeleting}
            className="p-1.5 rounded text-neutral-500 hover:text-red-400 hover:bg-neutral-800"
            title="Delete"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    )
  }

  // Grid variant
  return (
    <>
    <div
      onClick={handleSelect}
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => setShowActions(false)}
      className={`relative group rounded-lg overflow-hidden cursor-pointer border transition-colors ${
        isSelected
          ? 'border-blue-500 ring-2 ring-blue-500/30'
          : 'border-neutral-800 hover:border-neutral-700'
      }`}
      style={{ aspectRatio: `${image.width} / ${image.height}` }}
    >
      {/* Image */}
      {!imageError ? (
        <img
          src={imageSrc}
          alt=""
          onError={() => setImageError(true)}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-neutral-800 text-neutral-600 text-xs">
          Failed to load
        </div>
      )}

      {/* Provider badge */}
      <div className="absolute top-1.5 left-1.5">
        <span
          className={`inline-block w-2 h-2 rounded-full ${PROVIDER_COLORS[image.provider]}`}
          title={PROVIDER_LABELS[image.provider]}
        />
      </div>

      {/* Favorite indicator */}
      {image.favorite && (
        <div className="absolute top-1.5 right-1.5">
          <Heart className="w-3.5 h-3.5 text-amber-400 fill-current drop-shadow-md" />
        </div>
      )}

      {/* Hover overlay */}
      {showActions && (
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex flex-col justify-end p-2">
          {/* Prompt preview */}
          <p className="text-[10px] text-neutral-300 line-clamp-2 mb-2">
            {image.prompt}
          </p>

          {/* Quick actions */}
          <div className="flex items-center flex-wrap gap-0.5">
            <button
              onClick={handleFavorite}
              className={`p-1 rounded hover:bg-white/10 ${
                image.favorite ? 'text-amber-400' : 'text-white/70'
              }`}
              title={image.favorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Heart className={`w-3 h-3 ${image.favorite ? 'fill-current' : ''}`} />
            </button>
            <button
              onClick={handleAddToCanvas}
              className="p-1 rounded text-white/70 hover:text-white hover:bg-white/10"
              title="Add to canvas"
            >
              <PlusSquare className="w-3 h-3" />
            </button>
            <button
              onClick={handleCopyPrompt}
              className="p-1 rounded text-white/70 hover:text-white hover:bg-white/10"
              title="Copy prompt"
            >
              <Copy className="w-3 h-3" />
            </button>
            <button
              onClick={handleDownload}
              className="p-1 rounded text-white/70 hover:text-white hover:bg-white/10"
              title="Download"
            >
              <Download className="w-3 h-3" />
            </button>
            {comfyuiConnected && (
              <button
                onClick={handleUpscale}
                className="p-1 rounded text-white/70 hover:text-blue-400 hover:bg-white/10"
                title="Upscale"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
            )}
            <button
              onClick={handleAnimate}
              className="p-1 rounded text-white/70 hover:text-purple-400 hover:bg-white/10"
              title="Animate (video)"
            >
              <Clapperboard className="w-3 h-3" />
            </button>
            <button
              onClick={handleDelete}
              disabled={isDeleting}
              className="p-1 rounded text-white/70 hover:text-red-400 hover:bg-white/10 ml-auto"
              title="Delete"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

    </div>
    {/* Upscale Dialog - rendered via portal to escape overflow-hidden ancestors */}
    {isUpscaleOpen && createPortal(
      <UpscaleDialog
        isOpen={isUpscaleOpen}
        onClose={() => setIsUpscaleOpen(false)}
        imageUrl={imageSrc}
        prompt={image.prompt}
        onUpscaleComplete={handleUpscaleComplete}
      />,
      document.body
    )}
  </>
  )
}
