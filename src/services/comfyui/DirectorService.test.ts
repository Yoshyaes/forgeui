import { describe, it, expect } from 'vitest'
import { buildConcatFileList } from './DirectorService'

describe('buildConcatFileList', () => {
  it('produces one "file' + " '" + 'path' + "'" + '" line per input, in order', () => {
    const result = buildConcatFileList(['C:\\videos\\a.mp4', 'C:\\videos\\b.mp4'])
    expect(result).toBe("file 'C:\\videos\\a.mp4'\nfile 'C:\\videos\\b.mp4'")
  })

  it('escapes an internal single quote per the ffmpeg concat demuxer convention', () => {
    const result = buildConcatFileList(["C:\\videos\\shot's take.mp4"])
    expect(result).toBe("file 'C:\\videos\\shot'\\''s take.mp4'")
  })

  it('returns an empty string for an empty list', () => {
    expect(buildConcatFileList([])).toBe('')
  })
})
