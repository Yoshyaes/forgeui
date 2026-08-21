import { describe, it, expect, beforeEach } from 'vitest'
import { useProjectStore } from './projectStore'
import { useCanvasStore } from './canvasStore'
import { useAutoSaveStore } from './autoSaveStore'
import { installForgeAPIMock, type ForgeAPIMock } from '../../../test/mocks/forgeAPI'

let api: ForgeAPIMock
const store = () => useProjectStore.getState()

function fakeProject(overrides: Record<string, any> = {}): any {
  return {
    metadata: {
      id: 'p1',
      name: 'Proj',
      workspaceId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    canvas: { objects: [], zoom: 1, panX: 0, panY: 0, selectedIds: [] },
    settings: { autoSaveEnabled: true, autoSaveIntervalMs: 30000 },
    ...overrides,
  }
}

const sampleObject = {
  id: 'o1', type: 'rectangle', name: 'R', x: 0, y: 0, width: 10, height: 10,
  rotation: 0, fill: '#fff', stroke: '#000', strokeWidth: 1, opacity: 1, visible: true, locked: false,
}

beforeEach(() => {
  api = installForgeAPIMock()
  useCanvasStore.getState().clearAll()
  useAutoSaveStore.getState().reset()
  useProjectStore.setState({
    currentProject: null,
    isLoading: false,
    isSaving: false,
    isDirty: false,
    lastSaved: null,
    workspaces: [],
    currentWorkspaceId: null,
    recentProjects: [],
    templates: [],
  })
})

describe('createProject', () => {
  it('persists, hydrates the canvas, and lands clean', async () => {
    api.project.createFull.mockResolvedValue(fakeProject({ canvas: { objects: [sampleObject], zoom: 1, panX: 0, panY: 0, selectedIds: [] } }))

    const project = await store().createProject('Proj', 'tmpl', 'ws')

    expect(project).not.toBeNull()
    expect(api.project.createFull).toHaveBeenCalledWith('Proj', 'tmpl', 'ws')
    expect(store().currentProject?.metadata.id).toBe('p1')
    expect(store().isDirty).toBe(false)
    expect(useCanvasStore.getState().objects.size).toBe(1) // template object loaded
    expect(api.project.getRecent).toHaveBeenCalled() // recent projects refreshed
  })

  it('returns null and stays projectless when the backend returns nothing', async () => {
    api.project.createFull.mockResolvedValue(null)
    expect(await store().createProject('Proj')).toBeNull()
    expect(store().currentProject).toBeNull()
    expect(store().isLoading).toBe(false)
  })
})

describe('openProject', () => {
  it('loads the project and reports success', async () => {
    api.project.getFull.mockResolvedValue(fakeProject())
    const ok = await store().openProject('p1')
    expect(ok).toBe(true)
    expect(store().currentProject?.metadata.id).toBe('p1')
    expect(store().isDirty).toBe(false)
  })

  it('returns false when the project is not found', async () => {
    api.project.getFull.mockResolvedValue(null)
    expect(await store().openProject('missing')).toBe(false)
  })
})

describe('saveProject', () => {
  it('returns false with no current project and never calls the backend', async () => {
    expect(await store().saveProject()).toBe(false)
    expect(api.project.saveFull).not.toHaveBeenCalled()
  })

  it('saves a dirty project and clears the dirty flag', async () => {
    useProjectStore.setState({ currentProject: fakeProject(), isDirty: true })
    const ok = await store().saveProject()
    expect(ok).toBe(true)
    expect(api.project.saveFull).toHaveBeenCalledTimes(1)
    expect(store().isDirty).toBe(false)
    expect(store().lastSaved).toBeInstanceOf(Date)
  })

  it('skips the write when clean and not forced', async () => {
    useProjectStore.setState({ currentProject: fakeProject(), isDirty: false })
    expect(await store().saveProject()).toBe(true)
    expect(api.project.saveFull).not.toHaveBeenCalled()
  })
})

describe('dirty + metadata', () => {
  it('markDirty / markClean flip the flag', () => {
    useProjectStore.setState({ currentProject: fakeProject() })
    store().markDirty()
    expect(store().isDirty).toBe(true)
    store().markClean()
    expect(store().isDirty).toBe(false)
  })

  it('setProjectName updates the name and marks dirty', () => {
    useProjectStore.setState({ currentProject: fakeProject() })
    store().setProjectName('Renamed')
    expect(store().currentProject?.metadata.name).toBe('Renamed')
    expect(store().isDirty).toBe(true)
  })
})

describe('deleteProject', () => {
  it('deletes and closes the project when it is the current one', async () => {
    useProjectStore.setState({ currentProject: fakeProject() })
    const ok = await store().deleteProject('p1')
    expect(ok).toBe(true)
    expect(api.project.delete).toHaveBeenCalledWith('p1')
    expect(store().currentProject).toBeNull() // closed
  })
})

describe('workspaces', () => {
  it('loads workspaces from the backend', async () => {
    api.workspace.list.mockResolvedValue([{ id: 'w1', name: 'WS' }])
    await store().loadWorkspaces()
    expect(store().workspaces).toEqual([{ id: 'w1', name: 'WS' }])
  })

  it('creates and appends a workspace', async () => {
    api.workspace.create.mockResolvedValue({ id: 'w2', name: 'New' })
    const ws = await store().createWorkspace('New')
    expect(ws).toEqual({ id: 'w2', name: 'New' })
    expect(store().workspaces.map((w) => w.id)).toContain('w2')
  })
})

describe('duplicateProject', () => {
  it('returns the duplicate and refreshes recents', async () => {
    api.project.duplicate.mockResolvedValue(fakeProject({ metadata: { id: 'p2', name: 'Copy' } }))
    const dup = await store().duplicateProject('p1', 'Copy')
    expect(dup?.metadata.id).toBe('p2')
    expect(api.project.getRecent).toHaveBeenCalled()
  })
})
