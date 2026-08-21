import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock the provider singletons and the key manager so CloudAIService is tested in
// isolation (no real OpenAI/Replicate/Anthropic SDK calls).
vi.mock('./providers/OpenAIProvider', () => ({
  openaiProvider: {
    generateImage: vi.fn(),
    visionToCode: vi.fn(),
    analyzeDesign: vi.fn(),
    visionToComponents: vi.fn(),
    checkConnection: vi.fn().mockResolvedValue({ connected: true }),
  },
}))
vi.mock('./providers/ReplicateProvider', () => ({
  replicateProvider: {
    generateImage: vi.fn(),
    getEstimatedCost: vi.fn(() => 0.004),
    checkConnection: vi.fn().mockResolvedValue({ connected: false, error: 'no key' }),
  },
  REPLICATE_MODELS: {},
}))
vi.mock('./providers/AnthropicProvider', () => ({
  anthropicProvider: {
    visionToCode: vi.fn(),
    checkConnection: vi.fn().mockResolvedValue({ connected: true }),
  },
}))
vi.mock('./APIKeyManager', () => ({
  apiKeyManager: { hasKey: vi.fn() },
}))

import {
  cloudAIService,
  apiKeyManager,
  openaiProvider,
  replicateProvider,
  anthropicProvider,
} from './CloudAIService'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getAvailableProviders', () => {
  it('always offers local, and adds cloud providers per configured key', () => {
    vi.mocked(apiKeyManager.hasKey).mockImplementation((p: string) => p === 'openai' || p === 'replicate')
    const providers = cloudAIService.getAvailableProviders()
    expect(providers.image).toEqual(['local', 'openai', 'replicate'])
    expect(providers.code).toEqual(['local', 'openai']) // anthropic key absent
  })

  it('offers only local when no keys are set', () => {
    vi.mocked(apiKeyManager.hasKey).mockReturnValue(false)
    expect(cloudAIService.getAvailableProviders()).toEqual({ image: ['local'], code: ['local'] })
  })
})

describe('generateImage', () => {
  it('routes to OpenAI and tags the DALL-E cost', async () => {
    vi.mocked(openaiProvider.generateImage).mockResolvedValue({ url: 'http://img/o.png' } as never)
    const result = await cloudAIService.generateImage('a ui', 'openai')
    expect(result).toMatchObject({ success: true, imageUrl: 'http://img/o.png', provider: 'openai', cost: 0.04 })
  })

  it('routes to Replicate and uses the provider cost estimate', async () => {
    vi.mocked(replicateProvider.generateImage).mockResolvedValue('http://img/r.png' as never)
    const result = await cloudAIService.generateImage('a ui', 'replicate')
    expect(result).toMatchObject({ success: true, imageUrl: 'http://img/r.png', provider: 'replicate', cost: 0.004 })
  })

  it('rejects local generation (that path belongs to ComfyUI)', async () => {
    const result = await cloudAIService.generateImage('x', 'local')
    expect(result.success).toBe(false)
    expect(result.provider).toBe('local')
  })

  it('surfaces provider errors as a failed result', async () => {
    vi.mocked(openaiProvider.generateImage).mockRejectedValue(new Error('rate limited'))
    const result = await cloudAIService.generateImage('x', 'openai')
    expect(result).toMatchObject({ success: false, error: 'rate limited', provider: 'openai' })
  })

  it('returns failure when the provider yields no image', async () => {
    vi.mocked(replicateProvider.generateImage).mockResolvedValue(null as never)
    expect((await cloudAIService.generateImage('x', 'replicate')).success).toBe(false)
  })
})

describe('imageToCode', () => {
  it('routes to OpenAI vision and Anthropic with their respective costs', async () => {
    vi.mocked(openaiProvider.visionToCode).mockResolvedValue('<openai/>' as never)
    expect(await cloudAIService.imageToCode('b64', 'openai')).toMatchObject({ success: true, code: '<openai/>', cost: 0.03 })

    vi.mocked(anthropicProvider.visionToCode).mockResolvedValue('<anthropic/>' as never)
    expect(await cloudAIService.imageToCode('b64', 'anthropic')).toMatchObject({ success: true, code: '<anthropic/>', cost: 0.025 })
  })

  it('fails for the local code provider', async () => {
    expect((await cloudAIService.imageToCode('b64', 'local')).success).toBe(false)
  })
})

describe('analyzeDesign', () => {
  it('requires an OpenAI key', async () => {
    vi.mocked(apiKeyManager.hasKey).mockReturnValue(false)
    expect(await cloudAIService.analyzeDesign('b64')).toMatchObject({ success: false })
    expect(openaiProvider.analyzeDesign).not.toHaveBeenCalled()
  })

  it('returns analysis + suggestions when keyed', async () => {
    vi.mocked(apiKeyManager.hasKey).mockReturnValue(true)
    vi.mocked(openaiProvider.analyzeDesign).mockResolvedValue({ analysis: 'clean', suggestions: ['tighten spacing'] } as never)
    expect(await cloudAIService.analyzeDesign('b64')).toMatchObject({ success: true, analysis: 'clean', suggestions: ['tighten spacing'] })
  })
})

describe('estimatePipelineCost', () => {
  it('sums per-step costs for a full OpenAI pipeline', () => {
    const cost = cloudAIService.estimatePipelineCost({
      imageProvider: 'openai',
      codeProvider: 'openai',
      generateImage: true,
      generateCode: true,
      analyzeDesign: true,
      extractComponents: true,
    })
    expect(cost).toBeCloseTo(0.04 + 0.03 + 0.02 + 0.03) // image + code + analyze + extract
  })

  it('skips analysis/extraction cost for local image generation', () => {
    const cost = cloudAIService.estimatePipelineCost({
      imageProvider: 'local',
      codeProvider: 'local',
      generateImage: true,
      generateCode: true,
      analyzeDesign: true,
      extractComponents: true,
    })
    expect(cost).toBe(0)
  })
})

describe('checkAllConnections', () => {
  it('aggregates each provider connection result', async () => {
    const result = await cloudAIService.checkAllConnections()
    expect(result.openai).toEqual({ connected: true })
    expect(result.replicate).toEqual({ connected: false, error: 'no key' })
    expect(result.anthropic).toEqual({ connected: true })
  })
})

describe('runPipeline', () => {
  it('runs an image-only pipeline and reports progress', async () => {
    vi.mocked(replicateProvider.generateImage).mockResolvedValue('http://img/r.png' as never)
    const progress: string[] = []

    const result = await cloudAIService.runPipeline(
      'a ui',
      { imageProvider: 'replicate', codeProvider: 'local', generateImage: true, generateCode: false, analyzeDesign: false, extractComponents: false },
      (step) => progress.push(`${step.id}:${step.status}`)
    )

    expect(result.success).toBe(true)
    expect(result.imageUrl).toBe('http://img/r.png')
    expect(result.totalCost).toBeCloseTo(0.004)
    expect(result.steps).toHaveLength(1)
    expect(progress).toEqual(['image:running', 'image:completed'])
  })

  it('chains image → code, fetching the image as base64 in between', async () => {
    vi.mocked(replicateProvider.generateImage).mockResolvedValue('http://img/r.png' as never)
    vi.mocked(openaiProvider.visionToCode).mockResolvedValue('<App/>' as never)
    // The pipeline fetches the generated image to re-encode it for the vision model.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(8) }))

    const result = await cloudAIService.runPipeline('a ui', {
      imageProvider: 'replicate',
      codeProvider: 'openai',
      generateImage: true,
      generateCode: true,
      analyzeDesign: false,
      extractComponents: false,
    })

    expect(result.success).toBe(true)
    expect(result.code).toBe('<App/>')
    expect(result.steps.map((s) => s.id)).toEqual(['image', 'code'])
    vi.unstubAllGlobals()
  })

  it('marks the pipeline unsuccessful when a step fails', async () => {
    vi.mocked(replicateProvider.generateImage).mockResolvedValue(null as never) // image fails
    const result = await cloudAIService.runPipeline('x', {
      imageProvider: 'replicate', codeProvider: 'local', generateImage: true, generateCode: false, analyzeDesign: false, extractComponents: false,
    })
    expect(result.success).toBe(false)
    expect(result.steps[0].status).toBe('failed')
  })
})
