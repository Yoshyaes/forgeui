import { describe, it, expect } from 'vitest'
import { exportToSVG, type CanvasObjectData } from './SVGExporter'

function obj(overrides: Partial<CanvasObjectData> = {}): CanvasObjectData {
  return {
    id: 'o1',
    type: 'rectangle',
    name: 'Rect',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 0,
    fill: '#ff0000',
    stroke: '#000000',
    strokeWidth: 2,
    opacity: 1,
    ...overrides,
  }
}

describe('exportToSVG', () => {
  it('returns a placeholder SVG when there are no objects', () => {
    const svg = exportToSVG([])
    expect(svg).toContain('No components')
    expect(svg).toContain('<svg')
  })

  it('offsets objects by padding relative to the bounding box', () => {
    const svg = exportToSVG([obj({ x: 0, y: 0, width: 100, height: 50 })])
    // padding is 20 → object shifts to (20, 20), canvas is 140 x 90
    expect(svg).toContain('width="140" height="90"')
    expect(svg).toContain('<rect x="20" y="20" width="100" height="50"')
  })

  it('renders transparent fill/stroke as "none"', () => {
    const svg = exportToSVG([obj({ fill: 'transparent', stroke: 'transparent' })])
    expect(svg).toContain('fill="none"')
    expect(svg).toContain('stroke="none"')
  })

  it('emits an ellipse with center + radii derived from the box', () => {
    const svg = exportToSVG([obj({ type: 'ellipse', x: 0, y: 0, width: 100, height: 50 })])
    // center (20+50, 20+25) = (70, 45), radii (50, 25)
    expect(svg).toContain('<ellipse cx="70" cy="45" rx="50" ry="25"')
  })

  it('uses the object name as text content', () => {
    const svg = exportToSVG([obj({ type: 'text', name: 'Hello World' })])
    expect(svg).toContain('>Hello World</text>')
  })

  it('produces stable markup for a mixed scene', () => {
    const scene: CanvasObjectData[] = [
      obj({ id: 'a', type: 'frame', name: 'Card', x: 10, y: 10, width: 200, height: 120 }),
      obj({ id: 'b', type: 'ellipse', name: 'Avatar', x: 20, y: 20, width: 40, height: 40, fill: '#3b82f6' }),
      obj({ id: 'c', type: 'text', name: 'Title', x: 70, y: 25, width: 120, height: 20, fill: '#111827' }),
    ]
    expect(exportToSVG(scene)).toMatchSnapshot()
  })
})
