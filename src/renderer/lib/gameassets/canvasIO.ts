/**
 * Game Asset Studio — canvas / data-URL adapters (the only DOM-touching file in this folder).
 *
 * canvasToPixelImage(canvas)        HTMLCanvasElement -> PixelImage (a copy)
 * pixelImageToCanvas(image)         PixelImage -> new HTMLCanvasElement
 * pixelImageToDataUrl(image)        PixelImage -> 'data:image/png;base64,...'
 * loadPixelImage(src)               URL or data URL -> Promise<PixelImage>  (crossOrigin anonymous,
 *                                   so ComfyUI /view URLs work when the server sends CORS headers)
 * drawPixelImage(ctx, image, x, y, scale)  nearest-neighbour draw for previews
 */
import type { PixelImage } from './types'

export function canvasToPixelImage(canvas: HTMLCanvasElement): PixelImage {
  const ctx = canvas.getContext('2d')!
  const id = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { data: new Uint8ClampedArray(id.data), width: id.width, height: id.height }
}

export function pixelImageToCanvas(image: PixelImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')!
  const id = ctx.createImageData(image.width, image.height)
  id.data.set(image.data)
  ctx.putImageData(id, 0, 0)
  return canvas
}

export function pixelImageToDataUrl(image: PixelImage): string {
  return pixelImageToCanvas(image).toDataURL('image/png')
}

export function loadPixelImage(src: string): Promise<PixelImage> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth || img.width
      canvas.height = img.naturalHeight || img.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      try {
        resolve(canvasToPixelImage(canvas))
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Could not read image pixels'))
      }
    }
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}

/** Draw with smoothing off at an integer scale — for on-screen previews of native-grid assets. */
export function drawPixelImage(ctx: CanvasRenderingContext2D, image: PixelImage, x = 0, y = 0, scale = 1): void {
  const src = pixelImageToCanvas(image)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(src, x, y, image.width * scale, image.height * scale)
}
