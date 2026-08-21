import { useEffect, useState } from 'react'
import { useGalleryStore } from '../../stores'
import { GalleryGrid } from './GalleryGrid'
import { GalleryFilters } from './GalleryFilters'
import { ImageModal } from './ImageModal'
import { Image, Loader2, FolderOpen, Sparkles, Wrench } from 'lucide-react'

export function GalleryPanel() {
  const {
    images,
    stats,
    isLoading,
    error,
    isModalOpen,
    loadImages,
    loadStats,
    loadCollections,
    refreshImages,
  } = useGalleryStore()

  const [isRepairing, setIsRepairing] = useState(false)
  const [repairResult, setRepairResult] = useState<{ repaired: number; failed: number; skipped: number; total?: number } | null>(null)

  const handleRepairImages = async () => {
    if (isRepairing) return
    setIsRepairing(true)
    setRepairResult(null)

    try {
      const result = await window.forgeAPI?.gallery.repairImages()
      if (result) {
        setRepairResult({ repaired: result.repaired, failed: result.failed, skipped: result.skipped, total: (result as { total?: number }).total })
        // Refresh gallery to show newly cached images
        await refreshImages()
      }
    } catch (err) {
      console.error('Failed to repair images:', err)
    } finally {
      setIsRepairing(false)
    }
  }

  useEffect(() => {
    loadImages()
    loadStats()
    loadCollections()
  }, [])

  return (
    <div className="flex flex-col h-full">
      {/* Header with stats */}
      <div className="flex-shrink-0 px-3 py-2 border-b border-neutral-800">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-medium text-neutral-200">Gallery</h2>
          <div className="flex items-center gap-2">
            {/* Repair button */}
            <button
              onClick={handleRepairImages}
              disabled={isRepairing}
              className="flex items-center gap-1 px-1.5 py-0.5 text-xs text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 rounded disabled:opacity-50"
              title="Repair broken images (re-download from ComfyUI while it's running)"
            >
              {isRepairing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Wrench className="w-3 h-3" />
              )}
              {isRepairing ? 'Repairing...' : 'Repair'}
            </button>
            {stats && (
              <div className="flex items-center gap-3 text-xs text-neutral-500">
                <span className="flex items-center gap-1">
                  <Image className="w-3 h-3" />
                  {stats.total}
                </span>
                {stats.favorites > 0 && (
                  <span className="flex items-center gap-1 text-amber-500">
                    <Sparkles className="w-3 h-3" />
                    {stats.favorites}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Repair result notification */}
        {repairResult && (
          <div className="mb-2 px-2 py-1.5 text-xs rounded bg-neutral-800 border border-neutral-700">
            {repairResult.repaired > 0 && (
              <span className="text-green-400">
                Repaired {repairResult.repaired} image{repairResult.repaired !== 1 ? 's' : ''}.{' '}
              </span>
            )}
            {repairResult.failed > 0 && (
              <span className="text-amber-400">
                Failed: {repairResult.failed} (start ComfyUI to repair these).{' '}
              </span>
            )}
            {repairResult.skipped > 0 && (
              <span className="text-neutral-400">
                Skipped: {repairResult.skipped} (already cached).{' '}
              </span>
            )}
            {repairResult.repaired === 0 && repairResult.failed === 0 && repairResult.skipped === 0 && (
              <span className="text-neutral-400">No images to repair.</span>
            )}
            {repairResult.failed > 0 && repairResult.repaired === 0 && repairResult.skipped === 0 && (
              <span className="text-neutral-500 block mt-1">
                Tip: Start ComfyUI first, then click Repair again.
              </span>
            )}
            <button
              onClick={() => setRepairResult(null)}
              className="ml-2 text-neutral-500 hover:text-neutral-300"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Filters */}
        <GalleryFilters />
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {isLoading && images.length === 0 ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="w-5 h-5 text-neutral-500 animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center h-32 text-red-400 text-sm">
            {error}
          </div>
        ) : images.length === 0 ? (
          <EmptyState />
        ) : (
          <GalleryGrid />
        )}
      </div>

      {/* Modal */}
      {isModalOpen && <ImageModal />}
    </div>
  )
}

function EmptyState() {
  const { filters, clearFilters } = useGalleryStore()
  const hasFilters = Object.keys(filters).some(k => {
    const val = filters[k as keyof typeof filters]
    if (Array.isArray(val)) return val.length > 0
    return val !== undefined && val !== null && val !== ''
  })

  return (
    <div className="flex flex-col items-center justify-center h-48 text-neutral-500">
      <FolderOpen className="w-10 h-10 mb-3 text-neutral-600" />
      {hasFilters ? (
        <>
          <p className="text-sm mb-2">No images match your filters</p>
          <button
            onClick={clearFilters}
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            Clear filters
          </button>
        </>
      ) : (
        <>
          <p className="text-sm">No images yet</p>
          <p className="text-xs mt-1">Generate images to see them here</p>
        </>
      )}
    </div>
  )
}
