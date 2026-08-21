import { FC, useEffect, useRef, useState } from 'react'
import { X, Download, RotateCcw, Maximize2 } from 'lucide-react'
import type { GeneratedVideo, GeneratedVideoSummary } from '../../types/global'

interface VideoPlayerProps {
  video: GeneratedVideo | GeneratedVideoSummary
  onClose?: () => void
  autoPlay?: boolean
  compact?: boolean  // condensed inline player (no title bar)
}

export const VideoPlayer: FC<VideoPlayerProps> = ({ video, onClose, autoPlay = false, compact = false }) => {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [loop, setLoop] = useState(true)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      // Try local cached file first via local-file:// protocol
      if (video.filePath) {
        const localUrl = await window.forgeAPI?.video.getVideoData(video.filePath)
        if (!cancelled && localUrl) {
          setSrc(localUrl)
          return
        }
      }
      // Fall back to ComfyUI URL
      if (!cancelled) setSrc(video.videoUrl)
    }

    load()
    return () => { cancelled = true }
  }, [video.filePath, video.videoUrl])

  const handleDownload = async () => {
    if (!src) return
    const a = document.createElement('a')
    a.href = src
    a.download = `forgeui_video_${video.id}.mp4`
    a.click()
  }

  const handleFullscreen = () => {
    if (!videoRef.current) return
    if (!document.fullscreenElement) {
      videoRef.current.requestFullscreen()
    } else {
      document.exitFullscreen()
    }
  }

  const durationLabel = `${video.duration.toFixed(1)}s`
  const modelLabel = video.model === 'ltx-t2v' ? 'LTX' : video.model === 'wan-i2v' ? 'Wan I2V' : 'Wan'

  if (compact) {
    return (
      <div className="relative bg-black rounded-lg overflow-hidden">
        {src ? (
          <video
            ref={videoRef}
            src={src}
            autoPlay={autoPlay}
            loop={loop}
            controls
            className="w-full max-h-48 object-contain"
          />
        ) : (
          <div className="w-full h-32 flex items-center justify-center bg-neutral-900">
            <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col bg-neutral-900 rounded-lg overflow-hidden border border-neutral-800">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-neutral-800">
        <div className="flex items-center gap-2">
          <span className="text-xs text-neutral-400 font-medium truncate max-w-[200px]" title={video.prompt}>
            {video.prompt}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className="px-1.5 py-0.5 text-[10px] bg-neutral-800 text-neutral-400 rounded">{modelLabel}</span>
          <span className="px-1.5 py-0.5 text-[10px] bg-neutral-800 text-neutral-400 rounded">{durationLabel}</span>
          <button onClick={() => setLoop(l => !l)} className={`p-1 rounded hover:bg-neutral-800 transition-colors ${loop ? 'text-blue-400' : 'text-neutral-500'}`} title={loop ? 'Loop on' : 'Loop off'}>
            <RotateCcw size={13} />
          </button>
          <button onClick={handleDownload} className="p-1 rounded hover:bg-neutral-800 text-neutral-500 hover:text-neutral-300 transition-colors" title="Download">
            <Download size={13} />
          </button>
          <button onClick={handleFullscreen} className="p-1 rounded hover:bg-neutral-800 text-neutral-500 hover:text-neutral-300 transition-colors" title="Fullscreen">
            <Maximize2 size={13} />
          </button>
          {onClose && (
            <button onClick={onClose} className="p-1 rounded hover:bg-neutral-800 text-neutral-500 hover:text-neutral-300 transition-colors">
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Video */}
      <div className="relative bg-black">
        {src ? (
          <video
            ref={videoRef}
            src={src}
            autoPlay={autoPlay}
            loop={loop}
            controls
            className="w-full max-h-72 object-contain"
          />
        ) : (
          <div className="w-full h-48 flex items-center justify-center">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>
    </div>
  )
}
