import { v4 as uuidv4 } from 'uuid'
import { useCanvasStore } from '../../../stores/canvasStore'

/** Place a generated image on the canvas at its real pixel size. */
export async function addImageToCanvas(image: { url: string; width: number; height: number; name?: string }): Promise<void> {
  // ComfyUI URLs are converted to data URLs so the canvas is not tainted by cross-origin pixels.
  let src = image.url
  if (image.url.includes('127.0.0.1') || image.url.includes('localhost')) {
    try {
      const dataUrl = await window.forgeAPI?.comfyui?.fetchImageAsDataUrl?.(image.url)
      if (dataUrl) src = dataUrl
    } catch (error) {
      console.error('Failed to fetch image as data URL:', error)
    }
  }

  useCanvasStore.getState().addObject({
    id: uuidv4(),
    type: 'image',
    name: image.name ?? 'Generated image',
    x: 100,
    y: 100,
    width: image.width,
    height: image.height,
    rotation: 0,
    fill: 'transparent',
    stroke: 'transparent',
    strokeWidth: 0,
    opacity: 1,
    visible: true,
    locked: false,
    src,
  })
}
