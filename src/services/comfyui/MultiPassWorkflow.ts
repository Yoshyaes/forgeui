/**
 * Multi-Pass Refinement Pipeline
 *
 * Implements a three-stage generation process:
 * 1. Base Generation: Fast composition at lower resolution
 * 2. Upscale + Refine: Add detail while preserving structure
 * 3. Final Enhancement: Crisp final output with upscaling
 *
 * This approach produces dramatically better results than single-pass generation,
 * especially for UI designs where text legibility and detail are critical.
 */

import { ComfyUIWorkflow } from './ComfyUIService'
import { SamplerConfig, ADVANCED_SAMPLERS, PAGConfig } from './QualityPresetsV2'

export interface MultiPassConfig {
  // Base generation settings
  baseWidth: number
  baseHeight: number
  baseSteps: number
  baseSampler: SamplerConfig

  // Refinement settings
  refineWidth: number
  refineHeight: number
  refineSteps: number
  refineDenoise: number  // 0.3-0.5 typical
  refineSampler: SamplerConfig

  // PAG settings
  pag?: PAGConfig

  // Final upscale settings
  finalUpscale?: {
    enabled: boolean
    model: string
    scale: number
  }

  // Model settings
  checkpoint?: string
  isFlux?: boolean
  fluxGuidance?: number
}

export interface MultiPassOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  seed?: number
  denoise?: number
  sampler?: SamplerConfig
  pag?: PAGConfig
  checkpoint?: string
}

/**
 * Create a complete multi-pass workflow for FLUX models
 * Stage 1: Base generation at lower resolution
 * Stage 2: Latent upscale + refinement
 * Stage 3: Optional ESRGAN upscale
 */
export function createFluxMultiPassWorkflow(
  prompt: string,
  _negativePrompt: string = '',
  config: MultiPassConfig,
  clientId: string
): ComfyUIWorkflow {
  const {
    baseWidth = 768,
    baseHeight = 768,
    baseSteps = 12,
    baseSampler = ADVANCED_SAMPLERS['euler_simple'],
    refineWidth = 1024,
    refineHeight = 1024,
    refineSteps = 15,
    refineDenoise = 0.4,
    refineSampler = ADVANCED_SAMPLERS['euler_simple'],
    pag,
    finalUpscale,
    fluxGuidance = 3.5,
  } = config

  const seed = Math.floor(Math.random() * 2147483647)

  const workflow: Record<string, any> = {
    // === STAGE 1: Base Generation ===
    // Load FLUX UNET
    '1': {
      class_type: 'UNETLoader',
      inputs: {
        unet_name: 'flux1-dev-fp8.safetensors',
        weight_dtype: 'fp8_e4m3fn',
      },
    },
    // Load dual CLIP
    '2': {
      class_type: 'DualCLIPLoader',
      inputs: {
        clip_name1: 'clip_l.safetensors',
        clip_name2: 't5xxl_fp8_e4m3fn.safetensors',
        type: 'flux',
      },
    },
    // Load FLUX VAE
    '3': {
      class_type: 'VAELoader',
      inputs: {
        vae_name: 'ae.safetensors',
      },
    },
    // Positive prompt (FLUX doesn't use negative prompts)
    '4': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: prompt,
        clip: ['2', 0],
      },
    },
    // FLUX Guidance
    '5': {
      class_type: 'FluxGuidance',
      inputs: {
        guidance: fluxGuidance,
        conditioning: ['4', 0],
      },
    },
    // Empty latent at base resolution
    '6': {
      class_type: 'EmptySD3LatentImage',
      inputs: {
        width: baseWidth,
        height: baseHeight,
        batch_size: 1,
      },
    },
  }

  let modelOutput: [string, number] = ['1', 0]
  let nodeId = 7

  // Apply PAG if enabled
  if (pag?.enabled) {
    workflow[String(nodeId)] = {
      class_type: 'PerturbedAttention',
      inputs: {
        model: modelOutput,
        scale: pag.scale,
      },
    }
    modelOutput = [String(nodeId), 0]
    nodeId++
  }

  // === Base SamplerCustomAdvanced pipeline (correct for FLUX flow-matching) ===
  const baseNoiseId = String(nodeId++)
  workflow[baseNoiseId] = {
    class_type: 'RandomNoise',
    inputs: { noise_seed: seed },
  }

  const baseGuiderId = String(nodeId++)
  workflow[baseGuiderId] = {
    class_type: 'BasicGuider',
    inputs: {
      model: modelOutput,
      conditioning: ['5', 0], // FluxGuidance
    },
  }

  const baseSamplerSelectId = String(nodeId++)
  workflow[baseSamplerSelectId] = {
    class_type: 'KSamplerSelect',
    inputs: { sampler_name: baseSampler.sampler },
  }

  const baseSchedulerId = String(nodeId++)
  workflow[baseSchedulerId] = {
    class_type: 'BasicScheduler',
    inputs: {
      model: ['1', 0], // Original model for sigma scheduling
      scheduler: baseSampler.scheduler,
      steps: baseSteps,
      denoise: 1.0,
    },
  }

  const baseSamplerNodeId = String(nodeId++)
  workflow[baseSamplerNodeId] = {
    class_type: 'SamplerCustomAdvanced',
    inputs: {
      noise: [baseNoiseId, 0],
      guider: [baseGuiderId, 0],
      sampler: [baseSamplerSelectId, 0],
      sigmas: [baseSchedulerId, 0],
      latent_image: ['6', 0],
    },
  }

  // === STAGE 2: Latent Upscale + Refinement ===

  // Latent upscale
  const latentUpscaleNodeId = String(nodeId++)
  workflow[latentUpscaleNodeId] = {
    class_type: 'LatentUpscale',
    inputs: {
      samples: [baseSamplerNodeId, 0],
      upscale_method: 'bislerp',
      width: refineWidth,
      height: refineHeight,
      crop: 'disabled',
    },
  }

  // Refinement SamplerCustomAdvanced (img2img style with lower denoise)
  const refineNoiseId = String(nodeId++)
  workflow[refineNoiseId] = {
    class_type: 'RandomNoise',
    inputs: { noise_seed: seed + 1 },
  }

  const refineGuiderId = String(nodeId++)
  workflow[refineGuiderId] = {
    class_type: 'BasicGuider',
    inputs: {
      model: modelOutput,
      conditioning: ['5', 0],
    },
  }

  const refineSamplerSelectId = String(nodeId++)
  workflow[refineSamplerSelectId] = {
    class_type: 'KSamplerSelect',
    inputs: { sampler_name: refineSampler.sampler },
  }

  const refineSchedulerId = String(nodeId++)
  workflow[refineSchedulerId] = {
    class_type: 'BasicScheduler',
    inputs: {
      model: ['1', 0],
      scheduler: refineSampler.scheduler,
      steps: refineSteps,
      denoise: refineDenoise,
    },
  }

  const refineSamplerNodeId = String(nodeId++)
  workflow[refineSamplerNodeId] = {
    class_type: 'SamplerCustomAdvanced',
    inputs: {
      noise: [refineNoiseId, 0],
      guider: [refineGuiderId, 0],
      sampler: [refineSamplerSelectId, 0],
      sigmas: [refineSchedulerId, 0],
      latent_image: [latentUpscaleNodeId, 0],
    },
  }

  // VAE Decode
  const vaeDecodeNodeId = String(nodeId++)
  workflow[vaeDecodeNodeId] = {
    class_type: 'VAEDecode',
    inputs: {
      samples: [refineSamplerNodeId, 0],
      vae: ['3', 0],
    },
  }

  let finalImageOutput: [string, number] = [vaeDecodeNodeId, 0]

  // === STAGE 3: Optional Final Upscale ===
  if (finalUpscale?.enabled) {
    // Load upscale model
    const upscaleModelNodeId = String(nodeId++)
    workflow[upscaleModelNodeId] = {
      class_type: 'UpscaleModelLoader',
      inputs: {
        model_name: finalUpscale.model,
      },
    }

    // Apply upscale
    const upscaleNodeId = String(nodeId++)
    workflow[upscaleNodeId] = {
      class_type: 'ImageUpscaleWithModel',
      inputs: {
        upscale_model: [upscaleModelNodeId, 0],
        image: finalImageOutput,
      },
    }
    finalImageOutput = [upscaleNodeId, 0]
  }

  // Save Image
  const saveNodeId = String(nodeId++)
  workflow[saveNodeId] = {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'ForgeUI_MultiPass',
      images: finalImageOutput,
    },
  }

  workflow._saveNodeId = saveNodeId

  return {
    prompt: workflow,
    client_id: clientId,
  }
}

/**
 * Create a multi-pass workflow for SDXL models
 */
export function createSDXLMultiPassWorkflow(
  prompt: string,
  negativePrompt: string = '',
  config: MultiPassConfig,
  clientId: string
): ComfyUIWorkflow {
  const {
    baseWidth = 768,
    baseHeight = 768,
    baseSteps = 15,
    baseSampler = ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
    refineWidth = 1024,
    refineHeight = 1024,
    refineSteps = 12,
    refineDenoise = 0.4,
    refineSampler = ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'],
    pag,
    finalUpscale,
    checkpoint = 'sdxl_lightning_8step.safetensors',
  } = config

  const seed = Math.floor(Math.random() * 2147483647)

  const workflow: Record<string, any> = {
    // Load checkpoint
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: {
        ckpt_name: checkpoint,
      },
    },
    // Positive prompt
    '2': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: prompt,
        clip: ['1', 1],
      },
    },
    // Negative prompt
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt,
        clip: ['1', 1],
      },
    },
    // Empty latent at base resolution
    '4': {
      class_type: 'EmptyLatentImage',
      inputs: {
        width: baseWidth,
        height: baseHeight,
        batch_size: 1,
      },
    },
  }

  let modelOutput: [string, number] = ['1', 0]
  let nodeId = 5

  // Apply PAG if enabled
  if (pag?.enabled) {
    workflow[String(nodeId)] = {
      class_type: 'PerturbedAttention',
      inputs: {
        model: modelOutput,
        scale: pag.scale,
      },
    }
    modelOutput = [String(nodeId), 0]
    nodeId++
  }

  // Base KSampler
  const baseSamplerNodeId = String(nodeId++)
  workflow[baseSamplerNodeId] = {
    class_type: 'KSampler',
    inputs: {
      seed,
      steps: baseSteps,
      cfg: 7.0,
      sampler_name: baseSampler.sampler,
      scheduler: baseSampler.scheduler,
      denoise: 1,
      model: modelOutput,
      positive: ['2', 0],
      negative: ['3', 0],
      latent_image: ['4', 0],
    },
  }

  // Latent upscale
  const latentUpscaleNodeId = String(nodeId++)
  workflow[latentUpscaleNodeId] = {
    class_type: 'LatentUpscale',
    inputs: {
      samples: [baseSamplerNodeId, 0],
      upscale_method: 'bislerp',
      width: refineWidth,
      height: refineHeight,
      crop: 'disabled',
    },
  }

  // Refinement KSampler
  const refineSamplerNodeId = String(nodeId++)
  workflow[refineSamplerNodeId] = {
    class_type: 'KSampler',
    inputs: {
      seed: seed + 1,
      steps: refineSteps,
      cfg: 5.0,  // Lower CFG for refinement
      sampler_name: refineSampler.sampler,
      scheduler: refineSampler.scheduler,
      denoise: refineDenoise,
      model: modelOutput,
      positive: ['2', 0],
      negative: ['3', 0],
      latent_image: [latentUpscaleNodeId, 0],
    },
  }

  // VAE Decode
  const vaeDecodeNodeId = String(nodeId++)
  workflow[vaeDecodeNodeId] = {
    class_type: 'VAEDecode',
    inputs: {
      samples: [refineSamplerNodeId, 0],
      vae: ['1', 2],
    },
  }

  let finalImageOutput: [string, number] = [vaeDecodeNodeId, 0]

  // Optional final upscale
  if (finalUpscale?.enabled) {
    const upscaleModelNodeId = String(nodeId++)
    workflow[upscaleModelNodeId] = {
      class_type: 'UpscaleModelLoader',
      inputs: {
        model_name: finalUpscale.model,
      },
    }

    const upscaleNodeId = String(nodeId++)
    workflow[upscaleNodeId] = {
      class_type: 'ImageUpscaleWithModel',
      inputs: {
        upscale_model: [upscaleModelNodeId, 0],
        image: finalImageOutput,
      },
    }
    finalImageOutput = [upscaleNodeId, 0]
  }

  // Save Image
  const saveNodeId = String(nodeId++)
  workflow[saveNodeId] = {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'ForgeUI_SDXL_MultiPass',
      images: finalImageOutput,
    },
  }

  workflow._saveNodeId = saveNodeId

  return {
    prompt: workflow,
    client_id: clientId,
  }
}

/**
 * Create a simple two-stage workflow (base + refine, no upscale)
 * Useful for faster quality improvement without full pipeline
 */
export function createTwoStageWorkflow(
  prompt: string,
  negativePrompt: string = '',
  options: MultiPassOptions,
  clientId: string,
  isFlux: boolean = true
): ComfyUIWorkflow {
  const {
    width = 1024,
    height = 1024,
    steps = 20,
    cfg = 1.0,
    seed = Math.floor(Math.random() * 2147483647),
    denoise = 0.4,
    sampler = ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
    pag,
    checkpoint,
  } = options

  // Calculate base resolution (70% of final)
  const baseWidth = Math.round(width * 0.7 / 64) * 64  // Round to nearest 64
  const baseHeight = Math.round(height * 0.7 / 64) * 64

  if (isFlux) {
    return createFluxMultiPassWorkflow(prompt, negativePrompt, {
      baseWidth,
      baseHeight,
      baseSteps: Math.ceil(steps * 0.6),
      baseSampler: sampler,
      refineWidth: width,
      refineHeight: height,
      refineSteps: Math.ceil(steps * 0.4),
      refineDenoise: denoise,
      refineSampler: ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'],
      pag,
      isFlux: true,
      fluxGuidance: 3.5,
    }, clientId)
  } else {
    return createSDXLMultiPassWorkflow(prompt, negativePrompt, {
      baseWidth,
      baseHeight,
      baseSteps: Math.ceil(steps * 0.6),
      baseSampler: sampler,
      refineWidth: width,
      refineHeight: height,
      refineSteps: Math.ceil(steps * 0.4),
      refineDenoise: denoise,
      refineSampler: ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'],
      pag,
      checkpoint: checkpoint || 'sdxl_lightning_8step.safetensors',
    }, clientId)
  }
}

/**
 * Get recommended multi-pass config based on quality level
 */
export function getMultiPassConfig(
  qualityLevel: 'balanced' | 'quality' | 'maximum',
  targetWidth: number = 1024,
  targetHeight: number = 1024
): MultiPassConfig {
  const configs: Record<string, MultiPassConfig> = {
    balanced: {
      baseWidth: Math.round(targetWidth * 0.75 / 64) * 64,
      baseHeight: Math.round(targetHeight * 0.75 / 64) * 64,
      baseSteps: 12,
      baseSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      refineWidth: targetWidth,
      refineHeight: targetHeight,
      refineSteps: 10,
      refineDenoise: 0.45,
      refineSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      pag: { enabled: true, scale: 2.0 },
    },
    quality: {
      baseWidth: Math.round(targetWidth * 0.65 / 64) * 64,
      baseHeight: Math.round(targetHeight * 0.65 / 64) * 64,
      baseSteps: 15,
      baseSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      refineWidth: targetWidth,
      refineHeight: targetHeight,
      refineSteps: 15,
      refineDenoise: 0.4,
      refineSampler: ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'],
      pag: { enabled: true, scale: 3.0 },
      finalUpscale: {
        enabled: true,
        model: '4x-UltraSharp.pth',
        scale: 2,
      },
    },
    maximum: {
      baseWidth: Math.round(targetWidth * 0.5 / 64) * 64,
      baseHeight: Math.round(targetHeight * 0.5 / 64) * 64,
      baseSteps: 20,
      baseSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      refineWidth: targetWidth,
      refineHeight: targetHeight,
      refineSteps: 20,
      refineDenoise: 0.35,
      refineSampler: ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'],
      pag: { enabled: true, scale: 3.5 },
      finalUpscale: {
        enabled: true,
        model: '4x-UltraSharp.pth',
        scale: 4,
      },
    },
  }

  return configs[qualityLevel]
}
