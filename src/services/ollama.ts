import { BrowserWindow } from 'electron'

const OLLAMA_BASE_URL = 'http://localhost:11434'
const DEFAULT_MODEL = 'qwen2.5:7b'

interface OllamaGenerateOptions {
  model?: string
  temperature?: number
  maxTokens?: number
  stream?: boolean
}

interface OllamaResponse {
  model: string
  response: string
  done: boolean
}

export class OllamaService {
  private mainWindow: BrowserWindow | null = null

  setMainWindow(window: BrowserWindow) {
    this.mainWindow = window
  }

  async checkConnection(): Promise<{ connected: boolean; model: string | null }> {
    try {
      const response = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      })

      if (!response.ok) {
        return { connected: false, model: null }
      }

      const data = await response.json()
      const models = data.models || []
      
      // Check if our default model is available
      const hasDefaultModel = models.some((m: { name: string }) => 
        m.name.includes('qwen2.5-coder') || m.name.includes('qwen2.5')
      )

      const availableModel = hasDefaultModel 
        ? DEFAULT_MODEL 
        : models.length > 0 ? models[0].name : null

      return { connected: true, model: availableModel }
    } catch (error) {
      console.error('Ollama connection check failed:', error)
      return { connected: false, model: null }
    }
  }

  async listModels(): Promise<string[]> {
    try {
      const response = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      })

      if (!response.ok) {
        return []
      }

      const data = await response.json()
      return (data.models || []).map((m: { name: string }) => m.name)
    } catch (error) {
      console.error('Failed to list Ollama models:', error)
      return []
    }
  }

  async generate(prompt: string, options: OllamaGenerateOptions = {}): Promise<string> {
    const model = options.model || DEFAULT_MODEL
    const stream = options.stream !== false

    try {
      const response = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          stream,
          options: {
            temperature: options.temperature || 0.7,
            num_predict: options.maxTokens || 2048,
          },
        }),
      })

      if (!response.ok) {
        throw new Error(`Ollama API error: ${response.status}`)
      }

      if (stream && response.body) {
        return await this.handleStream(response.body)
      } else {
        const data: OllamaResponse = await response.json()
        return data.response
      }
    } catch (error) {
      console.error('Ollama generate failed:', error)
      throw error
    }
  }

  private async handleStream(body: ReadableStream<Uint8Array>): Promise<string> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let fullResponse = ''

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        const chunk = decoder.decode(value, { stream: true })
        const lines = chunk.split('\n').filter(line => line.trim())

        for (const line of lines) {
          try {
            const data: OllamaResponse = JSON.parse(line)
            fullResponse += data.response

            // Send chunk to renderer
            if (this.mainWindow && !this.mainWindow.isDestroyed()) {
              this.mainWindow.webContents.send('ai:stream', data.response)
            }

            if (data.done) {
              if (this.mainWindow && !this.mainWindow.isDestroyed()) {
                this.mainWindow.webContents.send('ai:complete')
              }
            }
          } catch {
            // Skip malformed JSON lines
          }
        }
      }
    } finally {
      reader.releaseLock()
    }

    return fullResponse
  }

  async generateUIFromPrompt(userPrompt: string, options: OllamaGenerateOptions = {}): Promise<string> {
    const systemPrompt = `You are a UI design assistant. Generate JSON that describes UI components based on the user's request.

Output ONLY valid JSON in this exact format:
{
  "components": [
    {
      "type": "rectangle" | "ellipse" | "text" | "frame",
      "name": "string",
      "x": number,
      "y": number,
      "width": number,
      "height": number,
      "fill": "#hexcolor",
      "stroke": "#hexcolor",
      "strokeWidth": number,
      "text": "string (only for text type)",
      "fontSize": number (only for text type)
    }
  ]
}

Guidelines:
- Position components logically (forms go vertical, buttons horizontal, etc.)
- Use appropriate sizes (buttons ~100x40, inputs ~200x36, headings larger)
- Use modern colors (#3b82f6 for primary, #10b981 for success, #ef4444 for danger)
- Include proper spacing between elements (16-24px gaps)
- Start positions from reasonable coordinates (100, 100) not (0, 0)

User request: ${userPrompt}

Respond with ONLY the JSON, no explanation or markdown.`

    return this.generate(systemPrompt, { ...options, temperature: 0.3 })
  }
}

export const ollamaService = new OllamaService()
