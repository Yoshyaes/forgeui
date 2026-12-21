/**
 * IP-Adapter workflow generation for ComfyUI
 * Provides style transfer and consistency features
 */

export type IPAdapterWeightType = 'standard' | 'style_transfer' | 'composition' | 'strong_style'

/** ForgeUI's weight types as IPAdapterAdvanced names them. */
export const IPADAPTER_NODE_WEIGHT_TYPE: Record<IPAdapterWeightType, string> = {
  standard: 'linear',
  style_transfer: 'style transfer',
  composition: 'composition',
  strong_style: 'strong style transfer',
}

export interface IPAdapterConfig {
  model: string  // e.g., 'ip-adapter-plus_sdxl_vit-h.safetensors'
  clipVisionModel?: string  // e.g., 'CLIP-ViT-H-14.safetensors'
  weight: number  // 0.0 to 1.0, typically 0.6-0.8
  weightType?: IPAdapterWeightType
  startAt?: number  // When to start applying (0.0 to 1.0)
  endAt?: number  // When to stop applying (0.0 to 1.0)
}

export interface IPAdapterGenerateOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
  checkpoint?: string
  ipadapter: IPAdapterConfig
}

// Common IP-Adapter models
export const IPADAPTER_MODELS = {
  // SDXL IP-Adapter models
  'sdxl-plus': {
    name: 'ip-adapter-plus_sdxl_vit-h.safetensors',
    clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    description: 'High quality style transfer for SDXL',
    bestFor: ['style-transfer', 'character-consistency'],
  },
  'sdxl-plus-face': {
    name: 'ip-adapter-plus-face_sdxl_vit-h.safetensors',
    clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    description: 'Face-focused consistency for SDXL',
    bestFor: ['portraits', 'face-consistency'],
  },
  // SD 1.5 IP-Adapter models
  'sd15-plus': {
    name: 'ip-adapter-plus_sd15.safetensors',
    clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    description: 'High quality style transfer for SD 1.5',
    bestFor: ['style-transfer', 'general'],
  },
  'sd15-full-face': {
    name: 'ip-adapter-full-face_sd15.safetensors',
    clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    description: 'Full face consistency',
    bestFor: ['face-swap', 'portraits'],
  },
} as const

export type IPAdapterModelKey = keyof typeof IPADAPTER_MODELS

/**
 * Create an IP-Adapter workflow for style transfer
 */
export function createIPAdapterWorkflow(
  prompt: string,
  negativePrompt: string,
  referenceImageFilename: string,
  options: IPAdapterGenerateOptions,
  clientId?: string
): { prompt: Record<string, any>; client_id?: string } {
  const {
    width = 1024,
    height = 1024,
    steps = 25,
    cfg = 7.0,
    sampler = 'euler',
    scheduler = 'normal',
    seed = Math.floor(Math.random() * 2147483647),
    checkpoint = 'sdxl_lightning_8step.safetensors',
    ipadapter,
  } = options

  const {
    model,
    clipVisionModel = 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    weight = 0.7,
    weightType = 'standard',
    startAt = 0.0,
    endAt = 1.0,
  } = ipadapter

  return {
    prompt: {
      // Load checkpoint
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Load reference image for style
      '2': {
        class_type: 'LoadImage',
        inputs: {
          image: referenceImageFilename,
        },
      },
      // Load CLIP Vision model
      '3': {
        class_type: 'CLIPVisionLoader',
        inputs: {
          clip_name: clipVisionModel,
        },
      },
      // Load IP-Adapter model
      '4': {
        class_type: 'IPAdapterModelLoader',
        inputs: {
          ipadapter_file: model,
        },
      },
      // Encode image with CLIP Vision
      '5': {
        class_type: 'CLIPVisionEncode',
        inputs: {
          clip_vision: ['3', 0],
          image: ['2', 0],
        },
      },
      // Apply IP-Adapter
      '6': {
        // IPAdapterApply was removed from ComfyUI_IPAdapter_plus (v2); IPAdapterAdvanced replaces it.
        class_type: 'IPAdapterAdvanced',
        inputs: {
          model: ['1', 0],
          ipadapter: ['4', 0],
          image: ['2', 0],
          clip_vision: ['3', 0],
          weight: weight,
          weight_type: IPADAPTER_NODE_WEIGHT_TYPE[weightType] ?? 'linear',
          combine_embeds: 'concat',
          start_at: startAt,
          end_at: endAt,
          embeds_scaling: 'V only',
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
          text: negativePrompt || 'blurry, low quality, distorted',
          clip: ['1', 1],
        },
      },
      // Empty latent
      '9': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width,
          height,
          batch_size: 1,
        },
      },
      // KSampler
      '10': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: sampler,
          scheduler,
          denoise: 1.0,
          model: ['6', 0],  // Use the IP-Adapter modified model
          positive: ['7', 0],
          negative: ['8', 0],
          latent_image: ['9', 0],
        },
      },
      // VAE Decode
      '11': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['10', 0],
          vae: ['1', 2],
        },
      },
      // Save image
      '12': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_IPAdapter',
          images: ['11', 0],
        },
      },
      _saveNodeId: '12',
    },
    client_id: clientId,
  }
}

/**
 * Create a combined IP-Adapter + ControlNet workflow
 * This gives you both style transfer AND structure control
 */
export function createIPAdapterControlNetWorkflow(
  prompt: string,
  negativePrompt: string,
  styleReferenceImage: string,
  structureReferenceImage: string,
  options: IPAdapterGenerateOptions & {
    controlnetModel: string
    controlnetType: string
    controlnetStrength?: number
  },
  clientId?: string
): { prompt: Record<string, any>; client_id?: string } {
  const {
    width = 1024,
    height = 1024,
    steps = 25,
    cfg = 7.0,
    sampler = 'euler',
    scheduler = 'normal',
    seed = Math.floor(Math.random() * 2147483647),
    checkpoint = 'sdxl_lightning_8step.safetensors',
    ipadapter,
    controlnetModel,
    controlnetType,
    controlnetStrength = 0.8,
  } = options

  const {
    model: ipadapterModel,
    clipVisionModel = 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
    weight = 0.7,
  } = ipadapter

  // Map controlnet type to preprocessor
  const preprocessors: Record<string, string> = {
    canny: 'CannyEdgePreprocessor',
    depth: 'DepthAnythingPreprocessor',
    openpose: 'OpenposePreprocessor',
    lineart: 'LineArtPreprocessor',
  }
  const preprocessorNode = preprocessors[controlnetType] || 'CannyEdgePreprocessor'

  return {
    prompt: {
      // Load checkpoint
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: { ckpt_name: checkpoint },
      },
      // Load style reference image
      '2': {
        class_type: 'LoadImage',
        inputs: { image: styleReferenceImage },
      },
      // Load structure reference image
      '3': {
        class_type: 'LoadImage',
        inputs: { image: structureReferenceImage },
      },
      // Load CLIP Vision
      '4': {
        class_type: 'CLIPVisionLoader',
        inputs: { clip_name: clipVisionModel },
      },
      // Load IP-Adapter
      '5': {
        class_type: 'IPAdapterModelLoader',
        inputs: { ipadapter_file: ipadapterModel },
      },
      // Load ControlNet
      '6': {
        class_type: 'ControlNetLoader',
        inputs: { control_net_name: controlnetModel },
      },
      // Preprocess structure image
      '7': {
        class_type: preprocessorNode,
        inputs: {
          image: ['3', 0],
          resolution: Math.min(width, height),
        },
      },
      // Apply IP-Adapter
      '8': {
        class_type: 'IPAdapterAdvanced',
        inputs: {
          model: ['1', 0],
          ipadapter: ['5', 0],
          image: ['2', 0],
          clip_vision: ['4', 0],
          weight: weight,
          weight_type: 'linear',
          combine_embeds: 'concat',
          start_at: 0.0,
          end_at: 1.0,
          embeds_scaling: 'V only',
        },
      },
      // Encode prompts
      '9': {
        class_type: 'CLIPTextEncode',
        inputs: { text: prompt, clip: ['1', 1] },
      },
      '10': {
        class_type: 'CLIPTextEncode',
        inputs: { text: negativePrompt || 'blurry, low quality', clip: ['1', 1] },
      },
      // Apply ControlNet
      '11': {
        class_type: 'ControlNetApplyAdvanced',
        inputs: {
          positive: ['9', 0],
          negative: ['10', 0],
          control_net: ['6', 0],
          image: ['7', 0],
          strength: controlnetStrength,
          start_percent: 0.0,
          end_percent: 1.0,
        },
      },
      // Empty latent
      '12': {
        class_type: 'EmptyLatentImage',
        inputs: { width, height, batch_size: 1 },
      },
      // KSampler with both IP-Adapter model and ControlNet conditioning
      '13': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: sampler,
          scheduler,
          denoise: 1.0,
          model: ['8', 0],  // IP-Adapter modified model
          positive: ['11', 0],  // ControlNet modified conditioning
          negative: ['11', 1],
          latent_image: ['12', 0],
        },
      },
      // VAE Decode
      '14': {
        class_type: 'VAEDecode',
        inputs: { samples: ['13', 0], vae: ['1', 2] },
      },
      // Save
      '15': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_IPAdapter_ControlNet',
          images: ['14', 0],
        },
      },
      _saveNodeId: '15',
    },
    client_id: clientId,
  }
}

/**
 * Recommend an IP-Adapter model based on use case
 */
export function recommendIPAdapter(useCase: 'style' | 'face' | 'character' | 'general'): IPAdapterModelKey {
  switch (useCase) {
    case 'style':
      return 'sdxl-plus'
    case 'face':
      return 'sdxl-plus-face'
    case 'character':
      return 'sdxl-plus'
    default:
      return 'sdxl-plus'
  }
}
