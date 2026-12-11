/** Decode a base64 data URL into a Blob; null for anything else. */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:([^;,]*)((?:;[^;,]*)*?);base64,(.*)$/s.exec(dataUrl)
  if (!match) return null
  try {
    const binary = atob(match[3])
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes], { type: match[1] || 'application/octet-stream' })
  } catch {
    return null
  }
}

/**
 * Save a generated image to disk through the browser's download flow. Reads the cached
 * gallery copy when there is one, otherwise has the main process fetch the original
 * (the renderer itself gets 403 from ComfyUI). Returns false when nothing could be read.
 */
export async function downloadGeneratedImage(image: { url: string; localPath?: string }, fileName: string): Promise<boolean> {
  let source: string | null = null
  if (image.localPath) {
    try {
      source = (await window.forgeAPI?.gallery?.getImageData?.(image.localPath))?.dataUrl ?? null
    } catch {
      source = null
    }
  }
  if (!source && image.url) {
    source = /^https?:/i.test(image.url) ? ((await window.forgeAPI?.comfyui?.fetchImageAsDataUrl?.(image.url)) ?? null) : image.url
  }
  if (!source) return false

  const blob = dataUrlToBlob(source)
  const href = blob ? URL.createObjectURL(blob) : source
  const link = document.createElement('a')
  link.href = href
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  if (blob) window.setTimeout(() => URL.revokeObjectURL(href), 10_000)
  return true
}
