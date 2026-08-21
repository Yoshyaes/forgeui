import { FC, useRef, useEffect, useState, useCallback } from 'react'
import { useImageEditStore } from '../../stores'
import { strokesToMask } from '../../lib/maskUtils'

interface MaskCanvasProps {
  imageWidth: number
  imageHeight: number
  containerWidth: number
  containerHeight: number
}

export const MaskCanvas: FC<MaskCanvasProps> = ({
  imageWidth,
  imageHeight,
  containerWidth,
  containerHeight,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [isDrawing, setIsDrawing] = useState(false)
  const [lastPoint, setLastPoint] = useState<{ x: number; y: number } | null>(null)
  // Track if we need to regenerate mask (only on stroke completion)
  const needsMaskUpdate = useRef(false)

  const {
    editMode,
    brushSize,
    brushOpacity,
    setMask,
    clearMask,
  } = useImageEditStore()

  // Calculate scale to fit image in container
  // Use safe values to prevent NaN/Infinity
  const safeImageWidth = imageWidth > 0 ? imageWidth : 512
  const safeImageHeight = imageHeight > 0 ? imageHeight : 512
  const safeContainerWidth = containerWidth > 0 ? containerWidth : 800
  const safeContainerHeight = containerHeight > 0 ? containerHeight : 600

  const scale = Math.min(
    safeContainerWidth / safeImageWidth,
    safeContainerHeight / safeImageHeight
  )
  const displayWidth = Math.round(safeImageWidth * scale)
  const displayHeight = Math.round(safeImageHeight * scale)

  // Initialize canvas - just clear it, don't restore mask
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Start with a clear transparent canvas
    ctx.clearRect(0, 0, displayWidth, displayHeight)
  }, [displayWidth, displayHeight])

  // Clear canvas when switching to full mode or when mask is cleared
  useEffect(() => {
    if (editMode === 'full') {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, displayWidth, displayHeight)
    }
  }, [editMode, displayWidth, displayHeight])

  // Subscribe to clearMask action - clear the visual canvas when store mask is cleared
  useEffect(() => {
    const unsubscribe = useImageEditStore.subscribe(
      (state, prevState) => {
        // If mask was cleared (went from having a mask to null)
        if (prevState.maskDataUrl && !state.maskDataUrl) {
          const canvas = canvasRef.current
          if (!canvas) return
          const ctx = canvas.getContext('2d')
          if (!ctx) return
          ctx.clearRect(0, 0, displayWidth, displayHeight)
        }
      }
    )
    return unsubscribe
  }, [displayWidth, displayHeight])

  const getCanvasPoint = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return null

    const rect = canvas.getBoundingClientRect()
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    }
  }, [])

  const drawCircle = useCallback((ctx: CanvasRenderingContext2D, x: number, y: number) => {
    ctx.beginPath()
    ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2)
    ctx.fill()
  }, [brushSize])

  const drawLine = useCallback((
    ctx: CanvasRenderingContext2D,
    from: { x: number; y: number },
    to: { x: number; y: number }
  ) => {
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
  }, [])

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (editMode !== 'masked') return

    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const point = getCanvasPoint(e)
    if (!point) return

    setIsDrawing(true)
    setLastPoint(point)
    needsMaskUpdate.current = true

    // Set up drawing style - semi-transparent red for visual feedback
    ctx.fillStyle = `rgba(255, 80, 80, ${brushOpacity})`
    ctx.strokeStyle = `rgba(255, 80, 80, ${brushOpacity})`
    ctx.lineWidth = brushSize
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    // Draw initial circle
    drawCircle(ctx, point.x, point.y)
  }, [editMode, brushOpacity, brushSize, getCanvasPoint, drawCircle])

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing || editMode !== 'masked') return

    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const point = getCanvasPoint(e)
    if (!point) return

    // Set up drawing style
    ctx.fillStyle = `rgba(255, 80, 80, ${brushOpacity})`
    ctx.strokeStyle = `rgba(255, 80, 80, ${brushOpacity})`
    ctx.lineWidth = brushSize
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    // Draw line from last point to current point
    if (lastPoint) {
      drawLine(ctx, lastPoint, point)
    }

    // Draw circle at current point
    drawCircle(ctx, point.x, point.y)
    setLastPoint(point)
  }, [isDrawing, editMode, brushOpacity, brushSize, lastPoint, getCanvasPoint, drawLine, drawCircle])

  const handleMouseUp = useCallback(() => {
    if (!isDrawing) return

    setIsDrawing(false)
    setLastPoint(null)

    // Generate mask from canvas and save to store
    if (needsMaskUpdate.current) {
      const canvas = canvasRef.current
      if (!canvas) return

      // Convert to mask (at original image resolution)
      // This creates a white-on-black mask for the API, but we DON'T display it
      const maskData = strokesToMask(canvas, safeImageWidth, safeImageHeight)
      setMask(maskData)
      needsMaskUpdate.current = false
    }
  }, [isDrawing, safeImageWidth, safeImageHeight, setMask])

  const handleMouseLeave = useCallback(() => {
    if (isDrawing) {
      handleMouseUp()
    }
  }, [isDrawing, handleMouseUp])

  // Don't render if not in masked mode
  if (editMode !== 'masked') {
    return null
  }

  return (
    <canvas
      ref={canvasRef}
      width={displayWidth}
      height={displayHeight}
      className="cursor-crosshair"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: displayWidth,
        height: displayHeight,
        pointerEvents: 'auto',
        zIndex: 2,
      }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
    />
  )
}
