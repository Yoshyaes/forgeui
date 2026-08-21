import { FC, useState, useEffect, useCallback } from 'react'
import { Loader2, AlertCircle, Download, Plus, Sparkles, Layout, Smartphone, Monitor, Palette, Cloud, HardDrive, DollarSign, Wand2, PenTool, ChevronDown, ChevronUp, Unlock, Info, Zap, Scale, Crown, FastForward, Clock, Maximize2 } from 'lucide-react'
import { useConnectionStore, useCanvasStore, useGalleryStore } from '../../stores'
import type { ImageProvider as GalleryImageProvider, GenerationMode as GalleryGenerationMode, DeviceSize as GalleryDeviceSize } from '../../stores'
import type { LoraConfig, AdvancedGenerateOptions, QualityMode, GenerationProgress } from '../../types/global'
import { v4 as uuidv4 } from 'uuid'
import { UpscaleDialog, type UpscaleResult } from './UpscaleDialog'

type ImageProvider = 'comfyui' | 'openai' | 'replicate'
type GenerationMode = 'ui-design' | 'creative'

// Progress status messages for different nodes
const NODE_STATUS_MESSAGES: Record<string, string> = {
  'CheckpointLoaderSimple': 'Loading model...',
  'UNETLoader': 'Loading FLUX UNET...',
  'DualCLIPLoader': 'Loading CLIP encoders...',
  'VAELoader': 'Loading VAE...',
  'CLIPTextEncode': 'Encoding prompts...',
  'EmptyLatentImage': 'Creating latent image...',
  'EmptySD3LatentImage': 'Creating latent image...',
  'FluxGuidance': 'Applying guidance...',
  'KSampler': 'Sampling...',
  'VAEDecode': 'Decoding image...',
  'SaveImage': 'Saving image...',
  'ControlNetLoader': 'Loading ControlNet...',
  'IPAdapterModelLoader': 'Loading IP-Adapter...',
  'CLIPVisionLoader': 'Loading CLIP Vision...',
}

// Quality mode presets
const qualityModes: { id: QualityMode; name: string; description: string; estimatedTime: string; icon: typeof Zap }[] = [
  { id: 'preview', name: 'Preview', description: 'Instant previews', estimatedTime: '2-3s', icon: Zap },
  { id: 'fast', name: 'Fast', description: 'Quick generation', estimatedTime: '8-12s', icon: FastForward },
  { id: 'balanced', name: 'Balanced', description: 'Good balance', estimatedTime: '30-60s', icon: Scale },
  { id: 'quality', name: 'Quality', description: 'High quality', estimatedTime: '1-2min', icon: Sparkles },
  { id: 'maximum', name: 'Maximum', description: 'Best + upscale', estimatedTime: '2-4min', icon: Crown },
]

interface ProviderOption {
  id: ImageProvider
  name: string
  icon: typeof Cloud
  description: string
  costPerImage: number | null // null = free
  available: boolean
}

// UI Design prompt templates
const uiTemplates = [
  {
    id: 'landing',
    name: 'Landing Page',
    icon: Layout,
    prompt: 'modern landing page UI design, hero section with headline and CTA button, clean minimal layout, professional web design, high quality mockup, dribbble style, figma design',
    negative: 'blurry, low quality, text, watermark, logo',
  },
  {
    id: 'mobile-app',
    name: 'Mobile App',
    icon: Smartphone,
    prompt: 'mobile app UI design, iOS style interface, clean modern design, app screen mockup, professional UI/UX, minimal aesthetic, dribbble quality',
    negative: 'blurry, low quality, watermark, realistic photo',
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    icon: Monitor,
    prompt: 'admin dashboard UI design, data visualization, charts and graphs, dark mode interface, modern web application, SaaS dashboard, professional design',
    negative: 'blurry, low quality, watermark, text heavy',
  },
  {
    id: 'ecommerce',
    name: 'E-commerce',
    icon: Palette,
    prompt: 'e-commerce product page UI design, shopping cart interface, modern online store, clean product listing, professional web design mockup',
    negative: 'blurry, low quality, watermark, cluttered',
  },
]

type DeviceSize = 'mobile' | 'tablet' | 'desktop'

const deviceSizes: Record<DeviceSize, { width: number; height: number; label: string }> = {
  mobile: { width: 390, height: 844, label: 'Mobile (390x844)' },
  tablet: { width: 820, height: 1180, label: 'Tablet (820x1180)' },
  desktop: { width: 1440, height: 900, label: 'Desktop (1440x900)' },
}

export const ImageGenerator: FC = () => {
  const [prompt, setPrompt] = useState('')
  const [negativePrompt, setNegativePrompt] = useState('blurry, low quality, watermark')
  const [deviceSize, setDeviceSize] = useState<DeviceSize>('desktop')
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [generatedImages, setGeneratedImages] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selectedProvider, setSelectedProvider] = useState<ImageProvider>('comfyui')
  const [availableCloudProviders, setAvailableCloudProviders] = useState<{ image: string[]; code: string[] }>({ image: [], code: [] })
  const [generationMode, setGenerationMode] = useState<GenerationMode>('creative')

  // Advanced ComfyUI options
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [checkpoints, setCheckpoints] = useState<string[]>([])
  const [loras, setLoras] = useState<string[]>([])
  const [selectedCheckpoint, setSelectedCheckpoint] = useState<string>('')
  const [selectedLoras, setSelectedLoras] = useState<LoraConfig[]>([])
  const [steps, setSteps] = useState(20)
  const [cfg, setCfg] = useState(7)

  // Sampler / scheduler for checkpoint mode (lists discovered from ComfyUI at connect time)
  const [samplers, setSamplers] = useState<string[]>([])
  const [schedulers, setSchedulers] = useState<string[]>([])
  const [selectedSampler, setSelectedSampler] = useState('euler')
  const [selectedScheduler, setSelectedScheduler] = useState('normal')

  // Model type selection (checkpoint vs FLUX)
  const [modelType, setModelType] = useState<'checkpoint' | 'flux'>('checkpoint')
  const [fluxModel, setFluxModel] = useState<'flux-dev' | 'flux-schnell'>('flux-dev')
  const [fluxGuidance, setFluxGuidance] = useState(3.5)

  // Quality mode (FLUX support)
  const [qualityMode, setQualityMode] = useState<QualityMode>('balanced')
  const [fluxAvailable, setFluxAvailable] = useState(false)
  const [useQualityMode, setUseQualityMode] = useState(false)
  // Literal prompt by default: send exactly what the user typed. UI-design keywords are
  // only appended when the user explicitly opts in (and only in UI-design mode).
  const [useExactPrompt, setUseExactPrompt] = useState(true)

  // Progress tracking
  const [progress, setProgress] = useState<GenerationProgress | null>(null)
  const [elapsedTime, setElapsedTime] = useState(0)
  const [startTime, setStartTime] = useState<number | null>(null)

  // Upscale dialog state
  const [isUpscaleDialogOpen, setIsUpscaleDialogOpen] = useState(false)
  const [upscaleSourceUrl, setUpscaleSourceUrl] = useState<string>('')

  const { comfyuiConnected } = useConnectionStore()
  const { addObject } = useCanvasStore()
  const { addImage: addToGallery } = useGalleryStore()

  // Load available cloud providers on mount
  useEffect(() => {
    const loadProviders = async () => {
      try {
        const providers = await window.forgeAPI.cloud.getAvailableProviders()
        setAvailableCloudProviders(providers)
        // Auto-select first available cloud provider if ComfyUI isn't connected
        if (!comfyuiConnected && providers.image.length > 0) {
          setSelectedProvider(providers.image[0] as ImageProvider)
        }
      } catch (err) {
        console.error('Failed to load providers:', err)
      }
    }
    loadProviders()
  }, [comfyuiConnected])

  // Load ComfyUI models when connected
  useEffect(() => {
    const loadComfyUIModels = async () => {
      if (!comfyuiConnected) return

      try {
        const [ckpts, loraList, fluxSupport, samplerList, schedulerList] = await Promise.all([
          window.forgeAPI.comfyui.getCheckpoints(),
          window.forgeAPI.comfyui.getLoRAs(),
          window.forgeAPI.comfyui.hasFluxSupport(),
          window.forgeAPI.comfyui.getSamplers(),
          window.forgeAPI.comfyui.getSchedulers(),
        ])
        setCheckpoints(ckpts)
        setLoras(loraList)

        // Populate sampler/scheduler dropdowns; keep the current pick if ComfyUI still offers it.
        if (samplerList.length > 0) {
          setSamplers(samplerList)
          setSelectedSampler(prev => (samplerList.includes(prev) ? prev : samplerList[0]))
        }
        if (schedulerList.length > 0) {
          setSchedulers(schedulerList)
          setSelectedScheduler(prev => (schedulerList.includes(prev) ? prev : schedulerList[0]))
        }

        // Check if FLUX models are available
        const hasFluxModel = ckpts.some(c => c.toLowerCase().includes('flux'))
        setFluxAvailable(hasFluxModel || fluxSupport)
        if (hasFluxModel || fluxSupport) {
          setUseQualityMode(true)  // Enable quality mode by default if FLUX is available
        }

        // Set default checkpoint if available
        if (ckpts.length > 0 && !selectedCheckpoint) {
          // Prefer FLUX if available, otherwise SDXL-Lightning
          const flux = ckpts.find(c => c.toLowerCase().includes('flux'))
          const lightning = ckpts.find(c => c.toLowerCase().includes('lightning'))
          setSelectedCheckpoint(flux || lightning || ckpts[0])
        }
      } catch (err) {
        console.error('Failed to load ComfyUI models:', err)
      }
    }
    loadComfyUIModels()
  }, [comfyuiConnected])

  // Subscribe to ComfyUI progress events
  useEffect(() => {
    if (!window.forgeAPI?.comfyui?.onProgress) return

    const unsubscribe = window.forgeAPI.comfyui.onProgress((progressData: GenerationProgress) => {
      setProgress(progressData)
    })

    return () => {
      if (unsubscribe) unsubscribe()
    }
  }, [])

  // Elapsed time counter
  useEffect(() => {
    if (!isGenerating || !startTime) {
      return
    }

    const interval = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000))
    }, 1000)

    return () => clearInterval(interval)
  }, [isGenerating, startTime])

  // Format elapsed time as mm:ss
  const formatTime = useCallback((seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }, [])

  // Get human-readable status message
  const getStatusMessage = useCallback(() => {
    if (!progress) return 'Starting...'

    if (progress.status === 'queued') return 'Queued, waiting...'
    if (progress.status === 'error') return 'Error occurred'
    if (progress.status === 'completed') return 'Completed!'

    // Show step progress if available
    if (progress.currentStep !== undefined && progress.totalSteps !== undefined) {
      return `Sampling... (${progress.currentStep}/${progress.totalSteps})`
    }

    // Show node-specific message
    if (progress.currentNode) {
      return NODE_STATUS_MESSAGES[progress.currentNode] || `Processing ${progress.currentNode}...`
    }

    return 'Processing...'
  }, [progress])

  // Build provider options
  const providerOptions: ProviderOption[] = [
    {
      id: 'comfyui',
      name: 'ComfyUI (Local)',
      icon: HardDrive,
      description: 'Free, unlimited generations',
      costPerImage: null,
      available: comfyuiConnected,
    },
    {
      id: 'openai',
      name: 'DALL-E 3',
      icon: Cloud,
      description: 'Highest quality',
      costPerImage: 0.04,
      available: availableCloudProviders.image.includes('openai'),
    },
    {
      id: 'replicate',
      name: 'Replicate',
      icon: Cloud,
      description: 'Fast & affordable',
      costPerImage: 0.004,
      available: availableCloudProviders.image.includes('replicate'),
    },
  ]

  const hasAnyProvider = providerOptions.some(p => p.available)
  const currentProvider = providerOptions.find(p => p.id === selectedProvider)

  const applyTemplate = (templateId: string) => {
    const template = uiTemplates.find(t => t.id === templateId)
    if (template) {
      setSelectedTemplate(templateId)
      setPrompt(template.prompt)
      setNegativePrompt(template.negative)
    }
  }

  // Single source of truth for the prompt that will actually be sent to ComfyUI.
  // Enhancement (UI-design keywords) is OFF unless the user explicitly opts in AND is in
  // UI-design mode; everything else is sent verbatim. The preview below renders these exact
  // strings so there is never a hidden rewrite.
  const applyUiEnhancement = !useExactPrompt && generationMode === 'ui-design'
  const comfyFinalPrompt = applyUiEnhancement
    ? `${prompt}, UI design mockup, high fidelity prototype, professional design, 8k quality, trending on dribbble`
    : prompt

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating || !currentProvider?.available) return

    setIsGenerating(true)
    setError(null)
    setProgress(null)
    setElapsedTime(0)
    setStartTime(Date.now())

    try {
      const { width, height } = deviceSizes[deviceSize]

      let imageUrl: string | null = null

      if (selectedProvider === 'comfyui') {
        // Use local ComfyUI - send exactly what will be shown in the prompt preview.
        const comfyPrompt = comfyFinalPrompt

        if (!applyUiEnhancement) {
          console.log('[ImageGenerator] Sending prompt verbatim - no enhancements applied')
        } else {
          console.log('[ImageGenerator] Appending UI-design enhancement keywords to prompt')
        }

        // Check if we should use quality mode (FLUX-based generation)
        if (useQualityMode && !showAdvanced) {
          // Use the new quality mode system with FLUX support
          imageUrl = await window.forgeAPI.comfyui.generateWithQualityMode(
            comfyPrompt,
            negativePrompt,
            qualityMode,
            { width, height }
          )
        } else if (showAdvanced && modelType === 'flux') {
          // Use FLUX directly via advanced options
          // Get debug info first to help diagnose issues
          try {
            const debugInfo = await window.forgeAPI.comfyui.getDebugInfo()
            console.log('[ImageGenerator] ComfyUI Debug Info:', debugInfo)
          } catch (e) {
            console.log('[ImageGenerator] Could not get debug info:', e)
          }

          console.log('[ImageGenerator] Calling generateFlux with:', {
            model: fluxModel,
            guidance: fluxGuidance,
            width,
            height,
            steps: fluxModel === 'flux-schnell' ? 4 : 20,
          })
          try {
            imageUrl = await window.forgeAPI.comfyui.generateFlux(
              comfyPrompt,
              negativePrompt,
              {
                width,
                height,
                model: fluxModel,
                guidance: fluxGuidance,
                steps: fluxModel === 'flux-schnell' ? 4 : 20,
              }
            )
            console.log('[ImageGenerator] generateFlux returned:', imageUrl)

            // If generation failed, immediately get the error details
            if (!imageUrl) {
              const fluxError = await window.forgeAPI.comfyui.getLastFluxError()
              console.log('[ImageGenerator] FLUX generation returned null. Error:', fluxError)
            }
          } catch (fluxError) {
            console.error('[ImageGenerator] FLUX generation error:', fluxError)
            throw fluxError
          }
        } else {
          // Use checkpoint-based generation (advanced or simple)
          const useAdvanced = selectedCheckpoint || selectedLoras.length > 0

          if (useAdvanced) {
            const advancedOptions: AdvancedGenerateOptions = {
              width,
              height,
              steps,
              cfg,
              sampler: selectedSampler,
              scheduler: selectedScheduler,
              checkpoint: selectedCheckpoint || undefined,
              loras: selectedLoras.length > 0 ? selectedLoras : undefined,
            }
            imageUrl = await window.forgeAPI.comfyui.generateAdvanced(
              comfyPrompt,
              negativePrompt,
              advancedOptions
            )
          } else {
            imageUrl = await window.forgeAPI.comfyui.generateImage(
              comfyPrompt,
              negativePrompt,
              { width, height, steps: 8, cfg: 2.0 }
            )
          }
        }
      } else {
        // Use cloud provider (OpenAI or Replicate)
        // Pass raw prompt - provider handles mode-based enhancement
        const imageSize = deviceSize === 'mobile' ? '1024x1792' : deviceSize === 'tablet' ? '1024x1024' : '1792x1024'
        const options = {
          size: imageSize,
          quality: 'hd' as const,
          negativePrompt: negativePrompt,
          mode: generationMode,
        }
        const result = await window.forgeAPI.cloud.generateImage(
          prompt, // Send raw prompt - provider will enhance based on mode
          selectedProvider,
          options
        )

        if (result.success && result.imageUrl) {
          imageUrl = result.imageUrl
        } else {
          throw new Error(result.error || 'Generation failed')
        }
      }

      if (imageUrl) {
        setGeneratedImages(prev => [imageUrl!, ...prev])

        // Save to gallery
        const { width, height } = deviceSizes[deviceSize]
        const cost = selectedProvider === 'comfyui' ? null
          : selectedProvider === 'openai' ? 0.04
          : 0.004

        await addToGallery({
          prompt,
          negativePrompt,
          provider: selectedProvider as GalleryImageProvider,
          mode: generationMode as GalleryGenerationMode,
          deviceSize: deviceSize as GalleryDeviceSize,
          width,
          height,
          imageUrl,
          cost,
        })
      } else {
        // Build detailed error message based on context
        let errorMsg = 'Failed to generate image.'

        if (selectedProvider === 'comfyui') {
          const isFluxMode = (showAdvanced && modelType === 'flux') ||
            (useQualityMode && (qualityMode === 'fast' || qualityMode === 'balanced' || qualityMode === 'quality' || qualityMode === 'maximum'))

          // The ComfyUI service captures the real execution error (incl. CUDA OOM) for ALL
          // generation paths, not just FLUX. Always surface it so failures are never silent.
          let captured: string | null = null
          try {
            captured = await window.forgeAPI?.comfyui.getLastFluxError() ?? null
          } catch {
            captured = null
          }

          if (captured) {
            // Out-of-memory is the most common silent failure on 16GB cards when other GPU
            // apps (e.g. Ollama) are running — give an actionable hint rather than a raw trace.
            if (/out of memory|cuda|oom|alloc/i.test(captured)) {
              errorMsg = `Generation ran out of GPU memory (VRAM):\n${captured}\n\nFree VRAM and retry — close other GPU apps (e.g. Ollama), lower the resolution, or use a lighter quality mode.`
            } else {
              errorMsg = `ComfyUI generation failed:\n${captured}`
            }
            console.log('[ImageGenerator] Captured ComfyUI error:', captured)
          } else if (isFluxMode) {
            errorMsg = `FLUX generation failed. Possible causes:
• FLUX UNET not in models/unet/ folder (flux1-dev-fp8.safetensors)
• Missing CLIP models in models/clip/ (clip_l.safetensors, t5xxl_fp8_e4m3fn.safetensors)
• Missing VAE in models/vae/ (ae.safetensors)
• Check ComfyUI console for specific error`
          } else {
            errorMsg = 'ComfyUI generation failed. Possible causes:\n• Missing checkpoint model\n• Invalid workflow configuration\n• Check ComfyUI console for details'
          }
        }

        setError(errorMsg)
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error'

      // Provide more context based on error type
      if (errorMessage.includes('fetch') || errorMessage.includes('network')) {
        setError(`Connection error: Could not reach ${selectedProvider === 'comfyui' ? 'ComfyUI' : selectedProvider}. Is it running?`)
      } else if (errorMessage.includes('timeout')) {
        setError('Generation timed out. The model may be too slow or the request was too complex.')
      } else {
        setError(`Generation failed: ${errorMessage}`)
      }
    } finally {
      setIsGenerating(false)
      setStartTime(null)
      setProgress(null)
    }
  }

  const addImageToCanvas = async (imageUrl: string) => {
    const { width, height } = deviceSizes[deviceSize]

    // For ComfyUI URLs, convert to data URL to avoid CORS issues with canvas
    let finalSrc = imageUrl
    if (imageUrl.includes('127.0.0.1') || imageUrl.includes('localhost')) {
      try {
        const dataUrl = await window.forgeAPI?.comfyui.fetchImageAsDataUrl(imageUrl)
        if (dataUrl) {
          finalSrc = dataUrl
        }
      } catch (error) {
        console.error('Failed to fetch image as data URL:', error)
      }
    }

    addObject({
      id: uuidv4(),
      type: 'image',
      name: 'Generated UI',
      x: 100,
      y: 100,
      width,
      height,
      rotation: 0,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      src: finalSrc,
    })
  }

  const openUpscaleDialog = (imageUrl: string) => {
    setUpscaleSourceUrl(imageUrl)
    setIsUpscaleDialogOpen(true)
  }

  const handleUpscaleComplete = async (result: UpscaleResult) => {
    setGeneratedImages(prev => [result.url, ...prev])
    setIsUpscaleDialogOpen(false)

    // Save upscaled image to gallery with actual dimensions
    await addToGallery({
      prompt: prompt ? `${prompt} (${result.scale}x upscaled)` : `Upscaled image (${result.scale}x)`,
      negativePrompt: negativePrompt || '',
      provider: 'comfyui' as GalleryImageProvider,
      mode: generationMode as GalleryGenerationMode,
      deviceSize: deviceSize as GalleryDeviceSize,
      width: result.outputWidth,
      height: result.outputHeight,
      imageUrl: result.url,
      cost: null,
    })
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-2 border-b border-neutral-700 flex items-center gap-2">
        <Sparkles size={14} className="text-purple-400" />
        <span className="text-xs text-neutral-300 flex-1">AI Image Generator</span>
        <button
          onClick={() => {
            setUpscaleSourceUrl('')
            setIsUpscaleDialogOpen(true)
          }}
          className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700 transition-colors"
          title="Upscale an image from file"
        >
          <Maximize2 size={12} />
          Upscale File
        </button>
      </div>

      {/* Generation Mode Toggle */}
      <div className="p-2 border-b border-neutral-700">
        <label className="block text-xs text-neutral-400 mb-2">Generation Mode</label>
        <div className="flex gap-1">
          <button
            onClick={() => {
              setGenerationMode('creative')
              setSelectedTemplate(null)
              setNegativePrompt('blurry, low quality, watermark')
            }}
            disabled={isGenerating}
            className={`flex-1 py-2 px-3 rounded text-xs font-medium transition-colors flex items-center justify-center gap-2 ${
              generationMode === 'creative'
                ? 'bg-gradient-to-r from-pink-600 to-orange-500 text-white'
                : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
            } disabled:opacity-50`}
          >
            <Wand2 size={14} />
            Creative
          </button>
          <button
            onClick={() => {
              setGenerationMode('ui-design')
              setNegativePrompt('blurry, low quality, watermark, text, logo')
            }}
            disabled={isGenerating}
            className={`flex-1 py-2 px-3 rounded text-xs font-medium transition-colors flex items-center justify-center gap-2 ${
              generationMode === 'ui-design'
                ? 'bg-gradient-to-r from-purple-600 to-blue-500 text-white'
                : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
            } disabled:opacity-50`}
          >
            <PenTool size={14} />
            UI Design
          </button>
        </div>
        <p className="text-[10px] text-neutral-500 mt-1.5">
          {generationMode === 'creative'
            ? 'Generate any image - illustrations, characters, photos, art'
            : 'Generate UI mockups with design-specific enhancements'}
        </p>
      </div>

      {/* Provider selector */}
      <div className="p-2 border-b border-neutral-700">
        <label className="block text-xs text-neutral-400 mb-2">Image Provider</label>
        <div className="space-y-1.5">
          {providerOptions.map((provider) => {
            const Icon = provider.icon
            return (
              <button
                key={provider.id}
                onClick={() => provider.available && setSelectedProvider(provider.id)}
                disabled={!provider.available || isGenerating}
                className={`w-full p-2 rounded text-left transition-colors flex items-center gap-2 ${
                  selectedProvider === provider.id && provider.available
                    ? 'bg-purple-600/80 text-white border border-purple-500'
                    : provider.available
                    ? 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700 border border-transparent'
                    : 'bg-neutral-800/50 text-neutral-500 border border-transparent cursor-not-allowed'
                }`}
              >
                <Icon size={14} className={provider.available ? '' : 'opacity-50'} />
                <div className="flex-1">
                  <div className="text-xs font-medium flex items-center gap-2">
                    {provider.name}
                    {!provider.available && (
                      <span className="text-[10px] text-neutral-500">(No API key)</span>
                    )}
                  </div>
                  <div className="text-[10px] text-neutral-400">{provider.description}</div>
                </div>
                {provider.costPerImage !== null && provider.available && (
                  <div className="text-[10px] text-green-400 flex items-center gap-0.5">
                    <DollarSign size={10} />
                    {provider.costPerImage.toFixed(3)}
                  </div>
                )}
                {provider.costPerImage === null && provider.available && (
                  <span className="text-[10px] text-green-400">Free</span>
                )}
              </button>
            )
          })}
        </div>
        {!hasAnyProvider && (
          <div className="mt-2 p-2 bg-amber-900/50 border border-amber-700 rounded text-amber-200 text-xs flex items-center gap-2">
            <AlertCircle size={14} />
            <span>No providers available. Add API keys in Settings → Keys tab, or start ComfyUI locally.</span>
          </div>
        )}
      </div>

      {/* Quality Mode Selector - Only for ComfyUI */}
      {selectedProvider === 'comfyui' && comfyuiConnected && !showAdvanced && (
        <div className="p-2 border-b border-neutral-700">
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs text-neutral-400">Quality Mode</label>
            <button
              onClick={() => setUseQualityMode(!useQualityMode)}
              className={`text-[10px] px-2 py-0.5 rounded ${
                useQualityMode
                  ? 'bg-purple-600 text-white'
                  : 'bg-neutral-700 text-neutral-400'
              }`}
            >
              {useQualityMode ? 'Enabled' : 'Disabled'}
            </button>
          </div>
          {useQualityMode && (
            <>
              <div className="grid grid-cols-5 gap-1">
                {qualityModes.map((mode) => {
                  const Icon = mode.icon
                  return (
                    <button
                      key={mode.id}
                      onClick={() => setQualityMode(mode.id)}
                      disabled={isGenerating}
                      className={`p-1.5 rounded text-center transition-colors ${
                        qualityMode === mode.id
                          ? 'bg-purple-600 text-white'
                          : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                      } disabled:opacity-50`}
                      title={`${mode.description} (~${mode.estimatedTime})`}
                    >
                      <Icon size={14} className="mx-auto mb-0.5" />
                      <div className="text-[9px] font-medium truncate">{mode.name}</div>
                    </button>
                  )
                })}
              </div>
              <p className="text-[10px] text-neutral-500 mt-1.5">
                {qualityModes.find(m => m.id === qualityMode)?.description} (~{qualityModes.find(m => m.id === qualityMode)?.estimatedTime})
                {(qualityMode === 'fast' || qualityMode === 'balanced' || qualityMode === 'quality' || qualityMode === 'maximum') && (
                  <span className={`ml-1 ${fluxAvailable ? 'text-purple-400' : 'text-amber-400'}`}>
                    • {fluxAvailable ? 'Uses FLUX' : 'FLUX not installed'}
                  </span>
                )}
              </p>
            </>
          )}
        </div>
      )}

      {/* ComfyUI Advanced Options */}
      {selectedProvider === 'comfyui' && comfyuiConnected && (
        <div className="border-b border-neutral-700">
          <button
            onClick={() => {
              setShowAdvanced(!showAdvanced)
              if (!showAdvanced) {
                setUseQualityMode(false)  // Disable quality mode when using advanced
              }
            }}
            className="w-full p-2 flex items-center justify-between text-xs text-neutral-400 hover:text-neutral-200 transition-colors"
          >
            <div className="flex items-center gap-2">
              <Unlock size={12} className="text-green-400" />
              <span>Advanced Model Options</span>
              <span className="text-[10px] text-green-400">(No restrictions)</span>
            </div>
            {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {showAdvanced && (
            <div className="px-2 pb-2 space-y-2">
              {/* Info box */}
              <div className="p-2 bg-green-900/30 border border-green-800 rounded text-xs text-green-300 flex items-start gap-2">
                <Info size={14} className="flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">Local generation has no content restrictions.</p>
                  <p className="text-green-400/80 mt-1">
                    The base FLUX/SDXL models were trained on filtered data, so they struggle with
                    some subjects and styles regardless of your prompt. To generate beyond those
                    limits, select a custom checkpoint/LoRA below — install them from civitai.com.
                  </p>
                </div>
              </div>

              {/* Model Type Toggle */}
              <div>
                <label className="block text-xs text-neutral-400 mb-1">Model Type</label>
                <div className="flex gap-1">
                  <button
                    onClick={() => setModelType('checkpoint')}
                    disabled={isGenerating}
                    className={`flex-1 py-1.5 px-3 rounded text-xs font-medium transition-colors ${
                      modelType === 'checkpoint'
                        ? 'bg-purple-600 text-white'
                        : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                    } disabled:opacity-50`}
                  >
                    Checkpoint
                  </button>
                  <button
                    onClick={() => setModelType('flux')}
                    disabled={isGenerating || !fluxAvailable}
                    className={`flex-1 py-1.5 px-3 rounded text-xs font-medium transition-colors ${
                      modelType === 'flux'
                        ? 'bg-blue-600 text-white'
                        : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                    } disabled:opacity-50`}
                    title={!fluxAvailable ? 'FLUX models not installed' : ''}
                  >
                    FLUX {!fluxAvailable && '(N/A)'}
                  </button>
                </div>
              </div>

              {/* Checkpoint selector - shown when modelType is 'checkpoint' */}
              {modelType === 'checkpoint' && (
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">Checkpoint Model</label>
                  <select
                    value={selectedCheckpoint}
                    onChange={(e) => setSelectedCheckpoint(e.target.value)}
                    disabled={isGenerating || checkpoints.length === 0}
                    className="w-full bg-neutral-800 border border-neutral-600 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500 disabled:opacity-50"
                  >
                    {checkpoints.length === 0 ? (
                      <option value="">No checkpoints found</option>
                    ) : (
                      checkpoints.map((ckpt) => (
                        <option key={ckpt} value={ckpt}>
                          {ckpt}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {/* FLUX options - shown when modelType is 'flux' */}
              {modelType === 'flux' && (
                <div className="space-y-2">
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">FLUX Model</label>
                    <select
                      value={fluxModel}
                      onChange={(e) => setFluxModel(e.target.value as 'flux-dev' | 'flux-schnell')}
                      disabled={isGenerating}
                      className="w-full bg-neutral-800 border border-neutral-600 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500 disabled:opacity-50"
                    >
                      <option value="flux-dev">FLUX Dev (Best quality, ~30-60s)</option>
                      <option value="flux-schnell">FLUX Schnell (Fast, ~8-12s)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Guidance: {fluxGuidance}</label>
                    <input
                      type="range"
                      min="1"
                      max="10"
                      step="0.5"
                      value={fluxGuidance}
                      onChange={(e) => setFluxGuidance(parseFloat(e.target.value))}
                      disabled={isGenerating}
                      className="w-full"
                    />
                    <p className="text-[10px] text-neutral-500 mt-0.5">
                      Higher = more prompt adherence (recommended: 3.5)
                    </p>
                  </div>
                </div>
              )}

              {/* LoRA selector - only for checkpoint mode */}
              {modelType === 'checkpoint' && loras.length > 0 && (
                <div>
                  <label className="block text-xs text-neutral-400 mb-1">
                    LoRAs (optional) - {selectedLoras.length} selected
                  </label>
                  <div className="max-h-24 overflow-y-auto bg-neutral-800 border border-neutral-600 rounded p-1.5 space-y-1">
                    {loras.map((lora) => {
                      const isSelected = selectedLoras.some(l => l.name === lora)
                      const currentLora = selectedLoras.find(l => l.name === lora)
                      return (
                        <div
                          key={lora}
                          className={`flex items-center gap-2 p-1 rounded text-xs ${
                            isSelected ? 'bg-purple-600/30' : 'hover:bg-neutral-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedLoras([...selectedLoras, { name: lora, strength: 0.8 }])
                              } else {
                                setSelectedLoras(selectedLoras.filter(l => l.name !== lora))
                              }
                            }}
                            disabled={isGenerating}
                            className="rounded"
                          />
                          <span className="flex-1 text-neutral-300 truncate" title={lora}>
                            {lora}
                          </span>
                          {isSelected && (
                            <input
                              type="range"
                              min="0"
                              max="1"
                              step="0.1"
                              value={currentLora?.strength || 0.8}
                              onChange={(e) => {
                                setSelectedLoras(selectedLoras.map(l =>
                                  l.name === lora ? { ...l, strength: parseFloat(e.target.value) } : l
                                ))
                              }}
                              disabled={isGenerating}
                              className="w-16"
                              title={`Strength: ${currentLora?.strength || 0.8}`}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Steps and CFG - only for checkpoint mode */}
              {modelType === 'checkpoint' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Steps: {steps}</label>
                    <input
                      type="range"
                      min="8"
                      max="50"
                      value={steps}
                      onChange={(e) => setSteps(parseInt(e.target.value))}
                      disabled={isGenerating}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">CFG: {cfg}</label>
                    <input
                      type="range"
                      min="1"
                      max="15"
                      step="0.5"
                      value={cfg}
                      onChange={(e) => setCfg(parseFloat(e.target.value))}
                      disabled={isGenerating}
                      className="w-full"
                    />
                  </div>
                </div>
              )}

              {/* Sampler & scheduler - only for checkpoint mode */}
              {modelType === 'checkpoint' && samplers.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Sampler</label>
                    <select
                      value={selectedSampler}
                      onChange={(e) => setSelectedSampler(e.target.value)}
                      disabled={isGenerating}
                      className="w-full bg-neutral-800 border border-neutral-600 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500 disabled:opacity-50"
                    >
                      {samplers.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-neutral-400 mb-1">Scheduler</label>
                    <select
                      value={selectedScheduler}
                      onChange={(e) => setSelectedScheduler(e.target.value)}
                      disabled={isGenerating}
                      className="w-full bg-neutral-800 border border-neutral-600 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500 disabled:opacity-50"
                    >
                      {schedulers.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {/* UI Templates - only shown in UI Design mode */}
        {generationMode === 'ui-design' && (
          <div className="p-2">
            <label className="block text-xs text-neutral-400 mb-2">Quick Templates</label>
            <div className="grid grid-cols-2 gap-1.5">
              {uiTemplates.map((template) => {
                const Icon = template.icon
                return (
                  <button
                    key={template.id}
                    onClick={() => applyTemplate(template.id)}
                    disabled={isGenerating}
                    className={`p-2 rounded text-left transition-colors ${
                      selectedTemplate === template.id
                        ? 'bg-purple-600 text-white'
                        : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                    } disabled:opacity-50`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon size={14} />
                      <span className="text-xs font-medium">{template.name}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Device Size */}
        <div className="px-2 pb-2">
          <label className="block text-xs text-neutral-400 mb-1">Device Size</label>
          <div className="flex gap-1">
            {(Object.keys(deviceSizes) as DeviceSize[]).map((size) => (
              <button
                key={size}
                onClick={() => setDeviceSize(size)}
                disabled={isGenerating}
                className={`flex-1 py-1.5 px-2 rounded text-xs transition-colors ${
                  deviceSize === size
                    ? 'bg-blue-600 text-white'
                    : 'bg-neutral-800 text-neutral-400 hover:text-white hover:bg-neutral-700'
                } disabled:opacity-50`}
              >
                {size.charAt(0).toUpperCase() + size.slice(1)}
              </button>
            ))}
          </div>
          <div className="text-xs text-neutral-500 mt-1">
            {deviceSizes[deviceSize].label}
          </div>
        </div>

        {/* Prompt */}
        <div className="px-2 pb-2">
          <label className="block text-xs text-neutral-400 mb-1">
            {generationMode === 'creative' ? 'Image Description' : 'Design Description'}
          </label>
          <textarea
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value)
              setSelectedTemplate(null)
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              ;(e.target as HTMLTextAreaElement).focus()
            }}
            placeholder={generationMode === 'creative'
              ? "Describe any image... (e.g., 'a golden retriever wearing sunglasses on a beach, cinematic lighting')"
              : "Describe the UI you want to generate... (e.g., 'fitness tracking app with workout stats and progress charts')"
            }
            disabled={isGenerating}
            rows={3}
            tabIndex={0}
            className="w-full bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500 disabled:opacity-50 resize-none"
          />
        </div>

        {/* Negative prompt */}
        <div className="px-2 pb-2">
          <label className="block text-xs text-neutral-400 mb-1">Avoid (optional)</label>
          <input
            type="text"
            value={negativePrompt}
            onChange={(e) => setNegativePrompt(e.target.value)}
            placeholder="What to avoid in the design..."
            disabled={isGenerating}
            className="w-full bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-purple-500 disabled:opacity-50"
          />
        </div>

        {/* Prompt transparency: enhancement toggle + exact preview of what is sent */}
        {selectedProvider === 'comfyui' && (
          <div className="px-2 pb-2">
            {generationMode === 'ui-design' && (
              <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer mb-1.5">
                <input
                  type="checkbox"
                  checked={!useExactPrompt}
                  onChange={(e) => setUseExactPrompt(!e.target.checked)}
                  disabled={isGenerating}
                  className="rounded"
                />
                <span>Enhance for UI design <span className="text-neutral-500">(adds mockup/design keywords)</span></span>
              </label>
            )}
            <div className="p-2 bg-neutral-800/60 border border-neutral-700 rounded text-[10px] leading-relaxed">
              <div className="flex items-center gap-1.5 mb-1 text-neutral-400">
                <Info size={11} />
                <span>Sent to ComfyUI {applyUiEnhancement ? '(enhanced)' : '(verbatim — exactly as typed)'}</span>
              </div>
              <div className="text-neutral-300 break-words">
                <span className="text-neutral-500">Prompt: </span>
                {comfyFinalPrompt.trim()
                  ? comfyFinalPrompt
                  : <span className="italic text-neutral-600">(empty)</span>}
              </div>
              <div className="text-neutral-300 break-words mt-0.5">
                <span className="text-neutral-500">Avoid: </span>
                {negativePrompt.trim()
                  ? negativePrompt
                  : <span className="italic text-neutral-600">(none)</span>}
              </div>
            </div>
          </div>
        )}

        {/* Generate button */}
        <div className="px-2 pb-3">
          <button
            onClick={handleGenerate}
            disabled={isGenerating || !prompt.trim() || !hasAnyProvider || !currentProvider?.available}
            className={`w-full py-2.5 rounded text-white text-sm font-medium flex items-center justify-center gap-2 transition-all disabled:from-neutral-700 disabled:to-neutral-700 disabled:text-neutral-500 ${
              generationMode === 'creative'
                ? 'bg-gradient-to-r from-pink-600 to-orange-500 hover:from-pink-500 hover:to-orange-400'
                : 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500'
            }`}
          >
            {isGenerating ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Generating...
              </>
            ) : (
              <>
                {generationMode === 'creative' ? <Wand2 size={16} /> : <Sparkles size={16} />}
                {generationMode === 'creative' ? 'Generate Image' : 'Generate UI Design'}
                {currentProvider?.costPerImage && (
                  <span className="text-xs opacity-75">(~${currentProvider.costPerImage.toFixed(3)})</span>
                )}
              </>
            )}
          </button>
        </div>

        {/* Progress indicator */}
        {isGenerating && selectedProvider === 'comfyui' && (
          <div className="mx-2 mb-2 p-3 bg-neutral-800 border border-neutral-700 rounded">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-xs text-neutral-300">
                <Loader2 size={14} className="animate-spin text-purple-400" />
                <span>{getStatusMessage()}</span>
              </div>
              <div className="flex items-center gap-1 text-xs text-neutral-500">
                <Clock size={12} />
                <span>{formatTime(elapsedTime)}</span>
              </div>
            </div>

            {/* Progress bar */}
            {progress?.currentStep !== undefined && progress?.totalSteps !== undefined && progress.totalSteps > 0 && (
              <div className="w-full bg-neutral-700 rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-gradient-to-r from-purple-500 to-pink-500 h-full transition-all duration-300 ease-out"
                  style={{ width: `${(progress.currentStep / progress.totalSteps) * 100}%` }}
                />
              </div>
            )}

            {/* Indeterminate progress when no step info */}
            {(progress?.currentStep === undefined || progress?.totalSteps === undefined) && (
              <div className="w-full bg-neutral-700 rounded-full h-1.5 overflow-hidden">
                <div className="bg-gradient-to-r from-purple-500 to-pink-500 h-full w-1/3 animate-pulse" />
              </div>
            )}

            <p className="text-[10px] text-neutral-500 mt-2">
              {useQualityMode ? `Quality mode: ${qualityModes.find(m => m.id === qualityMode)?.name}` : 'Standard generation'}
              {' • '}Expected: {useQualityMode ? qualityModes.find(m => m.id === qualityMode)?.estimatedTime : '10-30s'}
            </p>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mx-2 mb-2 p-3 bg-red-900/50 border border-red-700 rounded text-red-200 text-xs">
            <div className="flex items-start gap-2">
              <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
              <div className="whitespace-pre-line">{error}</div>
            </div>
          </div>
        )}

        {/* Generated images gallery */}
        {generatedImages.length > 0 && (
          <div className="px-2 pb-2">
            <label className="block text-xs text-neutral-400 mb-2">Generated Designs ({generatedImages.length})</label>
            <div className="space-y-2">
              {generatedImages.map((imageUrl, index) => (
                <div key={index} className="relative rounded overflow-hidden bg-neutral-800 group">
                  <img
                    src={imageUrl}
                    alt={`Generated UI ${index + 1}`}
                    className="w-full h-auto"
                  />
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                    <a
                      href={imageUrl}
                      download={`ui-design-${index + 1}.png`}
                      className="p-2 bg-neutral-800 hover:bg-neutral-700 rounded text-white"
                      title="Download"
                    >
                      <Download size={16} />
                    </a>
                    <button
                      onClick={() => addImageToCanvas(imageUrl)}
                      className="p-2 bg-purple-600 hover:bg-purple-500 rounded text-white"
                      title="Add to canvas"
                    >
                      <Plus size={16} />
                    </button>
                    {comfyuiConnected && (
                      <button
                        onClick={() => openUpscaleDialog(imageUrl)}
                        className="p-2 bg-blue-600 hover:bg-blue-500 rounded text-white"
                        title="Upscale image"
                      >
                        <Maximize2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tips */}
        {generatedImages.length === 0 && !isGenerating && (
          <div className="px-2 pb-2">
            <div className="p-3 bg-neutral-800/50 rounded border border-neutral-700">
              <h4 className="text-xs font-medium text-neutral-300 mb-2">Tips for better results:</h4>
              {generationMode === 'creative' ? (
                <ul className="text-xs text-neutral-500 space-y-1">
                  <li>- Be specific: "golden retriever puppy" vs just "dog"</li>
                  <li>- Add style: "cinematic lighting", "oil painting", "anime style"</li>
                  <li>- Describe scene: "sunset beach", "futuristic city", "cozy cabin"</li>
                  <li>- Include mood: "epic", "peaceful", "dramatic", "whimsical"</li>
                </ul>
              ) : (
                <ul className="text-xs text-neutral-500 space-y-1">
                  <li>- Use specific UI terms: "hero section", "card layout", "navigation bar"</li>
                  <li>- Mention style: "minimal", "glassmorphism", "dark mode"</li>
                  <li>- Add context: "fitness app", "SaaS dashboard", "e-commerce"</li>
                  <li>- Specify colors: "blue accent", "neutral tones", "vibrant gradients"</li>
                </ul>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Upscale Dialog */}
      <UpscaleDialog
        isOpen={isUpscaleDialogOpen}
        onClose={() => setIsUpscaleDialogOpen(false)}
        imageUrl={upscaleSourceUrl || undefined}
        prompt={prompt}
        onUpscaleComplete={handleUpscaleComplete}
      />
    </div>
  )
}
