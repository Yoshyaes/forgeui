/**
 * Quality Presets V2 - Advanced diffusion techniques
 *
 * Implements state-of-the-art sampling methods based on:
 * - DPM-Solver-v3: https://arxiv.org/abs/2211.01095
 * - UniPC: https://arxiv.org/abs/2302.04867
 * - PAG (ICLR 2024): https://arxiv.org/abs/2403.17377
 */

export type QualityModeV2 = 'instant' | 'fast' | 'balanced' | 'quality' | 'maximum'

export interface SamplerConfig {
  sampler: string
  scheduler: string
}

export interface PAGConfig {
  enabled: boolean
  scale: number
}

export interface MultiPassConfig {
  enabled: boolean
  refineDenoise: number
  baseResolution: { width: number; height: number }
  finalResolution: { width: number; height: number }
}

export interface UpscaleConfig {
  enabled: boolean
  method: 'none' | '2x' | '4x' | '4x-tiled'
  model: string
  tileSize?: number
  tileOverlap?: number
  refineAfterUpscale?: boolean
  refineDenoise?: number
}

export interface QualityModeConfigV2 {
  name: string
  description: string
  estimatedTime: string
  model: 'sdxl-lightning' | 'flux-schnell' | 'flux-dev'
  steps: number
  cfg: number
  sampler: SamplerConfig
  pag: PAGConfig
  multiPass: MultiPassConfig
  upscale: UpscaleConfig
  // Enhanced UI prompts
  promptSuffix: string
  negativePromptSuffix: string
}

/**
 * Advanced sampler presets based on DPM-Solver-v3 research
 * These samplers achieve better FID scores with fewer steps
 */
export const ADVANCED_SAMPLERS: Record<string, SamplerConfig> = {
  // DPM-Solver-v3 variants - state-of-the-art ODE solvers
  'dpmpp_3m_sde_karras': { sampler: 'dpmpp_3m_sde', scheduler: 'karras' },
  'dpmpp_2m_sde_karras': { sampler: 'dpmpp_2m_sde', scheduler: 'karras' },
  'dpmpp_2m_karras': { sampler: 'dpmpp_2m', scheduler: 'karras' },

  // UniPC - best quality at low step counts (10-15 steps)
  'uni_pc': { sampler: 'uni_pc', scheduler: 'normal' },
  'uni_pc_bh2': { sampler: 'uni_pc_bh2', scheduler: 'normal' },

  // Standard samplers for compatibility
  'euler': { sampler: 'euler', scheduler: 'normal' },
  'euler_simple': { sampler: 'euler', scheduler: 'simple' },
  'euler_sgm': { sampler: 'euler', scheduler: 'sgm_uniform' },
}

/**
 * UI-specific prompt enhancements for better generated designs
 */
export const UI_PROMPT_ENHANCEMENTS = {
  suffix: ', UI design mockup, high fidelity prototype, professional design, clean layout, modern interface, sharp text, readable typography, consistent spacing, design system compliant',
  negativeSuffix: ', blurry text, illegible, low quality, watermark, distorted layout, misaligned elements, broken UI, pixelated, jpeg artifacts, cropped',
}

/**
 * Quality Modes V2 - Enhanced presets with advanced techniques
 */
export const QUALITY_MODES_V2: Record<QualityModeV2, QualityModeConfigV2> = {
  instant: {
    name: 'Instant',
    description: 'Lightning-fast previews for rapid iteration',
    estimatedTime: '2-3 seconds',
    model: 'sdxl-lightning',
    steps: 4,
    cfg: 1.5,
    sampler: ADVANCED_SAMPLERS['euler_sgm'],
    pag: { enabled: false, scale: 0 },
    multiPass: {
      enabled: false,
      refineDenoise: 0,
      baseResolution: { width: 1024, height: 1024 },
      finalResolution: { width: 1024, height: 1024 },
    },
    upscale: {
      enabled: false,
      method: 'none',
      model: '',
    },
    promptSuffix: '',
    negativePromptSuffix: '',
  },

  fast: {
    name: 'Fast',
    description: 'Quick generation with FLUX quality',
    estimatedTime: '8-12 seconds',
    model: 'flux-schnell',
    steps: 4,
    cfg: 1.0,
    sampler: ADVANCED_SAMPLERS['euler_simple'],
    pag: { enabled: false, scale: 0 },
    multiPass: {
      enabled: false,
      refineDenoise: 0,
      baseResolution: { width: 1024, height: 1024 },
      finalResolution: { width: 1024, height: 1024 },
    },
    upscale: {
      enabled: false,
      method: 'none',
      model: '',
    },
    promptSuffix: UI_PROMPT_ENHANCEMENTS.suffix,
    negativePromptSuffix: '',
  },

  balanced: {
    name: 'Balanced',
    description: 'Optimal balance with Euler + PAG',
    estimatedTime: '30-45 seconds',
    model: 'flux-dev',
    steps: 20,
    cfg: 1.0,
    sampler: ADVANCED_SAMPLERS['euler_simple'],
    pag: { enabled: true, scale: 2.0 },
    multiPass: {
      enabled: false,
      refineDenoise: 0,
      baseResolution: { width: 1024, height: 1024 },
      finalResolution: { width: 1024, height: 1024 },
    },
    upscale: {
      enabled: false,
      method: 'none',
      model: '',
    },
    promptSuffix: UI_PROMPT_ENHANCEMENTS.suffix,
    negativePromptSuffix: '',
  },

  quality: {
    name: 'Quality',
    description: 'High quality with multi-pass refinement',
    estimatedTime: '60-90 seconds',
    model: 'flux-dev',
    steps: 25,
    cfg: 1.0,
    sampler: ADVANCED_SAMPLERS['euler_simple'],
    pag: { enabled: true, scale: 3.0 },
    multiPass: {
      enabled: true,
      refineDenoise: 0.35,
      baseResolution: { width: 768, height: 768 },
      finalResolution: { width: 1024, height: 1024 },
    },
    upscale: {
      enabled: true,
      method: '2x',
      model: '4x-UltraSharp.pth',
    },
    promptSuffix: UI_PROMPT_ENHANCEMENTS.suffix,
    negativePromptSuffix: '',
  },

  maximum: {
    name: 'Maximum',
    description: 'Best possible quality with tiled upscaling',
    estimatedTime: '2-4 minutes',
    model: 'flux-dev',
    steps: 28,
    cfg: 1.0,
    sampler: ADVANCED_SAMPLERS['euler_simple'],
    pag: { enabled: true, scale: 3.5 },
    multiPass: {
      enabled: true,
      refineDenoise: 0.30,
      baseResolution: { width: 768, height: 768 },
      finalResolution: { width: 1536, height: 1536 },
    },
    upscale: {
      enabled: true,
      method: '4x-tiled',
      model: '4x-UltraSharp.pth',
      tileSize: 512,
      tileOverlap: 64,
      refineAfterUpscale: true,
      refineDenoise: 0.2,
    },
    promptSuffix: UI_PROMPT_ENHANCEMENTS.suffix,
    negativePromptSuffix: '',
  },
}

/**
 * Get recommended sampler for a specific model type
 */
export function getRecommendedSampler(
  modelType: 'flux-dev' | 'flux-schnell' | 'sdxl-lightning' | 'sdxl' | 'sd15',
  qualityLevel: 'low' | 'medium' | 'high'
): SamplerConfig {
  switch (modelType) {
    case 'flux-schnell':
      return ADVANCED_SAMPLERS['euler_simple']
    case 'flux-dev':
      // FLUX is a flow-matching model - only euler+simple is compatible
      return ADVANCED_SAMPLERS['euler_simple']
    case 'sdxl-lightning':
      return ADVANCED_SAMPLERS['euler_sgm']
    case 'sdxl':
      switch (qualityLevel) {
        case 'low': return ADVANCED_SAMPLERS['euler']
        case 'medium': return ADVANCED_SAMPLERS['dpmpp_2m_karras']
        case 'high': return ADVANCED_SAMPLERS['dpmpp_3m_sde_karras']
      }
      break
    case 'sd15':
      switch (qualityLevel) {
        case 'low': return ADVANCED_SAMPLERS['euler']
        case 'medium': return ADVANCED_SAMPLERS['uni_pc']
        case 'high': return ADVANCED_SAMPLERS['dpmpp_2m_sde_karras']
      }
      break
  }
  return ADVANCED_SAMPLERS['euler']
}

/**
 * Calculate optimal step count for a sampler
 * Advanced samplers achieve good quality with fewer steps
 */
export function getOptimalSteps(
  sampler: string,
  qualityLevel: 'low' | 'medium' | 'high'
): number {
  const stepGuide: Record<string, Record<string, number>> = {
    'euler': { low: 15, medium: 25, high: 35 },
    'dpmpp_2m': { low: 12, medium: 20, high: 25 },
    'dpmpp_2m_sde': { low: 15, medium: 20, high: 30 },
    'dpmpp_3m_sde': { low: 15, medium: 25, high: 30 },
    'uni_pc': { low: 10, medium: 15, high: 20 },
    'uni_pc_bh2': { low: 10, medium: 15, high: 20 },
  }

  return stepGuide[sampler]?.[qualityLevel] ?? 20
}

/**
 * Validate if PAG is compatible with the current setup
 */
export function isPAGSupported(modelType: string): boolean {
  // PAG works best with SDXL and FLUX models
  return ['flux-dev', 'flux-schnell', 'sdxl', 'sdxl-lightning'].includes(modelType)
}

/**
 * Get PAG scale recommendation based on use case
 */
export function getRecommendedPAGScale(
  modelType: string,
  useCase: 'ui-design' | 'illustration' | 'photo' | 'general'
): number {
  const scales: Record<string, Record<string, number>> = {
    'flux-dev': { 'ui-design': 3.0, 'illustration': 2.5, 'photo': 2.0, 'general': 2.5 },
    'flux-schnell': { 'ui-design': 2.0, 'illustration': 1.5, 'photo': 1.5, 'general': 1.5 },
    'sdxl': { 'ui-design': 3.5, 'illustration': 3.0, 'photo': 2.5, 'general': 3.0 },
    'sdxl-lightning': { 'ui-design': 2.0, 'illustration': 1.5, 'photo': 1.5, 'general': 1.5 },
  }

  return scales[modelType]?.[useCase] ?? 2.5
}
