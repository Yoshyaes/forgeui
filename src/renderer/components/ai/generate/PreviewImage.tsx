import { CSSProperties, FC, useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { toLocalFileUrl } from '../../../../shared/localFileUrl'

/**
 * ComfyUI answers 403 to any request the renderer makes itself: Chromium marks it
 * `Sec-Fetch-Site: cross-site` (the page is localhost:5173 or file://, ComfyUI is
 * 127.0.0.1:8000) and ComfyUI's origin check refuses those. So an http(s) image is
 * fetched by the main process and shown as a data URL.
 */
const needsMainProcess = (url: string) => /^https?:/i.test(url)

export type PreviewStatus = 'loading' | 'ready' | 'unavailable'

export interface PreviewSource {
  /** What to put in `<img src>`; null while loading or when nothing could be loaded. */
  src: string | null
  status: PreviewStatus
  /** Wire to `<img onError>`: gives up on the current source and moves to the other one. */
  onError: () => void
}

const noop = () => {}

/**
 * Picks the source for a generated image's preview:
 *   1. the cached copy in the gallery's images folder, once it exists (local-file:)
 *   2. otherwise the original URL, fetched through the main process
 * Each source is tried once. When the cache lands after the original failed, the
 * cache is still tried. When both fail, status is 'unavailable'.
 */
export function usePreviewSource(url: string, localPath?: string): PreviewSource {
  const localUrl = localPath ? toLocalFileUrl(localPath) : null
  const [localFailed, setLocalFailed] = useState<string | null>(null)
  const [remoteFailed, setRemoteFailed] = useState<string | null>(null)
  const [fetched, setFetched] = useState<{ url: string; src: string } | null>(null)

  const tryLocal = localUrl !== null && localFailed !== localUrl
  const tryRemote = !tryLocal && !!url && remoteFailed !== url
  const viaMain = needsMainProcess(url)
  const fetchedForUrl = fetched?.url === url ? fetched.src : null

  useEffect(() => {
    if (!tryRemote || !viaMain || fetchedForUrl) return
    let alive = true
    Promise.resolve(window.forgeAPI?.comfyui?.fetchImageAsDataUrl?.(url)).then(
      dataUrl => {
        if (!alive) return
        if (dataUrl) setFetched({ url, src: dataUrl })
        else setRemoteFailed(url)
      },
      () => {
        if (alive) setRemoteFailed(url)
      }
    )
    return () => {
      alive = false
    }
  }, [tryRemote, viaMain, url, fetchedForUrl])

  if (tryLocal) return { src: localUrl, status: 'ready', onError: () => setLocalFailed(localUrl) }
  if (tryRemote) {
    const src = viaMain ? fetchedForUrl : url
    return src ? { src, status: 'ready', onError: () => setRemoteFailed(url) } : { src: null, status: 'loading', onError: noop }
  }
  return { src: null, status: 'unavailable', onError: noop }
}

interface PreviewImageProps {
  url: string
  localPath?: string
  alt: string
  className?: string
  style?: CSSProperties
  /** Shown when no source loads. Empty shows only the icon (for small thumbnails). */
  unavailableText?: string
}

export const PreviewImage: FC<PreviewImageProps> = ({ url, localPath, alt, className = '', style, unavailableText = 'Preview unavailable' }) => {
  const { src, status, onError } = usePreviewSource(url, localPath)
  // A fresh element per source: a late error from the previous source cannot fail the next one.
  if (src) return <img key={src} src={src} alt={alt} className={className} style={style} onError={onError} />
  if (status === 'loading') return <div className={`${className} bg-neutral-800 animate-pulse`} style={style} aria-busy="true" />
  return (
    <div
      className={`${className} flex flex-col items-center justify-center gap-1 bg-neutral-800 text-neutral-500 p-2 text-center`}
      style={style}
      title={unavailableText || 'Preview unavailable'}
      data-preview="unavailable"
    >
      <ImageOff size={14} aria-hidden="true" />
      {unavailableText && <span className="text-[10px] leading-snug">{unavailableText}</span>}
    </div>
  )
}
