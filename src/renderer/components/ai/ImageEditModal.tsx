import { FC, useCallback, useState, useEffect, useRef } from 'react'
import { X, Wand2, Eraser, Loader2, ZoomIn, ZoomOut, RotateCcw, Check, Plus, Save } from 'lucide-react'
import { useImageEditStore, useConnectionStore, useGalleryStore } from '../../stores'
import { MaskCanvas } from './MaskCanvas'
import { dataUrlToBase64 } from '../../lib/maskUtils'

export const ImageEditModal: FC = () => {
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerSize, setContainerSize] = useState({ width: 800, height: 600 })
  const [imageZoom, setImageZoom] = useState(1)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [imageError, setImageError] = useState(false)

  const {
    isEditing,
    targetImageSrc,
    targetImageWidth,
    targetImageHeight,
    editMode,
    brushSize,
    editPrompt,
    negativePrompt,
    provider,
    isProcessing,
    progress,
    progressMessage,
    error,
    maskDataUrl,
    resultImageUrl,
    showResultDialog,
    setEditMode,
    setBrushSize,
    setEditPrompt,
    setNegativePrompt,
    setProvider,
    clearMask,
    cancelEditing,
    setProcessing,
    setError,
    setResult,
    closeResultDialog,
  } = useImageEditStore()

  const comfyuiConnected = useConnectionStore((s) => s.comfyuiConnected)
  const { addImage } = useGalleryStore()

  // Update container size on mount and resize
  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect()
        setContainerSize({
          width: rect.width - 48, // Account for padding
          height: rect.height - 48,
        })
      }
    }

    updateSize()
    window.addEventListener('resize', updateSize)
    return () => window.removeEventListener('resize', updateSize)
  }, [isEditing])

  // Handle keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isEditing) return

      if (e.key === 'Escape') {
        if (showResultDialog) {
          closeResultDialog()
        } else {
          cancelEditing()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isEditing, showResultDialog, cancelEditing, closeResultDialog])

  // Reset image state when source changes
  useEffect(() => {
    setImageLoaded(false)
    setImageError(false)
  }, [targetImageSrc])

  const handleSubmitEdit = useCallback(async () => {
    if (!editPrompt.trim()) {
      setError('Please enter a prompt describing the changes')
      return
    }

    if (editMode === 'masked' && !maskDataUrl) {
      setError('Please draw a mask on the image to indicate where to edit')
      return
    }

    setProcessing(true, 0, 'Starting edit...')

    try {
      // Get the source image as base64
      let sourceBase64 = targetImageSrc || ''
      if (sourceBase64.startsWith('data:')) {
        sourceBase64 = dataUrlToBase64(sourceBase64)
      }

      let resultUrl: string | null = null

      if (provider === 'comfyui') {
        if (!comfyuiConnected) {
          throw new Error('ComfyUI is not connected')
        }

        if (editMode === 'masked' && maskDataUrl) {
          setProcessing(true, 10, 'Uploading images...')
          const maskBase64 = dataUrlToBase64(maskDataUrl)
          setProcessing(true, 30, 'Running inpainting...')
          resultUrl = await window.forgeAPI?.comfyui.inpaint(
            sourceBase64,
            maskBase64,
            editPrompt,
            negativePrompt,
            { denoise: 0.85 }
          ) || null
        } else {
          setProcessing(true, 30, 'Running img2img...')
          resultUrl = await window.forgeAPI?.comfyui.editImage(
            sourceBase64,
            editPrompt,
            negativePrompt,
            { denoise: 0.75 }
          ) || null
        }
      } else if (provider === 'replicate') {
        if (editMode === 'masked' && maskDataUrl) {
          setProcessing(true, 10, 'Uploading to Replicate...')
          const maskBase64 = dataUrlToBase64(maskDataUrl)
          setProcessing(true, 30, 'Running inpainting...')
          resultUrl = await window.forgeAPI?.cloud.inpaint(
            'replicate',
            sourceBase64,
            maskBase64,
            editPrompt,
            { negativePrompt }
          ) || null
        } else {
          setProcessing(true, 30, 'Running image edit...')
          resultUrl = await window.forgeAPI?.cloud.editImage(
            'replicate',
            sourceBase64,
            editPrompt,
            { negativePrompt, strength: 0.75 }
          ) || null
        }
      }

      if (resultUrl) {
        setResult(resultUrl)
      } else {
        throw new Error('Failed to generate edited image')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Edit failed')
    }
  }, [
    editPrompt,
    negativePrompt,
    editMode,
    maskDataUrl,
    targetImageSrc,
    provider,
    comfyuiConnected,
    setProcessing,
    setError,
    setResult,
  ])

  const handleResultAction = useCallback(async (action: 'replace' | 'add_new' | 'gallery_only') => {
    if (!resultImageUrl) return

    // Save to gallery
    try {
      await addImage({
        prompt: `[Edit] ${editPrompt}`,
        negativePrompt,
        provider: provider,
        mode: 'creative',
        deviceSize: 'desktop',
        width: targetImageWidth,
        height: targetImageHeight,
        imageUrl: resultImageUrl,
        cost: provider === 'comfyui' ? 0 : 0.003,
      })
    } catch (err) {
      console.error('Failed to save to gallery:', err)
    }

    // Handle canvas actions based on choice
    if (action === 'replace') {
      // TODO: Replace original image on canvas
      console.log('Replace original image with:', resultImageUrl)
    } else if (action === 'add_new') {
      // TODO: Add as new layer on canvas
      console.log('Add as new layer:', resultImageUrl)
    }

    // Close the result dialog and editing mode
    closeResultDialog()
    cancelEditing()
  }, [resultImageUrl, editPrompt, negativePrompt, provider, targetImageWidth, targetImageHeight, addImage, closeResultDialog, cancelEditing])

  if (!isEditing) return null

  // Calculate display dimensions to fit in container while maintaining aspect ratio
  // Use fallback dimensions if target dimensions are invalid
  const safeImageWidth = targetImageWidth > 0 ? targetImageWidth : 512
  const safeImageHeight = targetImageHeight > 0 ? targetImageHeight : 512
  const safeContainerWidth = containerSize.width > 0 ? containerSize.width : 800
  const safeContainerHeight = containerSize.height > 0 ? containerSize.height : 600

  const scale = Math.min(
    safeContainerWidth / safeImageWidth,
    safeContainerHeight / safeImageHeight
  )
  const displayWidth = Math.round(safeImageWidth * scale)
  const displayHeight = Math.round(safeImageHeight * scale)

  return (
    <div className="fixed inset-0 z-50 flex bg-black/95">
      {/* Left: Image with mask overlay */}
      <div
        ref={containerRef}
        className="flex-1 flex items-center justify-center p-6 overflow-hidden"
      >
        <div
          className="relative flex items-center justify-center"
          style={{
            transform: `scale(${imageZoom})`,
            transformOrigin: 'center center',
            width: displayWidth,
            height: displayHeight,
          }}
        >
          {/* Source image */}
          {targetImageSrc && !imageError ? (
            <img
              src={targetImageSrc}
              alt="Image being edited"
              className="rounded-lg"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: displayWidth,
                height: displayHeight,
                objectFit: 'contain',
                zIndex: 1,
              }}
              draggable={false}
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageError(true)}
            />
          ) : (
            <div
              className="flex items-center justify-center bg-neutral-800 rounded-lg text-neutral-500"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: displayWidth,
                height: displayHeight,
                zIndex: 1,
              }}
            >
              {imageError ? 'Failed to load image' : 'Loading...'}
            </div>
          )}

          {/* Mask overlay canvas - only show when image is loaded */}
          {imageLoaded && (
            <MaskCanvas
              imageWidth={safeImageWidth}
              imageHeight={safeImageHeight}
              containerWidth={safeContainerWidth}
              containerHeight={safeContainerHeight}
            />
          )}

          {/* Processing overlay */}
          {isProcessing && (
            <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center rounded-lg" style={{ zIndex: 10 }}>
              <Loader2 size={48} className="text-purple-400 animate-spin mb-4" />
              <p className="text-white text-sm">{progressMessage || 'Processing...'}</p>
              {progress > 0 && (
                <div className="w-48 h-2 bg-neutral-700 rounded-full mt-2 overflow-hidden">
                  <div
                    className="h-full bg-purple-500 transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Zoom controls */}
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex gap-2 bg-neutral-900/80 rounded-lg p-1">
          <button
            onClick={() => setImageZoom(Math.max(0.25, imageZoom - 0.25))}
            className="p-2 text-neutral-400 hover:text-white hover:bg-neutral-700 rounded transition-colors"
            title="Zoom out"
          >
            <ZoomOut size={18} />
          </button>
          <span className="px-2 py-2 text-sm text-neutral-300">
            {Math.round(imageZoom * 100)}%
          </span>
          <button
            onClick={() => setImageZoom(Math.min(4, imageZoom + 0.25))}
            className="p-2 text-neutral-400 hover:text-white hover:bg-neutral-700 rounded transition-colors"
            title="Zoom in"
          >
            <ZoomIn size={18} />
          </button>
          <button
            onClick={() => setImageZoom(1)}
            className="p-2 text-neutral-400 hover:text-white hover:bg-neutral-700 rounded transition-colors"
            title="Reset zoom"
          >
            <RotateCcw size={18} />
          </button>
        </div>
      </div>

      {/* Right: Controls panel */}
      <div className="w-80 bg-neutral-900 border-l border-neutral-700 flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-neutral-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wand2 size={18} className="text-purple-400" />
            <span className="font-medium text-white">AI Image Edit</span>
          </div>
          <button
            onClick={cancelEditing}
            className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-700 rounded transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Edit Mode Toggle */}
          <div className="p-4 border-b border-neutral-800">
            <label className="block text-xs text-neutral-400 mb-2">Edit Mode</label>
            <div className="flex gap-1">
              <button
                onClick={() => setEditMode('full')}
                className={`flex-1 py-2 px-3 rounded text-xs font-medium transition-colors ${
                  editMode === 'full'
                    ? 'bg-purple-600 text-white'
                    : 'bg-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                Full Image
              </button>
              <button
                onClick={() => setEditMode('masked')}
                className={`flex-1 py-2 px-3 rounded text-xs font-medium transition-colors ${
                  editMode === 'masked'
                    ? 'bg-purple-600 text-white'
                    : 'bg-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                Masked Region
              </button>
            </div>
          </div>

          {/* Brush Controls (for masked mode) */}
          {editMode === 'masked' && (
            <div className="p-4 border-b border-neutral-800">
              <label className="block text-xs text-neutral-400 mb-2">
                Brush Size: {brushSize}px
              </label>
              <input
                type="range"
                min="5"
                max="100"
                value={brushSize}
                onChange={(e) => setBrushSize(parseInt(e.target.value))}
                className="w-full accent-purple-500"
              />
              {maskDataUrl && (
                <button
                  onClick={clearMask}
                  className="mt-3 flex items-center gap-2 text-xs text-red-400 hover:text-red-300"
                >
                  <Eraser size={14} />
                  Clear Mask
                </button>
              )}
              <p className="mt-2 text-xs text-neutral-500">
                Draw on the image to select areas to edit
              </p>
            </div>
          )}

          {/* Prompt Input */}
          <div className="p-4 border-b border-neutral-800">
            <label className="block text-xs text-neutral-400 mb-2">
              {editMode === 'full' ? 'Describe the changes' : 'Describe what to add'}
            </label>
            <textarea
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              placeholder={
                editMode === 'full'
                  ? "e.g., 'make the background darker', 'add warm lighting'"
                  : "e.g., 'a red button', 'a profile avatar'"
              }
              rows={3}
              className="w-full bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-sm text-white placeholder-neutral-500 focus:border-purple-500 focus:outline-none resize-none"
            />
          </div>

          {/* Negative Prompt (collapsible) */}
          <div className="p-4 border-b border-neutral-800">
            <label className="block text-xs text-neutral-400 mb-2">
              Negative Prompt (optional)
            </label>
            <input
              type="text"
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder="Things to avoid..."
              className="w-full bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-sm text-white placeholder-neutral-500 focus:border-purple-500 focus:outline-none"
            />
          </div>

          {/* Provider Selection */}
          <div className="p-4 border-b border-neutral-800">
            <label className="block text-xs text-neutral-400 mb-2">Provider</label>
            <div className="space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="provider"
                  value="comfyui"
                  checked={provider === 'comfyui'}
                  onChange={() => setProvider('comfyui')}
                  className="accent-purple-500"
                  disabled={!comfyuiConnected}
                />
                <span className={`text-sm ${comfyuiConnected ? 'text-white' : 'text-neutral-500'}`}>
                  ComfyUI (Local)
                </span>
                <span className="text-xs text-green-400">Free</span>
                {!comfyuiConnected && (
                  <span className="text-xs text-red-400">Not connected</span>
                )}
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="provider"
                  value="replicate"
                  checked={provider === 'replicate'}
                  onChange={() => setProvider('replicate')}
                  className="accent-purple-500"
                />
                <span className="text-sm text-white">Replicate</span>
                <span className="text-xs text-yellow-400">~$0.003</span>
              </label>
            </div>
          </div>

          {/* Error display */}
          {error && (
            <div className="p-4 border-b border-neutral-800">
              <div className="p-3 bg-red-900/30 border border-red-700 rounded text-sm text-red-300">
                {error}
              </div>
            </div>
          )}
        </div>

        {/* Submit Button */}
        <div className="p-4 border-t border-neutral-700">
          <button
            onClick={handleSubmitEdit}
            disabled={isProcessing || !editPrompt.trim() || (editMode === 'masked' && !maskDataUrl)}
            className="w-full py-3 rounded bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            {isProcessing ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <Wand2 size={18} />
                Apply Edit
              </>
            )}
          </button>
          <button
            onClick={cancelEditing}
            className="w-full mt-2 py-2 rounded bg-neutral-800 text-neutral-400 hover:text-white text-sm transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Result Dialog */}
      {showResultDialog && resultImageUrl && (
        <div className="absolute inset-0 bg-black/80 flex items-center justify-center z-60">
          <div className="bg-neutral-900 rounded-xl border border-neutral-700 max-w-2xl w-full mx-4 overflow-hidden">
            <div className="p-4 border-b border-neutral-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Check size={18} className="text-green-400" />
                <span className="font-medium text-white">Edit Complete</span>
              </div>
              <button
                onClick={closeResultDialog}
                className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-700 rounded transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Result preview */}
            <div className="p-4">
              <img
                src={resultImageUrl}
                alt="Edited result"
                className="max-h-80 mx-auto rounded-lg"
              />
            </div>

            {/* Action buttons */}
            <div className="p-4 border-t border-neutral-700 flex flex-col gap-2">
              <p className="text-sm text-neutral-400 mb-2">What would you like to do with this result?</p>
              <button
                onClick={() => handleResultAction('replace')}
                className="w-full py-2.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Check size={16} />
                Replace Original
              </button>
              <button
                onClick={() => handleResultAction('add_new')}
                className="w-full py-2.5 rounded bg-neutral-700 hover:bg-neutral-600 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Plus size={16} />
                Add as New Layer
              </button>
              <button
                onClick={() => handleResultAction('gallery_only')}
                className="w-full py-2.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Save size={16} />
                Save to Gallery Only
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
