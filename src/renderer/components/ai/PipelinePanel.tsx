import { FC, useState, useEffect, useRef } from 'react'
import { Sparkles, Loader2, Check, X, DollarSign, Image, Code, Lightbulb, Play, Settings2, Download, Plus, Layers, Zap, TrendingUp } from 'lucide-react'
import { useCanvasStore, useProjectStore } from '../../stores'
import { useAIHistoryStore } from '../../stores/aiHistoryStore'
import { v4 as uuidv4 } from 'uuid'
import type { PipelineConfig, PipelineStep, PipelineResult } from '../../types/global'
import { UIRenderer } from '../canvas/renderers/UIRenderer'

type ImageProvider = 'openai' | 'replicate' | 'local'
type CodeProvider = 'openai' | 'anthropic' | 'local'
type QualityModeV2 = 'instant' | 'fast' | 'balanced' | 'quality' | 'maximum'

// V2 quality mode metadata
const QUALITY_MODE_INFO: Record<QualityModeV2, { label: string; description: string; badge?: string }> = {
  instant: { label: 'Instant', description: '2-3s, basic preview' },
  fast: { label: 'Fast', description: '8-12s, FLUX Schnell' },
  balanced: { label: 'Balanced', description: '30-45s, DPM + PAG', badge: 'Recommended' },
  quality: { label: 'Quality', description: '60-90s, Multi-pass', badge: 'Best' },
  maximum: { label: 'Maximum', description: '3-5min, 4x upscale' },
}

const providerLabels: Record<string, { name: string; cost: string }> = {
  openai: { name: 'OpenAI (DALL-E 3)', cost: '~$0.04' },
  replicate: { name: 'Replicate (SDXL)', cost: '~$0.004' },
  local: { name: 'Local (ComfyUI)', cost: 'Free' },
  'openai-code': { name: 'OpenAI (GPT-4 Vision)', cost: '~$0.03' },
  'anthropic-code': { name: 'Anthropic (Claude)', cost: '~$0.025' },
  'local-code': { name: 'Local (Ollama)', cost: 'Free' },
}

const StepIndicator: FC<{ step: PipelineStep }> = ({ step }) => {
  const statusColors = {
    pending: 'bg-neutral-700 text-neutral-400',
    running: 'bg-blue-600 text-white animate-pulse',
    completed: 'bg-green-600 text-white',
    failed: 'bg-red-600 text-white',
  }

  const statusIcons = {
    pending: <div className="w-2 h-2 rounded-full bg-current" />,
    running: <Loader2 size={12} className="animate-spin" />,
    completed: <Check size={12} />,
    failed: <X size={12} />,
  }

  return (
    <div className={`flex items-center gap-2 px-2 py-1.5 rounded ${statusColors[step.status]}`}>
      {statusIcons[step.status]}
      <span className="text-xs font-medium">{step.name}</span>
    </div>
  )
}

export const PipelinePanel: FC = () => {
  const [prompt, setPrompt] = useState('')
  const [config, setConfig] = useState<PipelineConfig>({
    imageProvider: 'replicate',
    codeProvider: 'openai',
    generateImage: true,
    generateCode: true,
    analyzeDesign: false,
    extractComponents: false,
  })
  const [qualityMode, setQualityMode] = useState<QualityModeV2>('balanced')
  const [useV2Generation, setUseV2Generation] = useState(true)
  // Literal prompt by default: do not silently append UI-design keywords. The user opts in
  // by unchecking "exact prompt" below.
  const [useExactPrompt, setUseExactPrompt] = useState(true)
  const [v2FeatureSupport, setV2FeatureSupport] = useState<{ pag: boolean; gligen: boolean; ultimateUpscale: boolean; flux: boolean } | null>(null)
  const [availableProviders, setAvailableProviders] = useState<{ image: string[]; code: string[] }>({
    image: ['local'],
    code: ['local'],
  })
  const [isRunning, setIsRunning] = useState(false)
  const [steps, setSteps] = useState<PipelineStep[]>([])
  const [result, setResult] = useState<PipelineResult | null>(null)
  const [estimatedCost, setEstimatedCost] = useState(0)
  const [showSettings, setShowSettings] = useState(false)

  const { addObject } = useCanvasStore()
  const { currentProject, markDirty } = useProjectStore()
  const { addPipelineRun, linkToCanvasObject } = useAIHistoryStore()
  const lastPipelineRunIdRef = useRef<string | null>(null)

  useEffect(() => {
    loadAvailableProviders()
  }, [])

  // Load V2 feature support when local provider is selected
  useEffect(() => {
    if (config.imageProvider === 'local') {
      loadV2FeatureSupport()
    }
  }, [config.imageProvider])

  const loadV2FeatureSupport = async () => {
    try {
      const support = await window.forgeAPI?.comfyui.getV2FeatureSupport()
      if (support) {
        setV2FeatureSupport(support)
      }
    } catch (error) {
      console.warn('Failed to load V2 feature support:', error)
    }
  }

  useEffect(() => {
    updateCostEstimate()
  }, [config])

  useEffect(() => {
    // Listen for pipeline progress
    const cleanup = window.forgeAPI?.onPipelineProgress((step) => {
      setSteps(prev => {
        const existing = prev.findIndex(s => s.id === step.id)
        if (existing >= 0) {
          const updated = [...prev]
          updated[existing] = step
          return updated
        }
        return [...prev, step]
      })
    })

    return () => cleanup?.()
  }, [])

  const loadAvailableProviders = async () => {
    try {
      const providers = await window.forgeAPI?.cloud.getAvailableProviders()
      if (providers) {
        setAvailableProviders(providers as { image: string[]; code: string[] })
        // Auto-select best available provider
        if (providers.image.includes('replicate')) {
          setConfig(prev => ({ ...prev, imageProvider: 'replicate' as ImageProvider }))
        } else if (providers.image.includes('openai')) {
          setConfig(prev => ({ ...prev, imageProvider: 'openai' as ImageProvider }))
        }
      }
    } catch (error) {
      console.error('Failed to load providers:', error)
    }
  }

  const updateCostEstimate = async () => {
    try {
      const cost = await window.forgeAPI?.cloud.estimateCost(config)
      setEstimatedCost(cost || 0)
    } catch {
      setEstimatedCost(0)
    }
  }

  const runPipeline = async () => {
    if (!prompt.trim() || isRunning) return

    setIsRunning(true)
    setSteps([])
    setResult(null)
    lastPipelineRunIdRef.current = null

    try {
      let pipelineResult: PipelineResult | undefined

      // Use V2 generation for local provider when enabled
      if (config.imageProvider === 'local' && useV2Generation && config.generateImage) {
        // Add step for V2 generation
        setSteps([{ id: 'v2-gen', name: `V2 ${QUALITY_MODE_INFO[qualityMode].label} Generation`, status: 'running' }])

        const imageUrl = await window.forgeAPI?.comfyui.generateV2(
          prompt,
          '', // negative prompt handled by V2 internally
          qualityMode,
          { width: 1024, height: 1024, exactPrompt: useExactPrompt }
        )

        setSteps(prev => prev.map(s => s.id === 'v2-gen' ? { ...s, status: imageUrl ? 'completed' : 'failed' } : s))

        if (imageUrl) {
          // Build result object
          pipelineResult = {
            imageUrl,
            steps: [{ id: 'v2-gen', name: `V2 ${QUALITY_MODE_INFO[qualityMode].label} Generation`, status: 'completed' }],
            totalCost: 0,
          }

          // If code generation is also enabled, run that separately
          if (config.generateCode) {
            setSteps(prev => [...prev, { id: 'code-gen', name: 'Code Generation', status: 'running' }])
            const codeResult = await window.forgeAPI?.cloud.runPipeline(prompt, {
              ...config,
              generateImage: false, // Skip image, we already have it
            })
            if (codeResult?.code) {
              pipelineResult.code = codeResult.code
              pipelineResult.steps.push({ id: 'code-gen', name: 'Code Generation', status: 'completed' })
            }
            setSteps(prev => prev.map(s => s.id === 'code-gen' ? { ...s, status: 'completed' } : s))
          }
        }
      } else {
        // Standard pipeline (non-V2)
        pipelineResult = await window.forgeAPI?.cloud.runPipeline(prompt, config)
      }

      console.log('[PipelinePanel] Pipeline result:', pipelineResult)
      console.log('[PipelinePanel] imageUrl:', pipelineResult?.imageUrl)
      console.log('[PipelinePanel] steps:', pipelineResult?.steps)
      if (pipelineResult) {
        setResult(pipelineResult)
        setSteps(pipelineResult.steps)

        // Auto-save pipeline run to project if one is open
        if (currentProject) {
          const runId = addPipelineRun({
            prompt,
            config: config as any,
            result: pipelineResult as any,
            linkedCanvasObjectIds: []
          })
          lastPipelineRunIdRef.current = runId
          markDirty()

          // Also persist to file immediately via IPC
          try {
            await window.forgeAPI?.project.saveAIOutput(currentProject.metadata.id, {
              type: 'pipeline',
              data: {
                id: runId,
                timestamp: new Date().toISOString(),
                prompt,
                config,
                result: pipelineResult,
                linkedCanvasObjectIds: []
              }
            })
          } catch (err) {
            console.warn('Failed to persist pipeline run:', err)
          }
        }
      }
    } catch (error) {
      console.error('Pipeline failed:', error)
    } finally {
      setIsRunning(false)
    }
  }

  const addImageToCanvas = async () => {
    if (!result?.imageUrl) return

    // Validate URL - must be a proper URL, not corrupted data
    const isValidUrl = (url: string) => {
      try {
        const parsed = new URL(url)
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'data:'
      } catch {
        return false
      }
    }

    if (!isValidUrl(result.imageUrl)) {
      console.error('Invalid image URL, cannot add to canvas:', result.imageUrl)
      return
    }

    // For cloud URLs, try to cache locally first to get a data URL
    let imageSrc = result.imageUrl
    if (result.imageUrl.startsWith('http') && window.forgeAPI?.gallery?.cacheImage) {
      try {
        const cacheResult = await window.forgeAPI.gallery.cacheImage(result.imageUrl, uuidv4())
        if (cacheResult?.localPath) {
          const imageData = await window.forgeAPI.gallery.getImageData(cacheResult.localPath)
          if (imageData?.dataUrl) {
            imageSrc = imageData.dataUrl
          }
        }
      } catch (err) {
        console.warn('Failed to cache pipeline image, using original URL:', err)
      }
    }

    const objectId = uuidv4()
    addObject({
      id: objectId,
      type: 'image',
      name: 'AI Generated UI',
      x: 100,
      y: 100,
      width: 1024,
      height: 768,
      rotation: 0,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      src: imageSrc,
    })

    // Link the canvas object to the pipeline run for tracking
    if (lastPipelineRunIdRef.current) {
      linkToCanvasObject(lastPipelineRunIdRef.current, objectId, 'pipeline')
    }
  }

  const addComponentsToCanvas = () => {
    if (!result?.components || result.components.length === 0) return
    UIRenderer.render(result.components, {
      createFrame: true,
      frameWidth: 1024,
      frameHeight: 768,
      frameName: 'AI Generated UI',
      offsetX: 100,
      offsetY: 100
    })
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-2 border-b border-neutral-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-purple-400" />
          <span className="text-xs text-neutral-300">AI Pipeline</span>
        </div>
        <button
          onClick={() => setShowSettings(!showSettings)}
          className={`p-1 rounded transition-colors ${showSettings ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-white'}`}
        >
          <Settings2 size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Settings Panel */}
        {showSettings && (
          <div className="p-3 border-b border-neutral-700 bg-neutral-800/50">
            <h4 className="text-xs font-medium text-neutral-300 mb-3">Pipeline Settings</h4>

            {/* Image Provider */}
            <div className="mb-3">
              <label className="block text-xs text-neutral-500 mb-1">Image Generation</label>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.generateImage}
                  onChange={(e) => setConfig(prev => ({ ...prev, generateImage: e.target.checked }))}
                  className="rounded"
                />
                <select
                  value={config.imageProvider}
                  onChange={(e) => setConfig(prev => ({ ...prev, imageProvider: e.target.value as ImageProvider }))}
                  disabled={!config.generateImage}
                  className="flex-1 bg-neutral-900 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200 disabled:opacity-50"
                >
                  {availableProviders.image.map(p => (
                    <option key={p} value={p}>
                      {providerLabels[p]?.name || p} ({providerLabels[p]?.cost || '?'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* V2 Quality Mode (Local Only) */}
            {config.imageProvider === 'local' && config.generateImage && (
              <div className="mb-3 p-2 bg-purple-900/20 border border-purple-700/50 rounded">
                <div className="flex items-center justify-between mb-2">
                  <label className="flex items-center gap-1.5 text-xs text-purple-300">
                    <TrendingUp size={12} />
                    V2 Enhanced Generation
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-neutral-400">
                    <input
                      type="checkbox"
                      checked={useV2Generation}
                      onChange={(e) => setUseV2Generation(e.target.checked)}
                      className="rounded"
                    />
                    Enable
                  </label>
                </div>
                {useV2Generation && (
                  <>
                    <select
                      value={qualityMode}
                      onChange={(e) => setQualityMode(e.target.value as QualityModeV2)}
                      className="w-full bg-neutral-900 border border-purple-600/50 rounded px-2 py-1.5 text-xs text-neutral-200"
                    >
                      {(Object.keys(QUALITY_MODE_INFO) as QualityModeV2[]).map(mode => (
                        <option key={mode} value={mode}>
                          {QUALITY_MODE_INFO[mode].label} - {QUALITY_MODE_INFO[mode].description}
                        </option>
                      ))}
                    </select>
                    {QUALITY_MODE_INFO[qualityMode].badge && (
                      <div className="mt-1 text-[10px] text-purple-400">
                        {QUALITY_MODE_INFO[qualityMode].badge} for UI design
                      </div>
                    )}
                    {/* Feature support indicators */}
                    {v2FeatureSupport && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {v2FeatureSupport.pag && (
                          <span className="px-1.5 py-0.5 bg-green-900/50 text-green-300 rounded text-[10px]">PAG</span>
                        )}
                        {v2FeatureSupport.flux && (
                          <span className="px-1.5 py-0.5 bg-blue-900/50 text-blue-300 rounded text-[10px]">FLUX</span>
                        )}
                        {v2FeatureSupport.ultimateUpscale && (
                          <span className="px-1.5 py-0.5 bg-yellow-900/50 text-yellow-300 rounded text-[10px]">Tiled Upscale</span>
                        )}
                      </div>
                    )}
                    {/* Exact prompt toggle */}
                    <div className="mt-2 pt-2 border-t border-purple-700/30">
                      <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useExactPrompt}
                          onChange={(e) => setUseExactPrompt(e.target.checked)}
                          className="rounded"
                        />
                        <span>Use exact prompt (no enhancements)</span>
                      </label>
                      <p className="mt-1 text-[10px] text-neutral-500">
                        Sends your prompt verbatim without UI-specific keywords
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Code Provider */}
            <div className="mb-3">
              <label className="block text-xs text-neutral-500 mb-1">Code Generation</label>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.generateCode}
                  onChange={(e) => setConfig(prev => ({ ...prev, generateCode: e.target.checked }))}
                  className="rounded"
                />
                <select
                  value={config.codeProvider}
                  onChange={(e) => setConfig(prev => ({ ...prev, codeProvider: e.target.value as CodeProvider }))}
                  disabled={!config.generateCode}
                  className="flex-1 bg-neutral-900 border border-neutral-600 rounded px-2 py-1 text-xs text-neutral-200 disabled:opacity-50"
                >
                  {availableProviders.code.map(p => (
                    <option key={p} value={p}>
                      {providerLabels[`${p}-code`]?.name || providerLabels[p]?.name || p} ({providerLabels[`${p}-code`]?.cost || providerLabels[p]?.cost || '?'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Design Analysis */}
            <div className="mb-2">
              <label className="flex items-center gap-2 text-xs text-neutral-400">
                <input
                  type="checkbox"
                  checked={config.analyzeDesign}
                  onChange={(e) => setConfig(prev => ({ ...prev, analyzeDesign: e.target.checked }))}
                  className="rounded"
                />
                Analyze design & get suggestions
              </label>
            </div>

            {/* Extract Components */}
            <div className="mb-2">
              <label className="flex items-center gap-2 text-xs text-neutral-400">
                <input
                  type="checkbox"
                  checked={config.extractComponents}
                  onChange={(e) => setConfig(prev => ({ ...prev, extractComponents: e.target.checked }))}
                  className="rounded"
                />
                Extract editable components (~$0.03)
              </label>
            </div>
          </div>
        )}

        {/* Prompt Input */}
        <div className="p-3">
          <label className="block text-xs text-neutral-400 mb-1">Design Prompt</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the UI you want to generate... (e.g., 'A modern dashboard with sidebar navigation, user stats cards, and a line chart showing weekly activity')"
            disabled={isRunning}
            rows={4}
            className="w-full bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500 disabled:opacity-50 resize-none"
          />
        </div>

        {/* Cost Estimate */}
        <div className="px-3 pb-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-500">Estimated cost:</span>
            <span className={`font-medium ${estimatedCost > 0 ? 'text-yellow-400' : 'text-green-400'}`}>
              <DollarSign size={10} className="inline" />
              {estimatedCost > 0 ? estimatedCost.toFixed(3) : 'Free (local)'}
            </span>
          </div>
        </div>

        {/* Run Button */}
        <div className="px-3 pb-3">
          <button
            onClick={runPipeline}
            disabled={isRunning || !prompt.trim()}
            className="w-full py-2.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 disabled:from-neutral-700 disabled:to-neutral-700 disabled:text-neutral-500 rounded text-white text-sm font-medium flex items-center justify-center gap-2 transition-all"
          >
            {isRunning ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Running Pipeline...
              </>
            ) : (
              <>
                <Play size={16} />
                Generate UI
              </>
            )}
          </button>
        </div>

        {/* Progress Steps */}
        {steps.length > 0 && (
          <div className="px-3 pb-3">
            <label className="block text-xs text-neutral-400 mb-2">Pipeline Progress</label>
            <div className="space-y-2">
              {steps.map((step) => (
                <StepIndicator key={step.id} step={step} />
              ))}
            </div>
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="px-3 pb-3">
            {/* Generated Image */}
            {result.imageUrl && (
              <div className="mb-3">
                <label className="block text-xs text-neutral-400 mb-2 flex items-center gap-1">
                  <Image size={12} />
                  Generated Mockup
                </label>
                <div className="relative rounded overflow-hidden bg-neutral-800 group">
                  <img
                    src={result.imageUrl}
                    alt="Generated UI"
                    className="w-full h-auto"
                    onError={(e) => {
                      console.error('[PipelinePanel] Image failed to load:', result.imageUrl)
                      e.currentTarget.style.display = 'none'
                    }}
                    onLoad={() => console.log('[PipelinePanel] Image loaded successfully')}
                  />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                    <a
                      href={result.imageUrl}
                      download="ui-mockup.png"
                      className="p-2 bg-neutral-800 hover:bg-neutral-700 rounded text-white"
                      title="Download"
                    >
                      <Download size={16} />
                    </a>
                    <button
                      onClick={addImageToCanvas}
                      className="p-2 bg-purple-600 hover:bg-purple-500 rounded text-white"
                      title="Add to canvas as image"
                    >
                      <Plus size={16} />
                    </button>
                    {result.components && result.components.length > 0 && (
                      <button
                        onClick={addComponentsToCanvas}
                        className="p-2 bg-green-600 hover:bg-green-500 rounded text-white"
                        title="Add as editable components"
                      >
                        <Layers size={16} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Design Analysis */}
            {result.analysis && (
              <div className="mb-3">
                <label className="block text-xs text-neutral-400 mb-2 flex items-center gap-1">
                  <Lightbulb size={12} />
                  Design Analysis
                </label>
                <div className="p-2 bg-neutral-800 rounded text-xs text-neutral-300">
                  <p className="mb-2">{result.analysis.text}</p>
                  {result.analysis.suggestions.length > 0 && (
                    <div>
                      <span className="text-neutral-500">Suggestions:</span>
                      <ul className="mt-1 space-y-1">
                        {result.analysis.suggestions.map((s, i) => (
                          <li key={i} className="text-blue-300">- {s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Extracted Components */}
            {result.components && result.components.length > 0 && (
              <div className="mb-3">
                <label className="block text-xs text-neutral-400 mb-2 flex items-center gap-1">
                  <Layers size={12} />
                  Extracted Components ({result.components.length})
                </label>
                <div className="p-2 bg-neutral-800 rounded text-xs text-neutral-300">
                  <div className="flex flex-wrap gap-1">
                    {result.components.slice(0, 10).map((comp, i) => (
                      <span key={i} className="px-2 py-0.5 bg-neutral-700 rounded text-neutral-400">
                        {comp.type}
                      </span>
                    ))}
                    {result.components.length > 10 && (
                      <span className="px-2 py-0.5 text-neutral-500">
                        +{result.components.length - 10} more
                      </span>
                    )}
                  </div>
                  <button
                    onClick={addComponentsToCanvas}
                    className="mt-2 w-full py-1.5 bg-green-600 hover:bg-green-500 rounded text-white text-xs font-medium flex items-center justify-center gap-1"
                  >
                    <Layers size={12} />
                    Add to Canvas as Editable Components
                  </button>
                </div>
              </div>
            )}

            {/* Generated Code */}
            {result.code && (
              <div className="mb-3">
                <label className="block text-xs text-neutral-400 mb-2 flex items-center gap-1">
                  <Code size={12} />
                  Generated Code
                </label>
                <div className="bg-neutral-900 rounded border border-neutral-700 overflow-hidden">
                  <pre className="p-3 text-xs text-neutral-300 overflow-x-auto max-h-64">
                    <code>{result.code}</code>
                  </pre>
                  <div className="border-t border-neutral-700 p-2 flex justify-end">
                    <button
                      onClick={() => navigator.clipboard.writeText(result.code || '')}
                      className="text-xs text-blue-400 hover:text-blue-300"
                    >
                      Copy to clipboard
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Total Cost */}
            <div className="flex items-center justify-between text-xs p-2 bg-neutral-800 rounded">
              <span className="text-neutral-400">Total cost:</span>
              <span className="font-medium text-yellow-400">
                ${result.totalCost.toFixed(4)}
              </span>
            </div>
          </div>
        )}

        {/* Tips when empty */}
        {!isRunning && !result && (
          <div className="px-3 pb-3">
            <div className="p-3 bg-neutral-800/50 rounded border border-neutral-700">
              <h4 className="text-xs font-medium text-neutral-300 mb-2">AI Pipeline Features</h4>
              <ul className="text-xs text-neutral-500 space-y-1">
                <li className="flex items-center gap-2">
                  <Image size={10} className="text-purple-400" />
                  Generate high-quality UI mockups with DALL-E 3 or Replicate
                </li>
                <li className="flex items-center gap-2">
                  <Lightbulb size={10} className="text-yellow-400" />
                  Get AI-powered design analysis and suggestions
                </li>
                <li className="flex items-center gap-2">
                  <Code size={10} className="text-blue-400" />
                  Convert designs to production React + Tailwind code
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
