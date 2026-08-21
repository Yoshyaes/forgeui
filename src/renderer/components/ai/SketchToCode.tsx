import { FC, useState } from 'react'
import { Camera, Code, Loader2, Copy, Check, RefreshCw, AlertCircle } from 'lucide-react'
import { useCanvasStore } from '../../stores'

type CodeFormat = 'react' | 'html' | 'vue'

const formatOptions: { value: CodeFormat; label: string }[] = [
  { value: 'react', label: 'React + Tailwind' },
  { value: 'html', label: 'HTML + Tailwind' },
  { value: 'vue', label: 'Vue 3 + Tailwind' },
]

export const SketchToCode: FC = () => {
  const [screenshot, setScreenshot] = useState<string | null>(null)
  const [generatedCode, setGeneratedCode] = useState<string | null>(null)
  const [isCapturing, setIsCapturing] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [codeFormat, setCodeFormat] = useState<CodeFormat>('react')
  const [additionalContext, setAdditionalContext] = useState('')

  const { canvasInstance } = useCanvasStore()

  const captureCanvas = async () => {
    if (!canvasInstance) {
      setError('Canvas not initialized')
      return
    }

    setIsCapturing(true)
    setError(null)

    try {
      // Get the canvas element from Fabric.js
      const fabricCanvas = canvasInstance

      // Export to data URL
      const dataUrl = fabricCanvas.toDataURL({
        format: 'png',
        quality: 1,
        multiplier: 1,
      })

      setScreenshot(dataUrl)
      setGeneratedCode(null)
    } catch (err) {
      setError('Failed to capture canvas')
      console.error('Canvas capture error:', err)
    } finally {
      setIsCapturing(false)
    }
  }

  const generateCode = async () => {
    if (!screenshot) {
      setError('Please capture the canvas first')
      return
    }

    setIsGenerating(true)
    setError(null)

    try {
      // Extract base64 from data URL
      const base64 = screenshot.split(',')[1]

      const result = await window.forgeAPI?.cloud.imageToCode(base64, 'openai', {
        codeFormat,
        maxTokens: 4096,
        temperature: 0.7,
      })

      if (result?.success && result.code) {
        setGeneratedCode(result.code)
      } else {
        setError(result?.error || 'Failed to generate code')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code generation failed')
    } finally {
      setIsGenerating(false)
    }
  }

  const copyCode = async () => {
    if (!generatedCode) return

    try {
      await navigator.clipboard.writeText(generatedCode)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Failed to copy to clipboard')
    }
  }

  const reset = () => {
    setScreenshot(null)
    setGeneratedCode(null)
    setError(null)
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-2 border-b border-neutral-700 flex items-center gap-2">
        <Code size={14} className="text-blue-400" />
        <span className="text-xs text-neutral-300">Sketch to Code</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Step 1: Capture */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-neutral-300">
            Step 1: Capture your design
          </label>

          <button
            onClick={captureCanvas}
            disabled={isCapturing || isGenerating}
            className="w-full py-2 bg-neutral-800 hover:bg-neutral-700 disabled:bg-neutral-800 disabled:text-neutral-500 rounded text-sm text-white flex items-center justify-center gap-2 transition-colors"
          >
            {isCapturing ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Capturing...
              </>
            ) : (
              <>
                <Camera size={14} />
                Capture Canvas
              </>
            )}
          </button>

          {screenshot && (
            <div className="relative rounded overflow-hidden bg-neutral-800">
              <img
                src={screenshot}
                alt="Canvas screenshot"
                className="w-full h-auto max-h-40 object-contain"
              />
              <button
                onClick={reset}
                className="absolute top-1 right-1 p-1 bg-neutral-900/80 hover:bg-neutral-800 rounded text-neutral-400 hover:text-white"
                title="Clear"
              >
                <RefreshCw size={12} />
              </button>
            </div>
          )}
        </div>

        {/* Step 2: Options */}
        {screenshot && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-neutral-300">
              Step 2: Choose output format
            </label>

            <div className="flex gap-1">
              {formatOptions.map(option => (
                <button
                  key={option.value}
                  onClick={() => setCodeFormat(option.value)}
                  disabled={isGenerating}
                  className={`flex-1 py-1.5 px-2 rounded text-xs transition-colors ${
                    codeFormat === option.value
                      ? 'bg-blue-600 text-white'
                      : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                  } disabled:opacity-50`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <textarea
              value={additionalContext}
              onChange={(e) => setAdditionalContext(e.target.value)}
              placeholder="Additional context (optional): 'This is a login form', 'Use dark theme colors'..."
              disabled={isGenerating}
              rows={2}
              className="w-full bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 disabled:opacity-50 resize-none"
            />
          </div>
        )}

        {/* Step 3: Generate */}
        {screenshot && (
          <div className="space-y-2">
            <label className="block text-xs font-medium text-neutral-300">
              Step 3: Generate code
            </label>

            <button
              onClick={generateCode}
              disabled={isGenerating || !screenshot}
              className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:from-neutral-700 disabled:to-neutral-700 disabled:text-neutral-500 rounded text-white text-sm font-medium flex items-center justify-center gap-2 transition-all"
            >
              {isGenerating ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Generating with GPT-4 Vision...
                </>
              ) : (
                <>
                  <Code size={14} />
                  Generate Code (~$0.03)
                </>
              )}
            </button>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="p-2 bg-red-900/50 border border-red-700 rounded text-red-200 text-xs flex items-center gap-2">
            <AlertCircle size={14} />
            {error}
          </div>
        )}

        {/* Generated Code */}
        {generatedCode && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-neutral-300">
                Generated Code
              </label>
              <button
                onClick={copyCode}
                className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300"
              >
                {copied ? (
                  <>
                    <Check size={12} />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy size={12} />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="bg-neutral-900 rounded border border-neutral-700 overflow-hidden">
              <pre className="p-3 text-xs text-neutral-300 overflow-x-auto max-h-96">
                <code>{generatedCode}</code>
              </pre>
            </div>
          </div>
        )}

        {/* Instructions when empty */}
        {!screenshot && !isCapturing && (
          <div className="p-3 bg-neutral-800/50 rounded border border-neutral-700">
            <h4 className="text-xs font-medium text-neutral-300 mb-2">How to use Sketch to Code</h4>
            <ol className="text-xs text-neutral-500 space-y-1.5 list-decimal list-inside">
              <li>Design your UI using the canvas tools or templates</li>
              <li>Click "Capture Canvas" to screenshot your design</li>
              <li>Choose your preferred code format</li>
              <li>Generate production-ready code with GPT-4 Vision</li>
            </ol>
            <div className="mt-3 p-2 bg-yellow-900/20 border border-yellow-800/50 rounded text-xs text-yellow-300">
              Requires OpenAI API key configured in Settings
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
