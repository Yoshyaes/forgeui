import Anthropic from '@anthropic-ai/sdk'
import { apiKeyManager } from '../APIKeyManager'
import { CameraMove } from '../../comfyui/CameraControlWorkflow'

export interface AnthropicCodeOptions {
  codeFormat?: 'react' | 'html' | 'vue'
  maxTokens?: number
  temperature?: number
}

export interface DirectorShot {
  prompt: string
  cameraMoves: CameraMove[]
}

const VALID_CAMERA_MOVES: ReadonlySet<CameraMove> = new Set([
  'truck-left', 'truck-right', 'pan-left', 'pan-right', 'tilt-up', 'tilt-down',
  'zoom-in', 'zoom-out', 'orbit-left', 'orbit-right',
])

/**
 * Parse and validate Claude's shot-list JSON response. Exported standalone so the
 * parsing/validation logic is testable without mocking the Anthropic client.
 */
export function parseShotList(rawText: string, expectedCount: number): DirectorShot[] {
  const jsonMatch = rawText.match(/```(?:json)?\n?([\s\S]*?)```/) || [null, rawText]
  const jsonText = (jsonMatch[1] ?? rawText).trim()

  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('Director could not parse a shot list from Claude\'s response')
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Director received an empty or invalid shot list from Claude')
  }

  const shots: DirectorShot[] = parsed
    .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null && typeof (s as any).prompt === 'string' && (s as any).prompt.trim().length > 0)
    .map(s => {
      const rawMoves = Array.isArray(s.cameraMoves) ? s.cameraMoves : []
      const cameraMoves = rawMoves
        .filter((m): m is CameraMove => typeof m === 'string' && VALID_CAMERA_MOVES.has(m as CameraMove))
        .slice(0, 2)
      return { prompt: (s.prompt as string).trim(), cameraMoves }
    })

  if (shots.length === 0) {
    throw new Error('Director received a shot list with no valid shots')
  }

  return shots.slice(0, expectedCount)
}

class AnthropicProvider {
  private client: Anthropic | null = null

  private getClient(): Anthropic {
    const apiKey = apiKeyManager.getKey('anthropic')
    if (!apiKey) {
      throw new Error('Anthropic API key not configured')
    }

    if (!this.client) {
      this.client = new Anthropic({ apiKey })
    }

    return this.client
  }

  /**
   * Check if the API key is valid
   */
  async checkConnection(): Promise<{ connected: boolean; error?: string }> {
    try {
      const apiKey = apiKeyManager.getKey('anthropic')
      if (!apiKey) {
        return { connected: false, error: 'API key not configured' }
      }

      // Make a minimal request to check the key
      const client = this.getClient()
      await client.messages.create({
        model: 'claude-3-haiku-20240307',
        max_tokens: 10,
        messages: [{ role: 'user', content: 'Hi' }]
      })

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
   * Generate code from a design description
   */
  async generateUICode(
    description: string,
    options: AnthropicCodeOptions = {}
  ): Promise<string> {
    const { codeFormat = 'react', maxTokens = 4096, temperature = 0.7 } = options

    const formatInstructions = {
      react: 'React component with TypeScript and Tailwind CSS classes',
      html: 'HTML with inline Tailwind CSS classes',
      vue: 'Vue 3 component with TypeScript and Tailwind CSS classes'
    }

    const client = this.getClient()

    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: maxTokens,
      temperature,
      messages: [
        {
          role: 'user',
          content: `You are a UI developer. Generate a ${formatInstructions[codeFormat]} based on this description:

${description}

Requirements:
- Use modern, clean design patterns
- Make it responsive
- Use semantic HTML
- Include hover states and transitions
- Use a professional color scheme
- Output ONLY the code, no explanations`
        }
      ]
    })

    const textContent = response.content.find(block => block.type === 'text')
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from Claude')
    }

    // Extract code from markdown code blocks if present
    const codeMatch = textContent.text.match(/```(?:tsx?|jsx?|html|vue)?\n([\s\S]*?)```/)
    return codeMatch ? codeMatch[1].trim() : textContent.text.trim()
  }

  /**
   * Analyze a design and provide feedback
   */
  async analyzeDesign(
    imageBase64: string
  ): Promise<{ analysis: string; suggestions: string[] }> {
    const client = this.getClient()

    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 2048,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: imageBase64
              }
            },
            {
              type: 'text',
              text: `Analyze this UI design and provide:
1. A brief analysis of the design (layout, colors, typography, spacing)
2. 3-5 specific suggestions for improvement

Format your response as JSON:
{
  "analysis": "Your analysis here",
  "suggestions": ["suggestion 1", "suggestion 2", ...]
}`
            }
          ]
        }
      ]
    })

    const textContent = response.content.find(block => block.type === 'text')
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from Claude')
    }

    try {
      const parsed = JSON.parse(textContent.text)
      return {
        analysis: parsed.analysis || 'Unable to analyze',
        suggestions: parsed.suggestions || []
      }
    } catch {
      return {
        analysis: textContent.text,
        suggestions: []
      }
    }
  }

  /**
   * Convert image to code using Claude's vision
   */
  async visionToCode(
    imageBase64: string,
    options: AnthropicCodeOptions = {}
  ): Promise<string> {
    const { codeFormat = 'react', maxTokens = 4096, temperature = 0.7 } = options

    const formatInstructions = {
      react: 'React component with TypeScript and Tailwind CSS',
      html: 'HTML with Tailwind CSS classes',
      vue: 'Vue 3 component with TypeScript and Tailwind CSS'
    }

    const client = this.getClient()

    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: maxTokens,
      temperature,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: imageBase64
              }
            },
            {
              type: 'text',
              text: `Convert this UI design into production-ready ${formatInstructions[codeFormat]}.

Requirements:
- Recreate the exact layout and styling
- Use semantic HTML elements
- Make it responsive
- Include hover states and transitions
- Match colors and spacing as closely as possible
- Output ONLY the code, no explanations`
            }
          ]
        }
      ]
    })

    const textContent = response.content.find(block => block.type === 'text')
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from Claude')
    }

    // Extract code from markdown code blocks if present
    const codeMatch = textContent.text.match(/```(?:tsx?|jsx?|html|vue)?\n([\s\S]*?)```/)
    return codeMatch ? codeMatch[1].trim() : textContent.text.trim()
  }

  /**
   * Break a single concept into a shot list for Director mode — ForgeUI's equivalent
   * of Higgsfield's Cinema Studio "AI Director". Each shot gets a self-contained visual
   * prompt (the video model has no memory of prior shots) plus up to 2 camera moves
   * from the set CameraControlWorkflow.ts actually supports.
   */
  async generateVideoShotList(concept: string, shotCount: number): Promise<DirectorShot[]> {
    const clampedCount = Math.max(2, Math.min(6, Math.round(shotCount)))
    const client = this.getClient()

    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1536,
      temperature: 0.8,
      messages: [
        {
          role: 'user',
          content: `You are a film director breaking a concept into a shot list for a short AI-generated video sequence made of ${clampedCount} short clips, each generated independently by a text-to-video model with NO memory of the other shots.

Concept: "${concept}"

For each of the ${clampedCount} shots, write:
- "prompt": a vivid, fully self-contained visual description. Since the model has no memory between shots, re-describe the subject/character/setting in each prompt using consistent wording so the sequence reads as one continuous scene, and describe how it progresses from the previous shot.
- "cameraMoves": 0 to 2 moves chosen ONLY from this exact list: truck-left, truck-right, pan-left, pan-right, tilt-up, tilt-down, zoom-in, zoom-out, orbit-left, orbit-right

Respond with ONLY a JSON array, no other text:
[{"prompt": "...", "cameraMoves": ["zoom-in"]}, ...]`,
        },
      ],
    })

    const textContent = response.content.find(block => block.type === 'text')
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from Claude')
    }

    return parseShotList(textContent.text, clampedCount)
  }

  /**
   * Reset the client (e.g., when API key changes)
   */
  resetClient(): void {
    this.client = null
  }
}

export const anthropicProvider = new AnthropicProvider()
