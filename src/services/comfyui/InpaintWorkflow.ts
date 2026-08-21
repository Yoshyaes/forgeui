/**
 * Inpainting workflow generation for ComfyUI
 * Enables editing specific regions of an image using a mask
 *
 * Mask format: White = areas to edit, Black = areas to preserve
 */

export interface InpaintOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
  checkpoint?: string
  denoise?: number // 0.0-1.0, how much to change the masked area (default 0.85)
}

export interface Img2ImgOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
  checkpoint?: string
  denoise?: number // 0.0-1.0, how much to change the entire image (default 0.75)
}

/**
 * Create an inpainting workflow for SDXL models
 * Uses SetLatentNoiseMask for mask-based inpainting
 */
export function createInpaintWorkflow(
  prompt: string,
  negativePrompt: string,
  sourceImageFilename: string,
  maskImageFilename: string,
  options: InpaintOptions = {},
  clientId?: string
): { prompt: Record<string, any>; client_id?: string } {
  const {
    steps = 25,
    cfg = 7.0,
    sampler = 'euler',
    scheduler = 'normal',
    seed = Math.floor(Math.random() * 2147483647),
    checkpoint = 'sdxl_lightning_8step.safetensors',
    denoise = 0.85,
  } = options

  return {
    prompt: {
      // Load checkpoint
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Load source image
      '2': {
        class_type: 'LoadImage',
        inputs: {
          image: sourceImageFilename,
        },
      },
      // Load mask image
      '3': {
        class_type: 'LoadImage',
        inputs: {
          image: maskImageFilename,
        },
      },
      // VAE Encode source image to latent
      '4': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['2', 0],
          vae: ['1', 2],
        },
      },
      // Convert mask image to mask tensor
      // The mask should be white where we want to edit
      '5': {
        class_type: 'ImageToMask',
        inputs: {
          image: ['3', 0],
          channel: 'red', // Use red channel (works for both RGB and grayscale)
        },
      },
      // Apply mask to latent
      '6': {
        class_type: 'SetLatentNoiseMask',
        inputs: {
          samples: ['4', 0],
          mask: ['5', 0],
        },
      },
      // Encode positive prompt
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['1', 1],
        },
      },
      // Encode negative prompt
      '8': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: negativePrompt || 'blurry, low quality, distorted, artifacts',
          clip: ['1', 1],
        },
      },
      // KSampler with denoise for inpainting
      '9': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: sampler,
          scheduler,
          denoise, // Key for inpainting - lower values preserve more original
          model: ['1', 0],
          positive: ['7', 0],
          negative: ['8', 0],
          latent_image: ['6', 0], // Use masked latent
        },
      },
      // VAE Decode
      '10': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['9', 0],
          vae: ['1', 2],
        },
      },
      // Save image
      '11': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_Inpaint',
          images: ['10', 0],
        },
      },
      _saveNodeId: '11',
    },
    client_id: clientId,
  }
}

/**
 * Create an img2img workflow for full image editing (no mask)
 * Transforms the entire image based on the prompt
 */
export function createImg2ImgWorkflow(
  prompt: string,
  negativePrompt: string,
  sourceImageFilename: string,
  options: Img2ImgOptions = {},
  clientId?: string
): { prompt: Record<string, any>; client_id?: string } {
  const {
    steps = 25,
    cfg = 7.0,
    sampler = 'euler',
    scheduler = 'normal',
    seed = Math.floor(Math.random() * 2147483647),
    checkpoint = 'sdxl_lightning_8step.safetensors',
    denoise = 0.75, // Lower denoise preserves more of original image
  } = options

  return {
    prompt: {
      // Load checkpoint
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Load source image
      '2': {
        class_type: 'LoadImage',
        inputs: {
          image: sourceImageFilename,
        },
      },
      // VAE Encode source image to latent
      '3': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['2', 0],
          vae: ['1', 2],
        },
      },
      // Encode positive prompt
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['1', 1],
        },
      },
      // Encode negative prompt
      '5': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: negativePrompt || 'blurry, low quality, distorted, artifacts',
          clip: ['1', 1],
        },
      },
      // KSampler with denoise < 1 for img2img
      '6': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: sampler,
          scheduler,
          denoise, // Lower values preserve more of the original
          model: ['1', 0],
          positive: ['4', 0],
          negative: ['5', 0],
          latent_image: ['3', 0],
        },
      },
      // VAE Decode
      '7': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['6', 0],
          vae: ['1', 2],
        },
      },
      // Save image
      '8': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_Img2Img',
          images: ['7', 0],
        },
      },
      _saveNodeId: '8',
    },
    client_id: clientId,
  }
}

/**
 * Create an inpainting workflow optimized for FLUX models
 * FLUX uses different parameters and typically guidance instead of CFG
 */
export function createFluxInpaintWorkflow(
  prompt: string,
  _negativePrompt: string, // FLUX doesn't use negative prompts
  sourceImageFilename: string,
  maskImageFilename: string,
  options: InpaintOptions & { guidance?: number } = {},
  clientId?: string
): { prompt: Record<string, any>; client_id?: string } {
  const {
    steps = 20,
    sampler = 'euler',
    scheduler = 'simple',
    seed = Math.floor(Math.random() * 2147483647),
    checkpoint = 'flux1-dev-fp8.safetensors',
    denoise = 0.85,
    guidance = 3.5, // FLUX-specific guidance parameter
  } = options

  return {
    prompt: {
      // Load FLUX checkpoint (uses DualCLIPLoader for FLUX)
      '1': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: checkpoint,
          weight_dtype: 'fp8_e4m3fn',
        },
      },
      // Load CLIP for FLUX
      '2': {
        class_type: 'DualCLIPLoader',
        inputs: {
          clip_name1: 'clip_l.safetensors',
          clip_name2: 't5xxl_fp8_e4m3fn.safetensors',
          type: 'flux',
        },
      },
      // Load VAE
      '3': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: 'ae.safetensors',
        },
      },
      // Load source image
      '4': {
        class_type: 'LoadImage',
        inputs: {
          image: sourceImageFilename,
        },
      },
      // Load mask image
      '5': {
        class_type: 'LoadImage',
        inputs: {
          image: maskImageFilename,
        },
      },
      // VAE Encode source image
      '6': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['4', 0],
          vae: ['3', 0],
        },
      },
      // Convert mask to tensor
      '7': {
        class_type: 'ImageToMask',
        inputs: {
          image: ['5', 0],
          channel: 'red',
        },
      },
      // Apply mask to latent
      '8': {
        class_type: 'SetLatentNoiseMask',
        inputs: {
          samples: ['6', 0],
          mask: ['7', 0],
        },
      },
      // FLUX text encoding with guidance
      '9': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['2', 0],
        },
      },
      // FluxGuidance node
      '10': {
        class_type: 'FluxGuidance',
        inputs: {
          conditioning: ['9', 0],
          guidance: guidance,
        },
      },
      // Empty negative for FLUX (FLUX doesn't use negative prompts traditionally)
      '11': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: '',
          clip: ['2', 0],
        },
      },
      // KSampler
      '12': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg: 1.0, // FLUX uses guidance instead of CFG
          sampler_name: sampler,
          scheduler,
          denoise,
          model: ['1', 0],
          positive: ['10', 0],
          negative: ['11', 0],
          latent_image: ['8', 0],
        },
      },
      // VAE Decode
      '13': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['12', 0],
          vae: ['3', 0],
        },
      },
      // Save image
      '14': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_FluxInpaint',
          images: ['13', 0],
        },
      },
      _saveNodeId: '14',
    },
    client_id: clientId,
  }
}

/**
 * Recommended denoise values for different editing scenarios
 */
export const DENOISE_PRESETS = {
  // Subtle changes - keep most of original
  subtle: 0.3,
  // Light editing - noticeable but preserves structure
  light: 0.5,
  // Moderate editing - balanced change
  moderate: 0.7,
  // Strong editing - significant changes while maintaining context
  strong: 0.85,
  // Complete regeneration of masked area
  full: 1.0,
} as const

export type DenoisePreset = keyof typeof DENOISE_PRESETS
