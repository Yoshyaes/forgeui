import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { StudioModelFamily } from '../../shared/studio'

const listModels = vi.fn<() => Promise<string[]>>()
vi.mock('../ollama', () => ({ ollamaService: { listModels: () => listModels() } }))

import {
  compileStudioPrompt,
  expandPromptWithLLM,
  getStylePreferredFamily,
  analyzeStudioSubject,
  sanitizeLLMPrompt,
  mergeExpansion,
  pickOllamaModel,
  buildExpansionSystemPrompt,
  splitTerms,
  STUDIO_FAMILY_RULES,
  STUDIO_LLM_CONFIG,
} from './StudioPrompt'
import { getStudioStyle } from './StudioStyles'

const FAMILIES: StudioModelFamily[] = ['flux', 'sdxl', 'illustrious', 'sdxl-lightning']

describe('compileStudioPrompt — literal', () => {
  const weird = '  A cat,, wearing a (tiny:1.3) hat.\nSecond line — masterpiece, 8k  '

  it.each(FAMILIES)('no style: positive is byte-for-byte the user prompt (%s)', family => {
    const out = compileStudioPrompt({ prompt: weird, promptMode: 'literal', family })
    expect(out.positive).toBe(weird)
    expect(out.preferredFamily).toBeUndefined()
  })

  it('no style: negative is verbatim for negative-using families and empty for flux', () => {
    const negativePrompt = ' blurry,, ugly '
    for (const family of FAMILIES) {
      const out = compileStudioPrompt({ prompt: 'x', negativePrompt, promptMode: 'literal', family })
      expect(out.negative).toBe(family === 'flux' ? '' : negativePrompt)
    }
    expect(compileStudioPrompt({ prompt: 'x', promptMode: 'literal', family: 'sdxl' }).negative).toBe('')
  })

  it('unknown style id behaves exactly like no style', () => {
    const out = compileStudioPrompt({ prompt: weird, styleId: 'does-not-exist', promptMode: 'literal', family: 'sdxl' })
    expect(out).toEqual({ positive: weird, negative: '' })
  })

  it('with a style: adds only that style\'s affixes around the untouched prompt', () => {
    const prompt = 'a fox sleeping in snow, masterpiece, 8k'
    const style = getStudioStyle('watercolor')!
    for (const family of FAMILIES) {
      const sp = style.prompts[family]
      const out = compileStudioPrompt({ prompt, styleId: 'watercolor', promptMode: 'literal', family })
      expect(out.positive).toContain(prompt)
      // Everything that is not the user's prompt comes from the style's own prefix/suffix.
      const [before, after] = out.positive.split(prompt)
      expect(sp.prefix.trim().toLowerCase()).toContain(before.replace(/[\s,.]+$/, '').toLowerCase())
      expect(after.replace(/^[\s,.]+|[.]$/g, '').toLowerCase()).toBe(sp.suffix.toLowerCase())
      expect(out.negative).toBe(family === 'flux' ? '' : sp.negative)
      expect(out.preferredFamily).toBe(style.preferredFamily)
    }
  })

  it('with a style: no quality tags or default negatives are injected', () => {
    const out = compileStudioPrompt({ prompt: 'a girl', negativePrompt: 'hat', styleId: 'anime', promptMode: 'literal', family: 'illustrious' })
    expect(out.positive).not.toMatch(/masterpiece|best quality|absurdres/)
    expect(out.negative).toBe(`hat, ${getStudioStyle('anime')!.prompts.illustrious.negative}`)
    expect(out.negative).not.toMatch(/worst quality|bad anatomy/)
  })

  it('with a style and an empty prompt: no dangling separators', () => {
    expect(compileStudioPrompt({ prompt: '', styleId: 'watercolor', promptMode: 'literal', family: 'flux' }).positive).toMatch(
      /^Watercolor painting\. Loose transparent washes/
    )
    expect(compileStudioPrompt({ prompt: '', styleId: 'watercolor', promptMode: 'literal', family: 'sdxl' }).positive).toMatch(
      /^watercolor painting, loose transparent washes/
    )
  })
})

describe('compileStudioPrompt — enhanced, per family', () => {
  it('flux: natural language, no negative, no quality-tag spam', () => {
    const out = compileStudioPrompt({
      prompt: 'masterpiece, best quality, 8k, portrait photo of an old fisherman, highly detailed',
      negativePrompt: 'blurry, ugly',
      promptMode: 'enhanced',
      family: 'flux',
    })
    expect(out.negative).toBe('')
    expect(out.positive).not.toMatch(/masterpiece|best quality|8k|highly detailed/i)
    expect(out.positive).toMatch(/^portrait photo of an old fisherman\. /)
    expect(out.positive).toMatch(/Natural skin texture, sharp focus on the eyes\.$/)
  })

  it('flux: a plain prompt with nothing to add comes back unchanged', () => {
    const prompt = 'A red bicycle leaning against a yellow wall.'
    expect(compileStudioPrompt({ prompt, promptMode: 'enhanced', family: 'flux' })).toEqual({ positive: prompt, negative: '' })
  })

  it('flux: style wraps the prompt as a sentence', () => {
    const out = compileStudioPrompt({ prompt: 'a fox sleeping in snow', styleId: 'watercolor', promptMode: 'enhanced', family: 'flux' })
    expect(out.positive).toMatch(/^Watercolor painting of a fox sleeping in snow\. Loose transparent washes, .*\.$/)
  })

  it('sdxl: comma phrases, subject first, quality last, real negative', () => {
    const out = compileStudioPrompt({ prompt: 'portrait photo of an old fisherman', promptMode: 'enhanced', family: 'sdxl' })
    const terms = splitTerms(out.positive)
    expect(terms[0]).toBe('portrait photo of an old fisherman')
    expect(terms).toContain('detailed skin texture')
    // 'sharp focus' is already covered by the portrait rule's 'sharp focus on the eyes'.
    expect(terms.slice(-2)).toEqual(['sharp focus on the eyes', 'highly detailed'])
    expect(terms).not.toContain('sharp focus')
    const neg = splitTerms(out.negative)
    expect(neg).toEqual(expect.arrayContaining(['bad anatomy', 'extra fingers', 'cartoon', 'low quality', 'watermark']))
  })

  it('sdxl: style order is prefix, subject, style terms, subject-aware, quality', () => {
    const out = compileStudioPrompt({ prompt: 'bottle of perfume on marble', styleId: 'photo-product', promptMode: 'enhanced', family: 'sdxl' })
    expect(out.positive).toMatch(/^studio product photography, bottle of perfume on marble, seamless backdrop, .*clean reflections, sharp focus, highly detailed$/)
  })

  it('illustrious: quality tags up front, underscores normalised, tag negative', () => {
    const out = compileStudioPrompt({ prompt: '1girl, silver_hair, school uniform, ^_^', styleId: 'anime', promptMode: 'enhanced', family: 'illustrious' })
    expect(out.positive).toMatch(/^masterpiece, best quality, absurdres, 1girl, silver hair, school uniform, \^_\^, anime coloring/)
    const neg = splitTerms(out.negative)
    expect(neg).toEqual(expect.arrayContaining(['worst quality', 'low quality', 'lowres', 'bad hands', 'extra digits']))
  })

  it('illustrious: does not repeat quality tags the user already wrote', () => {
    const out = compileStudioPrompt({ prompt: 'masterpiece, 1girl', promptMode: 'enhanced', family: 'illustrious' })
    expect(out.positive.match(/masterpiece/g)).toHaveLength(1)
    expect(out.positive).toContain('best quality')
  })

  it('sdxl-lightning: same positive as sdxl but a short negative', () => {
    const input = { prompt: 'portrait photo of an old fisherman', styleId: 'photo-portrait', promptMode: 'enhanced' as const }
    const sdxl = compileStudioPrompt({ ...input, family: 'sdxl' })
    const lightning = compileStudioPrompt({ ...input, family: 'sdxl-lightning' })
    expect(lightning.positive).toBe(sdxl.positive)
    expect(splitTerms(lightning.negative).length).toBeLessThanOrEqual(STUDIO_FAMILY_RULES['sdxl-lightning'].maxAutoNegativeTerms)
    expect(splitTerms(lightning.negative).length).toBeLessThan(splitTerms(sdxl.negative).length)
  })

  it('magic mode compiles the same as enhanced (expansion happens before)', () => {
    const base = { prompt: 'a fox', styleId: 'oil-painting', family: 'sdxl' as const }
    expect(compileStudioPrompt({ ...base, promptMode: 'magic' })).toEqual(compileStudioPrompt({ ...base, promptMode: 'enhanced' }))
  })

  it('is deterministic', () => {
    const input = { prompt: 'a castle at dawn', styleId: 'fantasy-art', promptMode: 'enhanced' as const, family: 'sdxl' as const }
    expect(compileStudioPrompt(input)).toEqual(compileStudioPrompt(input))
  })
})

describe('compileStudioPrompt — enhanced, dedupe and safety', () => {
  it.each(FAMILIES)('always keeps every user term (%s)', family => {
    const prompt = 'three green apples on a blue plate, window light'
    const out = compileStudioPrompt({ prompt, styleId: 'photo-food', promptMode: 'enhanced', family })
    expect(out.positive).toContain('three green apples on a blue plate')
    expect(out.positive).toContain('window light')
  })

  it('drops duplicate user terms and style terms the prompt already has', () => {
    const out = compileStudioPrompt({
      prompt: 'a fox, soft edges, a fox, Cold-Press Paper Texture',
      styleId: 'watercolor',
      promptMode: 'enhanced',
      family: 'sdxl',
    })
    expect(out.positive.match(/a fox/g)).toHaveLength(1)
    expect(out.positive.match(/soft edges/gi)).toHaveLength(1)
    expect(out.positive.match(/cold-press paper texture/gi)).toHaveLength(1)
  })

  it('no term appears twice in positive or negative', () => {
    for (const family of FAMILIES) {
      const out = compileStudioPrompt({
        prompt: 'portrait photo of a woman, highly detailed, sharp focus',
        negativePrompt: 'blurry, watermark',
        styleId: 'photo-portrait',
        promptMode: 'enhanced',
        family,
      })
      for (const text of [out.positive, out.negative]) {
        const terms = splitTerms(text).map(t => t.toLowerCase())
        expect(new Set(terms).size).toBe(terms.length)
      }
    }
  })

  it('user negatives come first and are never dropped, even on lightning', () => {
    const negativePrompt = 'a, b, c, d, e, f, g, h, i, j, k, l'
    const out = compileStudioPrompt({ prompt: 'a man', negativePrompt, promptMode: 'enhanced', family: 'sdxl-lightning' })
    expect(out.negative.startsWith(negativePrompt)).toBe(true)
  })

  it('never negates something the user asked for', () => {
    const out = compileStudioPrompt({ prompt: 'blurry cartoon photo of a dog with a watermark', promptMode: 'enhanced', family: 'sdxl' })
    const neg = splitTerms(out.negative)
    expect(neg).not.toContain('blurry')
    expect(neg).not.toContain('cartoon')
    expect(neg).not.toContain('watermark')
    expect(neg).toContain('low quality')
  })

  it('prompts that ask for lettering do not get "text" in the negative', () => {
    for (const family of ['sdxl', 'illustrious', 'sdxl-lightning'] as const) {
      const withText = compileStudioPrompt({ prompt: 'a neon sign that says "OPEN"', promptMode: 'enhanced', family })
      expect(splitTerms(withText.negative)).not.toContain('text')
      const without = compileStudioPrompt({ prompt: 'a neon diner at night', promptMode: 'enhanced', family })
      expect(splitTerms(without.negative)).toContain('text')
    }
  })

  it('subject-aware additions follow the subject, not the family alone', () => {
    const person = compileStudioPrompt({ prompt: 'photo of a woman hiking', promptMode: 'enhanced', family: 'sdxl' })
    expect(person.positive).toContain('detailed skin texture')
    expect(person.positive).not.toContain('eyes') // not a portrait framing
    expect(person.negative).toContain('bad anatomy')

    const place = compileStudioPrompt({ prompt: 'photo of a mountain lake', promptMode: 'enhanced', family: 'sdxl' })
    expect(place.positive).not.toContain('skin')
    expect(place.negative).not.toContain('bad anatomy')
    expect(place.positive).toContain('atmospheric depth')
  })

  it('deliberately simple styles do not get "highly detailed"', () => {
    for (const id of ['logo', 'minimalist', 'chibi', '3d-low-poly', 'childrens-book']) {
      const out = compileStudioPrompt({ prompt: 'a fox', styleId: id, promptMode: 'enhanced', family: 'sdxl' })
      expect(out.positive, id).not.toContain('highly detailed')
    }
    expect(compileStudioPrompt({ prompt: 'a fox', styleId: 'oil-painting', promptMode: 'enhanced', family: 'sdxl' }).positive).toContain('highly detailed')
  })

  it('weighted groups are kept intact', () => {
    const out = compileStudioPrompt({ prompt: '(red, blue:1.2) parrot, jungle', promptMode: 'enhanced', family: 'sdxl' })
    expect(out.positive.startsWith('(red, blue:1.2) parrot, jungle')).toBe(true)
  })
})

describe('analyzeStudioSubject / getStylePreferredFamily', () => {
  it('detects medium and subject kinds', () => {
    expect(analyzeStudioSubject('portrait photo of a woman')).toEqual({ medium: 'photo', kinds: ['person', 'portrait'] })
    expect(analyzeStudioSubject('1girl, silver hair').medium).toBe('anime')
    expect(analyzeStudioSubject('watercolor painting of a mountain lake')).toEqual({ medium: 'art', kinds: ['landscape'] })
    expect(analyzeStudioSubject('zxqw blorp')).toEqual({ medium: 'general', kinds: [] })
  })

  it('getStylePreferredFamily', () => {
    expect(getStylePreferredFamily('anime')).toBe('illustrious')
    expect(getStylePreferredFamily('logo')).toBe('flux')
    expect(getStylePreferredFamily('nope')).toBeUndefined()
    expect(getStylePreferredFamily()).toBeUndefined()
  })
})

describe('sanitizeLLMPrompt', () => {
  it('strips preambles, labels, quotes and markdown', () => {
    expect(sanitizeLLMPrompt('Sure! Here is your expanded prompt:\n\n"Soft rain falls on the street."', 'flux')).toBe('Soft rain falls on the street.')
    expect(sanitizeLLMPrompt('Here is the expanded prompt: soft rain, wet street', 'sdxl')).toBe('soft rain, wet street')
    expect(sanitizeLLMPrompt('**Expanded prompt:** *soft rain*, wet street.', 'sdxl')).toBe('*soft rain*, wet street')
    expect(sanitizeLLMPrompt('Prompt: `soft rain, wet street`', 'sdxl')).toBe('soft rain, wet street')
    expect(sanitizeLLMPrompt('```\nsoft rain, wet street\n```', 'sdxl')).toBe('soft rain, wet street')
    expect(sanitizeLLMPrompt('“Soft rain falls.”', 'flux')).toBe('Soft rain falls.')
  })

  it('strips reasoning blocks, trailing notes and negative-prompt sections', () => {
    expect(sanitizeLLMPrompt('<think>hmm, the user wants...</think>\nSoft rain falls.', 'flux')).toBe('Soft rain falls.')
    expect(sanitizeLLMPrompt('Soft rain falls.\n\nNote: I kept the subject unchanged.', 'flux')).toBe('Soft rain falls.')
    expect(sanitizeLLMPrompt('soft rain, wet street\nNegative prompt: blurry, ugly', 'sdxl')).toBe('soft rain, wet street')
    expect(sanitizeLLMPrompt('soft rain, wet street. Negative prompt: blurry', 'sdxl')).toBe('soft rain, wet street')
    expect(sanitizeLLMPrompt('Soft rain falls.\nLet me know if you want changes!', 'flux')).toBe('Soft rain falls.')
  })

  it('turns bullet lists into the family format', () => {
    expect(sanitizeLLMPrompt('- soft rain\n- wet street\n- neon glow', 'sdxl')).toBe('soft rain, wet street, neon glow')
    expect(sanitizeLLMPrompt('1. soft_rain\n2. wet_street', 'illustrious')).toBe('soft rain, wet street')
  })

  it('keeps quoted text that is part of the prompt', () => {
    expect(sanitizeLLMPrompt('"OPEN" glows above a door marked "CAFE"', 'flux')).toBe('"OPEN" glows above a door marked "CAFE"')
    expect(sanitizeLLMPrompt('The sign reading "OPEN" glows.', 'flux')).toBe('The sign reading "OPEN" glows.')
  })

  it('returns an empty string for empty / chatter-only replies', () => {
    expect(sanitizeLLMPrompt('', 'flux')).toBe('')
    expect(sanitizeLLMPrompt('   \n ', 'sdxl')).toBe('')
    expect(sanitizeLLMPrompt('<think>never finished', 'flux')).toBe('')
  })
})

describe('mergeExpansion', () => {
  it('keeps the user prompt verbatim at the front', () => {
    expect(mergeExpansion('a fox sleeping in snow', 'snowy forest, twilight glow', 'phrases')).toBe('a fox sleeping in snow, snowy forest, twilight glow')
    expect(mergeExpansion('a fox sleeping in snow', 'Frost clings to the branches.', 'natural')).toBe('a fox sleeping in snow. Frost clings to the branches.')
  })

  it('drops a repeated prompt, restated terms and quality spam from the additions', () => {
    expect(mergeExpansion('a fox sleeping in snow', 'A fox sleeping in snow, twilight glow', 'phrases')).toBe('a fox sleeping in snow, twilight glow')
    expect(mergeExpansion('a fox sleeping in snow', 'sleeping fox, masterpiece, 8k, twilight glow', 'phrases')).toBe('a fox sleeping in snow, twilight glow')
  })
})

describe('pickOllamaModel', () => {
  it('returns null when nothing usable is installed', () => {
    expect(pickOllamaModel([])).toBeNull()
    expect(pickOllamaModel(['nomic-embed-text:latest', 'llava:13b'])).toBeNull()
  })

  it('prefers a mid-size general instruct model over tiny, huge or code models', () => {
    expect(pickOllamaModel(['qwen2.5:3b', 'qwen2.5:14b', 'qwen2.5:7b', 'mistral:latest'])).toBe('qwen2.5:7b')
    expect(pickOllamaModel(['qwen2.5-coder:7b', 'llama3.1:8b'])).toBe('llama3.1:8b')
    expect(pickOllamaModel(['some-unknown-model:latest'])).toBe('some-unknown-model:latest')
  })
})

describe('buildExpansionSystemPrompt', () => {
  it('asks for the family\'s own format and forbids changing the subject', () => {
    expect(buildExpansionSystemPrompt('flux')).toMatch(/sentences/)
    expect(buildExpansionSystemPrompt('sdxl')).toMatch(/comma-separated descriptive phrases/)
    expect(buildExpansionSystemPrompt('illustrious')).toMatch(/danbooru-style tags/)
    for (const f of FAMILIES) expect(buildExpansionSystemPrompt(f)).toMatch(/Never contradict the user/)
  })

  it('mentions the chosen style so the model does not fight it', () => {
    const style = getStudioStyle('watercolor')!
    expect(buildExpansionSystemPrompt('sdxl', style)).toContain(`"${style.name}"`)
  })
})

describe('expandPromptWithLLM (Ollama mocked)', () => {
  const fetchMock = vi.fn()
  const reply = (response: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => ({ response }) })

  beforeEach(() => {
    listModels.mockReset()
    fetchMock.mockReset()
    listModels.mockResolvedValue(['qwen2.5:7b', 'nomic-embed-text:latest'])
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('returns the user prompt verbatim plus sanitised additions', async () => {
    fetchMock.mockResolvedValue(reply('Sure! Here are the details:\n"snowy forest, twilight glow, masterpiece"'))
    const out = await expandPromptWithLLM('a fox sleeping in snow', 'sdxl', 'watercolor')
    expect(out).toBe('a fox sleeping in snow, snowy forest, twilight glow')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:11434/api/generate')
    const body = JSON.parse(init.body)
    expect(body.model).toBe('qwen2.5:7b') // picked from installed models, not hard-coded
    expect(body.stream).toBe(false)
    expect(body.prompt).toContain('a fox sleeping in snow')
    expect(body.system).toContain('"Watercolor"')
  })

  it('flux gets sentences appended after the untouched prompt', async () => {
    fetchMock.mockResolvedValue(reply('**Expanded prompt:** Frost clings to the pine branches under a pale dawn sky.'))
    expect(await expandPromptWithLLM('a fox sleeping in snow', 'flux')).toBe(
      'a fox sleeping in snow. Frost clings to the pine branches under a pale dawn sky.'
    )
  })

  it('the subject survives even when the model ignores instructions and rewrites it', async () => {
    fetchMock.mockResolvedValue(reply('a majestic wolf howling at the moon, dark forest'))
    const out = await expandPromptWithLLM('a fox sleeping in snow', 'sdxl')
    expect(out!.startsWith('a fox sleeping in snow, ')).toBe(true)
  })

  it('returns null without calling generate when Ollama is down or has no usable model', async () => {
    listModels.mockResolvedValue([])
    expect(await expandPromptWithLLM('a fox', 'flux')).toBeNull()
    listModels.mockRejectedValue(new Error('ECONNREFUSED'))
    expect(await expandPromptWithLLM('a fox', 'flux')).toBeNull()
    listModels.mockResolvedValue(['nomic-embed-text:latest'])
    expect(await expandPromptWithLLM('a fox', 'flux')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns null for an empty prompt', async () => {
    expect(await expandPromptWithLLM('   ', 'flux')).toBeNull()
    expect(listModels).not.toHaveBeenCalled()
  })

  it('returns null on HTTP errors, network errors, malformed or empty replies', async () => {
    fetchMock.mockResolvedValueOnce(reply('whatever', false))
    expect(await expandPromptWithLLM('a fox', 'sdxl')).toBeNull()
    fetchMock.mockRejectedValueOnce(new Error('socket hang up'))
    expect(await expandPromptWithLLM('a fox', 'sdxl')).toBeNull()
    fetchMock.mockResolvedValueOnce(reply(undefined))
    expect(await expandPromptWithLLM('a fox', 'sdxl')).toBeNull()
    fetchMock.mockResolvedValueOnce(reply('<think>still thinking'))
    expect(await expandPromptWithLLM('a fox', 'sdxl')).toBeNull()
    // The model only parroted the prompt back: nothing was added.
    fetchMock.mockResolvedValueOnce(reply('"A fox"'))
    expect(await expandPromptWithLLM('a fox', 'sdxl')).toBeNull()
  })

  it('times out quickly when the model list never answers', async () => {
    vi.useFakeTimers()
    listModels.mockReturnValue(new Promise(() => {}))
    const pending = expandPromptWithLLM('a fox', 'flux')
    await vi.advanceTimersByTimeAsync(STUDIO_LLM_CONFIG.listTimeoutMs + 10)
    expect(await pending).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(STUDIO_LLM_CONFIG.listTimeoutMs).toBeLessThanOrEqual(2000)
  })

  it('aborts generation at the timeout and returns null', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
    )
    const pending = expandPromptWithLLM('a fox', 'flux')
    await vi.advanceTimersByTimeAsync(STUDIO_LLM_CONFIG.generateTimeoutMs + 10)
    expect(await pending).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
