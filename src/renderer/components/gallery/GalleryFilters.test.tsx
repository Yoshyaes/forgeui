import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { GalleryFilters } from './GalleryFilters'
import { useGalleryStore } from '../../stores/galleryStore'
import { installForgeAPIMock } from '../../../../test/mocks/forgeAPI'

const store = () => useGalleryStore.getState()

function resetGalleryStore() {
  useGalleryStore.setState({
    filters: {}, sortBy: 'timestamp', sortOrder: 'desc', viewMode: 'grid',
    images: [], total: 0, page: 0, hasMore: true, isLoading: false, error: null,
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  installForgeAPIMock()
  resetGalleryStore()
})

afterEach(() => {
  vi.useRealTimers()
})

function openAdvanced() {
  fireEvent.click(screen.getByTitle('Filters'))
}

describe('search', () => {
  it('debounces the search input by 300ms before updating the store filter', () => {
    render(<GalleryFilters />)
    fireEvent.change(screen.getByPlaceholderText('Search prompts...'), { target: { value: 'cat' } })

    expect(store().filters.search).toBeUndefined() // not yet
    act(() => vi.advanceTimersByTime(300))
    expect(store().filters.search).toBe('cat')
  })

  it('clears the search filter when the field is emptied', () => {
    render(<GalleryFilters />)
    const input = screen.getByPlaceholderText('Search prompts...')
    fireEvent.change(input, { target: { value: 'cat' } })
    act(() => vi.advanceTimersByTime(300))

    fireEvent.click(screen.getByRole('button', { name: '' })) // the X clear button
    act(() => vi.advanceTimersByTime(300))
    expect(store().filters.search).toBeUndefined()
  })
})

describe('advanced filters', () => {
  it('is hidden until the Filters toggle is clicked', () => {
    render(<GalleryFilters />)
    expect(screen.queryByText('ComfyUI')).not.toBeInTheDocument()
    openAdvanced()
    expect(screen.getByText('ComfyUI')).toBeInTheDocument()
  })

  it('toggles a provider chip on and off', () => {
    render(<GalleryFilters />)
    openAdvanced()

    fireEvent.click(screen.getByText('ComfyUI'))
    expect(store().filters.providers).toEqual(['comfyui'])

    fireEvent.click(screen.getByText('ComfyUI'))
    expect(store().filters.providers).toBeUndefined() // empty -> cleared
  })

  it('toggles a mode chip', () => {
    render(<GalleryFilters />)
    openAdvanced()
    fireEvent.click(screen.getByText('UI Design'))
    expect(store().filters.modes).toEqual(['ui-design'])
  })

  it('toggles the favorites filter', () => {
    render(<GalleryFilters />)
    openAdvanced()
    fireEvent.click(screen.getByText('Favorites'))
    expect(store().filters.favorites).toBe(true)
  })

  it('changes sort field and toggles sort order', () => {
    render(<GalleryFilters />)
    openAdvanced()

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'cost' } })
    expect(store().sortBy).toBe('cost')

    fireEvent.click(screen.getByTitle('Newest first')) // desc -> asc
    expect(store().sortOrder).toBe('asc')
  })

  it('shows "Clear all filters" only when filters are active and resets them', () => {
    render(<GalleryFilters />)
    openAdvanced()
    expect(screen.queryByText('Clear all filters')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('Favorites'))
    fireEvent.click(screen.getByText('Clear all filters'))
    expect(store().filters).toEqual({})
  })
})

describe('view mode', () => {
  it('switches between grid and list', () => {
    render(<GalleryFilters />)
    fireEvent.click(screen.getByTitle('List view'))
    expect(store().viewMode).toBe('list')
    fireEvent.click(screen.getByTitle('Grid view'))
    expect(store().viewMode).toBe('grid')
  })
})
