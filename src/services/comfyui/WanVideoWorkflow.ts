/**
 * Wan 2.1 Video Generation Workflows
 *
 * Supports text-to-video and image-to-video generation via Wan 2.1 (Alibaba).
 * Requires ComfyUI-WanVideoWrapper: https://github.com/kijai/ComfyUI-WanVideoWrapper
 * Requires VideoHelperSuite (VHS): https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite
 *
 * Node class_type names are verified at runtime via checkVideoModels().
 */

import { ComfyUIWorkflow } from './ComfyUIService'
import { CameraMove, appendCameraControl, CAMERA_CONTROL_FRAME_COUNT } from './CameraControlWorkflow'

export interface WanLoraConfig {
  name: string
  strength: number // 0.0-1.0
}

export interface WanVideoOptions {
  width?: number
  height?: number
  numFrames?: number
  fps?: number
  steps?: number
  cfg?: number
  shift?: number
  seed?: number
  motionStrength?: number       // image-to-video only (0.0–1.0)
  initImageFilename?: string    // image-to-video only: filename in ComfyUI uploads
  modelName?: string
  vaeName?: string
  clipVisionName?: string       // image-to-video only: a file in models/clip_vision (ViT-H/14)
  t5Name?: string
  teaCache?: boolean
  teaCacheThreshold?: number
  blocksToSwap?: number         // for VRAM management (default 20)
  /**
   * WanVideoSampler force_offload (default true). When true the sampler moves the GPU part of
   * the model back to system RAM after the last step, which needs ~8 GB of free RAM at that
   * moment; on a 32 GB machine that crashed ComfyUI (see VideoGenerationService's
   * WAN_SAFE_DEFAULTS, which turns it off and frees memory via POST /free instead).
   */
  offloadAfterSampling?: boolean
  loras?: WanLoraConfig[]       // chained onto the diffusion model before sampling
  enableVaeTiling?: boolean     // required at 720p+ to avoid VRAM OOM during decode
  cameraMoves?: CameraMove[]    // only honored when numFrames === 81 — see CameraControlWorkflow.ts
  referenceImageFilename?: string // T2V only ("character lock", via WanVideoVACEEncode) — filename already uploaded to ComfyUI
  /**
   * T2V only (video-to-video style transfer, via WanVideoVACEEncode's input_frames).
   * Filename of an existing video already uploaded to ComfyUI — its motion/content
   * carries through, driven by a new prompt describing the target style. Composable
   * with referenceImageFilename: VACE takes both ref_images and input_frames as
   * independent optional inputs on the same node.
   */
  sourceVideoFilename?: string
  /**
   * T2V only — ambient/SFX audio generated jointly with the video via Ovi (bundled in
   * ComfyUI-WanVideoWrapper's Ovi/ subfolder, wired per Kijai's own example workflow
   * wanvideo_2_2_5B_Ovi_image_to_video_audio_example_01.json). NOT dialogue/lipsync.
   *
   * UNVERIFIED — cannot be live-tested. Ovi is fused into WanVideoSampler's own
   * denoising step (audio and video latents co-sample), not a post-process, and it
   * requires a separate Ovi-trained checkpoint (WanVideo/Ovi/Wan_2_1_Ovi_video_model_
   * bf16.safetensors per the example — the model's own source gates this via
   * `is_ovi_audio_model = patch_size == [1]`, an architecture property the installed
   * Wan2_1-T2V-14B_fp8_e4m3fn.safetensors checkpoint does not have). Also needs the
   * MMAudio VAE (mmaudio_vae_16k_fp32.safetensors) and BigVGAN vocoder
   * (mmaudio_vocoder_bigvgan_best_netG_fp32.safetensors) — none of these three files are
   * installed. Set modelName to the Ovi checkpoint when enabling this.
   */
  enableOviAudio?: boolean
  mmAudioVaeName?: string
  mmAudioVocoderName?: string
  oviAudioCfg?: number          // default 3.0, matching the example workflow
  oviNegativePrompt?: string    // optional, distinct from the video's negative prompt (e.g. "robotic, muffled, echo, distorted")
}

/** CLIP vision model for Wan I2V; ViT-H/14, the same weights Wan 2.1 was trained with. */
export const WAN_DEFAULT_CLIP_VISION = 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors'

// Actual node class_type names from ComfyUI-WanVideoWrapper (plus ComfyUI's own CLIPVisionLoader)
export const WAN_NODES = {
  modelLoader: 'WanVideoModelLoader',
  vaeLoader: 'WanVideoVAELoader',
  t5Loader: 'LoadWanVideoT5TextEncoder',
  textEncode: 'WanVideoTextEncode',
  emptyEmbeds: 'WanVideoEmptyEmbeds',
  sampler: 'WanVideoSampler',
  decode: 'WanVideoDecode',
  blockSwap: 'WanVideoBlockSwap',
  i2vEncode: 'WanVideoImageToVideoEncode',
  clipVisionLoader: 'CLIPVisionLoader',
  clipVisionEncode: 'WanVideoClipVisionEncode',
  videoOutput: 'VHS_VideoCombine',
  loadVideo: 'VHS_LoadVideo',
  vaceEncode: 'WanVideoVACEEncode',
  loraSelect: 'WanVideoLoraSelect',
  oviMMAudioVaeLoader: 'OviMMAudioVAELoader',
  oviCFG: 'WanVideoOviCFG',
  oviEmptyAudioLatents: 'WanVideoEmptyMMAudioLatents',
  oviDecodeAudio: 'WanVideoDecodeOviAudio',
} as const

type NodeMap = Record<string, { class_type: string; inputs: Record<string, unknown> }>

/**
 * Append a chain of WanVideoLoraSelect nodes to `nodes`, starting at `startId`.
 *
 * Verified against the live node schema: WanVideoLoraSelect has no `model` input or
 * output at all — it takes `lora`/`strength` and an optional `prev_lora` (for chaining
 * multiple LoRAs) and outputs a WANVIDLORA stack. That stack plugs into
 * WanVideoModelLoader's optional `lora` input, NOT into the sampler's `model` input.
 * Returns the final [nodeId, outputIndex] tuple, or undefined when `loras` is empty
 * (keeps the base graph byte-identical to before LoRA support existed).
 */
function buildLoraStack(
  nodes: NodeMap,
  startId: number,
  loras: WanLoraConfig[] | undefined
): [string, number] | undefined {
  if (!loras || loras.length === 0) return undefined

  let prevLora: [string, number] | undefined
  let nextId = startId
  for (const lora of loras) {
    const loraNodeId = String(nextId++)
    nodes[loraNodeId] = {
      class_type: WAN_NODES.loraSelect,
      inputs: {
        lora: lora.name,
        strength: lora.strength,
        ...(prevLora ? { prev_lora: prevLora } : {}),
      },
    }
    prevLora = [loraNodeId, 0]
  }
  return prevLora
}

/**
 * Append a WanVideoVACEEncode subgraph for reference-image character consistency
 * ("character lock") and/or video-to-video style transfer. Verified against the live
 * node source (ComfyUI-WanVideoWrapper/nodes.py WanVideoVACEEncode.process): it's
 * self-contained — needs only the VAE loader already in the base graph — and produces a
 * WANVIDIMAGE_EMBEDS output of the exact type the sampler already consumes, so it can
 * fully replace WanVideoEmptyEmbeds as the sampler's `image_embeds` input. No extra
 * "VACE model" file is required — that's a separate, optional enhancement
 * (WanVideoVACEModelSelect).
 *
 * `ref_images` (a LoadImage) and `input_frames` (a VHS_LoadVideo, format-tuned for Wan)
 * are independent optional inputs on the same VACEEncode call, so reference image and
 * source video are composable — either, both, or neither can be given.
 *
 * Returns the new [nodeId, outputIndex] WANVIDIMAGE_EMBEDS tuple, or undefined when
 * neither is given (keeps the base graph byte-identical when unused).
 */
function appendReferenceImageEmbeds(
  nodes: NodeMap,
  startId: number,
  vaeOutput: [string, number],
  referenceImageFilename: string | undefined,
  sourceVideoFilename: string | undefined,
  width: number,
  height: number,
  numFrames: number
): [string, number] | undefined {
  if (!referenceImageFilename && !sourceVideoFilename) return undefined

  let nextId = startId
  const vaceInputs: Record<string, unknown> = {
    vae: vaeOutput,
    width,
    height,
    num_frames: numFrames,
    strength: 1.0,
    vace_start_percent: 0.0,
    vace_end_percent: 1.0,
  }

  if (referenceImageFilename) {
    const loadImageId = String(nextId++)
    nodes[loadImageId] = {
      class_type: 'LoadImage',
      inputs: {
        image: referenceImageFilename,
      },
    }
    vaceInputs.ref_images = [loadImageId, 0]
  }

  if (sourceVideoFilename) {
    const loadVideoId = String(nextId++)
    nodes[loadVideoId] = {
      class_type: WAN_NODES.loadVideo,
      inputs: {
        video: sourceVideoFilename,
        force_rate: 0,
        custom_width: 0,
        custom_height: 0,
        frame_load_cap: numFrames,
        skip_first_frames: 0,
        select_every_nth: 1,
        format: 'Wan',
      },
    }
    vaceInputs.input_frames = [loadVideoId, 0]
  }

  const vaceEncodeId = String(nextId++)
  nodes[vaceEncodeId] = {
    class_type: WAN_NODES.vaceEncode,
    inputs: vaceInputs,
  }
  return [vaceEncodeId, 0]
}

/**
 * Append the Ovi audio subgraph — wired to match Kijai's own example workflow
 * (wanvideo_2_2_5B_Ovi_image_to_video_audio_example_01.json) exactly: an
 * OviMMAudioVAELoader + WanVideoEmptyMMAudioLatents feed the sampler's `samples`
 * input directly (no merge node needed for a fresh, non-continuation generation),
 * WanVideoOviCFG wraps the text embeds, and — after the sampler exists —
 * WanVideoDecodeOviAudio reads the sampler's own combined output (it returns both
 * the video latent and latent_ovi_audio in one dict) alongside the mmaudio_vae.
 *
 * UNVERIFIED — see WanVideoOptions.enableOviAudio's docstring for why.
 */
function appendOviAudio(
  nodes: NodeMap,
  startId: number,
  textEmbedsInput: [string, number],
  t5Output: [string, number],
  mmAudioVaeName: string | undefined,
  mmAudioVocoderName: string | undefined,
  oviAudioCfg: number | undefined,
  oviNegativePrompt: string | undefined
): { textEmbeds: [string, number]; emptyAudioLatents: [string, number]; mmAudioVae: [string, number] } {
  let nextId = startId

  const vaeLoaderId = String(nextId++)
  nodes[vaeLoaderId] = {
    class_type: WAN_NODES.oviMMAudioVaeLoader,
    inputs: {
      vae: mmAudioVaeName ?? 'mmaudio_vae_16k_fp32.safetensors',
      vocoder: mmAudioVocoderName ?? 'mmaudio_vocoder_bigvgan_best_netG_fp32.safetensors',
      precision: 'fp32',
    },
  }

  const emptyAudioId = String(nextId++)
  nodes[emptyAudioId] = {
    class_type: WAN_NODES.oviEmptyAudioLatents,
    inputs: {
      length: 157, // matches the example workflow's default
    },
  }

  let oviNegativeEmbeds: [string, number] | undefined
  if (oviNegativePrompt) {
    const negId = String(nextId++)
    nodes[negId] = {
      class_type: WAN_NODES.textEncode,
      inputs: {
        positive_prompt: '',
        negative_prompt: oviNegativePrompt,
        t5: t5Output,
        force_offload: true,
      },
    }
    oviNegativeEmbeds = [negId, 0]
  }

  const cfgId = String(nextId++)
  nodes[cfgId] = {
    class_type: WAN_NODES.oviCFG,
    inputs: {
      original_text_embeds: textEmbedsInput,
      ovi_audio_cfg: oviAudioCfg ?? 3.0,
      ...(oviNegativeEmbeds ? { ovi_negative_text_embeds: oviNegativeEmbeds } : {}),
    },
  }

  return {
    textEmbeds: [cfgId, 0],
    emptyAudioLatents: [emptyAudioId, 0],
    mmAudioVae: [vaeLoaderId, 0],
  }
}

/**
 * Build a Wan 2.1 Text-to-Video workflow.
 * Save node ID is '9' (VHS_VideoCombine).
 */
export function createWanT2VWorkflow(
  positivePrompt: string,
  negativePrompt: string,
  options: WanVideoOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 832,
    height = 480,
    numFrames = 81,
    fps = 15,
    steps = 30,
    cfg = 6.0,
    shift = 5.0,
    seed = Math.floor(Math.random() * 2147483647),
    modelName = 'Wan2_1-T2V-14B_fp8_e4m3fn.safetensors',
    vaeName = 'Wan2_1_VAE_bf16.safetensors',
    t5Name = 'umt5-xxl-enc-fp8_e4m3fn.safetensors',
    blocksToSwap = 20,
    offloadAfterSampling = true,
    loras,
    enableVaeTiling = false,
    cameraMoves,
    referenceImageFilename,
    sourceVideoFilename,
    enableOviAudio,
    mmAudioVaeName,
    mmAudioVocoderName,
    oviAudioCfg,
    oviNegativePrompt,
  } = options

  const nodes: NodeMap = {
    // 1. Load T5 text encoder
    '1': {
      class_type: WAN_NODES.t5Loader,
      inputs: {
        model_name: t5Name,
        precision: 'bf16',
        load_device: 'offload_device',
        quantization: t5Name.includes('fp8') ? 'fp8_e4m3fn' : 'disabled',
      },
    },
    // 2. Encode text prompts
    '2': {
      class_type: WAN_NODES.textEncode,
      inputs: {
        positive_prompt: positivePrompt,
        negative_prompt: negativePrompt,
        t5: ['1', 0],
        force_offload: true,
      },
    },
    // 3. Block swap config (VRAM management)
    '3': {
      class_type: WAN_NODES.blockSwap,
      inputs: {
        blocks_to_swap: blocksToSwap,
        offload_img_emb: false,
        offload_txt_emb: false,
        vace_blocks_to_swap: 0,
      },
    },
    // 4. Load Wan diffusion model
    '4': {
      class_type: WAN_NODES.modelLoader,
      inputs: {
        model: modelName,
        base_precision: 'bf16',
        quantization: modelName.includes('fp8_e4m3fn') ? 'fp8_e4m3fn' : 'disabled',
        load_device: 'offload_device',
        attention_mode: 'sdpa',
        block_swap_args: ['3', 0],
      },
    },
    // 5. Load VAE
    '5': {
      class_type: WAN_NODES.vaeLoader,
      inputs: {
        model_name: vaeName,
        precision: 'bf16',
      },
    },
    // 6. Empty image embeds (T2V has no reference image)
    '6': {
      class_type: WAN_NODES.emptyEmbeds,
      inputs: {
        width,
        height,
        num_frames: numFrames,
      },
    },
    // 7. Sample video
    '7': {
      class_type: WAN_NODES.sampler,
      inputs: {
        model: ['4', 0],
        image_embeds: ['6', 0],
        text_embeds: ['2', 0],
        steps,
        cfg,
        shift,
        seed,
        force_offload: offloadAfterSampling,
        scheduler: 'unipc',
        riflex_freq_index: 0,
      },
    },
    // 8. Decode latent to frames
    '8': {
      class_type: WAN_NODES.decode,
      inputs: {
        vae: ['5', 0],
        samples: ['7', 0],
        enable_vae_tiling: enableVaeTiling,
        tile_x: 272,
        tile_y: 272,
        tile_stride_x: 144,
        tile_stride_y: 128,
      },
    },
    // 9. Combine frames to video
    '9': {
      class_type: WAN_NODES.videoOutput,
      inputs: {
        images: ['8', 0],
        frame_rate: fps,
        loop_count: 0,
        filename_prefix: 'ForgeUI_wan',
        format: 'video/h264-mp4',
        pingpong: false,
        save_output: true,
      },
    },
  }

  // LoRAs (if any) are appended after node '9' and plugged into the model loader's
  // `lora` input, so the base graph stays byte-identical when no LoRAs are requested.
  let nextId = 10
  const loraStack = buildLoraStack(nodes, nextId, loras)
  if (loraStack) nodes['4'].inputs.lora = loraStack
  nextId += loras?.length ?? 0

  // Camera control (if requested) patches the model loader's output further. Only
  // wired in at numFrames === 81 — see CameraControlWorkflow.ts for why.
  const cameraApplies = numFrames === CAMERA_CONTROL_FRAME_COUNT && !!cameraMoves && cameraMoves.length > 0
  const modelForSampler = cameraApplies
    ? appendCameraControl(nodes, String(nextId), ['4', 0], cameraMoves, width, height, numFrames)
    : ['4', 0] as [string, number]
  nodes['7'].inputs.model = modelForSampler
  if (cameraApplies) nextId += 1

  // Reference image ("character lock") and/or source video (video-to-video style
  // transfer), via WanVideoVACEEncode, replaces the empty embeds as the sampler's
  // image_embeds source — see appendReferenceImageEmbeds.
  const referenceEmbeds = appendReferenceImageEmbeds(
    nodes, nextId, ['5', 0], referenceImageFilename, sourceVideoFilename, width, height, numFrames
  )
  if (referenceEmbeds) nodes['7'].inputs.image_embeds = referenceEmbeds
  nextId += (referenceImageFilename ? 1 : 0) + (sourceVideoFilename ? 1 : 0) + (referenceEmbeds ? 1 : 0)

  // Ovi audio (UNVERIFIED — see WanVideoOptions.enableOviAudio's docstring) wraps the
  // sampler's text_embeds and adds empty audio latents as its `samples` input; after
  // the sampler exists, WanVideoDecodeOviAudio reads the sampler's own combined output
  // and feeds VHS_VideoCombine's (previously unused) audio input.
  if (enableOviAudio) {
    const ovi = appendOviAudio(
      nodes, nextId, ['2', 0], ['1', 0], mmAudioVaeName, mmAudioVocoderName, oviAudioCfg, oviNegativePrompt
    )
    nodes['7'].inputs.text_embeds = ovi.textEmbeds
    nodes['7'].inputs.samples = ovi.emptyAudioLatents
    // appendOviAudio consumes 3 ids (vae loader, empty audio latents, OviCFG), plus 1
    // more if an Ovi-specific negative prompt added a second text-encode call.
    nextId += 3 + (oviNegativePrompt ? 1 : 0)

    const decodeAudioId = String(nextId++)
    nodes[decodeAudioId] = {
      class_type: WAN_NODES.oviDecodeAudio,
      inputs: {
        mmaudio_vae: ovi.mmAudioVae,
        samples: ['7', 0],
      },
    }
    nodes['9'].inputs.audio = [decodeAudioId, 0]
  }

  return {
    prompt: nodes,
    client_id: clientId,
  }
}

/**
 * Build a Wan 2.1 Image-to-Video workflow.
 * Save node ID is '11' (VHS_VideoCombine).
 * The init image must already be uploaded to ComfyUI's input folder.
 */
export function createWanI2VWorkflow(
  positivePrompt: string,
  negativePrompt: string,
  options: WanVideoOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 832,
    height = 480,
    numFrames = 81,
    fps = 15,
    steps = 30,
    cfg = 6.0,
    shift = 5.0,
    seed = Math.floor(Math.random() * 2147483647),
    initImageFilename = '',
    modelName = 'Wan2_1-I2V-14B-480P_fp8_e4m3fn.safetensors',
    clipVisionName = WAN_DEFAULT_CLIP_VISION,
    vaeName = 'Wan2_1_VAE_bf16.safetensors',
    t5Name = 'umt5-xxl-enc-fp8_e4m3fn.safetensors',
    blocksToSwap = 20,
    offloadAfterSampling = true,
    loras,
    enableVaeTiling = false,
    cameraMoves,
  } = options

  const nodes: NodeMap = {
    // 1. Load T5 text encoder
    '1': {
      class_type: WAN_NODES.t5Loader,
      inputs: {
        model_name: t5Name,
        precision: 'bf16',
        load_device: 'offload_device',
        quantization: t5Name.includes('fp8') ? 'fp8_e4m3fn' : 'disabled',
      },
    },
    // 2. Encode text prompts
    '2': {
      class_type: WAN_NODES.textEncode,
      inputs: {
        positive_prompt: positivePrompt,
        negative_prompt: negativePrompt,
        t5: ['1', 0],
        force_offload: true,
      },
    },
    // 3. Block swap config
    '3': {
      class_type: WAN_NODES.blockSwap,
      inputs: {
        blocks_to_swap: blocksToSwap,
        offload_img_emb: false,
        offload_txt_emb: false,
        vace_blocks_to_swap: 0,
      },
    },
    // 4. Load Wan I2V diffusion model
    '4': {
      class_type: WAN_NODES.modelLoader,
      inputs: {
        model: modelName,
        base_precision: 'bf16',
        quantization: modelName.includes('fp8_e4m3fn') ? 'fp8_e4m3fn' : 'disabled',
        load_device: 'offload_device',
        attention_mode: 'sdpa',
        block_swap_args: ['3', 0],
      },
    },
    // 5. Load VAE
    '5': {
      class_type: WAN_NODES.vaeLoader,
      inputs: {
        model_name: vaeName,
        precision: 'bf16',
      },
    },
    // 6. Load CLIP vision (ViT-H/14). ComfyUI's own loader, so ComfyUI manages its memory.
    //    Wan 2.1's image tower is OpenCLIP ViT-H/14 (laion2B); clip_vision_h and
    //    open-clip-xlm-roberta-large-vit-huge-14_visual are the same weights.
    '6': {
      class_type: WAN_NODES.clipVisionLoader,
      inputs: {
        clip_name: clipVisionName,
      },
    },
    // 7. Load init image
    '7': {
      class_type: 'LoadImage',
      inputs: {
        image: initImageFilename,
      },
    },
    // 8. Encode image for I2V. Since the WanVideoWrapper update of 2026, this node no
    //    longer takes the model or the CLIP vision model: the CLIP encode is its own node
    //    (12, below) wired into clip_embeds, and the image goes in as start_image.
    '8': {
      class_type: WAN_NODES.i2vEncode,
      inputs: {
        vae: ['5', 0],
        clip_embeds: ['12', 0],
        start_image: ['7', 0],
        width,
        height,
        num_frames: numFrames,
        noise_aug_strength: 0.0,
        start_latent_strength: 1.0,
        end_latent_strength: 1.0,
        force_offload: true,
        // Only matters with an end image; the plain 14B I2V model is not a Fun/FLF2V model.
        fun_or_fl2v_model: false,
        tiled_vae: enableVaeTiling,
      },
    },
    // 9. Sample video
    '9': {
      class_type: WAN_NODES.sampler,
      inputs: {
        model: ['4', 0],
        image_embeds: ['8', 0],
        text_embeds: ['2', 0],
        steps,
        cfg,
        shift,
        seed,
        force_offload: offloadAfterSampling,
        scheduler: 'unipc',
        riflex_freq_index: 0,
      },
    },
    // 10. Decode frames
    '10': {
      class_type: WAN_NODES.decode,
      inputs: {
        vae: ['5', 0],
        samples: ['9', 0],
        enable_vae_tiling: enableVaeTiling,
        tile_x: 272,
        tile_y: 272,
        tile_stride_x: 144,
        tile_stride_y: 128,
      },
    },
    // 11. Combine to video
    '11': {
      class_type: WAN_NODES.videoOutput,
      inputs: {
        images: ['10', 0],
        frame_rate: fps,
        loop_count: 0,
        filename_prefix: 'ForgeUI_wan_i2v',
        format: 'video/h264-mp4',
        pingpong: false,
        save_output: true,
      },
    },
  }

  // 12. CLIP vision encode of the init image, feeding node 8's clip_embeds.
  nodes['12'] = {
    class_type: WAN_NODES.clipVisionEncode,
    inputs: {
      clip_vision: ['6', 0],
      image_1: ['7', 0],
      strength_1: 1.0,
      strength_2: 1.0,
      crop: 'center',
      combine_embeds: 'average',
      force_offload: true,
    },
  }

  // LoRAs (if any) are appended after node '12' and plugged into the model loader's
  // `lora` input, so the base graph is unchanged when unused.
  const loraStack = buildLoraStack(nodes, 13, loras)
  if (loraStack) nodes['4'].inputs.lora = loraStack

  // Camera control patches the sampler's model only — the i2v image encode step (node
  // '8') doesn't run denoising/attention, so it has no use for the trajectory patch.
  // Only wired in at numFrames === 81 — see CameraControlWorkflow.ts for why.
  const nextId = 13 + (loras?.length ?? 0)
  const modelForSampler = numFrames === CAMERA_CONTROL_FRAME_COUNT
    ? appendCameraControl(nodes, String(nextId), ['4', 0], cameraMoves, width, height, numFrames)
    : ['4', 0] as [string, number]
  nodes['9'].inputs.model = modelForSampler

  return {
    prompt: nodes,
    client_id: clientId,
  }
}

/** Node ID of the VHS_VideoCombine output node in T2V workflow */
export const WAN_T2V_SAVE_NODE_ID = '9'
/** Node ID of the VHS_VideoCombine output node in I2V workflow */
export const WAN_I2V_SAVE_NODE_ID = '11'
