/**
 * Advanced Upscaling Pipeline
 *
 * Implements state-of-the-art upscaling techniques:
 * 1. Tiled upscaling for memory efficiency
 * 2. Upscale + refinement for sharp details
 * 3. Multiple upscale model support
 *
 * Requirements:
 * - ComfyUI-UltimateSDUpscale: https://github.com/ssitu/ComfyUI_UltimateSDUpscale
 * - Upscale models: 4x-UltraSharp.pth, RealESRGAN_x4plus.pth, etc.
 */

import { ComfyUIWorkflow } from './ComfyUIService'
import { SamplerConfig, ADVANCED_SAMPLERS } from './QualityPresetsV2'

export interface UpscaleOptions {
  model: string  // Upscale model name
  scale: 2 | 4   // Upscale factor
}

export interface TiledUpscaleOptions extends UpscaleOptions {
  tileSize: number      // 512 recommended
  tileOverlap: number   // 64 recommended
  seamsMode: 'none' | 'cosine' | 'sharp'
}

export interface UpscaleRefineOptions extends UpscaleOptions {
  refineEnabled: boolean
  refineDenoise: number  // 0.2-0.3 for best results
  refineSteps: number
  refineSampler: SamplerConfig
  checkpoint?: string
}

/**
 * Recommended upscale models for different use cases
 */
export const UPSCALE_MODELS = {
  // Best for UI/text - sharpest results
  ultraSharp: '4x-UltraSharp.pth',

  // General purpose, good balance
  realESRGAN: 'RealESRGAN_x4plus.pth',

  // Artistic styles
  foolhardy: '4x-FoolhardyRemacri.pth',

  // Anime/illustration style
  animeScale: '4x-AnimeSharp.pth',

  // Fastest, lower quality
  fast: 'ESRGAN_4x.pth',
}

/**
 * Create a simple upscale workflow
 */
export function createSimpleUpscaleWorkflow(
  imageFilename: string,
  options: UpscaleOptions,
  clientId: string
): ComfyUIWorkflow {
  const { model, scale } = options

  return {
    prompt: {
      '1': {
        class_type: 'LoadImage',
        inputs: {
          image: imageFilename,
        },
      },
      '2': {
        class_type: 'UpscaleModelLoader',
        inputs: {
          model_name: model,
        },
      },
      '3': {
        class_type: 'ImageUpscaleWithModel',
        inputs: {
          upscale_model: ['2', 0],
          image: ['1', 0],
        },
      },
      '4': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: `ForgeUI_upscaled_${scale}x`,
          images: ['3', 0],
        },
      },
      _saveNodeId: '4',
    },
    client_id: clientId,
  }
}

/**
 * Create a tiled upscale workflow for large images
 * Uses UltimateSDUpscale for memory-efficient processing
 */
export function createTiledUpscaleWorkflow(
  imageFilename: string,
  options: TiledUpscaleOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    model,
    scale,
    tileSize = 512,
    tileOverlap = 64,
    seamsMode = 'cosine',
  } = options

  // Calculate seams fix mode
  const seamsFix = seamsMode === 'none' ? 'None' : seamsMode === 'cosine' ? 'Band pass' : 'Half tile'

  return {
    prompt: {
      '1': {
        class_type: 'LoadImage',
        inputs: {
          image: imageFilename,
        },
      },
      '2': {
        class_type: 'UpscaleModelLoader',
        inputs: {
          model_name: model,
        },
      },
      // Use UltimateSDUpscale for tiled processing
      '3': {
        class_type: 'UltimateSDUpscale',
        inputs: {
          image: ['1', 0],
          model: ['2', 0],
          tile_width: tileSize,
          tile_height: tileSize,
          mask_blur: tileOverlap,
          seam_fix_mode: seamsFix,
          seam_fix_denoise: 0.25,
          seam_fix_mask_blur: 8,
          seam_fix_width: 64,
          seam_fix_padding: 16,
          force_uniform_tiles: true,
        },
      },
      '4': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: `ForgeUI_tiled_${scale}x`,
          images: ['3', 0],
        },
      },
      _saveNodeId: '4',
    },
    client_id: clientId,
  }
}

/**
 * Create upscale + refinement workflow
 * Best for UI with text - produces sharpest results
 *
 * Process:
 * 1. ESRGAN upscale
 * 2. Tile ControlNet with original as reference
 * 3. img2img denoise 0.2-0.3
 */
export function createUpscaleRefineWorkflow(
  imageFilename: string,
  prompt: string,
  negativePrompt: string = '',
  options: UpscaleRefineOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    model,
    scale,
    refineEnabled = true,
    refineDenoise = 0.25,
    refineSteps = 15,
    refineSampler = ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
    checkpoint = 'sdxl_lightning_8step.safetensors',
  } = options

  const seed = Math.floor(Math.random() * 2147483647)

  const workflow: Record<string, any> = {
    // Load source image
    '1': {
      class_type: 'LoadImage',
      inputs: {
        image: imageFilename,
      },
    },
    // Load upscale model
    '2': {
      class_type: 'UpscaleModelLoader',
      inputs: {
        model_name: model,
      },
    },
    // Initial upscale
    '3': {
      class_type: 'ImageUpscaleWithModel',
      inputs: {
        upscale_model: ['2', 0],
        image: ['1', 0],
      },
    },
  }

  let finalImageOutput: [string, number] = ['3', 0]
  let nodeId = 4

  // Add refinement if enabled
  if (refineEnabled) {
    // Load checkpoint
    workflow[String(nodeId)] = {
      class_type: 'CheckpointLoaderSimple',
      inputs: {
        ckpt_name: checkpoint,
      },
    }
    const checkpointNodeId = String(nodeId++)

    // Encode prompts
    workflow[String(nodeId)] = {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: prompt || 'high quality, sharp details, clean',
        clip: [checkpointNodeId, 1],
      },
    }
    const positiveNodeId = String(nodeId++)

    workflow[String(nodeId)] = {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt || 'blurry, low quality, artifacts',
        clip: [checkpointNodeId, 1],
      },
    }
    const negativeNodeId = String(nodeId++)

    // Load tile ControlNet (for consistent refinement)
    workflow[String(nodeId)] = {
      class_type: 'ControlNetLoader',
      inputs: {
        control_net_name: 'control_v11f1e_sd15_tile.pth',  // Or SDXL equivalent
      },
    }
    const controlnetNodeId = String(nodeId++)

    // Preprocess for tile ControlNet
    workflow[String(nodeId)] = {
      class_type: 'TilePreprocessor',
      inputs: {
        image: ['3', 0],
        pyrUp_iters: 3,
      },
    }
    const tilePreprocessNodeId = String(nodeId++)

    // Apply ControlNet
    workflow[String(nodeId)] = {
      class_type: 'ControlNetApplyAdvanced',
      inputs: {
        positive: [positiveNodeId, 0],
        negative: [negativeNodeId, 0],
        control_net: [controlnetNodeId, 0],
        image: [tilePreprocessNodeId, 0],
        strength: 0.6,
        start_percent: 0.0,
        end_percent: 1.0,
      },
    }
    const controlnetApplyNodeId = String(nodeId++)

    // Encode upscaled image to latent
    workflow[String(nodeId)] = {
      class_type: 'VAEEncode',
      inputs: {
        pixels: ['3', 0],
        vae: [checkpointNodeId, 2],
      },
    }
    const latentNodeId = String(nodeId++)

    // Refine with KSampler
    workflow[String(nodeId)] = {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps: refineSteps,
        cfg: 5.0,
        sampler_name: refineSampler.sampler,
        scheduler: refineSampler.scheduler,
        denoise: refineDenoise,
        model: [checkpointNodeId, 0],
        positive: [controlnetApplyNodeId, 0],
        negative: [controlnetApplyNodeId, 1],
        latent_image: [latentNodeId, 0],
      },
    }
    const refineNodeId = String(nodeId++)

    // VAE Decode
    workflow[String(nodeId)] = {
      class_type: 'VAEDecode',
      inputs: {
        samples: [refineNodeId, 0],
        vae: [checkpointNodeId, 2],
      },
    }
    finalImageOutput = [String(nodeId), 0]
    nodeId++
  }

  // Save final image
  workflow[String(nodeId)] = {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: `ForgeUI_upscale_refined_${scale}x`,
      images: finalImageOutput,
    },
  }

  workflow._saveNodeId = String(nodeId)

  return {
    prompt: workflow,
    client_id: clientId,
  }
}

/**
 * Create a fallback upscale + refine workflow without ControlNet
 * For systems without Tile ControlNet installed
 */
export function createUpscaleRefineSimpleWorkflow(
  imageFilename: string,
  prompt: string,
  negativePrompt: string = '',
  options: UpscaleRefineOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    model,
    scale,
    refineDenoise = 0.12,
    refineSteps = 18,
    refineSampler = ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
    checkpoint = 'Juggernaut_X_RunDiffusion.safetensors',
  } = options

  const seed = Math.floor(Math.random() * 2147483647)

  // Use UltimateSDUpscale for tiled processing — prevents OOM on large images.
  // It internally tiles the image, runs diffusion per tile, and stitches them.
  return {
    prompt: {
      // Load source image
      '1': {
        class_type: 'LoadImage',
        inputs: {
          image: imageFilename,
        },
      },
      // Load upscale model (ESRGAN)
      '2': {
        class_type: 'UpscaleModelLoader',
        inputs: {
          model_name: model,
        },
      },
      // Load checkpoint for refinement
      '3': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Encode prompts
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt || 'high quality, sharp details, crisp, clean, enhanced',
          clip: ['3', 1],
        },
      },
      '5': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: negativePrompt || 'blurry, low quality, artifacts, noise, fuzzy',
          clip: ['3', 1],
        },
      },
      // UltimateSDUpscale — tiled upscale + diffusion refinement in one node
      // This handles VRAM-safe tiled processing automatically
      '6': {
        class_type: 'UltimateSDUpscale',
        inputs: {
          image: ['1', 0],
          model: ['3', 0],
          positive: ['4', 0],
          negative: ['5', 0],
          vae: ['3', 2],
          upscale_by: scale,
          seed,
          steps: refineSteps,
          cfg: 7.5,
          sampler_name: refineSampler.sampler,
          scheduler: refineSampler.scheduler,
          denoise: refineDenoise,
          upscale_model: ['2', 0],
          mode_type: 'Linear',
          tile_width: 512,
          tile_height: 512,
          mask_blur: 8,
          tile_padding: 32,
          seam_fix_mode: 'Half Tile',
          seam_fix_denoise: 0.15,
          seam_fix_width: 64,
          seam_fix_mask_blur: 4,
          seam_fix_padding: 16,
          force_uniform_tiles: true,
          tiled_decode: true,
        },
      },
      // Save
      '7': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: `ForgeUI_upscale_enhanced_${scale}x`,
          images: ['6', 0],
        },
      },
      _saveNodeId: '7',
    },
    client_id: clientId,
  }
}

/**
 * Get recommended upscale settings for a use case
 */
export function getUpscaleRecommendation(
  useCase: 'ui-design' | 'photo' | 'illustration' | 'fast'
): { model: string; settings: Partial<UpscaleRefineOptions> } {
  const recommendations = {
    'ui-design': {
      model: UPSCALE_MODELS.ultraSharp,
      settings: {
        refineEnabled: true,
        refineDenoise: 0.2,
        refineSteps: 15,
        refineSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      } as Partial<UpscaleRefineOptions>,
    },
    'photo': {
      model: UPSCALE_MODELS.realESRGAN,
      settings: {
        refineEnabled: true,
        refineDenoise: 0.15,
        refineSteps: 12,
        refineSampler: ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
      } as Partial<UpscaleRefineOptions>,
    },
    'illustration': {
      model: UPSCALE_MODELS.foolhardy,
      settings: {
        refineEnabled: true,
        refineDenoise: 0.25,
        refineSteps: 15,
        refineSampler: ADVANCED_SAMPLERS['dpmpp_3m_sde_karras'],
      } as Partial<UpscaleRefineOptions>,
    },
    'fast': {
      model: UPSCALE_MODELS.fast,
      settings: {
        refineEnabled: false,
        refineDenoise: 0,
        refineSteps: 0,
      } as Partial<UpscaleRefineOptions>,
    },
  }

  return recommendations[useCase]
}
