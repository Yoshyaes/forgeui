/**
 * PAG (Perturbed-Attention Guidance) Workflow
 *
 * Implements training-free guidance from ICLR 2024:
 * https://arxiv.org/abs/2403.17377
 *
 * PAG dramatically improves structure and coherence by
 * replacing self-attention maps with identity matrices during guidance.
 *
 * Requirements:
 * - ComfyUI-PAG custom node: https://github.com/pamparamm/ComfyUI-pag
 */

import { ComfyUIWorkflow, FluxGenerateOptions, GenerateImageOptions } from './ComfyUIService'
import { SamplerConfig } from './QualityPresetsV2'

export interface PAGOptions {
  pagScale: number  // 1.0-5.0, recommended 3.0 for UI
  pagLayers?: string[]  // Optional: specific layers to apply PAG
}

export interface PAGGenerateOptions extends GenerateImageOptions {
  pag?: PAGOptions
  sampler?: SamplerConfig | string
  scheduler?: string
}

export interface PAGFluxOptions extends FluxGenerateOptions {
  pag?: PAGOptions
  sampler?: SamplerConfig | string
}

/**
 * Create a FLUX workflow with PAG support
 */
export function createFluxPAGWorkflow(
  prompt: string,
  _negativePrompt: string = '',
  options: PAGFluxOptions = {},
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 1024,
    height = 1024,
    steps = 20,
    cfg = 1.0,
    seed = Math.floor(Math.random() * 2147483647),
    model = 'flux-dev',
    guidance = 3.5,
    pag = { pagScale: 3.0 },
    sampler,
  } = options

  // Handle sampler config (FLUX uses euler+simple, not dpmpp+karras)
  const samplerName = typeof sampler === 'string'
    ? sampler
    : sampler?.sampler || 'euler'
  const schedulerName = typeof sampler === 'string'
    ? 'simple'
    : sampler?.scheduler || 'simple'

  const unetName = model === 'flux-schnell'
    ? 'flux1-schnell-fp8.safetensors'
    : 'flux1-dev-fp8.safetensors'

  const effectiveSteps = model === 'flux-schnell' ? Math.min(steps, 4) : steps

  return {
    prompt: {
      // Load FLUX UNET
      '1': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: unetName,
          weight_dtype: 'fp8_e4m3fn',
        },
      },
      // Apply PAG to model
      '2': {
        class_type: 'PerturbedAttention',
        inputs: {
          model: ['1', 0],
          scale: pag.pagScale,
        },
      },
      // Load dual CLIP
      '3': {
        class_type: 'DualCLIPLoader',
        inputs: {
          clip_name1: 'clip_l.safetensors',
          clip_name2: 't5xxl_fp8_e4m3fn.safetensors',
          type: 'flux',
        },
      },
      // Load FLUX VAE
      '4': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: 'ae.safetensors',
        },
      },
      // Positive prompt (FLUX doesn't use negative prompts)
      '5': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['3', 0],
        },
      },
      // Empty latent
      '6': {
        class_type: 'EmptySD3LatentImage',
        inputs: {
          width,
          height,
          batch_size: 1,
        },
      },
      // FLUX Guidance (Schnell uses 0, Dev uses guidance scale)
      '7': {
        class_type: 'FluxGuidance',
        inputs: {
          guidance: model === 'flux-schnell' ? 0 : guidance,
          conditioning: ['5', 0],
        },
      },
      // SamplerCustomAdvanced pipeline (correct for FLUX flow-matching)
      '8': {
        class_type: 'RandomNoise',
        inputs: {
          noise_seed: seed,
        },
      },
      '9': {
        class_type: 'BasicGuider',
        inputs: {
          model: ['2', 0],        // PAG-enhanced model
          conditioning: ['7', 0], // FluxGuidance conditioning
        },
      },
      '10': {
        class_type: 'KSamplerSelect',
        inputs: {
          sampler_name: samplerName,
        },
      },
      '11': {
        class_type: 'BasicScheduler',
        inputs: {
          model: ['1', 0],        // Original model for sigma scheduling
          scheduler: schedulerName,
          steps: effectiveSteps,
          denoise: 1.0,
        },
      },
      '12': {
        class_type: 'SamplerCustomAdvanced',
        inputs: {
          noise: ['8', 0],
          guider: ['9', 0],
          sampler: ['10', 0],
          sigmas: ['11', 0],
          latent_image: ['6', 0],
        },
      },
      // VAE Decode
      '13': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['12', 0],
          vae: ['4', 0],
        },
      },
      // Save Image
      '14': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_FLUX_PAG',
          images: ['13', 0],
        },
      },
      _saveNodeId: '14',
    },
    client_id: clientId,
  }
}

/**
 * Create an SDXL workflow with PAG support
 */
export function createSDXLPAGWorkflow(
  prompt: string,
  negativePrompt: string = '',
  options: PAGGenerateOptions = {},
  clientId: string,
  checkpoint: string = 'sdxl_lightning_8step.safetensors'
): ComfyUIWorkflow {
  const {
    width = 1024,
    height = 1024,
    steps = 8,
    cfg = 1.5,
    seed = Math.floor(Math.random() * 2147483647),
    pag = { pagScale: 3.0 },
    sampler,
    scheduler,
  } = options

  // Handle sampler config
  const samplerName = typeof sampler === 'string'
    ? sampler
    : sampler?.sampler || 'euler'
  const schedulerName = scheduler || (typeof sampler === 'object' ? sampler.scheduler : 'sgm_uniform')

  return {
    prompt: {
      // Load checkpoint
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Apply PAG to model
      '2': {
        class_type: 'PerturbedAttention',
        inputs: {
          model: ['1', 0],
          scale: pag.pagScale,
        },
      },
      // Positive prompt
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['1', 1],
        },
      },
      // Negative prompt
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: negativePrompt,
          clip: ['1', 1],
        },
      },
      // Empty latent
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width,
          height,
          batch_size: 1,
        },
      },
      // KSampler with PAG model
      '6': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: samplerName,
          scheduler: schedulerName,
          denoise: 1,
          model: ['2', 0],  // PAG-enhanced model
          positive: ['3', 0],
          negative: ['4', 0],
          latent_image: ['5', 0],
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
      // Save Image
      '8': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_SDXL_PAG',
          images: ['7', 0],
        },
      },
      _saveNodeId: '8',
    },
    client_id: clientId,
  }
}

/**
 * Create a workflow that uses checkpoint loader with PAG
 * For FLUX checkpoints that bundle all components
 */
export function createCheckpointPAGWorkflow(
  prompt: string,
  negativePrompt: string = '',
  options: PAGGenerateOptions & { checkpoint?: string; guidance?: number } = {},
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 1024,
    height = 1024,
    steps = 20,
    cfg = 1.0,
    seed = Math.floor(Math.random() * 2147483647),
    checkpoint = 'flux1-dev-fp8.safetensors',
    guidance = 3.5,
    pag = { pagScale: 3.0 },
    sampler,
    scheduler,
  } = options

  const samplerName = typeof sampler === 'string'
    ? sampler
    : sampler?.sampler || 'euler'
  const schedulerName = scheduler || (typeof sampler === 'object' ? sampler.scheduler : 'simple')

  return {
    prompt: {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: checkpoint,
        },
      },
      // Apply PAG
      '2': {
        class_type: 'PerturbedAttention',
        inputs: {
          model: ['1', 0],
          scale: pag.pagScale,
        },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: prompt,
          clip: ['1', 1],
        },
      },
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: negativePrompt || '',
          clip: ['1', 1],
        },
      },
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width,
          height,
          batch_size: 1,
        },
      },
      // FLUX Guidance (if using FLUX checkpoint)
      '6': {
        class_type: 'FluxGuidance',
        inputs: {
          guidance: guidance,
          conditioning: ['3', 0],
        },
      },
      '7': {
        class_type: 'KSampler',
        inputs: {
          seed,
          steps,
          cfg,
          sampler_name: samplerName,
          scheduler: schedulerName,
          denoise: 1,
          model: ['2', 0],  // PAG model
          positive: ['6', 0],
          negative: ['4', 0],
          latent_image: ['5', 0],
        },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['7', 0],
          vae: ['1', 2],
        },
      },
      '9': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'ForgeUI_PAG',
          images: ['8', 0],
        },
      },
      _saveNodeId: '9',
    },
    client_id: clientId,
  }
}
