import { describe, expect, it } from 'vitest'
import { modelLoadingNotice, trackModelLoading } from './modelLoading'

const running = (extra: object = {}) => ({ promptId: 'p1', status: 'running' as const, ...extra })

describe('trackModelLoading', () => {
  it('starts the clock when the prompt starts running and keeps it through the loaders', () => {
    const t0 = trackModelLoading(null, running({ currentStep: 0 }), 1000)
    expect(t0).toBe(1000)
    for (const type of ['UNETLoader', 'DualCLIPLoader', 'VAELoader', 'CheckpointLoaderSimple', 'CLIPTextEncode', 'KSampler']) {
      expect(trackModelLoading(t0, running({ currentNode: 'n', currentNodeType: type }), 5000)).toBe(1000)
    }
  })

  it('stops at the first sampling step', () => {
    expect(trackModelLoading(1000, running({ currentStep: 1, totalSteps: 20 }), 5000)).toBeNull()
  })

  it('is not loading while queued, after finishing, or on other nodes', () => {
    expect(trackModelLoading(1000, { promptId: 'p1', status: 'queued' }, 5000)).toBeNull()
    expect(trackModelLoading(1000, { promptId: 'p1', status: 'completed' }, 5000)).toBeNull()
    expect(trackModelLoading(1000, running({ currentNodeType: 'VAEDecode' }), 5000)).toBeNull()
    expect(trackModelLoading(1000, null, 5000)).toBeNull()
  })
})

describe('modelLoadingNotice', () => {
  it('appears after a minute of loading', () => {
    expect(modelLoadingNotice(null, 999_999)).toBeNull()
    expect(modelLoadingNotice(0, 59_999)).toBeNull()
    expect(modelLoadingNotice(0, 60_000)).toBe('Loading model, first run is slow')
  })
})
