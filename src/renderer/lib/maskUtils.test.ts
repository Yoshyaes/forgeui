import { describe, it, expect } from 'vitest'
import { dataUrlToBase64, dataUrlToBuffer, bufferToDataUrl } from './maskUtils'

// Milestone 1 covers only the pure base64/Buffer helpers (no canvas).
// The pixel-manipulation functions are covered in Milestone 4 with node-canvas.

describe('dataUrlToBase64', () => {
  it('strips the data URL prefix', () => {
    expect(dataUrlToBase64('data:image/png;base64,SGVsbG8=')).toBe('SGVsbG8=')
  })

  it('strips other image mime prefixes', () => {
    expect(dataUrlToBase64('data:image/webp;base64,QUJD')).toBe('QUJD')
  })

  it('returns the input unchanged when there is no data URL prefix', () => {
    expect(dataUrlToBase64('SGVsbG8=')).toBe('SGVsbG8=')
  })
})

describe('dataUrlToBuffer', () => {
  it('decodes the base64 payload to the original bytes', () => {
    const buf = dataUrlToBuffer('data:image/png;base64,SGVsbG8=')
    expect(buf).toBeInstanceOf(Buffer)
    expect(buf.toString('utf8')).toBe('Hello')
  })
})

describe('bufferToDataUrl', () => {
  it('wraps a buffer in a data URL with the default png mime type', () => {
    expect(bufferToDataUrl(Buffer.from('Hello'))).toBe('data:image/png;base64,SGVsbG8=')
  })

  it('honors a custom mime type', () => {
    expect(bufferToDataUrl(Buffer.from('AB'), 'image/jpeg')).toBe('data:image/jpeg;base64,QUI=')
  })

  it('round-trips with dataUrlToBuffer', () => {
    const original = Buffer.from('round trip bytes ')
    const restored = dataUrlToBuffer(bufferToDataUrl(original))
    expect(restored.equals(original)).toBe(true)
  })
})
