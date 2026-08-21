/**
 * Mask utilities for AI image editing (inpainting)
 *
 * Mask format: White (255,255,255) = areas to edit, Black (0,0,0) = areas to preserve
 * This is the standard format used by most inpainting models (ComfyUI, Stable Diffusion, etc.)
 */

export interface MaskBounds {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Create an empty mask canvas with all black (preserve all)
 */
export function createEmptyMask(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, width, height)
  return canvas
}

/**
 * Convert a canvas with drawn strokes to a binary mask
 * The input canvas should have white strokes on transparent background
 */
export function canvasToMask(
  sourceCanvas: HTMLCanvasElement,
  outputWidth: number,
  outputHeight: number
): string {
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = outputWidth
  maskCanvas.height = outputHeight
  const ctx = maskCanvas.getContext('2d')!

  // Fill with black (preserve)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, outputWidth, outputHeight)

  // Draw the source canvas (which has the mask strokes) scaled to output size
  ctx.drawImage(sourceCanvas, 0, 0, outputWidth, outputHeight)

  return maskCanvas.toDataURL('image/png')
}

/**
 * Convert strokes from a drawing canvas to a binary mask
 * This processes the alpha channel to create clean white areas
 */
export function strokesToMask(
  strokeCanvas: HTMLCanvasElement,
  outputWidth: number,
  outputHeight: number,
  threshold: number = 50
): string {
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = outputWidth
  maskCanvas.height = outputHeight
  const ctx = maskCanvas.getContext('2d')!

  // Fill with black
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, outputWidth, outputHeight)

  // Draw scaled strokes
  ctx.drawImage(strokeCanvas, 0, 0, outputWidth, outputHeight)

  // Process to binary: any non-transparent pixel becomes white
  const imageData = ctx.getImageData(0, 0, outputWidth, outputHeight)
  const data = imageData.data

  for (let i = 0; i < data.length; i += 4) {
    // Check if pixel has any content (non-black or has alpha)
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const a = data[i + 3]

    // If pixel has significant content, make it white
    if (r > threshold || g > threshold || b > threshold || (a > 0 && a < 255)) {
      data[i] = 255     // R
      data[i + 1] = 255 // G
      data[i + 2] = 255 // B
      data[i + 3] = 255 // A
    } else {
      // Make sure black is fully black
      data[i] = 0
      data[i + 1] = 0
      data[i + 2] = 0
      data[i + 3] = 255
    }
  }

  ctx.putImageData(imageData, 0, 0)
  return maskCanvas.toDataURL('image/png')
}

/**
 * Invert a mask (swap edit/preserve areas)
 */
export async function invertMask(maskDataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!

      ctx.drawImage(img, 0, 0)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const data = imageData.data

      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255 - data[i]         // R
        data[i + 1] = 255 - data[i + 1] // G
        data[i + 2] = 255 - data[i + 2] // B
        // Keep alpha at 255
      }

      ctx.putImageData(imageData, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('Failed to load mask image'))
    img.src = maskDataUrl
  })
}

/**
 * Dilate a mask to expand the edit area (useful for cleaner edges)
 */
export async function dilateMask(maskDataUrl: string, radius: number = 3): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!

      ctx.drawImage(img, 0, 0)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const output = ctx.createImageData(canvas.width, canvas.height)
      const src = imageData.data
      const dst = output.data

      const w = canvas.width
      const h = canvas.height

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4
          let maxVal = 0

          // Check neighborhood
          for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
              const nx = x + dx
              const ny = y + dy
              if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                const nidx = (ny * w + nx) * 4
                maxVal = Math.max(maxVal, src[nidx])
              }
            }
          }

          dst[idx] = maxVal
          dst[idx + 1] = maxVal
          dst[idx + 2] = maxVal
          dst[idx + 3] = 255
        }
      }

      ctx.putImageData(output, 0, 0)
      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('Failed to load mask image'))
    img.src = maskDataUrl
  })
}

/**
 * Feather/blur a mask for smoother blending
 */
export async function featherMask(maskDataUrl: string, radius: number = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!

      // Apply blur filter
      ctx.filter = `blur(${radius}px)`
      ctx.drawImage(img, 0, 0)

      resolve(canvas.toDataURL('image/png'))
    }
    img.onerror = () => reject(new Error('Failed to load mask image'))
    img.src = maskDataUrl
  })
}

/**
 * Get the bounding box of the non-black area in a mask
 */
export async function getMaskBounds(maskDataUrl: string): Promise<MaskBounds | null> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!

      ctx.drawImage(img, 0, 0)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const data = imageData.data

      let minX = canvas.width
      let minY = canvas.height
      let maxX = 0
      let maxY = 0
      let hasWhite = false

      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const idx = (y * canvas.width + x) * 4
          if (data[idx] > 128) { // White-ish pixel
            hasWhite = true
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
          }
        }
      }

      if (!hasWhite) {
        resolve(null)
        return
      }

      resolve({
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
      })
    }
    img.onerror = () => reject(new Error('Failed to load mask image'))
    img.src = maskDataUrl
  })
}

/**
 * Convert base64 data URL to Buffer for API calls
 */
export function dataUrlToBuffer(dataUrl: string): Buffer {
  const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, '')
  return Buffer.from(base64Data, 'base64')
}

/**
 * Extract base64 string from data URL
 */
export function dataUrlToBase64(dataUrl: string): string {
  return dataUrl.replace(/^data:image\/\w+;base64,/, '')
}

/**
 * Convert Buffer to base64 data URL
 */
export function bufferToDataUrl(buffer: Buffer, mimeType: string = 'image/png'): string {
  return `data:${mimeType};base64,${buffer.toString('base64')}`
}

/**
 * Load an image from URL or data URL and return as canvas
 */
export function loadImageToCanvas(src: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      resolve(canvas)
    }
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}

/**
 * Get image dimensions from a URL or data URL
 */
export function getImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.width, height: img.height })
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}
