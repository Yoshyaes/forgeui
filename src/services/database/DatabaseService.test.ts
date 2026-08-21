import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// Point Electron's userData at a throwaway temp dir so the JSON store writes
// to real disk we can inspect + reset. vi.hoisted runs before the mock factory.
const { dataRoot } = vi.hoisted(() => {
  const os = require('node:os')
  const fs = require('node:fs')
  const path = require('node:path')
  return { dataRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'forgeui-db-')) }
})

vi.mock('electron', () => ({
  app: { getPath: () => dataRoot, getName: () => 'forgeui' },
}))

// Import after the mock is registered.
import { databaseService, type GeneratedImage, type GeneratedVideo } from './DatabaseService'

const dbFile = path.join(dataRoot, 'data', 'forgeui.json')

function makeImage(id: string, overrides: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    id,
    prompt: `prompt ${id}`,
    negativePrompt: '',
    provider: 'comfyui',
    mode: 'creative',
    deviceSize: 'desktop',
    width: 512,
    height: 512,
    imageUrl: `http://img/${id}`,
    timestamp: '2026-01-01T00:00:00.000Z',
    cost: null,
    favorite: false,
    tags: [],
    collectionId: null,
    ...overrides,
  }
}

function makeVideo(id: string, overrides: Partial<GeneratedVideo> = {}): GeneratedVideo {
  return {
    id,
    prompt: `video ${id}`,
    negativePrompt: '',
    model: 'wan-t2v',
    duration: 5,
    width: 832,
    height: 480,
    fps: 15,
    filePath: `/videos/${id}.mp4`,
    videoUrl: `forge-video://${id}`,
    timestamp: '2026-01-01T00:00:00.000Z',
    favorite: false,
    tags: [],
    projectId: null,
    metadata: {},
    ...overrides,
  }
}

const EMPTY_DB = { projects: [], assets: [], generations: [], collections: [], workspaces: [], customTemplates: [], videos: [] }

beforeEach(() => {
  // Fresh, empty database for every test. We must write an empty file (not just
  // delete it): load() only overwrites in-memory data when the file exists, so a
  // missing file would leave the singleton's data from the previous test intact.
  fs.mkdirSync(path.join(dataRoot, 'data'), { recursive: true })
  fs.writeFileSync(dbFile, JSON.stringify(EMPTY_DB), 'utf-8')
  databaseService.initialize()
})

afterAll(() => {
  fs.rmSync(dataRoot, { recursive: true, force: true })
})

describe('initialize', () => {
  it('creates the data directory and starts empty', () => {
    expect(fs.existsSync(path.join(dataRoot, 'data'))).toBe(true)
    expect(databaseService.listProjects()).toEqual([])
    expect(databaseService.listGenerations().total).toBe(0)
  })
})

describe('project CRUD', () => {
  it('creates, reads, updates, and deletes a project', () => {
    databaseService.createProject('p1', 'First', '{"a":1}')
    expect(databaseService.getProject('p1')?.name).toBe('First')

    const updated = databaseService.updateProject('p1', { name: 'Renamed' })
    expect(updated?.name).toBe('Renamed')
    expect(databaseService.updateProject('missing', { name: 'x' })).toBeNull()

    expect(databaseService.deleteProject('p1')).toBe(true)
    expect(databaseService.getProject('p1')).toBeNull()
    expect(databaseService.deleteProject('p1')).toBe(false)
  })

  it('lists projects newest-updated first', () => {
    databaseService.createProject('a', 'A')
    databaseService.createProject('b', 'B')
    databaseService.updateProject('a', { name: 'A2' }) // touches updated_at
    expect(databaseService.listProjects().map((p) => p.id)).toEqual(['a', 'b'])
  })
})

describe('persistence', () => {
  it('writes generations to disk and reloads them on re-initialize', () => {
    databaseService.addGeneration(makeImage('g1'))

    // The JSON file on disk reflects the write.
    const onDisk = JSON.parse(fs.readFileSync(dbFile, 'utf-8'))
    expect(onDisk.generations).toHaveLength(1)
    expect(onDisk.generations[0].id).toBe('g1')

    // A fresh load() (via initialize) restores the same data from disk.
    databaseService.initialize()
    expect(databaseService.getGeneration('g1')?.prompt).toBe('prompt g1')
  })
})

describe('listGenerations filtering', () => {
  beforeEach(() => {
    databaseService.addGeneration(makeImage('a', { provider: 'comfyui', mode: 'creative', prompt: 'a sunset', favorite: true, tags: ['nature'] }))
    databaseService.addGeneration(makeImage('b', { provider: 'openai', mode: 'ui-design', prompt: 'a dashboard', favorite: false, tags: ['ui'] }))
    databaseService.addGeneration(makeImage('c', { provider: 'replicate', mode: 'creative', prompt: 'a portrait', favorite: true, tags: ['nature', 'people'] }))
  })

  it('filters by free-text search on the prompt', () => {
    expect(databaseService.listGenerations({ filters: { search: 'dashboard' } }).items.map((i) => i.id)).toEqual(['b'])
  })

  it('filters by provider and mode', () => {
    expect(databaseService.listGenerations({ filters: { providers: ['comfyui', 'replicate'] } }).total).toBe(2)
    expect(databaseService.listGenerations({ filters: { modes: ['ui-design'] } }).items.map((i) => i.id)).toEqual(['b'])
  })

  it('filters by favorite flag and tags', () => {
    expect(databaseService.listGenerations({ filters: { favorites: true } }).total).toBe(2)
    expect(databaseService.listGenerations({ filters: { tags: ['people'] } }).items.map((i) => i.id)).toEqual(['c'])
  })

  it('paginates with limit/offset while reporting the full total', () => {
    const page = databaseService.listGenerations({ limit: 2, offset: 1 })
    expect(page.total).toBe(3)
    expect(page.items).toHaveLength(2)
  })
})

describe('listGenerations sorting', () => {
  beforeEach(() => {
    databaseService.addGeneration(makeImage('old', { timestamp: '2026-01-01T00:00:00.000Z', cost: 0.5, prompt: 'banana' }))
    databaseService.addGeneration(makeImage('new', { timestamp: '2026-03-01T00:00:00.000Z', cost: 0.1, prompt: 'apple' }))
  })

  it('defaults to newest-first by timestamp', () => {
    expect(databaseService.listGenerations().items.map((i) => i.id)).toEqual(['new', 'old'])
  })

  it('sorts by cost ascending', () => {
    expect(databaseService.listGenerations({ sortBy: 'cost', sortOrder: 'asc' }).items.map((i) => i.id)).toEqual(['new', 'old'])
  })

  it('sorts by prompt alphabetically', () => {
    expect(databaseService.listGenerations({ sortBy: 'prompt', sortOrder: 'asc' }).items.map((i) => i.id)).toEqual(['new', 'old'])
  })
})

describe('generation mutations', () => {
  it('updates, deletes, and bulk-deletes', () => {
    databaseService.addGeneration(makeImage('a'))
    databaseService.addGeneration(makeImage('b'))
    databaseService.addGeneration(makeImage('c'))

    expect(databaseService.updateGeneration('a', { favorite: true })?.favorite).toBe(true)
    expect(databaseService.updateGeneration('missing', { favorite: true })).toBeNull()

    expect(databaseService.deleteGeneration('a')).toBe(true)
    expect(databaseService.bulkDeleteGenerations(['b', 'c', 'gone'])).toBe(2)
    expect(databaseService.listGenerations().total).toBe(0)
  })
})

describe('collections', () => {
  it('computes imageCount from member generations and nulls references on delete', () => {
    databaseService.createCollection({ id: 'col1', name: 'Faves', description: '', color: '#000', createdAt: 'x', updatedAt: 'x', coverImageId: null })
    databaseService.addGeneration(makeImage('a', { collectionId: 'col1' }))
    databaseService.addGeneration(makeImage('b', { collectionId: 'col1' }))

    expect(databaseService.listCollections()[0].imageCount).toBe(2)

    expect(databaseService.deleteCollection('col1')).toBe(true)
    expect(databaseService.listCollections()).toHaveLength(0)
    // images survive but lose their collection reference
    expect(databaseService.getGeneration('a')?.collectionId).toBeNull()
  })
})

describe('getGenerationStats + getAllTags', () => {
  it('aggregates counts, cost, and favorites', () => {
    databaseService.addGeneration(makeImage('a', { provider: 'comfyui', mode: 'creative', cost: 0, favorite: true, tags: ['x'] }))
    databaseService.addGeneration(makeImage('b', { provider: 'openai', mode: 'ui-design', cost: 0.25, favorite: false, tags: ['y', 'x'] }))

    const stats = databaseService.getGenerationStats()
    expect(stats.total).toBe(2)
    expect(stats.byProvider.comfyui).toBe(1)
    expect(stats.byMode['ui-design']).toBe(1)
    expect(stats.totalCost).toBeCloseTo(0.25)
    expect(stats.favorites).toBe(1)

    expect(databaseService.getAllTags()).toEqual(['x', 'y']) // unique + sorted
  })
})

describe('video operations', () => {
  it('adds, filters, updates, and deletes videos', () => {
    databaseService.addVideo(makeVideo('v1', { model: 'wan-t2v', timestamp: '2026-01-01T00:00:00.000Z', favorite: false }))
    databaseService.addVideo(makeVideo('v2', { model: 'ltx-t2v', timestamp: '2026-02-01T00:00:00.000Z', favorite: true }))

    // newest first
    expect(databaseService.listVideos().items.map((v) => v.id)).toEqual(['v2', 'v1'])
    expect(databaseService.listVideos({ filters: { model: 'ltx-t2v' } }).items.map((v) => v.id)).toEqual(['v2'])
    expect(databaseService.listVideos({ filters: { favorites: true } }).total).toBe(1)

    expect(databaseService.updateVideo('v1', { favorite: true })?.favorite).toBe(true)
    expect(databaseService.deleteVideo('v1')).toBe(true)
    expect(databaseService.getVideo('v1')).toBeNull()
  })
})

describe('full project lifecycle', () => {
  it('creates a FullProject and reads it back', () => {
    const fp = databaseService.createFullProject('My Design', 'w1')
    expect(fp.metadata.name).toBe('My Design')
    expect(fp.metadata.workspaceId).toBe('w1')

    const loaded = databaseService.getFullProject(fp.metadata.id)
    expect(loaded?.metadata.name).toBe('My Design')
    expect(loaded?.canvas).toBeDefined()
    // also visible through the legacy project list
    expect(databaseService.listProjects().map((p) => p.id)).toContain(fp.metadata.id)
  })

  it('migrates a legacy project (raw canvas JSON) into FullProject shape', () => {
    databaseService.createProject('legacy', 'Legacy', JSON.stringify({ objects: [{ id: 'o1' }], zoom: 2 }))
    const migrated = databaseService.getFullProject('legacy')
    expect(migrated?.metadata.id).toBe('legacy')
    expect(migrated?.canvas.objects).toHaveLength(1)
    expect(migrated?.canvas.zoom).toBe(2)
  })

  it('saveFullProject persists edits and is a no-op for unknown ids', () => {
    const fp = databaseService.createFullProject('Original')
    fp.metadata.name = 'Updated'
    databaseService.saveFullProject(fp)
    expect(databaseService.getFullProject(fp.metadata.id)?.metadata.name).toBe('Updated')

    // unknown id: nothing throws, nothing added
    const before = databaseService.listProjects().length
    databaseService.saveFullProject({ ...fp, metadata: { ...fp.metadata, id: 'nope' } } as never)
    expect(databaseService.listProjects().length).toBe(before)
  })

  it('duplicateProject copies content with regenerated canvas object ids', () => {
    const fp = databaseService.createFullProject('Source')
    fp.canvas.objects = [{ id: 'o1', type: 'rectangle' } as never]
    databaseService.saveFullProject(fp)

    const dup = databaseService.duplicateProject(fp.metadata.id)
    expect(dup?.metadata.name).toBe('Source (Copy)')
    expect(dup?.metadata.id).not.toBe(fp.metadata.id)
    expect(dup?.canvas.objects[0].id).not.toBe('o1') // regenerated
    expect(databaseService.duplicateProject('missing')).toBeNull()
  })

  it('getRecentProjects sorts by lastOpenedAt descending', () => {
    databaseService.createFullProject('A')
    databaseService.createFullProject('B')
    const recent = databaseService.getRecentProjects(10)
    expect(recent).toHaveLength(2)
    expect(new Date(recent[0].lastOpenedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(recent[1].lastOpenedAt).getTime()
    )
  })
})

describe('workspaces', () => {
  const wsInput = (overrides: Record<string, any> = {}) =>
    ({ name: 'WS', color: '#3B82F6', parentId: null, sortOrder: 0, ...overrides }) as never

  it('creates, lists (by sortOrder), updates, and gets workspaces', () => {
    const a = databaseService.createWorkspace(wsInput({ name: 'Second', sortOrder: 2 }))
    const b = databaseService.createWorkspace(wsInput({ name: 'First', sortOrder: 1 }))
    expect(databaseService.listWorkspaces().map((w) => w.id)).toEqual([b.id, a.id]) // sortOrder asc

    expect(databaseService.updateWorkspace(a.id, { name: 'Renamed' })?.name).toBe('Renamed')
    expect(databaseService.getWorkspace(a.id)?.name).toBe('Renamed')
    expect(databaseService.updateWorkspace('missing', { name: 'x' })).toBeNull()
  })

  it('deleting a workspace reparents children and moves its projects to root', () => {
    const parent = databaseService.createWorkspace(wsInput({ name: 'Parent' }))
    const child = databaseService.createWorkspace(wsInput({ name: 'Child', parentId: parent.id }))
    const project = databaseService.createFullProject('In Parent', parent.id)

    expect(databaseService.deleteWorkspace(parent.id)).toBe(true)
    expect(databaseService.getWorkspace(parent.id)).toBeNull()
    // child reparented to root
    expect(databaseService.getWorkspace(child.id)?.parentId).toBeNull()
    // project moved to root
    expect(databaseService.getFullProject(project.metadata.id)?.metadata.workspaceId).toBeNull()
  })

  it('getProjectsInWorkspace filters by workspace id', () => {
    const ws = databaseService.createWorkspace(wsInput())
    const inWs = databaseService.createFullProject('Inside', ws.id)
    databaseService.createFullProject('Root', null)
    expect(databaseService.getProjectsInWorkspace(ws.id).map((p) => p.id)).toEqual([inWs.metadata.id])
    expect(databaseService.getProjectsInWorkspace(null).map((p) => p.name)).toContain('Root')
  })
})

describe('templates', () => {
  it('exposes built-ins plus custom templates and creates one from a project', () => {
    const builtInCount = databaseService.getTemplates().length
    expect(builtInCount).toBeGreaterThan(0)

    const fp = databaseService.createFullProject('Base')
    const tpl = databaseService.createTemplateFromProject(fp.metadata.id, 'My Template', 'desc')
    expect(tpl?.name).toBe('My Template')
    expect(tpl?.isBuiltIn).toBe(false)

    expect(databaseService.getTemplates().length).toBe(builtInCount + 1)
    expect(databaseService.getTemplate(tpl!.id)?.name).toBe('My Template')

    expect(databaseService.deleteTemplate(tpl!.id)).toBe(true)
    expect(databaseService.getTemplates().length).toBe(builtInCount)
  })

  it('returns null when templating a non-existent project', () => {
    expect(databaseService.createTemplateFromProject('missing', 'x', 'y')).toBeNull()
  })
})

describe('appendAIOutput', () => {
  it('appends an image generation record into the project AI history', () => {
    const fp = databaseService.createFullProject('AI Project')
    const ok = databaseService.appendAIOutput(fp.metadata.id, {
      type: 'image',
      data: { id: 'gen1' } as never,
    })
    expect(ok).toBe(true)
    expect(databaseService.getFullProject(fp.metadata.id)?.aiHistory.imageGenerations).toHaveLength(1)
  })

  it('returns false for an unknown project', () => {
    expect(databaseService.appendAIOutput('missing', { type: 'image', data: {} as never })).toBe(false)
  })
})
