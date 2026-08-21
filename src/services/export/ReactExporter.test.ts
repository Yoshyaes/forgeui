import { describe, it, expect } from 'vitest'
import { exportToReact, type CanvasObjectData } from './ReactExporter'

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
    fill: '#3b82f6',
    stroke: 'transparent',
    strokeWidth: 0,
    opacity: 1,
    ...overrides,
  }
}

describe('exportToReact', () => {
  it('returns an EmptyComponent when there are no objects', () => {
    const code = exportToReact([])
    expect(code).toContain('EmptyComponent')
    expect(code).toContain('No components to export')
  })

  it('derives a PascalCase component name from the frame name', () => {
    const code = exportToReact([
      obj({ id: 'f', type: 'frame', name: 'My Card!', x: 0, y: 0, width: 200, height: 100, fill: '#ffffff' }),
      obj({ id: 'r', type: 'rectangle', x: 10, y: 10 }),
    ])
    expect(code).toContain('export default function MyCard()')
    expect(code).toContain('className="relative')
  })

  it('uses GeneratedUI when there is no frame', () => {
    expect(exportToReact([obj({})])).toContain('export default function GeneratedUI()')
  })

  it('maps known hex fills to Tailwind color classes and falls back to arbitrary values', () => {
    expect(exportToReact([obj({ fill: '#3b82f6' })])).toContain('bg-blue-500')
    expect(exportToReact([obj({ fill: '#123456' })])).toContain('bg-[#123456]')
  })

  it('renders text as a span and ellipses as rounded-full', () => {
    expect(exportToReact([obj({ type: 'text', name: 'Hi' })])).toContain('<span')
    expect(exportToReact([obj({ type: 'ellipse' })])).toContain('rounded-full')
  })
})
