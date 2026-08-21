import { describe, it, expect } from 'vitest'
import { createVideoUpscaleWorkflow, getVideoUpscaleSaveNodeId } from './VideoUpscaleWorkflow'

describe('createVideoUpscaleWorkflow', () => {
  it('loads the video through a batch manager and upscales every frame', () => {
    const wf = createVideoUpscaleWorkflow('clip.mp4', { scale: 4, fps: 24 }, 'c')
    expect(wf.client_id).toBe('c')
    expect(wf.prompt['1'].class_type).toBe('VHS_BatchManager')
    expect(wf.prompt['2'].class_type).toBe('VHS_LoadVideo')
    expect(wf.prompt['2'].inputs.video).toBe('clip.mp4')
    expect(wf.prompt['3'].inputs.model_name).toBe('4x-UltraSharp.pth')
    expect(wf.prompt['4'].class_type).toBe('ImageUpscaleWithModel')
  })

  it('4x output skips the downscale node and ends at node 5', () => {
    const wf = createVideoUpscaleWorkflow('clip.mp4', { scale: 4, fps: 30 }, 'c')
    const classes = Object.values(wf.prompt).map((n: any) => n.class_type)
    expect(classes).not.toContain('ImageScaleBy')
    expect(wf.prompt['5'].class_type).toBe('VHS_VideoCombine')
    expect(getVideoUpscaleSaveNodeId(4)).toBe('5')
    expect(wf.prompt['1'].inputs.frames_per_batch).toBe(2) // smaller batch for 4x
  })

  it('2x output downscales the native 4x result by 0.5 and ends at node 6', () => {
    const wf = createVideoUpscaleWorkflow('clip.mp4', { scale: 2, fps: 24 }, 'c')
    expect(wf.prompt['5'].class_type).toBe('ImageScaleBy')
    expect(wf.prompt['5'].inputs.scale_by).toBe(0.5)
    expect(wf.prompt['6'].class_type).toBe('VHS_VideoCombine')
    expect(wf.prompt['6'].inputs.images).toEqual(['5', 0]) // combine consumes the downscaled frames
    expect(getVideoUpscaleSaveNodeId(2)).toBe('6')
    expect(wf.prompt['1'].inputs.frames_per_batch).toBe(4)
  })

  it('wires source audio into the combine node when preserveAudio is set', () => {
    const withAudio = createVideoUpscaleWorkflow('clip.mp4', { scale: 4, fps: 24, preserveAudio: true }, 'c')
    expect(withAudio.prompt['5'].inputs.audio).toEqual(['2', 2]) // VHS_LoadVideo audio output

    const noAudio = createVideoUpscaleWorkflow('clip.mp4', { scale: 4, fps: 24, preserveAudio: false }, 'c')
    expect(noAudio.prompt['5'].inputs.audio).toBeUndefined()
  })
})
