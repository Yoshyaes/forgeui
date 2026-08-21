import { useState } from 'react'
import { useGalleryStore } from '../../stores'
import {
  Search,
  Heart,
  Grid3X3,
  List,
  ArrowUpDown,
  X,
  SlidersHorizontal,
} from 'lucide-react'
import type { ImageProvider, GenerationMode } from '../../stores'

const PROVIDERS: { value: ImageProvider; label: string; color: string }[] = [
  { value: 'comfyui', label: 'ComfyUI', color: 'bg-green-500' },
  { value: 'openai', label: 'DALL-E', color: 'bg-violet-500' },
  { value: 'replicate', label: 'Replicate', color: 'bg-orange-500' },
]

const MODES: { value: GenerationMode; label: string }[] = [
  { value: 'ui-design', label: 'UI Design' },
  { value: 'creative', label: 'Creative' },
]

export function GalleryFilters() {
  const {
    filters,
    sortBy,
    sortOrder,
    viewMode,
    setFilters,
    setSortBy,
    setSortOrder,
    setViewMode,
    clearFilters,
  } = useGalleryStore()

  const [showAdvanced, setShowAdvanced] = useState(false)
  const [searchValue, setSearchValue] = useState(filters.search || '')

  const handleSearch = (value: string) => {
    setSearchValue(value)
    // Debounce search
    const timeout = setTimeout(() => {
      setFilters({ search: value || undefined })
    }, 300)
    return () => clearTimeout(timeout)
  }

  const toggleProvider = (provider: ImageProvider) => {
    const current = filters.providers || []
    const updated = current.includes(provider)
      ? current.filter(p => p !== provider)
      : [...current, provider]
    setFilters({ providers: updated.length > 0 ? updated : undefined })
  }

  const toggleMode = (mode: GenerationMode) => {
    const current = filters.modes || []
    const updated = current.includes(mode)
      ? current.filter(m => m !== mode)
      : [...current, mode]
    setFilters({ modes: updated.length > 0 ? updated : undefined })
  }

  const toggleFavorites = () => {
    setFilters({ favorites: filters.favorites ? undefined : true })
  }

  const hasActiveFilters = !!(
    filters.search ||
    filters.providers?.length ||
    filters.modes?.length ||
    filters.favorites
  )

  return (
    <div className="space-y-2">
      {/* Search and View Controls */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
          <input
            type="text"
            value={searchValue}
            onChange={e => handleSearch(e.target.value)}
            placeholder="Search prompts..."
            className="w-full pl-7 pr-2 py-1.5 text-xs bg-neutral-800 border border-neutral-700 rounded focus:border-blue-500 focus:outline-none text-neutral-200 placeholder-neutral-500"
          />
          {searchValue && (
            <button
              onClick={() => handleSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className={`p-1.5 rounded border transition-colors ${
            showAdvanced || hasActiveFilters
              ? 'border-blue-500 text-blue-400 bg-blue-500/10'
              : 'border-neutral-700 text-neutral-400 hover:text-neutral-200'
          }`}
          title="Filters"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center border border-neutral-700 rounded overflow-hidden">
          <button
            onClick={() => setViewMode('grid')}
            className={`p-1.5 ${
              viewMode === 'grid'
                ? 'bg-neutral-700 text-white'
                : 'text-neutral-500 hover:text-neutral-300'
            }`}
            title="Grid view"
          >
            <Grid3X3 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`p-1.5 ${
              viewMode === 'list'
                ? 'bg-neutral-700 text-white'
                : 'text-neutral-500 hover:text-neutral-300'
            }`}
            title="List view"
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Advanced Filters */}
      {showAdvanced && (
        <div className="p-2 bg-neutral-800/50 rounded border border-neutral-700 space-y-3">
          {/* Provider Chips */}
          <div>
            <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-1.5">
              Provider
            </div>
            <div className="flex flex-wrap gap-1">
              {PROVIDERS.map(provider => {
                const isActive = filters.providers?.includes(provider.value)
                return (
                  <button
                    key={provider.value}
                    onClick={() => toggleProvider(provider.value)}
                    className={`flex items-center gap-1 px-2 py-0.5 text-xs rounded-full border transition-colors ${
                      isActive
                        ? 'border-blue-500 bg-blue-500/20 text-blue-300'
                        : 'border-neutral-600 text-neutral-400 hover:border-neutral-500'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${provider.color}`} />
                    {provider.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Mode Chips */}
          <div>
            <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-1.5">
              Mode
            </div>
            <div className="flex flex-wrap gap-1">
              {MODES.map(mode => {
                const isActive = filters.modes?.includes(mode.value)
                return (
                  <button
                    key={mode.value}
                    onClick={() => toggleMode(mode.value)}
                    className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${
                      isActive
                        ? 'border-blue-500 bg-blue-500/20 text-blue-300'
                        : 'border-neutral-600 text-neutral-400 hover:border-neutral-500'
                    }`}
                  >
                    {mode.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Favorites and Sort */}
          <div className="flex items-center justify-between">
            <button
              onClick={toggleFavorites}
              className={`flex items-center gap-1 px-2 py-0.5 text-xs rounded-full border transition-colors ${
                filters.favorites
                  ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                  : 'border-neutral-600 text-neutral-400 hover:border-neutral-500'
              }`}
            >
              <Heart className={`w-3 h-3 ${filters.favorites ? 'fill-current' : ''}`} />
              Favorites
            </button>

            <div className="flex items-center gap-1">
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as typeof sortBy)}
                className="text-xs bg-neutral-700 border border-neutral-600 rounded px-1.5 py-0.5 text-neutral-300"
              >
                <option value="timestamp">Date</option>
                <option value="prompt">Prompt</option>
                <option value="cost">Cost</option>
              </select>
              <button
                onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                className="p-1 text-neutral-400 hover:text-neutral-200"
                title={sortOrder === 'desc' ? 'Newest first' : 'Oldest first'}
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Clear Filters */}
          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="w-full py-1 text-xs text-neutral-400 hover:text-neutral-200 border border-neutral-600 rounded hover:border-neutral-500"
            >
              Clear all filters
            </button>
          )}
        </div>
      )}
    </div>
  )
}
