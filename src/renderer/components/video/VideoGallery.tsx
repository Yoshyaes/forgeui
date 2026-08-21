import { FC, useEffect, useState } from 'react'
import { Search, Film, X } from 'lucide-react'
import { useVideoStore } from '../../stores'
import { VideoCard } from './VideoCard'
import { VideoPlayer } from './VideoPlayer'
import { VideoUpscaleDialog } from './VideoUpscaleDialog'
import type { GeneratedVideoSummary, GeneratedVideo, VideoModel } from '../../types/global'

export const VideoGallery: FC = () => {
  const {
    videos,
    total,
    isLoading,
    error,
    filters,
    setFilters,
    clearFilters,
    loadVideos,
  } = useVideoStore()

  const [expandedVideo, setExpandedVideo] = useState<GeneratedVideo | GeneratedVideoSummary | null>(null)
  const [searchInput, setSearchInput] = useState(filters.search ?? '')
  const [upscaleVideoId, setUpscaleVideoId] = useState<string | null>(null)

  useEffect(() => {
    loadVideos()
  }, [])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setFilters({ search: searchInput || undefined })
  }

  const handleModelFilter = (model: VideoModel | undefined) => {
    setFilters({ model })
  }

  const handleExpand = async (video: GeneratedVideoSummary) => {
    const full = await window.forgeAPI?.video.getVideo(video.id)
    setExpandedVideo(full ?? video)
  }

  const activeFiltersCount = [filters.search, filters.model, filters.favorites].filter(Boolean).length

  return (
    <div className="flex flex-col h-full">
      {/* Filters */}
      <div className="p-2 border-b border-neutral-800 space-y-2">
        <form onSubmit={handleSearch} className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              type="text"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder="Search videos..."
              className="w-full bg-neutral-800 text-neutral-300 text-xs rounded pl-7 pr-2 py-1.5 border border-neutral-700 focus:outline-none focus:border-neutral-500"
            />
          </div>
          {activeFiltersCount > 0 && (
            <button
              type="button"
              onClick={() => { setSearchInput(''); clearFilters() }}
              className="p-1.5 text-neutral-500 hover:text-neutral-300 transition-colors"
              title="Clear filters"
            >
              <X size={13} />
            </button>
          )}
        </form>

        {/* Model filter pills */}
        <div className="flex items-center gap-1">
          {([undefined, 'wan-t2v', 'wan-i2v', 'ltx-t2v'] as const).map(m => {
            const label = m === undefined ? 'All' : m === 'wan-t2v' ? 'Wan' : m === 'wan-i2v' ? 'Wan I2V' : 'LTX'
            const active = filters.model === m
            return (
              <button
                key={label}
                onClick={() => handleModelFilter(m)}
                className={`px-2 py-0.5 text-[10px] rounded-full border transition-colors ${
                  active
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:border-neutral-500'
                }`}
              >
                {label}
              </button>
            )
          })}
          <button
            onClick={() => setFilters({ favorites: filters.favorites ? undefined : true })}
            className={`px-2 py-0.5 text-[10px] rounded-full border transition-colors ml-auto ${
              filters.favorites
                ? 'bg-red-900/60 border-red-700 text-red-300'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:border-neutral-500'
            }`}
          >
            ♥ Favorites
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-2">
        {isLoading && videos.length === 0 && (
          <div className="flex items-center justify-center h-24">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {error && (
          <div className="text-xs text-red-400 bg-red-900/20 border border-red-800/50 rounded p-2">
            {error}
          </div>
        )}

        {!isLoading && videos.length === 0 && !error && (
          <div className="flex flex-col items-center justify-center h-40 gap-3 text-center">
            <Film size={28} className="text-neutral-700" />
            <div>
              <p className="text-xs text-neutral-400 font-medium">No videos yet</p>
              <p className="text-[11px] text-neutral-600 mt-0.5">Generate your first video above</p>
            </div>
          </div>
        )}

        {videos.length > 0 && (
          <>
            <p className="text-[10px] text-neutral-600 mb-2">{total} video{total !== 1 ? 's' : ''}</p>
            <div className="grid grid-cols-2 gap-2">
              {videos.map(video => (
                <VideoCard
                  key={video.id}
                  video={video}
                  onExpand={handleExpand}
                  onUpscale={(v) => setUpscaleVideoId(v.id)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Expanded video modal */}
      {expandedVideo && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setExpandedVideo(null)}>
          <div className="w-full max-w-lg" onClick={e => e.stopPropagation()}>
            <VideoPlayer
              video={expandedVideo}
              onClose={() => setExpandedVideo(null)}
              autoPlay
            />
          </div>
        </div>
      )}

      {/* Video Upscale Dialog */}
      <VideoUpscaleDialog
        isOpen={!!upscaleVideoId}
        onClose={() => setUpscaleVideoId(null)}
        videoId={upscaleVideoId}
        onUpscaleComplete={() => {
          setUpscaleVideoId(null)
          loadVideos()
        }}
      />
    </div>
  )
}
