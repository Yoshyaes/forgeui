/**
 * ControlNet workflow generation for ComfyUI
 * Provides structure control for image generation
 */

export type ControlNetType = 'canny' | 'depth' | 'openpose' | 'lineart' | 'tile' | 'softedge'

export interface ControlNetConfig {
  type: ControlNetType
  model: string  // e.g., 'control_v11p_sd15_canny.pth'
  strength: number  // 0.0 to 1.0
  startPercent?: number  // When to start applying (0.0 to 1.0)
  endPercent?: number  // When to stop applying (0.0 to 1.0)
}

export interface ControlNetGenerateOptions {
  width?: number
  height?: number
  steps?: number
  cfg?: number
  sampler?: string
  scheduler?: string
  seed?: number
  checkpoint?: string
  controlnet: ControlNetConfig
}

// Common ControlNet models for SDXL
export const CONTROLNET_MODELS = {
  // SDXL ControlNet models
  'sdxl-canny': {
    name: 'controlnet-canny-sdxl-1.0.safetensors',
    type: 'canny' as ControlNetType,
    description: 'Preserve exact edges and lines',
    bestFor: ['ui', 'wireframes', 'technical'],
  },
  'sdxl-depth': {
    name: 'controlnet-depth-sdxl-1.0.safetensors',
    type: 'depth' as ControlNetType,
    description: 'Maintain depth and layout structure',
    bestFor: ['scenes', 'rooms', 'architecture'],
  },
  'sdxl-openpose': {
    name: 'controlnet-openpose-sdxl-1.0.safetensors',
    type: 'openpose' as ControlNetType,
    description: 'Control human poses',
    bestFor: ['characters', 'people', 'portraits'],
  },
  // SD 1.5 ControlNet models (more variety)
  'sd15-canny': {
    name: 'control_v11p_sd15_canny.pth',
    type: 'canny' as ControlNetType,
    description: 'Edge detection control (SD 1.5)',
    bestFor: ['edges', 'outlines'],
  },
  'sd15-lineart': {
    name: 'control_v11p_sd15_lineart.pth',
    type: 'lineart' as ControlNetType,
    description: 'Line art to image',
    bestFor: ['sketches', 'drawings', 'lineart'],
  },
  'sd15-tile': {
    name: 'control_v11f1e_sd15_tile.pth',
    type: 'tile' as ControlNetType,
    description: 'Upscale with detail preservation',
    bestFor: ['upscaling', 'detail-enhancement'],
  },
  'sd15-softedge': {
    name: 'control_v11p_sd15_softedge.pth',
    type: 'softedge' as ControlNetType,
    description: 'Soft edge detection',
    bestFor: ['soft-edges', 'smooth-transitions'],
  },
} as const

export type ControlNetModelKey = keyof typeof CONTROLNET_MODELS

// Preprocessor nodes for each ControlNet type
export const PREPROCESSORS: Record<ControlNetType, string> = {
  canny: 'CannyEdgePreprocessor',
  depth: 'DepthAnythingPreprocessor',
  openpose: 'OpenposePreprocessor',
  lineart: 'LineArtPreprocessor',
  tile: 'TilePreprocessor',
  softedge: 'HEDPreprocessor',
}

/**
 * Create a ControlNet workflow with SDXL
 */
export function createControlNetWorkflow(
  prompt: string,
  negativePrompt: string,
  referenceImageFilename: string,
  options: ControlNetGenerateOptions,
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
    controlnet,
  } = options

  const {
    type,
    model,
    strength = 0.8,
    startPercent = 0.0,
    endPercent = 1.0,
  } = controlnet

  const preprocessorNode = PREPROCESSORS[type]

  return {
    prompt: {
      // Load checkpoint
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Load reference image
      '2': {
        class_type: 'LoadImage',
        inputs: {
          image: referenceImageFilename,
        },
      },
      // Preprocess the reference image (e.g., extract edges, depth)
      '3': {
        class_type: preprocessorNode,
        inputs: {
          image: ['2', 0],
          resolution: Math.min(width, height),
        },
      },
      // Load ControlNet model
      '4': {
        class_type: 'ControlNetLoader',
        inputs: {
          control_net_name: model,
        },
      },
      // Encode positive prompt
      '5': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['1', 1],
        },
      },
      // Encode negative prompt
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: negativePrompt || 'blurry, low quality, distorted',
          clip: ['1', 1],
        },
      },
      // Apply ControlNet
      '7': {
        class_type: 'ControlNetApplyAdvanced',
        inputs: {
          positive: ['5', 0],
          negative: ['6', 0],
          control_net: ['4', 0],
          image: ['3', 0],
          strength: strength,
          start_percent: startPercent,
          end_percent: endPercent,
        },
      },
      // Empty latent
      '8': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width,
          height,
          batch_size: 1,
        },
      },
      // KSampler
      '9': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: sampler,
          scheduler,
          denoise: 1.0,
          model: ['1', 0],
          positive: ['7', 0],
          negative: ['7', 1],
          latent_image: ['8', 0],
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
          filename_prefix: `ForgeUI_ControlNet_${type}`,
          images: ['10', 0],
        },
      },
      _saveNodeId: '11',
    },
    client_id: clientId,
  }
}

/**
 * Create a multi-ControlNet workflow (combine multiple controls)
 */
export function createMultiControlNetWorkflow(
  prompt: string,
  negativePrompt: string,
  controls: Array<{
    imageFilename: string
    config: ControlNetConfig
  }>,
  options: Omit<ControlNetGenerateOptions, 'controlnet'>,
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
  } = options

  const workflowPrompt: Record<string, any> = {}
  let nodeId = 1

  // Load checkpoint
  const checkpointNodeId = String(nodeId++)
  workflowPrompt[checkpointNodeId] = {
    class_type: 'CheckpointLoaderSimple',
    inputs: { ckpt_name: checkpoint },
  }

  // Encode prompts
  const positiveNodeId = String(nodeId++)
  workflowPrompt[positiveNodeId] = {
    class_type: 'CLIPTextEncode',
    inputs: { text: prompt, clip: [checkpointNodeId, 1] },
  }

  const negativeNodeId = String(nodeId++)
  workflowPrompt[negativeNodeId] = {
    class_type: 'CLIPTextEncode',
    inputs: { text: negativePrompt || 'blurry, low quality', clip: [checkpointNodeId, 1] },
  }

  // Track current positive/negative conditioning
  let currentPositive: [string, number] = [positiveNodeId, 0]
  let currentNegative: [string, number] = [negativeNodeId, 0]

  // Add each ControlNet
  for (const control of controls) {
    const { imageFilename, config } = control
    const preprocessorNode = PREPROCESSORS[config.type]

    // Load image
    const imageNodeId = String(nodeId++)
    workflowPrompt[imageNodeId] = {
      class_type: 'LoadImage',
      inputs: { image: imageFilename },
    }

    // Preprocess
    const preprocessNodeId = String(nodeId++)
    workflowPrompt[preprocessNodeId] = {
      class_type: preprocessorNode,
      inputs: {
        image: [imageNodeId, 0],
        resolution: Math.min(width, height),
      },
    }

    // Load ControlNet
    const controlnetNodeId = String(nodeId++)
    workflowPrompt[controlnetNodeId] = {
      class_type: 'ControlNetLoader',
      inputs: { control_net_name: config.model },
    }

    // Apply ControlNet
    const applyNodeId = String(nodeId++)
    workflowPrompt[applyNodeId] = {
      class_type: 'ControlNetApplyAdvanced',
      inputs: {
        positive: currentPositive,
        negative: currentNegative,
        control_net: [controlnetNodeId, 0],
        image: [preprocessNodeId, 0],
        strength: config.strength,
        start_percent: config.startPercent || 0.0,
        end_percent: config.endPercent || 1.0,
      },
    }

    currentPositive = [applyNodeId, 0]
    currentNegative = [applyNodeId, 1]
  }

  // Empty latent
  const latentNodeId = String(nodeId++)
  workflowPrompt[latentNodeId] = {
    class_type: 'EmptyLatentImage',
    inputs: { width, height, batch_size: 1 },
  }

  // KSampler
  const samplerNodeId = String(nodeId++)
  workflowPrompt[samplerNodeId] = {
    class_type: 'KSampler',
    inputs: {
      seed,
      steps,
      cfg,
      sampler_name: sampler,
      scheduler,
      denoise: 1.0,
      model: [checkpointNodeId, 0],
      positive: currentPositive,
      negative: currentNegative,
      latent_image: [latentNodeId, 0],
    },
  }

  // VAE Decode
  const vaeNodeId = String(nodeId++)
  workflowPrompt[vaeNodeId] = {
    class_type: 'VAEDecode',
    inputs: { samples: [samplerNodeId, 0], vae: [checkpointNodeId, 2] },
  }

  // Save
  const saveNodeId = String(nodeId++)
  workflowPrompt[saveNodeId] = {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'ForgeUI_MultiControlNet',
      images: [vaeNodeId, 0],
    },
  }

  workflowPrompt._saveNodeId = saveNodeId

  return {
    prompt: workflowPrompt,
    client_id: clientId,
  }
}

/**
 * Recommend a ControlNet type based on use case
 */
export function recommendControlNet(useCase: 'ui' | 'portrait' | 'scene' | 'sketch' | 'upscale'): ControlNetModelKey {
  switch (useCase) {
    case 'ui':
      return 'sdxl-canny'
    case 'portrait':
      return 'sdxl-openpose'
    case 'scene':
      return 'sdxl-depth'
    case 'sketch':
      return 'sd15-lineart'
    case 'upscale':
      return 'sd15-tile'
    default:
      return 'sdxl-canny'
  }
}
