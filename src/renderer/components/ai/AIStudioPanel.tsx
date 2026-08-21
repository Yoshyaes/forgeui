import { FC, useState, useRef, useEffect } from 'react'
import { Send, AlertCircle, Smartphone, Tablet, Monitor, Trash2, Loader2 } from 'lucide-react'
import { useConnectionStore } from '../../stores'
import { UIRenderer } from '../canvas/renderers'
import { v4 as uuidv4 } from 'uuid'

type DeviceType = 'mobile' | 'tablet' | 'desktop'

interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'error'
  content: string
  timestamp: Date
}

const devicePresets: Record<DeviceType, { width: number; height: number; label: string }> = {
  mobile: { width: 375, height: 667, label: 'Mobile' },
  tablet: { width: 768, height: 1024, label: 'Tablet' },
  desktop: { width: 1440, height: 900, label: 'Desktop' },
}

export const AIStudioPanel: FC = () => {
  const [prompt, setPrompt] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [deviceType, setDeviceType] = useState<DeviceType>('desktop')
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const { ollamaConnected, ollamaModel } = useConnectionStore()

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const renderUIFromResponse = (response: string): number => {
    const device = devicePresets[deviceType]
    const createdIds = UIRenderer.parseAndRender(response, {
      createFrame: true,
      frameWidth: device.width,
      frameHeight: device.height,
      frameName: `${device.label} Frame`,
    })
    // Subtract 1 for the frame itself to get component count
    return Math.max(0, createdIds.length - 1)
  }

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating) return

    const userMessage: ChatMessage = {
      id: uuidv4(),
      role: 'user',
      content: prompt.trim(),
      timestamp: new Date(),
    }
    setMessages(prev => [...prev, userMessage])
    setPrompt('')
    setIsGenerating(true)

    try {
      const device = devicePresets[deviceType]
      const enhancedPrompt = `Create a ${device.label.toLowerCase()} UI design (${device.width}x${device.height}px) for: ${userMessage.content}`

      const response = await window.forgeAPI.ollama.generateUI(enhancedPrompt)

      const assistantMessage: ChatMessage = {
        id: uuidv4(),
        role: 'assistant',
        content: response,
        timestamp: new Date(),
      }
      setMessages(prev => [...prev, assistantMessage])

      const created = renderUIFromResponse(response)
      if (created > 0) {
        const successMessage: ChatMessage = {
          id: uuidv4(),
          role: 'assistant',
          content: `Created ${created} component${created > 1 ? 's' : ''} on the canvas.`,
          timestamp: new Date(),
        }
        setMessages(prev => [...prev, successMessage])
      }
    } catch (error) {
      const errorMessage: ChatMessage = {
        id: uuidv4(),
        role: 'error',
        content: error instanceof Error ? error.message : 'Failed to generate UI',
        timestamp: new Date(),
      }
      setMessages(prev => [...prev, errorMessage])
    } finally {
      setIsGenerating(false)
    }
  }

  const clearMessages = () => {
    setMessages([])
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header with device selector */}
      <div className="p-2 border-b border-neutral-700">
        <div className="flex items-center gap-1">
          {(['mobile', 'tablet', 'desktop'] as DeviceType[]).map(device => {
            const Icon = device === 'mobile' ? Smartphone : device === 'tablet' ? Tablet : Monitor
            return (
              <button
                key={device}
                onClick={() => setDeviceType(device)}
                className={`flex-1 py-1.5 px-2 rounded text-xs flex items-center justify-center gap-1 transition-colors ${
                  deviceType === device
                    ? 'bg-blue-600 text-white'
                    : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                }`}
              >
                <Icon size={14} />
                <span className="hidden sm:inline">{devicePresets[device].label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Connection status */}
      {!ollamaConnected && (
        <div className="mx-2 mt-2 p-2 bg-amber-900/50 border border-amber-700 rounded text-amber-200 text-xs flex items-center gap-2">
          <AlertCircle size={14} className="flex-shrink-0" />
          <span>Ollama not connected. Start Ollama to enable AI features.</span>
        </div>
      )}

      {ollamaConnected && ollamaModel && (
        <div className="mx-2 mt-2 px-2 py-1 bg-green-900/30 border border-green-800 rounded text-green-300 text-xs">
          Model: {ollamaModel}
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {messages.length === 0 ? (
          <div className="text-neutral-500 text-sm text-center py-8">
            <p className="mb-2">Describe the UI you want to create</p>
            <p className="text-xs text-neutral-600">
              Example: "A login form with email, password fields and a submit button"
            </p>
          </div>
        ) : (
          <>
            {messages.map(msg => (
              <div
                key={msg.id}
                className={`p-2 rounded text-sm ${
                  msg.role === 'user'
                    ? 'bg-blue-900/50 text-blue-100 ml-4'
                    : msg.role === 'error'
                    ? 'bg-red-900/50 text-red-200'
                    : 'bg-neutral-800 text-neutral-200 mr-4'
                }`}
              >
                <pre className="whitespace-pre-wrap font-sans text-xs overflow-x-auto">{msg.content}</pre>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </>
        )}

        {isGenerating && (
          <div className="bg-neutral-800 text-neutral-400 p-2 rounded text-sm mr-4 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" />
            <span>Generating UI...</span>
          </div>
        )}
      </div>

      {/* Input area */}
      <div className="p-2 border-t border-neutral-700 space-y-2">
        {messages.length > 0 && (
          <button
            onClick={clearMessages}
            className="w-full py-1 text-xs text-neutral-500 hover:text-neutral-300 flex items-center justify-center gap-1"
          >
            <Trash2 size={12} />
            Clear chat
          </button>
        )}
        <div className="flex gap-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleGenerate()
              }
            }}
            placeholder="Describe your UI..."
            disabled={isGenerating || !ollamaConnected}
            rows={2}
            className="flex-1 bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 disabled:opacity-50 resize-none"
          />
          <button
            onClick={handleGenerate}
            disabled={isGenerating || !prompt.trim() || !ollamaConnected}
            className="p-2 bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-700 disabled:text-neutral-500 rounded text-white transition-colors self-end"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}
