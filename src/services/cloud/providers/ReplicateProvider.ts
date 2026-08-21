import Replicate from 'replicate'
import { apiKeyManager } from '../APIKeyManager'

export type GenerationMode = 'ui-design' | 'creative'

export interface ReplicateImageOptions {
  width?: number
  height?: number
  numInferenceSteps?: number
  guidanceScale?: number
  negativePrompt?: string
  scheduler?: string
  mode?: GenerationMode
}

// Available models on Replicate for UI generation
export const REPLICATE_MODELS = {
  // SDXL base - good quality, fast
  sdxl: 'stability-ai/sdxl:39ed52f2a78e934b3ba6e2a89f5b1c712de7dfea535525255b1aa35c5565e08b',
  // SDXL Lightning - very fast
  sdxlLightning: 'bytedance/sdxl-lightning-4step:5f24084160c9089501c1b3545d9be3c27883ae2239b6f412990e82d4a6210f8f',
  // Flux - high quality alternative
  flux: 'black-forest-labs/flux-schnell',
  // Playground v2.5 - good for aesthetics
  playground: 'playgroundai/playground-v2.5-1024px-aesthetic:a45f82a1382bed5c7aeb861dac7c7d191b0fdf74d8d57c4a0e6ed7d4d0bf7d24',
} as const

class ReplicateProvider {
  private client: Replicate | null = null

  private getClient(): Replicate {
    const apiKey = apiKeyManager.getKey('replicate')
    if (!apiKey) {
      throw new Error('Replicate API key not configured')
    }

    if (!this.client) {
      this.client = new Replicate({ auth: apiKey })
    }

    return this.client
  }

  async checkConnection(): Promise<{ connected: boolean; error?: string }> {
    try {
      const apiKey = apiKeyManager.getKey('replicate')
      if (!apiKey) {
        return { connected: false, error: 'API key not configured' }
      }

      // Try to get account info to verify key
      const client = this.getClient()
      await client.models.get('stability-ai', 'sdxl')
      return { connected: true }
    } catch (error) {
      this.client = null
      return {
        connected: false,
        error: error instanceof Error ? error.message : 'Connection failed'
      }
    }
  }

  /**
   * Generate image using Stable Diffusion
   * Mode determines whether UI-specific enhancements are applied
   */
  async generateImage(
    prompt: string,
    options: ReplicateImageOptions = {},
    model: keyof typeof REPLICATE_MODELS = 'sdxlLightning'
  ): Promise<string | null> {
    try {
      const client = this.getClient()

      const {
        width = 1024,
        height = 1024,
        numInferenceSteps = 4,
        guidanceScale = 1.5,
        negativePrompt = 'blurry, low quality, watermark',
        scheduler = 'K_EULER',
        mode = 'ui-design'
      } = options

      // Only enhance prompt for UI design mode
      let finalPrompt: string
      if (mode === 'creative') {
        // Creative mode: use prompt as-is
        finalPrompt = prompt
      } else {
        // UI design mode: add UI-specific enhancements
        finalPrompt = `${prompt}, UI design mockup, high fidelity prototype,
          professional web design, clean modern aesthetic, dribbble style,
          figma quality, 8k resolution, detailed, sharp focus`
      }

      const modelId = REPLICATE_MODELS[model]

      // Different models have different input schemas
      let input: Record<string, unknown>

      if (model === 'sdxlLightning') {
        input = {
          prompt: finalPrompt,
          negative_prompt: negativePrompt,
          width,
          height,
          num_inference_steps: 4, // Lightning is optimized for 4 steps
          scheduler: 'K_EULER',
        }
      } else if (model === 'flux') {
        input = {
          prompt: finalPrompt,
          aspect_ratio: width > height ? '16:9' : height > width ? '9:16' : '1:1',
          num_outputs: 1,
        }
      } else {
        input = {
          prompt: finalPrompt,
          negative_prompt: negativePrompt,
          width,
          height,
          num_inference_steps: numInferenceSteps,
          guidance_scale: guidanceScale,
          scheduler,
        }
      }

      const output = await client.run(modelId as `${string}/${string}:${string}`, { input })

      console.log('[ReplicateProvider] Raw output type:', typeof output)
      console.log('[ReplicateProvider] Raw output:', output)

      // Helper to extract URL from FileOutput object
      // The Replicate SDK returns FileOutput objects with a url getter
      const extractUrl = (item: unknown): string | null => {
        if (!item) return null

        // If it's already a string URL, return it
        if (typeof item === 'string') {
          // Validate it looks like a URL
          if (item.startsWith('http://') || item.startsWith('https://')) {
            return item
          }
          return null
        }

        // If it's a FileOutput object with url property
        if (typeof item === 'object' && item !== null) {
          const obj = item as Record<string, unknown>

          // Try to get the url - it might be a getter
          const url = obj.url
          if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
            return url
          }

          // Try href as fallback
          const href = obj.href
          if (typeof href === 'string' && (href.startsWith('http://') || href.startsWith('https://'))) {
            return href
          }

          // Try toString() as last resort
          const str = String(item)
          if (str.startsWith('http://') || str.startsWith('https://')) {
            return str
          }
        }

        return null
      }

      // Handle different output formats
      // Replicate can return arrays, strings, or FileOutput objects
      if (Array.isArray(output) && output.length > 0) {
        const url = extractUrl(output[0])
        if (url) return url
      } else {
        const url = extractUrl(output)
        if (url) return url
      }

      console.error('[ReplicateProvider] Could not extract URL from output:', output)
      return null
    } catch (error) {
      console.error('Replicate generation failed:', error)
      throw error
    }
  }

  /**
   * Generate multiple variations
   */
  async generateVariations(
    prompt: string,
    count: number = 4,
    options: ReplicateImageOptions = {}
  ): Promise<string[]> {
    const results: string[] = []

    // Generate in parallel for speed
    const promises = Array(count).fill(null).map(() =>
      this.generateImage(prompt, options)
    )

    const outputs = await Promise.allSettled(promises)

    for (const result of outputs) {
      if (result.status === 'fulfilled' && result.value) {
        results.push(result.value)
      }
    }

    return results
  }

  /**
   * Generate with specific LoRA for UI design
   * Note: This requires a custom model or fine-tuned version
   */
  async generateWithUILoRA(
    prompt: string,
    options: ReplicateImageOptions = {}
  ): Promise<string | null> {
    // Use SDXL with UI-optimized prompt engineering
    const uiPrompt = `${prompt},
      ui design, ux design, web interface, app interface,
      clean layout, modern design, minimalist, professional,
      high contrast, readable typography, proper spacing,
      design system, component library style`

    return this.generateImage(uiPrompt, {
      ...options,
      negativePrompt: 'blurry, low quality, watermark, realistic photo, 3d render, cluttered, messy, amateur'
    }, 'sdxl')
  }

  /**
   * Inpaint an image region using a mask
   * Uses Stability AI's inpainting model on Replicate
   * @param imageBase64 Base64 encoded source image (with or without data URL prefix)
   * @param maskBase64 Base64 encoded mask (white = areas to edit, black = preserve)
   * @param prompt Description of what to generate in the masked area
   * @param options Additional options
   * @returns URL to the generated image, or null on failure
   */
  async inpaint(
    imageBase64: string,
    maskBase64: string,
    prompt: string,
    options: {
      negativePrompt?: string
      numInferenceSteps?: number
      guidanceScale?: number
    } = {}
  ): Promise<string | null> {
    try {
      const client = this.getClient()

      const {
        negativePrompt = 'blurry, low quality, distorted, artifacts',
        numInferenceSteps = 25,
        guidanceScale = 7.5,
      } = options

      // Ensure proper data URL format for the API
      const imageDataUrl = imageBase64.startsWith('data:')
        ? imageBase64
        : `data:image/png;base64,${imageBase64}`

      const maskDataUrl = maskBase64.startsWith('data:')
        ? maskBase64
        : `data:image/png;base64,${maskBase64}`

      // Use the SDXL inpainting model
      const modelId = 'stability-ai/stable-diffusion-inpainting:95b7223104132402a9ae91cc677285bc5eb997834bd2349fa486f53910fd68b3'

      const input = {
        image: imageDataUrl,
        mask: maskDataUrl,
        prompt: prompt,
        negative_prompt: negativePrompt,
        num_inference_steps: numInferenceSteps,
        guidance_scale: guidanceScale,
      }

      console.log('[ReplicateProvider] Running inpainting...')
      const output = await client.run(modelId as `${string}/${string}:${string}`, { input })

      // Extract URL from output
      const extractUrl = (item: unknown): string | null => {
        if (!item) return null
        if (typeof item === 'string' && (item.startsWith('http://') || item.startsWith('https://'))) {
          return item
        }
        if (typeof item === 'object' && item !== null) {
          const obj = item as Record<string, unknown>
          const url = obj.url
          if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
            return url
          }
          const str = String(item)
          if (str.startsWith('http://') || str.startsWith('https://')) {
            return str
          }
        }
        return null
      }

      if (Array.isArray(output) && output.length > 0) {
        const url = extractUrl(output[0])
        if (url) return url
      } else {
        const url = extractUrl(output)
        if (url) return url
      }

      console.error('[ReplicateProvider] Could not extract URL from inpainting output:', output)
      return null
    } catch (error) {
      console.error('[ReplicateProvider] Inpainting failed:', error)
      throw error
    }
  }

  /**
   * Edit an entire image (img2img style) without a mask
   * @param imageBase64 Base64 encoded source image
   * @param prompt Description of the desired changes
   * @param options Additional options (strength controls how much to change)
   * @returns URL to the generated image, or null on failure
   */
  async editImage(
    imageBase64: string,
    prompt: string,
    options: {
      negativePrompt?: string
      strength?: number // 0.0-1.0, how much to change (default 0.75)
      numInferenceSteps?: number
      guidanceScale?: number
    } = {}
  ): Promise<string | null> {
    try {
      const client = this.getClient()

      const {
        negativePrompt = 'blurry, low quality, distorted, artifacts',
        strength = 0.75,
        numInferenceSteps = 25,
        guidanceScale = 7.5,
      } = options

      // Ensure proper data URL format
      const imageDataUrl = imageBase64.startsWith('data:')
        ? imageBase64
        : `data:image/png;base64,${imageBase64}`

      // Use SDXL img2img model
      const modelId = 'stability-ai/sdxl:39ed52f2a78e934b3ba6e2a89f5b1c712de7dfea535525255b1aa35c5565e08b'

      const input = {
        image: imageDataUrl,
        prompt: prompt,
        negative_prompt: negativePrompt,
        prompt_strength: strength,
        num_inference_steps: numInferenceSteps,
        guidance_scale: guidanceScale,
      }

      console.log('[ReplicateProvider] Running img2img...')
      const output = await client.run(modelId as `${string}/${string}:${string}`, { input })

      // Extract URL from output
      const extractUrl = (item: unknown): string | null => {
        if (!item) return null
        if (typeof item === 'string' && (item.startsWith('http://') || item.startsWith('https://'))) {
          return item
        }
        if (typeof item === 'object' && item !== null) {
          const obj = item as Record<string, unknown>
          const url = obj.url
          if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
            return url
          }
          const str = String(item)
          if (str.startsWith('http://') || str.startsWith('https://')) {
            return str
          }
        }
        return null
      }

      if (Array.isArray(output) && output.length > 0) {
        const url = extractUrl(output[0])
        if (url) return url
      } else {
        const url = extractUrl(output)
        if (url) return url
      }

      console.error('[ReplicateProvider] Could not extract URL from img2img output:', output)
      return null
    } catch (error) {
      console.error('[ReplicateProvider] img2img failed:', error)
      throw error
    }
  }

  /**
   * Get estimated cost for generation
   */
  getEstimatedCost(model: keyof typeof REPLICATE_MODELS | 'inpaint' | 'img2img'): number {
    // Approximate costs per generation (as of 2024)
    const costs: Record<keyof typeof REPLICATE_MODELS | 'inpaint' | 'img2img', number> = {
      sdxl: 0.0023,
      sdxlLightning: 0.0012,
      flux: 0.003,
      playground: 0.0023,
      inpaint: 0.003,
      img2img: 0.0023,
    }
    return costs[model]
  }

  resetClient(): void {
    this.client = null
  }
}

export const replicateProvider = new ReplicateProvider()
