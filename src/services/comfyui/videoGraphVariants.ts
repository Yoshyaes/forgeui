/**
 * Every shape of video graph ForgeUI can send to ComfyUI, built with fixed options.
 *
 * The schema tests run each of these through checkWorkflowSchema: offline against the
 * saved /object_info snapshot (videoGraphs.schema.test.ts) and against a running ComfyUI
 * (nodeSchema.live.test.ts). When a builder gains an option that adds or rewires nodes,
 * add a variant here so the tests cover it.
 */
import { createWanI2VWorkflow, createWanT2VWorkflow } from './WanVideoWorkflow'
import { createLTXImageToVideoWorkflow, createLTXVideoWorkflow } from './LTXVideoWorkflow'
import { createVideoUpscaleWorkflow } from './VideoUpscaleWorkflow'
import type { WorkflowNodes } from './nodeSchema'

export interface VideoGraphVariant {
  name: string
  prompt: WorkflowNodes
}

const POS = 'a lighthouse on a cliff, waves crashing'
const NEG = 'blurry, static'
const CLIENT = 'schema-test'
const LORAS = [
  { name: 'a.safetensors', strength: 0.8 },
  { name: 'b.safetensors', strength: 0.5 },
]

export function buildVideoGraphVariants(): VideoGraphVariant[] {
  const v: Array<[string, { prompt: Record<string, any> }]> = [
    ['wan-t2v', createWanT2VWorkflow(POS, NEG, { seed: 1 }, CLIENT)],
    ['wan-t2v + loras', createWanT2VWorkflow(POS, NEG, { seed: 1, loras: LORAS }, CLIENT)],
    ['wan-t2v + camera (81 frames)', createWanT2VWorkflow(POS, NEG, { seed: 1, numFrames: 81, cameraMoves: ['pan-left', 'zoom-in'] }, CLIENT)],
    ['wan-t2v + vae tiling', createWanT2VWorkflow(POS, NEG, { seed: 1, enableVaeTiling: true }, CLIENT)],
    ['wan-t2v + VACE reference image', createWanT2VWorkflow(POS, NEG, { seed: 1, referenceImageFilename: 'ref.png' }, CLIENT)],
    ['wan-t2v + VACE source video', createWanT2VWorkflow(POS, NEG, { seed: 1, sourceVideoFilename: 'src.mp4' }, CLIENT)],
    [
      'wan-t2v + VACE reference + source + loras + camera',
      createWanT2VWorkflow(
        POS,
        NEG,
        { seed: 1, numFrames: 81, loras: LORAS, cameraMoves: ['truck-left'], referenceImageFilename: 'ref.png', sourceVideoFilename: 'src.mp4' },
        CLIENT
      ),
    ],
    ['wan-t2v + Ovi audio', createWanT2VWorkflow(POS, NEG, { seed: 1, enableOviAudio: true }, CLIENT)],
    ['wan-t2v + Ovi audio + Ovi negative', createWanT2VWorkflow(POS, NEG, { seed: 1, enableOviAudio: true, oviNegativePrompt: 'muffled' }, CLIENT)],
    ['wan-i2v', createWanI2VWorkflow(POS, NEG, { seed: 1, initImageFilename: 'init.png' }, CLIENT)],
    ['wan-i2v 49 frames + vae tiling', createWanI2VWorkflow(POS, NEG, { seed: 1, numFrames: 49, enableVaeTiling: true, initImageFilename: 'init.png' }, CLIENT)],
    ['wan-i2v + loras', createWanI2VWorkflow(POS, NEG, { seed: 1, loras: LORAS, initImageFilename: 'init.png' }, CLIENT)],
    [
      'wan-i2v + camera (81 frames) + loras',
      createWanI2VWorkflow(POS, NEG, { seed: 1, numFrames: 81, loras: LORAS, cameraMoves: ['tilt-up'], initImageFilename: 'init.png' }, CLIENT),
    ],
    ['ltx-t2v', createLTXVideoWorkflow(POS, NEG, { seed: 1 }, CLIENT)],
    ['ltx-t2v + loras + vae tiling', createLTXVideoWorkflow(POS, NEG, { seed: 1, loras: LORAS, enableVaeTiling: true }, CLIENT)],
    ['ltx-t2v + reference image', createLTXVideoWorkflow(POS, NEG, { seed: 1, referenceImageFilename: 'ref.png' }, CLIENT)],
    ['ltx-i2v', createLTXImageToVideoWorkflow(POS, NEG, { seed: 1, initImageFilename: 'init.png' }, CLIENT)],
    ['ltx-i2v + loras + vae tiling', createLTXImageToVideoWorkflow(POS, NEG, { seed: 1, initImageFilename: 'init.png', loras: LORAS, enableVaeTiling: true }, CLIENT)],
    ['video upscale x2', createVideoUpscaleWorkflow('src.mp4', { scale: 2, fps: 24 })],
    ['video upscale x4', createVideoUpscaleWorkflow('src.mp4', { scale: 4, fps: 24 })],
  ]
  return v.map(([name, wf]) => ({ name, prompt: wf.prompt as WorkflowNodes }))
}

/** Every node type the video graphs use. */
export function videoGraphNodeTypes(): string[] {
  const types = new Set<string>()
  for (const { prompt } of buildVideoGraphVariants()) for (const n of Object.values(prompt)) types.add(n.class_type)
  return [...types].sort()
}
