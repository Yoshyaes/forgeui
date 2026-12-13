import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  checkWorkflowAgainstComfy,
  checkWorkflowSchema,
  describeSchemaProblems,
  type ObjectInfo,
  type WorkflowNodes,
} from './nodeSchema'
import { buildVideoGraphVariants, videoGraphNodeTypes } from './videoGraphVariants'
import { VIDEO_SNAPSHOT_PATH } from './videoSchemaSnapshot'

const snapshot = JSON.parse(fs.readFileSync(path.resolve(VIDEO_SNAPSHOT_PATH), 'utf8')) as ObjectInfo

const info: ObjectInfo = {
  Loader: { input: { required: { name: [[]] } }, output: ['MODEL'] },
  Img: { input: { required: { image: [[]] } }, output: ['IMAGE', 'MASK'] },
  Encode: {
    input: {
      required: { width: ['INT'], force_offload: ['BOOLEAN'] },
      optional: { vae: ['WANVAE'], start_image: ['IMAGE'] },
      hidden: { unique_id: 'UNIQUE_ID' },
    },
    output: ['EMBEDS'],
  },
  Any: { input: { required: { value: ['*'] } }, output: ['*'] },
}

describe('checkWorkflowSchema', () => {
  it('passes a graph whose inputs all match', () => {
    const prompt: WorkflowNodes = {
      '1': { class_type: 'Img', inputs: { image: 'a.png' } },
      '2': { class_type: 'Encode', inputs: { width: 832, force_offload: true, start_image: ['1', 0] } },
    }
    expect(checkWorkflowSchema(prompt, info)).toEqual([])
  })

  it('names an input the node does not declare (the old WanVideoImageToVideoEncode "model")', () => {
    const prompt: WorkflowNodes = {
      '4': { class_type: 'Loader', inputs: { name: 'm' } },
      '8': { class_type: 'Encode', inputs: { model: ['4', 0], width: 832, force_offload: true } },
    }
    const problems = checkWorkflowSchema(prompt, info)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ nodeId: '8', classType: 'Encode', kind: 'unknown-input', input: 'model' })
    expect(problems[0].message).toContain('Encode (node 8) has no input "model"')
  })

  it('names a required input that is not set', () => {
    const problems = checkWorkflowSchema({ '2': { class_type: 'Encode', inputs: { width: 1 } } }, info)
    expect(problems.map(p => [p.kind, p.input])).toEqual([['missing-input', 'force_offload']])
  })

  it('reports a node that is not installed', () => {
    const problems = checkWorkflowSchema({ '9': { class_type: 'Gone', inputs: {} } }, info)
    expect(problems[0]).toMatchObject({ kind: 'missing-node', classType: 'Gone' })
    expect(problems[0].message).toContain('Gone (node 9) is not installed')
  })

  it('reports a link whose type changed', () => {
    const prompt: WorkflowNodes = {
      '4': { class_type: 'Loader', inputs: { name: 'm' } },
      '2': { class_type: 'Encode', inputs: { width: 1, force_offload: true, vae: ['4', 0] } },
    }
    const problems = checkWorkflowSchema(prompt, info)
    expect(problems[0]).toMatchObject({ kind: 'link-type', input: 'vae' })
    expect(problems[0].message).toContain('expects WANVAE')
  })

  it('reports a link to a missing node or output', () => {
    const prompt: WorkflowNodes = {
      '1': { class_type: 'Img', inputs: { image: 'a.png' } },
      '2': { class_type: 'Encode', inputs: { width: 1, force_offload: true, start_image: ['7', 0], vae: ['1', 5] } },
    }
    expect(checkWorkflowSchema(prompt, info).map(p => [p.kind, p.input])).toEqual([
      ['bad-link', 'start_image'],
      ['bad-link', 'vae'],
    ])
  })

  it('accepts hidden inputs and wildcard types', () => {
    const prompt: WorkflowNodes = {
      '1': { class_type: 'Img', inputs: { image: 'a.png' } },
      '2': { class_type: 'Any', inputs: { value: ['1', 1] } },
      '3': { class_type: 'Encode', inputs: { width: 1, force_offload: true, unique_id: 'x' } },
    }
    expect(checkWorkflowSchema(prompt, info)).toEqual([])
  })
})

describe('describeSchemaProblems', () => {
  it('lists each node and input, capped at 8', () => {
    const problems = Array.from({ length: 10 }, (_, i) => ({
      nodeId: String(i),
      classType: 'X',
      kind: 'unknown-input' as const,
      input: 'y',
      message: `X (node ${i}) has no input "y".`,
    }))
    const text = describeSchemaProblems(problems, 'Wan image-to-video graph')
    expect(text).toContain("ForgeUI's Wan image-to-video graph does not match")
    expect(text).toContain('X (node 0) has no input "y".')
    expect(text).toContain('...and 2 more.')
  })
})

describe('checkWorkflowAgainstComfy', () => {
  const prompt: WorkflowNodes = { '8': { class_type: 'Encode', inputs: { model: 1, width: 1, force_offload: true } } }

  it('fetches only the node types in the graph and checks them', async () => {
    const fetchImpl = vi.fn(async (_url: string) => ({ ok: true, json: async () => ({ Encode: info.Encode }) }) as Response)
    const result = await checkWorkflowAgainstComfy('http://127.0.0.1:8000', prompt, fetchImpl as unknown as typeof fetch)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe('http://127.0.0.1:8000/object_info/Encode')
    expect('problems' in result && result.problems.map(p => p.input)).toEqual(['model'])
  })

  it('reports an unknown node when ComfyUI answers {} for it', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response)
    const result = await checkWorkflowAgainstComfy('http://x', prompt, fetchImpl as unknown as typeof fetch)
    expect('problems' in result && result.problems[0].kind).toBe('missing-node')
  })

  it('says ComfyUI is unreachable instead of throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('fetch failed')
    })
    const result = await checkWorkflowAgainstComfy('http://x', prompt, fetchImpl as unknown as typeof fetch)
    expect(result).toEqual({ unreachable: 'fetch failed' })
  })
})

describe('video graphs against the saved /object_info snapshot', () => {
  it('the snapshot has every node type the video graphs use (refresh it with npm run test:comfy-schema -- --write-snapshot)', () => {
    expect(videoGraphNodeTypes().filter(t => !snapshot[t])).toEqual([])
  })

  for (const variant of buildVideoGraphVariants()) {
    it(`${variant.name} matches the snapshot`, () => {
      expect(checkWorkflowSchema(variant.prompt, snapshot).map(p => p.message)).toEqual([])
    })
  }

  it('would have caught the pre-2026-12 Wan I2V graph (model/clip_vision/image on WanVideoImageToVideoEncode)', () => {
    const oldEncode: WorkflowNodes = {
      '4': { class_type: 'WanVideoModelLoader', inputs: { model: 'm', base_precision: 'bf16', quantization: 'disabled', load_device: 'offload_device' } },
      '5': { class_type: 'WanVideoVAELoader', inputs: { model_name: 'v' } },
      '7': { class_type: 'LoadImage', inputs: { image: 'a.png' } },
      '8': {
        class_type: 'WanVideoImageToVideoEncode',
        inputs: {
          model: ['4', 0],
          clip_vision: ['4', 0],
          vae: ['5', 0],
          image: ['7', 0],
          width: 832,
          height: 480,
          num_frames: 81,
          noise_aug_strength: 0,
          start_latent_strength: 1,
          end_latent_strength: 1,
          force_offload: true,
        },
      },
    }
    const unknown = checkWorkflowSchema(oldEncode, snapshot)
      .filter(p => p.kind === 'unknown-input')
      .map(p => p.input)
    expect(unknown).toEqual(['model', 'clip_vision', 'image'])
  })
})
