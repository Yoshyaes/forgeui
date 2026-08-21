/**
 * LTX Video Generation Workflow
 *
 * LTX by Lightricks — uses ComfyUI's native checkpoint/CLIP loaders and native
 * KSampler/VAEDecode, patched with LTX-specific conditioning and sampling nodes.
 *
 * Requires ComfyUI-LTXVideo: https://github.com/Lightricks/ComfyUI-LTXVideo
 * Requires VideoHelperSuite (VHS): https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite
 *
 * Node graph verified against a live ComfyUI-LTXVideo install (2026-08): there is no
 * standalone "LTXVBaseSampler" node in current releases — generation goes through the
 * native KSampler, patched via ModelSamplingLTXV, with EmptyLTXVLatentVideo providing
 * the latent and LTXVConditioning stamping frame-rate info onto the text conditioning.
 *
 * Model/VAE loading (2026-08, re-verified against a real generation): LTX ships its
 * UNet and VAE bundled together in one checkpoint file — there is no standalone VAE
 * file. `UNETLoader` + `VAELoader` (the split-file pair) cannot parse it — VAELoader
 * fails with "VAE is invalid: None" since the bundled VAE isn't in the plain key
 * format that loader looks for. `CheckpointLoaderSimple` (MODEL, CLIP, VAE outputs)
 * is the loader that actually extracts both correctly. The T5 text encoder is still a
 * genuinely separate file, loaded via `CLIPLoader` as before — only the UNet+VAE
 * pairing needed to change.
 */

import { ComfyUIWorkflow } from './ComfyUIService'
import { WanLoraConfig } from './WanVideoWorkflow'

export interface LTXVideoOptions {
  width?: number
  height?: number
  numFrames?: number
  fps?: number
  steps?: number
  cfg?: number
  seed?: number
  modelName?: string
  clipName?: string
  samplerName?: string
  scheduler?: string
  maxShift?: number
  baseShift?: number
  /** 1024x576+ needs tiled VAE decode to avoid VRAM OOM, same as Wan's Cinema preset. */
  enableVaeTiling?: boolean
  loras?: WanLoraConfig[]
  /**
   * T2V only ("character lock", via LTXVAddGuide) — filename already uploaded to
   * ComfyUI. Not composed with I2V: LTXVAddGuide chains onto an existing
   * conditioning+latent, and I2V's own LTXVImgToVideo already occupies that role at
   * frame 0 — adding a second guide there would fight the primary init image instead
   * of complementing it. See createLTXImageToVideoWorkflow's docstring.
   */
  referenceImageFilename?: string
  /** How strongly the reference image guides the generation (0-10, node default 1.0). */
  referenceStrength?: number
}

export interface LTXImageToVideoOptions extends LTXVideoOptions {
  /** Filename of the init image, already uploaded to ComfyUI's input directory. */
  initImageFilename: string
  /** How strongly the init image conditions the generation (0-1). */
  strength?: number
}

// Actual node class_type names, verified against a live ComfyUI-LTXVideo install.
export const LTX_NODES = {
  conditioning: 'LTXVConditioning',
  modelSampling: 'ModelSamplingLTXV',
  emptyLatent: 'EmptyLTXVLatentVideo',
  videoOutput: 'VHS_VideoCombine',
  imgToVideo: 'LTXVImgToVideo',
  addGuide: 'LTXVAddGuide',
  // Native ComfyUI nodes (always present, not probed):
  checkpointLoader: 'CheckpointLoaderSimple',
  clipLoader: 'CLIPLoader',
  clipTextEncode: 'CLIPTextEncode',
  loadImage: 'LoadImage',
  loraLoader: 'LoraLoaderModelOnly',
  sampler: 'KSampler',
  vaeDecode: 'VAEDecode',
  vaeDecodeTiled: 'VAEDecodeTiled',
} as const

/**
 * Node config for decoding the sampled latent to frames — tiled decode (native
 * VAEDecodeTiled) at higher resolutions to avoid VRAM OOM, plain VAEDecode otherwise.
 * Mirrors WanVideoWorkflow.ts's enableVaeTiling pattern.
 */
function buildVaeDecodeNode(
  samplesInput: [string, number],
  vaeOutput: [string, number],
  enableVaeTiling: boolean | undefined
): { class_type: string; inputs: Record<string, unknown> } {
  if (enableVaeTiling) {
    return {
      class_type: LTX_NODES.vaeDecodeTiled,
      inputs: {
        samples: samplesInput,
        vae: vaeOutput,
        tile_size: 512,
        overlap: 64,
        temporal_size: 64,
        temporal_overlap: 8,
      },
    }
  }
  return {
    class_type: LTX_NODES.vaeDecode,
    inputs: {
      samples: samplesInput,
      vae: vaeOutput,
    },
  }
}

/**
 * Chain LoraLoaderModelOnly nodes onto the checkpoint's MODEL output. Unlike Wan's
 * WanVideoLoraSelect (a separate stack node attached to the model loader's own `lora`
 * input — see WanVideoWorkflow.ts's buildLoraStack), LoraLoaderModelOnly is a plain
 * model-in/model-out node, so it chains inline and just returns the tuple to use in
 * place of the checkpoint's own MODEL output downstream.
 */
function buildLoraChain(
  nodes: Record<string, { class_type: string; inputs: Record<string, unknown> }>,
  startId: number,
  modelInput: [string, number],
  loras: WanLoraConfig[] | undefined
): [string, number] {
  if (!loras || loras.length === 0) return modelInput

  let current = modelInput
  let nextId = startId
  for (const lora of loras) {
    const loraNodeId = String(nextId++)
    nodes[loraNodeId] = {
      class_type: LTX_NODES.loraLoader,
      inputs: {
        model: current,
        lora_name: lora.name,
        strength_model: lora.strength,
      },
    }
    current = [loraNodeId, 0]
  }
  return current
}

/**
 * Append a LoadImage + LTXVAddGuide subgraph for reference-image character consistency
 * ("character lock", T2V only — see LTXVideoOptions.referenceImageFilename). Chains onto
 * the existing positive/negative conditioning and latent, returning the guide-augmented
 * versions to feed the sampler instead — a no-op (returns the inputs unchanged) when no
 * reference image is given, keeping the base graph byte-identical when unused.
 */
function appendReferenceImageGuide(
  nodes: Record<string, { class_type: string; inputs: Record<string, unknown> }>,
  startId: number,
  vaeOutput: [string, number],
  positiveInput: [string, number],
  negativeInput: [string, number],
  latentInput: [string, number],
  referenceImageFilename: string | undefined,
  strength: number | undefined
): { positive: [string, number]; negative: [string, number]; latent: [string, number] } {
  if (!referenceImageFilename) {
    return { positive: positiveInput, negative: negativeInput, latent: latentInput }
  }

  const loadImageId = String(startId)
  const addGuideId = String(startId + 1)
  nodes[loadImageId] = {
    class_type: LTX_NODES.loadImage,
    inputs: {
      image: referenceImageFilename,
    },
  }
  nodes[addGuideId] = {
    class_type: LTX_NODES.addGuide,
    inputs: {
      positive: positiveInput,
      negative: negativeInput,
      vae: vaeOutput,
      latent: latentInput,
      image: [loadImageId, 0],
      frame_idx: 0,
      strength: strength ?? 1.0,
    },
  }
  return { positive: [addGuideId, 0], negative: [addGuideId, 1], latent: [addGuideId, 2] }
}

/**
 * Build an LTX Text-to-Video workflow.
 * Save node ID is '11' (VHS_VideoCombine).
 */
export function createLTXVideoWorkflow(
  positivePrompt: string,
  negativePrompt: string,
  options: LTXVideoOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 768,
    height = 512,
    numFrames = 97,
    fps = 24,
    steps = 30,
    cfg = 3.0,
    seed = Math.floor(Math.random() * 2147483647),
    modelName = 'ltx-video-2b-v0.9.5.safetensors',
    clipName = 't5xxl_fp8_e4m3fn.safetensors',
    samplerName = 'euler',
    scheduler = 'simple',
    maxShift = 2.05,
    baseShift = 0.95,
    enableVaeTiling,
    loras,
    referenceImageFilename,
    referenceStrength,
  } = options

  const nodes: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {
    // 1. Load LTX checkpoint (UNet + VAE are bundled together; no standalone VAE file exists)
    '1': {
      class_type: LTX_NODES.checkpointLoader,
      inputs: {
        ckpt_name: modelName,
      },
    },
    // 2. Load CLIP for LTX (T5 text encoder — a genuinely separate file)
    '2': {
      class_type: LTX_NODES.clipLoader,
      inputs: {
        clip_name: clipName,
        type: 'ltxv',
      },
    },
    // 4. Encode positive prompt
    '4': {
      class_type: LTX_NODES.clipTextEncode,
      inputs: {
        text: positivePrompt,
        clip: ['2', 0],
      },
    },
    // 5. Encode negative prompt
    '5': {
      class_type: LTX_NODES.clipTextEncode,
      inputs: {
        text: negativePrompt,
        clip: ['2', 0],
      },
    },
    // 6. LTX conditioning (stamps frame-rate info onto the text conditioning)
    '6': {
      class_type: LTX_NODES.conditioning,
      inputs: {
        positive: ['4', 0],
        negative: ['5', 0],
        frame_rate: fps,
      },
    },
    // 7. Patch the model with LTX's sampling schedule
    '7': {
      class_type: LTX_NODES.modelSampling,
      inputs: {
        model: ['1', 0],
        max_shift: maxShift,
        base_shift: baseShift,
      },
    },
    // 8. Empty latent sized for the requested video
    '8': {
      class_type: LTX_NODES.emptyLatent,
      inputs: {
        width,
        height,
        length: numFrames,
        batch_size: 1,
      },
    },
    // 9. Native KSampler, driven by the LTX-patched model
    '9': {
      class_type: LTX_NODES.sampler,
      inputs: {
        model: ['7', 0],
        seed,
        steps,
        cfg,
        sampler_name: samplerName,
        scheduler,
        positive: ['6', 0],
        negative: ['6', 1],
        latent_image: ['8', 0],
        denoise: 1.0,
      },
    },
    // 10. Decode latent to frames
    '10': buildVaeDecodeNode(['9', 0], ['1', 2], enableVaeTiling),
    // 11. Combine frames to video
    '11': {
      class_type: LTX_NODES.videoOutput,
      inputs: {
        images: ['10', 0],
        frame_rate: fps,
        loop_count: 0,
        filename_prefix: 'ForgeUI_ltx',
        format: 'video/h264-mp4',
        pingpong: false,
        save_output: true,
      },
    },
  }

  // LoRAs (if any) are appended after node '11' and chained onto the model input of
  // ModelSamplingLTXV (node '7'), so the base graph stays byte-identical when no LoRAs
  // are requested.
  nodes['7'].inputs.model = buildLoraChain(nodes, 12, ['1', 0], loras)

  // Reference image ("character lock", T2V only) is appended after the LoRA chain and
  // patches the sampler's positive/negative/latent_image inputs — see
  // appendReferenceImageGuide.
  const guide = appendReferenceImageGuide(
    nodes, 12 + (loras?.length ?? 0), ['1', 2], ['6', 0], ['6', 1], ['8', 0],
    referenceImageFilename, referenceStrength
  )
  nodes['9'].inputs.positive = guide.positive
  nodes['9'].inputs.negative = guide.negative
  nodes['9'].inputs.latent_image = guide.latent

  return {
    prompt: nodes,
    client_id: clientId,
  }
}

/** Node ID of the VHS_VideoCombine output node */
export const LTX_SAVE_NODE_ID = '11'

/**
 * Build an LTX Image-to-Video workflow.
 * Same graph as T2V, but LTXVImgToVideo replaces EmptyLTXVLatentVideo — it takes the
 * frame-rate-stamped conditioning plus the init image and produces both the final
 * conditioning and the starting latent in one step.
 * Save node ID is '11' (VHS_VideoCombine), same as T2V.
 */
export function createLTXImageToVideoWorkflow(
  positivePrompt: string,
  negativePrompt: string,
  options: LTXImageToVideoOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 768,
    height = 512,
    numFrames = 97,
    fps = 24,
    steps = 30,
    cfg = 3.0,
    seed = Math.floor(Math.random() * 2147483647),
    modelName = 'ltx-video-2b-v0.9.5.safetensors',
    clipName = 't5xxl_fp8_e4m3fn.safetensors',
    samplerName = 'euler',
    scheduler = 'simple',
    maxShift = 2.05,
    baseShift = 0.95,
    initImageFilename,
    strength = 1.0,
    enableVaeTiling,
    loras,
  } = options

  const nodes: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {
    '1': {
      class_type: LTX_NODES.checkpointLoader,
      inputs: {
        ckpt_name: modelName,
      },
    },
    '2': {
      class_type: LTX_NODES.clipLoader,
      inputs: {
        clip_name: clipName,
        type: 'ltxv',
      },
    },
    // 3. Load the init image
    '3': {
      class_type: LTX_NODES.loadImage,
      inputs: {
        image: initImageFilename,
      },
    },
    '4': {
      class_type: LTX_NODES.clipTextEncode,
      inputs: {
        text: positivePrompt,
        clip: ['2', 0],
      },
    },
    '5': {
      class_type: LTX_NODES.clipTextEncode,
      inputs: {
        text: negativePrompt,
        clip: ['2', 0],
      },
    },
    '6': {
      class_type: LTX_NODES.conditioning,
      inputs: {
        positive: ['4', 0],
        negative: ['5', 0],
        frame_rate: fps,
      },
    },
    '7': {
      class_type: LTX_NODES.modelSampling,
      inputs: {
        model: ['1', 0],
        max_shift: maxShift,
        base_shift: baseShift,
      },
    },
    // 8. Condition on the init image and produce the starting latent
    '8': {
      class_type: LTX_NODES.imgToVideo,
      inputs: {
        positive: ['6', 0],
        negative: ['6', 1],
        vae: ['1', 2],
        image: ['3', 0],
        width,
        height,
        length: numFrames,
        batch_size: 1,
        strength,
      },
    },
    '9': {
      class_type: LTX_NODES.sampler,
      inputs: {
        model: ['7', 0],
        seed,
        steps,
        cfg,
        sampler_name: samplerName,
        scheduler,
        positive: ['8', 0],
        negative: ['8', 1],
        latent_image: ['8', 2],
        denoise: 1.0,
      },
    },
    '10': buildVaeDecodeNode(['9', 0], ['1', 2], enableVaeTiling),
    '11': {
      class_type: LTX_NODES.videoOutput,
      inputs: {
        images: ['10', 0],
        frame_rate: fps,
        loop_count: 0,
        filename_prefix: 'ForgeUI_ltx_i2v',
        format: 'video/h264-mp4',
        pingpong: false,
        save_output: true,
      },
    },
  }

  nodes['7'].inputs.model = buildLoraChain(nodes, 12, ['1', 0], loras)

  return {
    prompt: nodes,
    client_id: clientId,
  }
}
