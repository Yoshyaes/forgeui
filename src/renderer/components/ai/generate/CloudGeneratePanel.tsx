import { FC, useState } from 'react'
import { AlertCircle, Download, Layout, Loader2, Maximize2, Monitor, Palette, PenTool, Plus, Smartphone, Sparkles, Wand2 } from 'lucide-react'
import { useGalleryStore } from '../../../stores/galleryStore'
import { useStudioSession } from './studioSession'
import { UpscaleDialog, type UpscaleResult } from '../UpscaleDialog'
import { addImageToCanvas } from './addToCanvas'
import { Segmented, chipClass, inputClass, labelClass } from './ui'

/**
 * The hosted-provider path (DALL-E 3 / Replicate), unchanged in behaviour from the
 * previous Generate tab: mode + device size are passed to the provider, which does its
 * own prompt enhancement, and every result is saved to the gallery.
 */
type CloudProvider = 'openai' | 'replicate'
type GenerationMode = 'ui-design' | 'creative'
type DeviceSize = 'mobile' | 'tablet' | 'desktop'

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

const deviceSizes: Record<DeviceSize, { width: number; height: number; label: string; cloudSize: string }> = {
  mobile: { width: 390, height: 844, label: 'Mobile (390x844)', cloudSize: '1024x1792' },
  tablet: { width: 820, height: 1180, label: 'Tablet (820x1180)', cloudSize: '1024x1024' },
  desktop: { width: 1440, height: 900, label: 'Desktop (1440x900)', cloudSize: '1792x1024' },
}

interface CloudGeneratePanelProps {
  provider: CloudProvider
  providerName: string
  costPerImage: number
  /** Upscaling runs on local ComfyUI even for cloud images. */
  canUpscale: boolean
}

export const CloudGeneratePanel: FC<CloudGeneratePanelProps> = ({ provider, providerName, costPerImage, canUpscale }) => {
  // The prompt is shared with the local path so the same idea can be tried on each provider.
  const prompt = useStudioSession(s => s.prompt)
  const setPrompt = useStudioSession(s => s.setPrompt)
  const [negativePrompt, setNegativePrompt] = useState('blurry, low quality, watermark')
  const [mode, setMode] = useState<GenerationMode>('creative')
  const [deviceSize, setDeviceSize] = useState<DeviceSize>('desktop')
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [images, setImages] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [upscaleUrl, setUpscaleUrl] = useState<string | null>(null)
  const addToGallery = useGalleryStore(s => s.addImage)

  const { width, height, cloudSize } = deviceSizes[deviceSize]
  const canGenerate = !isGenerating && prompt.trim().length > 0

  const changeMode = (next: GenerationMode) => {
    setMode(next)
    setSelectedTemplate(null)
    setNegativePrompt(next === 'creative' ? 'blurry, low quality, watermark' : 'blurry, low quality, watermark, text, logo')
  }

  const handleGenerate = async () => {
    if (!canGenerate) return
    setIsGenerating(true)
    setError(null)
    try {
      // The raw prompt is sent; the provider enhances it according to `mode`.
      const result = await window.forgeAPI!.cloud.generateImage(prompt, provider, {
        size: cloudSize,
        quality: 'hd' as const,
        negativePrompt,
        mode,
      })
      if (!result.success || !result.imageUrl) throw new Error(result.error || 'Generation failed')
      const imageUrl = result.imageUrl
      setImages(prev => [imageUrl, ...prev])
      await addToGallery({ prompt, negativePrompt, provider, mode, deviceSize, width, height, imageUrl, cost: costPerImage })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      if (message.includes('fetch') || message.includes('network')) setError(`Connection error: Could not reach ${provider}. Is it running?`)
      else if (message.includes('timeout')) setError('Generation timed out. The model may be too slow or the request was too complex.')
      else setError(`Generation failed: ${message}`)
    } finally {
      setIsGenerating(false)
    }
  }

  const handleUpscaleComplete = async (result: UpscaleResult) => {
    setImages(prev => [result.url, ...prev])
    setUpscaleUrl(null)
    await addToGallery({
      prompt: prompt ? `${prompt} (${result.scale}x upscaled)` : `Upscaled image (${result.scale}x)`,
      negativePrompt: negativePrompt || '',
      provider: 'comfyui',
      mode,
      deviceSize,
      width: result.outputWidth,
      height: result.outputHeight,
      imageUrl: result.url,
      cost: null,
    })
  }

  return (
    <div
      className="flex-1 overflow-y-auto p-2 space-y-3"
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          void handleGenerate()
        }
      }}
    >
      <div>
        <span className={`${labelClass} mb-1`}>Mode</span>
        <Segmented
          label="Generation mode"
          value={mode}
          onChange={changeMode}
          disabled={isGenerating}
          options={[
            { value: 'creative', label: <span className="inline-flex items-center gap-1.5"><Wand2 size={12} />Creative</span> },
            { value: 'ui-design', label: <span className="inline-flex items-center gap-1.5"><PenTool size={12} />UI Design</span> },
          ]}
        />
        <p className="text-[10px] text-neutral-500 mt-1">
          {mode === 'creative'
            ? `${providerName} generates any image — illustrations, characters, photos, art.`
            : `${providerName} adds design-specific enhancements for UI mockups.`}
        </p>
      </div>

      {mode === 'ui-design' && (
        <div>
          <span className={`${labelClass} mb-1`}>Quick templates</span>
          <div className="grid grid-cols-2 gap-1">
            {uiTemplates.map(template => {
              const Icon = template.icon
              return (
                <button
                  key={template.id}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => {
                    setSelectedTemplate(template.id)
                    setPrompt(template.prompt)
                    setNegativePrompt(template.negative)
                  }}
                  className={`flex items-center gap-2 px-2 py-1.5 text-left ${chipClass(selectedTemplate === template.id)}`}
                >
                  <Icon size={12} />
                  {template.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div>
        <span className={`${labelClass} mb-1`}>Device size</span>
        <Segmented
          label="Device size"
          value={deviceSize}
          onChange={setDeviceSize}
          disabled={isGenerating}
          options={(Object.keys(deviceSizes) as DeviceSize[]).map(size => ({ value: size, label: size.charAt(0).toUpperCase() + size.slice(1) }))}
        />
        <p className="text-[10px] text-neutral-500 mt-1">{deviceSizes[deviceSize].label}</p>
      </div>

      <div>
        <label htmlFor="cloud-prompt" className={`${labelClass} mb-1`}>
          {mode === 'creative' ? 'Image description' : 'Design description'}
        </label>
        <textarea
          id="cloud-prompt"
          value={prompt}
          onChange={e => {
            setPrompt(e.target.value)
            setSelectedTemplate(null)
          }}
          onMouseDown={e => e.stopPropagation()}
          placeholder={
            mode === 'creative'
              ? "Describe any image... (e.g., 'a golden retriever wearing sunglasses on a beach, cinematic lighting')"
              : "Describe the UI you want to generate... (e.g., 'fitness tracking app with workout stats and progress charts')"
          }
          disabled={isGenerating}
          rows={3}
          className={`${inputClass} resize-none`}
        />
      </div>

      <div>
        <label htmlFor="cloud-negative" className={`${labelClass} mb-1`}>
          Avoid (optional)
        </label>
        <input
          id="cloud-negative"
          type="text"
          value={negativePrompt}
          onChange={e => setNegativePrompt(e.target.value)}
          placeholder="What to avoid..."
          disabled={isGenerating}
          className={inputClass}
        />
      </div>

      <button
        type="button"
        onClick={handleGenerate}
        disabled={!canGenerate}
        className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-800 disabled:text-neutral-500 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        {isGenerating ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            Generating...
          </>
        ) : (
          <>
            <Sparkles size={16} />
            {mode === 'creative' ? 'Generate Image' : 'Generate UI Design'}
            <span className="text-xs opacity-75">(~${costPerImage.toFixed(3)})</span>
          </>
        )}
      </button>

      {error && (
        <div className="p-2 bg-red-900/40 border border-red-800 rounded text-red-200 text-xs flex items-start gap-2" role="alert">
          <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
          <div className="whitespace-pre-line">{error}</div>
        </div>
      )}

      {images.length > 0 && (
        <div>
          <span className={`${labelClass} mb-1`}>Generated ({images.length})</span>
          <div className="space-y-2">
            {images.map((imageUrl, index) => (
              <div key={`${imageUrl}-${index}`} className="rounded overflow-hidden bg-neutral-800">
                <img src={imageUrl} alt={`Generated image ${index + 1}`} className="w-full h-auto" />
                <div className="grid grid-cols-3 gap-px bg-neutral-900">
                  <a href={imageUrl} download={`ui-design-${index + 1}.png`} className="flex items-center justify-center gap-1 py-1.5 text-[10px] bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white">
                    <Download size={12} />
                    Download
                  </a>
                  <button
                    type="button"
                    onClick={() => addImageToCanvas({ url: imageUrl, width, height, name: 'Generated UI' })}
                    className="flex items-center justify-center gap-1 py-1.5 text-[10px] bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white"
                  >
                    <Plus size={12} />
                    Canvas
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpscaleUrl(imageUrl)}
                    disabled={!canUpscale}
                    title={canUpscale ? 'Upscale image' : 'Upscaling needs ComfyUI to be running'}
                    className="flex items-center justify-center gap-1 py-1.5 text-[10px] bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white disabled:opacity-40"
                  >
                    <Maximize2 size={12} />
                    Upscale
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <UpscaleDialog
        isOpen={upscaleUrl !== null}
        onClose={() => setUpscaleUrl(null)}
        imageUrl={upscaleUrl || undefined}
        prompt={prompt}
        onUpscaleComplete={handleUpscaleComplete}
      />
    </div>
  )
}
