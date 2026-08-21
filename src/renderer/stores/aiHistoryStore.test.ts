import { describe, it, expect, beforeEach } from 'vitest'
import { useAIHistoryStore } from './aiHistoryStore'

const store = () => useAIHistoryStore.getState()

beforeEach(() => {
  store().clear()
})

describe('adding records', () => {
  it('stamps an id + timestamp and appends each record type', () => {
    const pid = store().addPipelineRun({ linkedCanvasObjectIds: [] } as never)
    const iid = store().addImageGeneration({ prompt: 'a cat' } as never)
    const cid = store().addCodeGeneration({ code: '<App/>' } as never)

    expect(store().getPipelineRun(pid)).toMatchObject({ id: pid })
    expect(store().getPipelineRun(pid)!.timestamp).toBeTypeOf('string')
    expect(store().getImageGeneration(iid)).toMatchObject({ id: iid, prompt: 'a cat' })
    expect(store().codeGenerations).toHaveLength(1)
    expect(store().codeGenerations[0].id).toBe(cid)
  })
})

describe('linking to canvas objects', () => {
  it('marks an image generation as added to the canvas', () => {
    const iid = store().addImageGeneration({ prompt: 'p' } as never)
    store().linkToCanvasObject(iid, 'obj-1', 'image')
    const gen = store().getImageGeneration(iid)!
    expect(gen.addedToCanvas).toBe(true)
    expect(gen.canvasObjectId).toBe('obj-1')
  })

  it('appends linked object ids to a pipeline run', () => {
    const pid = store().addPipelineRun({ linkedCanvasObjectIds: [] } as never)
    store().linkToCanvasObject(pid, 'obj-2', 'pipeline')
    expect(store().getPipelineRun(pid)!.linkedCanvasObjectIds).toEqual(['obj-2'])
  })

  it('resolves the generation for a canvas object (image first, then pipeline)', () => {
    const iid = store().addImageGeneration({ prompt: 'p' } as never)
    store().linkToCanvasObject(iid, 'obj-img', 'image')
    const pid = store().addPipelineRun({ linkedCanvasObjectIds: [] } as never)
    store().linkToCanvasObject(pid, 'obj-pipe', 'pipeline')

    expect(store().getGenerationForObject('obj-img')!.id).toBe(iid)
    expect(store().getGenerationForObject('obj-pipe')!.id).toBe(pid)
    expect(store().getGenerationForObject('nope')).toBeUndefined()
  })
})

describe('updatePipelineRun', () => {
  it('merges updates into the matching run', () => {
    const pid = store().addPipelineRun({ linkedCanvasObjectIds: [], status: 'running' } as never)
    store().updatePipelineRun(pid, { status: 'completed' } as never)
    expect((store().getPipelineRun(pid) as never as { status: string }).status).toBe('completed')
  })
})

describe('project sync', () => {
  it('loads history from a project and serializes it back for save', () => {
    store().loadFromProject({
      pipelineRuns: [{ id: 'p1', linkedCanvasObjectIds: [] }],
      imageGenerations: [{ id: 'g1' }],
      codeGenerations: [],
    } as never)

    expect(store().pipelineRuns).toHaveLength(1)
    expect(store().imageGenerations[0].id).toBe('g1')

    const saved = store().getHistoryForSave()
    expect(saved).toEqual({
      pipelineRuns: [{ id: 'p1', linkedCanvasObjectIds: [] }],
      imageGenerations: [{ id: 'g1' }],
      codeGenerations: [],
    })
  })

  it('tolerates a partial project history (missing arrays default to empty)', () => {
    store().loadFromProject({ pipelineRuns: undefined, imageGenerations: undefined, codeGenerations: undefined } as never)
    expect(store().pipelineRuns).toEqual([])
    expect(store().imageGenerations).toEqual([])
  })

  it('clears all records', () => {
    store().addImageGeneration({ prompt: 'p' } as never)
    store().clear()
    expect(store().imageGenerations).toEqual([])
    expect(store().pipelineRuns).toEqual([])
    expect(store().codeGenerations).toEqual([])
  })
})
