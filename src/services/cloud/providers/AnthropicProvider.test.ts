import { describe, it, expect } from 'vitest'
import { parseShotList } from './AnthropicProvider'

describe('parseShotList', () => {
  it('parses a plain JSON array', () => {
    const raw = '[{"prompt": "a fox in a forest", "cameraMoves": ["zoom-in"]}, {"prompt": "the fox runs", "cameraMoves": ["pan-left"]}]'
    const shots = parseShotList(raw, 2)
    expect(shots).toEqual([
      { prompt: 'a fox in a forest', cameraMoves: ['zoom-in'] },
      { prompt: 'the fox runs', cameraMoves: ['pan-left'] },
    ])
  })

  it('extracts JSON from a markdown code fence', () => {
    const raw = 'Here is the shot list:\n```json\n[{"prompt": "a sunrise", "cameraMoves": []}]\n```'
    const shots = parseShotList(raw, 1)
    expect(shots).toEqual([{ prompt: 'a sunrise', cameraMoves: [] }])
  })

  it('drops camera moves outside the supported set', () => {
    const raw = '[{"prompt": "a city street", "cameraMoves": ["dolly-forward", "zoom-in", "not-a-move"]}]'
    const shots = parseShotList(raw, 1)
    expect(shots[0].cameraMoves).toEqual(['zoom-in'])
  })

  it('caps camera moves at 2 per shot', () => {
    const raw = '[{"prompt": "a mountain", "cameraMoves": ["pan-left", "tilt-up", "zoom-in", "orbit-left"]}]'
    const shots = parseShotList(raw, 1)
    expect(shots[0].cameraMoves).toHaveLength(2)
  })

  it('defaults to an empty camera move list when the field is missing', () => {
    const raw = '[{"prompt": "a lake"}]'
    const shots = parseShotList(raw, 1)
    expect(shots[0].cameraMoves).toEqual([])
  })

  it('drops shots with a missing or empty prompt', () => {
    const raw = '[{"prompt": "valid shot"}, {"cameraMoves": ["zoom-in"]}, {"prompt": "  "}]'
    const shots = parseShotList(raw, 3)
    expect(shots).toHaveLength(1)
    expect(shots[0].prompt).toBe('valid shot')
  })

  it('truncates to the expected shot count when the model over-generates', () => {
    const raw = '[{"prompt": "1"}, {"prompt": "2"}, {"prompt": "3"}, {"prompt": "4"}]'
    const shots = parseShotList(raw, 2)
    expect(shots).toHaveLength(2)
  })

  it('throws on unparseable text', () => {
    expect(() => parseShotList('not json at all', 3)).toThrow(/could not parse/i)
  })

  it('throws on an empty array', () => {
    expect(() => parseShotList('[]', 3)).toThrow(/empty or invalid/i)
  })

  it('throws when every shot lacks a valid prompt', () => {
    expect(() => parseShotList('[{"cameraMoves": ["zoom-in"]}]', 1)).toThrow(/no valid shots/i)
  })
})
