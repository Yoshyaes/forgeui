import { FC, useRef, useState } from 'react'
import { Heart, Trash2, Download, Expand, Film, Maximize2 } from 'lucide-react'
import type { GeneratedVideoSummary } from '../../types/global'
import { useVideoStore } from '../../stores'
import { toLocalFileUrl } from '../../../shared/localFileUrl'

interface VideoCardProps {
  video: GeneratedVideoSummary
  onExpand?: (video: GeneratedVideoSummary) => void
  onUpscale?: (video: GeneratedVideoSummary) => void
}

export const VideoCard: FC<VideoCardProps> = ({ video, onExpand, onUpscale }) => {
  const { toggleFavorite, deleteVideo } = useVideoStore()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isHovering, setIsHovering] = useState(false)
  const [videoSrc, setVideoSrc] = useState<string | null>(null)
  const [loadingVideo, setLoadingVideo] = useState(false)

  const modelLabel = video.model === 'ltx-t2v' ? 'LTX' : video.model === 'wan-i2v' ? 'Wan I2V' : 'Wan'
  const durationLabel = `${video.duration.toFixed(1)}s`
  const resLabel = `${video.width}×${video.height}`

  const handleMouseEnter = async () => {
    setIsHovering(true)
    if (!videoSrc && !loadingVideo) {
      setLoadingVideo(true)
      const src = video.filePath
        ? await window.forgeAPI?.video.getVideoData(video.filePath) ?? video.videoUrl
        : video.videoUrl
      setVideoSrc(src || null)
      setLoadingVideo(false)
    }
    if (videoRef.current && videoSrc) {
      videoRef.current.play().catch(() => {})
    }
  }

  const handleMouseLeave = () => {
    setIsHovering(false)
    if (videoRef.current) {
      videoRef.current.pause()
      videoRef.current.currentTime = 0
    }
  }

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (confirm('Delete this video?')) {
      await deleteVideo(video.id)
    }
  }

  const handleFavorite = async (e: React.MouseEvent) => {
    e.stopPropagation()
    await toggleFavorite(video.id)
  }

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const src = videoSrc || (video.filePath
      ? await window.forgeAPI?.video.getVideoData(video.filePath)
      : null) || video.videoUrl
    if (src) {
      const a = document.createElement('a')
      a.href = src
      a.download = `forgeui_video_${video.id}.mp4`
      a.click()
    }
  }

  const handleExpand = (e: React.MouseEvent) => {
    e.stopPropagation()
    onExpand?.(video)
  }

  return (
    <div
      className="group relative bg-neutral-800 rounded-lg overflow-hidden border border-neutral-700 hover:border-neutral-600 cursor-pointer transition-colors"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={() => onExpand?.(video)}
    >
      {/* Thumbnail / Video area */}
      <div className="relative aspect-video bg-neutral-900">
        {/* Thumbnail image */}
        {video.thumbnailPath && !isHovering && (
          <img
            src={toLocalFileUrl(video.thumbnailPath)}
            alt={video.prompt}
            className="w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
          />
        )}

        {/* Fallback icon when no thumbnail */}
        {!video.thumbnailPath && !isHovering && (
          <div className="w-full h-full flex items-center justify-center">
            <Film size={24} className="text-neutral-600" />
          </div>
        )}

        {/* Hover video playback */}
        {videoSrc && (
          <video
            ref={videoRef}
            src={videoSrc}
            muted
            loop
            playsInline
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${isHovering ? 'opacity-100' : 'opacity-0'}`}
          />
        )}

        {/* Duration badge */}
        <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1">
          <span className="px-1.5 py-0.5 text-[10px] bg-black/70 text-white rounded font-medium">
            {durationLabel}
          </span>
        </div>

        {/* Model badge */}
        <div className="absolute top-1.5 left-1.5">
          <span className="px-1.5 py-0.5 text-[10px] bg-black/70 text-neutral-300 rounded">
            {modelLabel}
          </span>
        </div>

        {/* Favorite indicator */}
        {video.favorite && (
          <div className="absolute top-1.5 right-1.5">
            <Heart size={12} className="text-red-500 fill-red-500" />
          </div>
        )}

        {/* Action overlay on hover */}
        <div className={`absolute inset-0 bg-black/40 flex items-center justify-center gap-1.5 transition-opacity duration-150 ${isHovering ? 'opacity-100' : 'opacity-0'}`}>
          <button onClick={handleFavorite} className="p-1.5 bg-black/60 rounded hover:bg-black/80 transition-colors" title={video.favorite ? 'Unfavorite' : 'Favorite'}>
            <Heart size={13} className={video.favorite ? 'text-red-500 fill-red-500' : 'text-white'} />
          </button>
          <button onClick={handleDownload} className="p-1.5 bg-black/60 rounded hover:bg-black/80 transition-colors" title="Download">
            <Download size={13} className="text-white" />
          </button>
          {onUpscale && (
            <button
              onClick={(e) => { e.stopPropagation(); onUpscale(video) }}
              className="p-1.5 bg-black/60 rounded hover:bg-blue-900/80 transition-colors"
              title="Upscale video"
            >
              <Maximize2 size={13} className="text-white" />
            </button>
          )}
          <button onClick={handleExpand} className="p-1.5 bg-black/60 rounded hover:bg-black/80 transition-colors" title="Expand">
            <Expand size={13} className="text-white" />
          </button>
          <button onClick={handleDelete} className="p-1.5 bg-black/60 rounded hover:bg-red-900/80 transition-colors" title="Delete">
            <Trash2 size={13} className="text-white" />
          </button>
        </div>
      </div>

      {/* Caption */}
      <div className="px-2 py-1.5">
        <p className="text-[11px] text-neutral-400 truncate" title={video.prompt}>
          {video.prompt || 'No prompt'}
        </p>
        <p className="text-[10px] text-neutral-600">{resLabel}</p>
      </div>
    </div>
  )
}
