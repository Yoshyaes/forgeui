/**
 * Video upscaling workflow for ComfyUI
 * Uses VHS_LoadVideo + UpscaleModelLoader + ImageUpscaleWithModel + VHS_VideoCombine
 * Requires ComfyUI-VideoHelperSuite extension
 *
 * Uses VHS_BatchManager to process frames in small batches to avoid OOM on 16GB GPUs.
 */

export interface VideoUpscaleOptions {
  model?: string          // upscale model filename (default: '4x-UltraSharp.pth')
  scale?: 2 | 4           // output scale factor (default: 2)
  preserveAudio?: boolean // preserve source audio (default: true)
  fps?: number            // source video fps (required)
}

export interface VideoUpscaleWorkflow {
  prompt: Record<string, any>
  client_id?: string
}

/**
 * Create a video upscale workflow.
 * All upscale models are natively 4x. For 2x output, we upscale 4x then
 * downscale by 0.5 using ImageScaleBy.
 *
 * Uses VHS_BatchManager to process frames in batches of 4 to prevent VRAM OOM.
 */
export function createVideoUpscaleWorkflow(
  videoFilename: string,
  options: VideoUpscaleOptions,
  clientId?: string
): VideoUpscaleWorkflow {
  const {
    model = '4x-UltraSharp.pth',
    scale = 2,
    preserveAudio = true,
    fps = 24,
  } = options

  // Node 1: Batch manager — process frames in small groups to avoid OOM
  // Lower batch size = less VRAM but slower. 4 is safe for 16GB GPUs.
  const batchSize = scale === 4 ? 2 : 4

  const nodes: Record<string, any> = {
    '1': {
      class_type: 'VHS_BatchManager',
      inputs: {
        frames_per_batch: batchSize,
      },
    },
    // 2. Load the video with batch manager
    '2': {
      class_type: 'VHS_LoadVideo',
      inputs: {
        video: videoFilename,
        force_rate: 0,
        custom_width: 0,
        custom_height: 0,
        frame_load_cap: 0,
        skip_first_frames: 0,
        select_every_nth: 1,
        meta_batch: ['1', 0],
      },
    },
    // 3. Load the upscale model
    '3': {
      class_type: 'UpscaleModelLoader',
      inputs: {
        model_name: model,
      },
    },
    // 4. Upscale frames (4x native)
    '4': {
      class_type: 'ImageUpscaleWithModel',
      inputs: {
        upscale_model: ['3', 0],
        image: ['2', 0],
      },
    },
  }

  // The image source for the final combine node
  let imageSource: [string, number] = ['4', 0]
  let nextNodeId = 5

  // For 2x scale, downscale the 4x result by 0.5
  if (scale === 2) {
    const scaleNodeId = String(nextNodeId++)
    nodes[scaleNodeId] = {
      class_type: 'ImageScaleBy',
      inputs: {
        image: ['4', 0],
        upscale_method: 'lanczos',
        scale_by: 0.5,
      },
    }
    imageSource = [scaleNodeId, 0]
  }

  // Combine frames back into video
  const saveNodeId = String(nextNodeId++)
  const combineInputs: Record<string, any> = {
    images: imageSource,
    frame_rate: fps,
    loop_count: 0,
    filename_prefix: `ForgeUI_video_upscaled_${scale}x`,
    format: 'video/h264-mp4',
    pingpong: false,
    save_output: true,
  }

  // Preserve audio from the source video
  // VHS_LoadVideo outputs: 0=IMAGE, 1=frame_count(INT), 2=audio(AUDIO), 3=video_info
  if (preserveAudio) {
    combineInputs.audio = ['2', 2]
  }

  nodes[saveNodeId] = {
    class_type: 'VHS_VideoCombine',
    inputs: combineInputs,
  }

  return {
    prompt: nodes,
    client_id: clientId,
  }
}

/** Get the save node ID based on scale (node IDs shift due to batch manager + optional scale node) */
export function getVideoUpscaleSaveNodeId(scale: 2 | 4): string {
  // With batch manager: nodes 1-4 are fixed, then 5=ImageScaleBy (2x only), then VHS_VideoCombine
  return scale === 2 ? '6' : '5'
}
