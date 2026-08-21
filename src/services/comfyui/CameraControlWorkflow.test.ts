import { describe, it, expect } from 'vitest'
import { buildCameraTracks, appendCameraControl, CAMERA_ATI_NODE } from './CameraControlWorkflow'

describe('buildCameraTracks', () => {
  it('produces a 25-track grid (5x5), each with one point per frame', () => {
    const json = buildCameraTracks(['truck-left'], 800, 600, 10)
    const tracks = JSON.parse(json)
    expect(tracks).toHaveLength(25)
    for (const track of tracks) {
      expect(track).toHaveLength(10)
      for (const p of track) {
        expect(typeof p.x).toBe('number')
        expect(typeof p.y).toBe('number')
      }
    }
  })

  it('leaves the first frame at the seed position (no displacement at t=0)', () => {
    const width = 800, height = 600
    const withMove = JSON.parse(buildCameraTracks(['zoom-in'], width, height, 8))
    const noMove = JSON.parse(buildCameraTracks([], width, height, 8))
    for (let i = 0; i < withMove.length; i++) {
      expect(withMove[i][0]).toEqual(noMove[i][0])
    }
  })

  it('truck-left shifts interior points left by the same amount at the final frame', () => {
    const width = 800, height = 600
    const tracks = JSON.parse(buildCameraTracks(['truck-left'], width, height, 5))
    const seedTracks = JSON.parse(buildCameraTracks([], width, height, 5))
    // Indices 6-8 are the middle row's 3 interior grid points — far enough from the
    // left edge that truck-left's displacement doesn't get clamped to 0, so a uniform
    // shift should move them by an identical delta.
    const shifts = [6, 7, 8].map(i => seedTracks[i][0].x - tracks[i][tracks[i].length - 1].x)
    expect(shifts[0]).toBeGreaterThan(0)
    for (const s of shifts) expect(s).toBeCloseTo(shifts[0], 5)
  })

  it('pan-left shifts points near the horizontal edges more than points near center (unlike truck)', () => {
    const width = 800, height = 600
    const tracks = JSON.parse(buildCameraTracks(['pan-left'], width, height, 5))
    const seedTracks = JSON.parse(buildCameraTracks([], width, height, 5))
    // Row 2 (middle row) of the 5x5 grid: indices 10-14, columns spanning left edge to
    // right edge. Column 0 (far left, index 10) is farther from center than column 2
    // (dead center, index 12), so pan should displace it more.
    const shiftAt = (i: number) => seedTracks[i][0].x - tracks[i][tracks[i].length - 1].x
    const edgeShift = Math.abs(shiftAt(10))
    const centerShift = Math.abs(shiftAt(12))
    expect(edgeShift).toBeGreaterThan(centerShift)
  })

  it('pan and truck produce different displacement for the same interior point (genuinely distinct moves)', () => {
    const width = 800, height = 600
    const pan = JSON.parse(buildCameraTracks(['pan-left'], width, height, 5))
    const truck = JSON.parse(buildCameraTracks(['truck-left'], width, height, 5))
    // Index 6: an interior point, off-center — pan and truck should disagree on how far
    // to move it, since pan weights by distance from center and truck doesn't.
    expect(pan[6][4].x).not.toBeCloseTo(truck[6][4].x, 5)
  })

  it('composes multiple moves by summing per-point displacement', () => {
    const width = 800, height = 600, frames = 6
    const left = JSON.parse(buildCameraTracks(['truck-left'], width, height, frames))
    const up = JSON.parse(buildCameraTracks(['tilt-up'], width, height, frames))
    const both = JSON.parse(buildCameraTracks(['truck-left', 'tilt-up'], width, height, frames))
    const seed = JSON.parse(buildCameraTracks([], width, height, frames))

    const dxLeft = seed[0][frames - 1].x - left[0][frames - 1].x
    const dyUp = seed[0][frames - 1].y - up[0][frames - 1].y
    const dxBoth = seed[0][frames - 1].x - both[0][frames - 1].x
    const dyBoth = seed[0][frames - 1].y - both[0][frames - 1].y

    expect(dxBoth).toBeCloseTo(dxLeft, 5)
    expect(dyBoth).toBeCloseTo(dyUp, 5)
  })

  it('clamps every point within [0, width) x [0, height)', () => {
    const width = 200, height = 150
    // Large frame count and multiple moves stacked to push toward the extreme.
    const tracks = JSON.parse(buildCameraTracks(['truck-left', 'tilt-up', 'zoom-out'], width, height, 81))
    for (const track of tracks) {
      for (const p of track) {
        expect(p.x).toBeGreaterThanOrEqual(0)
        expect(p.x).toBeLessThan(width)
        expect(p.y).toBeGreaterThanOrEqual(0)
        expect(p.y).toBeLessThan(height)
      }
    }
  })

  it('zoom-in pulls points toward center, zoom-out pushes them away', () => {
    const width = 800, height = 600
    const cx = width / 2, cy = height / 2
    const zoomIn = JSON.parse(buildCameraTracks(['zoom-in'], width, height, 5))
    const zoomOut = JSON.parse(buildCameraTracks(['zoom-out'], width, height, 5))
    const seed = JSON.parse(buildCameraTracks([], width, height, 5))

    // Pick a track whose seed isn't at the exact center.
    const idx = 0
    const seedPt = seed[idx][0]
    const distSeed = Math.hypot(seedPt.x - cx, seedPt.y - cy)
    const distIn = Math.hypot(zoomIn[idx][4].x - cx, zoomIn[idx][4].y - cy)
    const distOut = Math.hypot(zoomOut[idx][4].x - cx, zoomOut[idx][4].y - cy)

    expect(distIn).toBeLessThan(distSeed)
    expect(distOut).toBeGreaterThan(distSeed)
  })
})

describe('appendCameraControl', () => {
  it('is a no-op when no moves are given', () => {
    const nodes: Record<string, any> = {}
    const result = appendCameraControl(nodes, '99', ['4', 0], undefined, 832, 480, 81)
    expect(result).toEqual(['4', 0])
    expect(nodes['99']).toBeUndefined()
  })

  it('is a no-op for an empty move list', () => {
    const nodes: Record<string, any> = {}
    const result = appendCameraControl(nodes, '99', ['4', 0], [], 832, 480, 81)
    expect(result).toEqual(['4', 0])
    expect(nodes['99']).toBeUndefined()
  })

  it('appends a WanVideoATITracks node patching the given model input', () => {
    const nodes: Record<string, any> = {}
    const result = appendCameraControl(nodes, '99', ['4', 0], ['truck-left'], 832, 480, 81)
    expect(result).toEqual(['99', 0])
    expect(nodes['99'].class_type).toBe(CAMERA_ATI_NODE)
    expect(nodes['99'].inputs.model).toEqual(['4', 0])
    expect(nodes['99'].inputs.width).toBe(832)
    expect(nodes['99'].inputs.height).toBe(480)
    expect(typeof nodes['99'].inputs.tracks).toBe('string')
    expect(JSON.parse(nodes['99'].inputs.tracks as string)).toHaveLength(25)
  })
})
