import OpenAI from 'openai'
import { apiKeyManager } from '../APIKeyManager'

export type GenerationMode = 'ui-design' | 'creative'

export interface ImageGenerationOptions {
  size?: '1024x1024' | '1792x1024' | '1024x1792'
  quality?: 'standard' | 'hd'
  style?: 'vivid' | 'natural'
  mode?: GenerationMode
}

export interface VisionToCodeOptions {
  maxTokens?: number
  temperature?: number
  codeFormat?: 'react' | 'html' | 'vue'
}

class OpenAIProvider {
  private client: OpenAI | null = null

  private getClient(): OpenAI {
    const apiKey = apiKeyManager.getKey('openai')
    if (!apiKey) {
      throw new Error('OpenAI API key not configured')
    }

    if (!this.client) {
      this.client = new OpenAI({ apiKey })
    }

    return this.client
  }

  async checkConnection(): Promise<{ connected: boolean; error?: string }> {
    try {
      const apiKey = apiKeyManager.getKey('openai')
      if (!apiKey) {
        return { connected: false, error: 'API key not configured' }
      }

      const client = this.getClient()
      // Simple API call to verify key works
      await client.models.list()
      return { connected: true }
    } catch (error) {
      this.client = null // Reset client on error
      return {
        connected: false,
        error: error instanceof Error ? error.message : 'Connection failed'
      }
    }
  }

  /**
   * Generate image using DALL-E 3
   * Mode determines whether UI-specific enhancements are applied
   */
  async generateImage(
    prompt: string,
    options: ImageGenerationOptions = {}
  ): Promise<{ url: string; revisedPrompt: string } | null> {
    try {
      const client = this.getClient()

      const {
        size = '1024x1024',
        quality = 'standard',
        style = 'vivid',
        mode = 'ui-design'
      } = options

      // Only enhance prompt for UI design mode
      let finalPrompt: string
      if (mode === 'creative') {
        // Creative mode: use prompt as-is, just add quality terms
        finalPrompt = prompt
      } else {
        // UI design mode: add UI-specific enhancements
        finalPrompt = `Professional UI design mockup: ${prompt}.
          High-fidelity prototype, clean modern design, professional quality,
          suitable for a design tool like Figma or Sketch.
          Clean layout, proper spacing, realistic UI elements.`
      }

      const response = await client.images.generate({
        model: 'dall-e-3',
        prompt: finalPrompt,
        n: 1,
        size,
        quality,
        style,
      })

      if (response.data[0]) {
        return {
          url: response.data[0].url!,
          revisedPrompt: response.data[0].revised_prompt || prompt
        }
      }

      return null
    } catch (error) {
      console.error('DALL-E generation failed:', error)
      throw error
    }
  }

  /**
   * Convert sketch/image to code using GPT-4 Vision
   */
  async visionToCode(
    imageBase64: string,
    additionalContext?: string,
    options: VisionToCodeOptions = {}
  ): Promise<string> {
    try {
      const client = this.getClient()

      const {
        maxTokens = 4096,
        temperature = 0.7,
        codeFormat = 'react'
      } = options

      const formatInstructions = {
        react: 'React component with Tailwind CSS classes',
        html: 'HTML with inline Tailwind CSS classes',
        vue: 'Vue 3 component with Tailwind CSS classes'
      }

      const systemPrompt = `You are an expert UI developer. Convert UI designs/sketches into clean, production-ready code.
Output only the code, no explanations. Use semantic HTML and follow best practices.
For styling, use Tailwind CSS utility classes.`

      const userPrompt = `Convert this UI design into a ${formatInstructions[codeFormat]}.

Requirements:
- Use Tailwind CSS for all styling
- Make it responsive
- Use semantic HTML elements
- Include proper accessibility attributes
- Keep the code clean and well-organized
${additionalContext ? `\nAdditional context: ${additionalContext}` : ''}

Output only the code, nothing else.`

      const response = await client.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              {
                type: 'image_url',
                image_url: {
                  url: `data:image/png;base64,${imageBase64}`,
                  detail: 'high'
                }
              },
              { type: 'text', text: userPrompt }
            ]
          }
        ],
        max_tokens: maxTokens,
        temperature,
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        throw new Error('No response from GPT-4 Vision')
      }

      // Clean up the response - remove markdown code blocks if present
      return this.extractCode(content)
    } catch (error) {
      console.error('Vision-to-code failed:', error)
      throw error
    }
  }

  /**
   * Extract UI components from an image using vision model
   */
  async visionToComponents(
    imageBase64: string,
    dimensions?: { width: number; height: number }
  ): Promise<Array<{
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
    children?: Array<unknown>
  }>> {
    try {
      const client = this.getClient()
      const { width = 1024, height = 768 } = dimensions || {}

      const systemPrompt = `You are a UI component analyzer. Extract all UI components from this design image.
For each component, output JSON with:
- type: button, input, card, text, heading, nav, header, footer, image, avatar, icon, container, divider
- x, y: position in pixels (0,0 is top-left, image is ${width}x${height})
- width, height: dimensions in pixels
- fill: background color as hex (e.g., "#3b82f6")
- stroke: border color as hex if visible
- text: any visible text content
- children: nested components if applicable

Output a JSON object with a "components" array. No explanations.`

      const response = await client.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              {
                type: 'image_url',
                image_url: {
                  url: `data:image/png;base64,${imageBase64}`,
                  detail: 'high'
                }
              },
              { type: 'text', text: 'Extract all UI components from this design.' }
            ]
          }
        ],
        max_tokens: 4096,
        temperature: 0.3,
        response_format: { type: 'json_object' }
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        return []
      }

      const parsed = JSON.parse(content)
      return parsed.components || parsed.elements || parsed.ui || []
    } catch (error) {
      console.error('Vision to components failed:', error)
      throw error
    }
  }

  /**
   * Analyze a UI design and provide suggestions
   */
  async analyzeDesign(
    imageBase64: string
  ): Promise<{ analysis: string; suggestions: string[] }> {
    try {
      const client = this.getClient()

      const response = await client.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          {
            role: 'system',
            content: `You are a senior UI/UX designer. Analyze designs and provide constructive feedback.
Output as JSON with "analysis" (string) and "suggestions" (array of strings) fields.`
          },
          {
            role: 'user',
            content: [
              {
                type: 'image_url',
                image_url: {
                  url: `data:image/png;base64,${imageBase64}`,
                  detail: 'high'
                }
              },
              {
                type: 'text',
                text: 'Analyze this UI design. Provide a brief analysis and specific suggestions for improvement.'
              }
            ]
          }
        ],
        max_tokens: 1000,
        temperature: 0.7,
        response_format: { type: 'json_object' }
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        throw new Error('No response from analysis')
      }

      return JSON.parse(content)
    } catch (error) {
      console.error('Design analysis failed:', error)
      throw error
    }
  }

  /**
   * Generate UI components from text description
   */
  async generateUICode(
    description: string,
    codeFormat: 'react' | 'html' = 'react'
  ): Promise<string> {
    try {
      const client = this.getClient()

      const formatInstructions = {
        react: 'a React functional component with Tailwind CSS',
        html: 'HTML with Tailwind CSS classes'
      }

      const response = await client.chat.completions.create({
        model: 'gpt-4o',
        messages: [
          {
            role: 'system',
            content: `You are an expert frontend developer. Generate clean, production-ready UI code.
Use Tailwind CSS for styling. Output only code, no explanations.`
          },
          {
            role: 'user',
            content: `Generate ${formatInstructions[codeFormat]} for: ${description}

Requirements:
- Modern, clean design
- Responsive layout
- Proper spacing and typography
- Accessible markup
- No placeholder images (use colored divs if needed)

Output only the code.`
          }
        ],
        max_tokens: 2048,
        temperature: 0.7,
      })

      const content = response.choices[0]?.message?.content
      return content ? this.extractCode(content) : ''
    } catch (error) {
      console.error('UI code generation failed:', error)
      throw error
    }
  }

  private extractCode(content: string): string {
    // Remove markdown code blocks
    const codeBlockMatch = content.match(/```(?:jsx?|tsx?|html|vue)?\n?([\s\S]*?)```/)
    if (codeBlockMatch) {
      return codeBlockMatch[1].trim()
    }
    return content.trim()
  }

  // Reset client (useful when API key changes)
  resetClient(): void {
    this.client = null
  }
}

export const openaiProvider = new OpenAIProvider()
