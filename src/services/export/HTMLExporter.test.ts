import { describe, it, expect } from 'vitest'
import { exportToHTML, type CanvasObjectData } from './HTMLExporter'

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

describe('exportToHTML', () => {
  it('returns a placeholder document when there are no objects', () => {
    const html = exportToHTML([])
    expect(html).toContain('<!DOCTYPE html>')
    expect(html).toContain('No components to export')
  })

  it('positions non-frame children absolutely relative to the frame', () => {
    const html = exportToHTML([
      obj({ id: 'f', type: 'frame', name: 'Card', x: 0, y: 0, width: 200, height: 100 }),
      obj({ id: 't', type: 'text', name: 'Label', x: 10, y: 20, width: 80, height: 20 }),
    ])
    expect(html).toContain('position: absolute')
    expect(html).toContain('left: 10px')
    expect(html).toContain('top: 20px')
    expect(html).toContain('<span') // text renders as a span
    expect(html).toContain('Label')
  })

  it('renders a flex column layout when there is no frame', () => {
    const html = exportToHTML([obj({ type: 'rectangle' })])
    expect(html).toContain('flex-direction: column')
    expect(html).toContain('border-radius: 8px') // rectangle rounding
  })

  it('omits background-color on the element for a transparent fill and uses 50% radius for ellipses', () => {
    const html = exportToHTML([obj({ type: 'ellipse', fill: 'transparent', stroke: 'transparent', strokeWidth: 0 })])
    // The element's own inline style carries no background-color (the page <style>
    // block has its own body background, so we assert on the element string).
    expect(html).toContain('<div style="width: 100px; height: 50px; border-radius: 50%"></div>')
  })
})
