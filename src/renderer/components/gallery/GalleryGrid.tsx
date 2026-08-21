import { useEffect, useRef, useCallback } from 'react'
import { useGalleryStore } from '../../stores'
import { ImageCard } from './ImageCard'
import { Loader2 } from 'lucide-react'

export function GalleryGrid() {
  const {
    images,
    viewMode,
    hasMore,
    isLoading,
    loadMore,
  } = useGalleryStore()

  const observerRef = useRef<IntersectionObserver | null>(null)
  const loadMoreRef = useRef<HTMLDivElement>(null)

  // Infinite scroll observer
  const handleObserver = useCallback((entries: IntersectionObserverEntry[]) => {
    const [target] = entries
    if (target.isIntersecting && hasMore && !isLoading) {
      loadMore()
    }
  }, [hasMore, isLoading, loadMore])

  useEffect(() => {
    observerRef.current = new IntersectionObserver(handleObserver, {
      root: null,
      rootMargin: '100px',
      threshold: 0,
    })

    if (loadMoreRef.current) {
      observerRef.current.observe(loadMoreRef.current)
    }

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect()
      }
    }
  }, [handleObserver])

  if (viewMode === 'list') {
    return (
      <div className="p-2 space-y-2">
        {images.map(image => (
          <ImageCard key={image.id} image={image} variant="list" />
        ))}

        {/* Load more trigger */}
        <div ref={loadMoreRef} className="h-4" />

        {isLoading && images.length > 0 && (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="w-4 h-4 text-neutral-500 animate-spin" />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="p-2">
      <div className="grid grid-cols-2 gap-2">
        {images.map(image => (
          <ImageCard key={image.id} image={image} variant="grid" />
        ))}
      </div>

      {/* Load more trigger */}
      <div ref={loadMoreRef} className="h-4" />

      {isLoading && images.length > 0 && (
        <div className="flex items-center justify-center py-4">
          <Loader2 className="w-4 h-4 text-neutral-500 animate-spin" />
        </div>
      )}
    </div>
  )
}
