import { openaiProvider, ImageGenerationOptions, VisionToCodeOptions, GenerationMode } from './providers/OpenAIProvider'
import { replicateProvider, ReplicateImageOptions, REPLICATE_MODELS } from './providers/ReplicateProvider'
import { anthropicProvider, AnthropicCodeOptions } from './providers/AnthropicProvider'
import { apiKeyManager, APIKeys } from './APIKeyManager'

export type ImageProvider = 'openai' | 'replicate' | 'local'
export type CodeProvider = 'openai' | 'anthropic' | 'local'
export type { GenerationMode }

export interface GenerationResult {
  success: boolean
  imageUrl?: string
  code?: string
  error?: string
  provider: string
  cost?: number
}

export interface PipelineStep {
  id: string
  name: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  result?: GenerationResult
  error?: string
}

export interface PipelineConfig {
  imageProvider: ImageProvider
  codeProvider: CodeProvider
  generateImage: boolean
  generateCode: boolean
  analyzeDesign: boolean
  extractComponents: boolean
}

export interface GeneratedComponent {
  type: string
  name?: string
  text?: string
  x?: number
  y?: number
  width?: number
  height?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  children?: GeneratedComponent[]
}

class CloudAIService {
  /**
   * Check all provider connections
   */
  async checkAllConnections(): Promise<Record<keyof APIKeys, { connected: boolean; error?: string }>> {
    const results: Record<string, { connected: boolean; error?: string }> = {}

    // Check OpenAI
    results.openai = await openaiProvider.checkConnection()

    // Check Replicate
    results.replicate = await replicateProvider.checkConnection()

    // Check Anthropic
    results.anthropic = await anthropicProvider.checkConnection()

    return results as Record<keyof APIKeys, { connected: boolean; error?: string }>
  }

  /**
   * Get available providers based on configured keys
   */
  getAvailableProviders(): {
    image: ImageProvider[]
    code: CodeProvider[]
  } {
    const imageProviders: ImageProvider[] = ['local']
    const codeProviders: CodeProvider[] = ['local']

    if (apiKeyManager.hasKey('openai')) {
      imageProviders.push('openai')
      codeProviders.push('openai')
    }

    if (apiKeyManager.hasKey('replicate')) {
      imageProviders.push('replicate')
    }

    if (apiKeyManager.hasKey('anthropic')) {
      codeProviders.push('anthropic')
    }

    return { image: imageProviders, code: codeProviders }
  }

  /**
   * Generate UI mockup image
   */
  async generateImage(
    prompt: string,
    provider: ImageProvider = 'replicate',
    options?: ImageGenerationOptions | ReplicateImageOptions
  ): Promise<GenerationResult> {
    try {
      switch (provider) {
        case 'openai': {
          const result = await openaiProvider.generateImage(prompt, options as ImageGenerationOptions)
          if (result) {
            return {
              success: true,
              imageUrl: result.url,
              provider: 'openai',
              cost: 0.04 // DALL-E 3 standard cost
            }
          }
          return { success: false, error: 'No image generated', provider: 'openai' }
        }

        case 'replicate': {
          const imageUrl = await replicateProvider.generateImage(
            prompt,
            options as ReplicateImageOptions
          )
          if (imageUrl) {
            // Ensure we return a plain serializable object
            return {
              success: true,
              imageUrl: String(imageUrl), // Ensure it's a plain string
              provider: 'replicate',
              cost: replicateProvider.getEstimatedCost('sdxlLightning')
            }
          }
          return { success: false, error: 'No image generated', provider: 'replicate' }
        }

        case 'local':
        default:
          return { success: false, error: 'Use ComfyUI for local generation', provider: 'local' }
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Generation failed',
        provider
      }
    }
  }

  /**
   * Convert image to code using vision model
   */
  async imageToCode(
    imageBase64: string,
    provider: CodeProvider = 'openai',
    options?: VisionToCodeOptions | AnthropicCodeOptions
  ): Promise<GenerationResult> {
    try {
      switch (provider) {
        case 'openai': {
          const code = await openaiProvider.visionToCode(imageBase64, undefined, options as VisionToCodeOptions)
          return {
            success: true,
            code,
            provider: 'openai',
            cost: 0.03
          }
        }

        case 'anthropic': {
          const code = await anthropicProvider.visionToCode(imageBase64, options as AnthropicCodeOptions)
          return {
            success: true,
            code,
            provider: 'anthropic',
            cost: 0.025 // Claude Sonnet vision cost estimate
          }
        }

        case 'local':
        default:
          return { success: false, error: 'Local vision not available', provider: 'local' }
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Code generation failed',
        provider
      }
    }
  }

  /**
   * Analyze design and get suggestions
   */
  async analyzeDesign(imageBase64: string): Promise<{
    success: boolean
    analysis?: string
    suggestions?: string[]
    error?: string
  }> {
    try {
      if (!apiKeyManager.hasKey('openai')) {
        return { success: false, error: 'OpenAI API key required for analysis' }
      }

      const result = await openaiProvider.analyzeDesign(imageBase64)
      return {
        success: true,
        analysis: result.analysis,
        suggestions: result.suggestions
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Analysis failed'
      }
    }
  }

  /**
   * Extract UI components from an image
   */
  async extractComponents(
    imageBase64: string,
    dimensions?: { width: number; height: number }
  ): Promise<{
    success: boolean
    components?: GeneratedComponent[]
    error?: string
    cost?: number
  }> {
    try {
      if (!apiKeyManager.hasKey('openai')) {
        return { success: false, error: 'OpenAI API key required for component extraction' }
      }

      const components = await openaiProvider.visionToComponents(imageBase64, dimensions)
      return {
        success: true,
        components: components as GeneratedComponent[],
        cost: 0.03 // GPT-4o vision cost estimate
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Component extraction failed'
      }
    }
  }

  /**
   * Run full generation pipeline
   */
  async runPipeline(
    prompt: string,
    config: PipelineConfig,
    onProgress?: (step: PipelineStep) => void
  ): Promise<{
    success: boolean
    imageUrl?: string
    code?: string
    analysis?: { text: string; suggestions: string[] }
    components?: GeneratedComponent[]
    totalCost: number
    steps: PipelineStep[]
  }> {
    const steps: PipelineStep[] = []
    let totalCost = 0
    let imageUrl: string | undefined
    let code: string | undefined
    let analysis: { text: string; suggestions: string[] } | undefined
    let components: GeneratedComponent[] | undefined

    // Step 1: Generate Image
    if (config.generateImage) {
      const step: PipelineStep = {
        id: 'image',
        name: 'Generate UI Mockup',
        status: 'running'
      }
      steps.push(step)
      onProgress?.(step)

      const imageResult = await this.generateImage(prompt, config.imageProvider)
      step.result = imageResult

      if (imageResult.success) {
        step.status = 'completed'
        imageUrl = imageResult.imageUrl
        totalCost += imageResult.cost || 0
      } else {
        step.status = 'failed'
        step.error = imageResult.error
      }
      onProgress?.(step)
    }

    // Step 2: Analyze Design (optional)
    if (config.analyzeDesign && imageUrl) {
      const step: PipelineStep = {
        id: 'analyze',
        name: 'Analyze Design',
        status: 'running'
      }
      steps.push(step)
      onProgress?.(step)

      // Fetch image and convert to base64
      try {
        const imageResponse = await fetch(imageUrl)
        const imageBuffer = await imageResponse.arrayBuffer()
        const base64 = Buffer.from(imageBuffer).toString('base64')

        const analysisResult = await this.analyzeDesign(base64)

        if (analysisResult.success) {
          step.status = 'completed'
          analysis = {
            text: analysisResult.analysis!,
            suggestions: analysisResult.suggestions!
          }
          totalCost += 0.02 // Approximate GPT-4V cost
        } else {
          step.status = 'failed'
          step.error = analysisResult.error
        }
      } catch (error) {
        step.status = 'failed'
        step.error = error instanceof Error ? error.message : 'Analysis failed'
      }
      onProgress?.(step)
    }

    // Step 2.5: Extract Components (if enabled)
    if (config.extractComponents && imageUrl) {
      const step: PipelineStep = {
        id: 'extract',
        name: 'Extract Components',
        status: 'running'
      }
      steps.push(step)
      onProgress?.(step)

      try {
        // Fetch image and convert to base64
        const imageResponse = await fetch(imageUrl)
        const imageBuffer = await imageResponse.arrayBuffer()
        const base64 = Buffer.from(imageBuffer).toString('base64')

        const extractResult = await this.extractComponents(base64)

        if (extractResult.success && extractResult.components) {
          step.status = 'completed'
          components = extractResult.components
          totalCost += extractResult.cost || 0
        } else {
          step.status = 'failed'
          step.error = extractResult.error
        }
      } catch (error) {
        step.status = 'failed'
        step.error = error instanceof Error ? error.message : 'Component extraction failed'
      }
      onProgress?.(step)
    }

    // Step 3: Generate Code
    if (config.generateCode && imageUrl) {
      const step: PipelineStep = {
        id: 'code',
        name: 'Generate Code',
        status: 'running'
      }
      steps.push(step)
      onProgress?.(step)

      try {
        // Fetch image and convert to base64
        const imageResponse = await fetch(imageUrl)
        const imageBuffer = await imageResponse.arrayBuffer()
        const base64 = Buffer.from(imageBuffer).toString('base64')

        const codeResult = await this.imageToCode(base64, config.codeProvider)
        step.result = codeResult

        if (codeResult.success) {
          step.status = 'completed'
          code = codeResult.code
          totalCost += codeResult.cost || 0
        } else {
          step.status = 'failed'
          step.error = codeResult.error
        }
      } catch (error) {
        step.status = 'failed'
        step.error = error instanceof Error ? error.message : 'Code generation failed'
      }
      onProgress?.(step)
    }

    const allSucceeded = steps.every(s => s.status === 'completed')

    return {
      success: allSucceeded,
      imageUrl,
      code,
      analysis,
      components,
      totalCost,
      steps
    }
  }

  /**
   * Get estimated cost for pipeline
   */
  estimatePipelineCost(config: PipelineConfig): number {
    let cost = 0

    if (config.generateImage) {
      if (config.imageProvider === 'openai') cost += 0.04
      else if (config.imageProvider === 'replicate') cost += 0.004
    }

    if (config.analyzeDesign && config.imageProvider !== 'local') {
      cost += 0.02
    }

    if (config.extractComponents && config.imageProvider !== 'local') {
      cost += 0.03
    }

    if (config.generateCode) {
      if (config.codeProvider === 'openai') cost += 0.03
      else if (config.codeProvider === 'anthropic') cost += 0.025
    }

    return cost
  }
}

export const cloudAIService = new CloudAIService()
export { apiKeyManager, openaiProvider, replicateProvider, anthropicProvider, REPLICATE_MODELS }
