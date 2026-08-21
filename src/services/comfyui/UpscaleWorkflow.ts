/**
 * Upscaling workflow generation for ComfyUI
 * Supports multiple upscale models and configurations
 */

export interface UpscaleOptions {
  model?: string  // Upscale model name (e.g., '4x-UltraSharp.pth', 'RealESRGAN_x4plus.pth')
  scale?: number  // Target scale factor (2 or 4)
  targetWidth?: number  // Optional: target width (auto-calculated if not provided)
  targetHeight?: number  // Optional: target height (auto-calculated if not provided)
}

export interface UpscaleWorkflow {
  prompt: Record<string, any>
  client_id?: string
}

// Common upscale models with their characteristics
export const UPSCALE_MODELS = {
  '4x-UltraSharp': {
    name: '4x-UltraSharp.pth',
    scale: 4,
    description: 'Best for UI/design - preserves text and sharp edges',
    bestFor: ['ui', 'text', 'design'],
  },
  'RealESRGAN_x4plus': {
    name: 'RealESRGAN_x4plus.pth',
    scale: 4,
    description: 'General purpose upscaler - good for photos',
    bestFor: ['photo', 'general'],
  },
  'RealESRGAN_x4plus_anime_6B': {
    name: 'RealESRGAN_x4plus_anime_6B.pth',
    scale: 4,
    description: 'Optimized for anime and illustrations',
    bestFor: ['anime', 'illustration'],
  },
  '4x-FoolhardyRemacri': {
    name: '4x-FoolhardyRemacri.pth',
    scale: 4,
    description: 'Good for artistic textures',
    bestFor: ['art', 'texture'],
  },
} as const

export type UpscaleModelKey = keyof typeof UPSCALE_MODELS

/**
 * Create a simple upscale workflow using UpscaleModelLoader
 * This takes an existing image and upscales it
 */
export function createUpscaleWorkflow(
  imageFilename: string,
  options: UpscaleOptions = {},
  clientId?: string
): UpscaleWorkflow {
  const {
    model = '4x-UltraSharp.pth',
    scale = 4,
  } = options

  return {
    prompt: {
      // Load the input image
      '1': {
        class_type: 'LoadImage',
        inputs: {
          image: imageFilename,
        },
      },
      // Load the upscale model
      '2': {
        class_type: 'UpscaleModelLoader',
        inputs: {
          model_name: model,
        },
      },
      // Upscale the image
      '3': {
        class_type: 'ImageUpscaleWithModel',
        inputs: {
          upscale_model: ['2', 0],
          image: ['1', 0],
        },
      },
      // Save the upscaled image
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
 * Create an upscale workflow from base64 image data
 * This is useful when upscaling images that aren't saved in ComfyUI yet
 */
export function createUpscaleFromBase64Workflow(
  base64Image: string,
  options: UpscaleOptions = {},
  clientId?: string
): UpscaleWorkflow {
  const {
    model = '4x-UltraSharp.pth',
    scale = 4,
  } = options

  // Note: This requires the ComfyUI node that can load base64 images
  // If not available, the image should be saved first
  return {
    prompt: {
      // Load from base64 (requires custom node)
      '1': {
        class_type: 'LoadImageBase64',
        inputs: {
          image: base64Image,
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
 * Create a tiled upscale workflow for very large images
 * This processes the image in tiles to avoid VRAM issues
 */
export function createTiledUpscaleWorkflow(
  imageFilename: string,
  options: UpscaleOptions & { tileSize?: number; overlap?: number } = {},
  clientId?: string
): UpscaleWorkflow {
  const {
    model = '4x-UltraSharp.pth',
    scale = 4,
    tileSize = 512,
    overlap = 32,
  } = options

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
      // Use tiled upscaling (requires UltimateSDUpscale or similar node)
      '3': {
        class_type: 'UltimateSDUpscale',
        inputs: {
          upscale_model: ['2', 0],
          image: ['1', 0],
          tile_width: tileSize,
          tile_height: tileSize,
          overlap: overlap,
          seams_fix: true,
        },
      },
      '4': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: `ForgeUI_upscaled_tiled_${scale}x`,
          images: ['3', 0],
        },
      },
      _saveNodeId: '4',
    },
    client_id: clientId,
  }
}

/**
 * Create an upscale + enhance workflow
 * This upscales the image and then runs it through img2img for detail enhancement
 */
export function createUpscaleEnhanceWorkflow(
  imageFilename: string,
  prompt: string,
  options: UpscaleOptions & { denoise?: number; checkpoint?: string } = {},
  clientId?: string
): UpscaleWorkflow {
  const {
    model = '4x-UltraSharp.pth',
    denoise = 0.3,  // Low denoise to preserve structure
    checkpoint = 'flux1-dev-fp8.safetensors',
  } = options

  return {
    prompt: {
      // Load input image
      '1': {
        class_type: 'LoadImage',
        inputs: {
          image: imageFilename,
        },
      },
      // Upscale first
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
      // Load checkpoint for enhancement
      '4': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Encode the upscaled image
      '5': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['3', 0],
          vae: ['4', 2],
        },
      },
      // Encode prompts
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt + ', high detail, sharp, 8k quality',
          clip: ['4', 1],
        },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: 'blurry, low quality, artifacts, noise',
          clip: ['4', 1],
        },
      },
      // KSampler with low denoise
      '8': {
        class_type: 'KSampler',
        inputs: {
          seed: Math.floor(Math.random() * 2147483647),
          steps: 15,
          cfg: 1.0,
          sampler_name: 'euler',
          scheduler: 'simple',
          denoise: denoise,
          model: ['4', 0],
          positive: ['6', 0],
          negative: ['7', 0],
          latent_image: ['5', 0],
        },
      },
      // Decode
      '9': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['8', 0],
          vae: ['4', 2],
        },
      },
      // Save
      '10': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_upscaled_enhanced',
          images: ['9', 0],
        },
      },
      _saveNodeId: '10',
    },
    client_id: clientId,
  }
}

/**
 * Recommend an upscale model based on the content type
 */
export function recommendUpscaleModel(contentType: 'ui' | 'photo' | 'anime' | 'art' | 'general'): UpscaleModelKey {
  switch (contentType) {
    case 'ui':
      return '4x-UltraSharp'
    case 'photo':
      return 'RealESRGAN_x4plus'
    case 'anime':
      return 'RealESRGAN_x4plus_anime_6B'
    case 'art':
      return '4x-FoolhardyRemacri'
    default:
      return 'RealESRGAN_x4plus'
  }
}
