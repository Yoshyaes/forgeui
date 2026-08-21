import { create } from 'zustand'
import { v4 as uuidv4 } from 'uuid'
import type {
  ProjectAIHistory,
  PipelineRunRecord,
  GenerationRecord,
  CodeGenerationRecord,
  PipelineConfig,
  PipelineResult
} from '../../services/database/types'

interface AIHistoryState {
  // Current session AI history (synced with project)
  pipelineRuns: PipelineRunRecord[]
  imageGenerations: GenerationRecord[]
  codeGenerations: CodeGenerationRecord[]

  // Actions - Add records
  addPipelineRun: (run: Omit<PipelineRunRecord, 'id' | 'timestamp'>) => string
  addImageGeneration: (gen: Omit<GenerationRecord, 'id' | 'timestamp'>) => string
  addCodeGeneration: (gen: Omit<CodeGenerationRecord, 'id' | 'timestamp'>) => string

  // Actions - Update records
  linkToCanvasObject: (generationId: string, objectId: string, type?: 'pipeline' | 'image') => void
  updatePipelineRun: (id: string, updates: Partial<PipelineRunRecord>) => void

  // Actions - Query
  getGenerationForObject: (objectId: string) => GenerationRecord | PipelineRunRecord | undefined
  getPipelineRun: (id: string) => PipelineRunRecord | undefined
  getImageGeneration: (id: string) => GenerationRecord | undefined

  // Actions - Sync with project
  loadFromProject: (history: ProjectAIHistory) => void
  getHistoryForSave: () => ProjectAIHistory

  // Actions - Clear
  clear: () => void
}

export const useAIHistoryStore = create<AIHistoryState>((set, get) => ({
  pipelineRuns: [],
  imageGenerations: [],
  codeGenerations: [],

  addPipelineRun: (run) => {
    const id = uuidv4()
    const record: PipelineRunRecord = {
      id,
      timestamp: new Date().toISOString(),
      ...run
    }
    set(state => ({
      pipelineRuns: [...state.pipelineRuns, record]
    }))
    return id
  },

  addImageGeneration: (gen) => {
    const id = uuidv4()
    const record: GenerationRecord = {
      id,
      timestamp: new Date().toISOString(),
      ...gen
    }
    set(state => ({
      imageGenerations: [...state.imageGenerations, record]
    }))
    return id
  },

  addCodeGeneration: (gen) => {
    const id = uuidv4()
    const record: CodeGenerationRecord = {
      id,
      timestamp: new Date().toISOString(),
      ...gen
    }
    set(state => ({
      codeGenerations: [...state.codeGenerations, record]
    }))
    return id
  },

  linkToCanvasObject: (generationId, objectId, type = 'image') => {
    if (type === 'pipeline') {
      set(state => ({
        pipelineRuns: state.pipelineRuns.map(run =>
          run.id === generationId
            ? { ...run, linkedCanvasObjectIds: [...run.linkedCanvasObjectIds, objectId] }
            : run
        )
      }))
    } else {
      set(state => ({
        imageGenerations: state.imageGenerations.map(gen =>
          gen.id === generationId
            ? { ...gen, addedToCanvas: true, canvasObjectId: objectId }
            : gen
        )
      }))
    }
  },

  updatePipelineRun: (id, updates) => {
    set(state => ({
      pipelineRuns: state.pipelineRuns.map(run =>
        run.id === id ? { ...run, ...updates } : run
      )
    }))
  },

  getGenerationForObject: (objectId) => {
    const { imageGenerations, pipelineRuns } = get()

    // Check image generations first
    const imageGen = imageGenerations.find(g => g.canvasObjectId === objectId)
    if (imageGen) return imageGen

    // Check pipeline runs
    const pipelineRun = pipelineRuns.find(r =>
      r.linkedCanvasObjectIds.includes(objectId)
    )
    return pipelineRun
  },

  getPipelineRun: (id) => {
    return get().pipelineRuns.find(r => r.id === id)
  },

  getImageGeneration: (id) => {
    return get().imageGenerations.find(g => g.id === id)
  },

  loadFromProject: (history) => {
    set({
      pipelineRuns: history.pipelineRuns || [],
      imageGenerations: history.imageGenerations || [],
      codeGenerations: history.codeGenerations || []
    })
  },

  getHistoryForSave: () => {
    const { pipelineRuns, imageGenerations, codeGenerations } = get()
    return {
      pipelineRuns,
      imageGenerations,
      codeGenerations
    }
  },

  clear: () => {
    set({
      pipelineRuns: [],
      imageGenerations: [],
      codeGenerations: []
    })
  }
}))
