import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { v4 as uuidv4 } from 'uuid'
import type {
  FullProject,
  ProjectMetadata,
  ProjectCanvasState,
  ProjectAIHistory,
  ProjectSettings,
  ProjectTemplate,
  Workspace,
  RecentProject,
  PipelineRunRecord,
  GenerationRecord,
  CodeGenerationRecord
} from './types'
// Value imports (constants used at runtime). These were previously pulled in via
// `require('./types')` inside methods to "avoid a circular dependency", but types.ts
// only imports a canvas type and never references this module, so a static import is
// safe — and it's resolvable under bundler/test environments unlike a raw require.
import {
  BUILT_IN_TEMPLATES,
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_CANVAS_STATE,
  DEFAULT_AI_HISTORY
} from './types'

// Re-export types from types.ts
export * from './types'

export interface Project {
  id: string
  name: string
  created_at: string
  updated_at: string
  thumbnail: string | null
  data: string // JSON string of canvas state or FullProject
}

export interface ProjectSummary {
  id: string
  name: string
  created_at: string
  updated_at: string
  thumbnail: string | null
  workspaceId?: string | null
}

interface Asset {
  id: string
  project_id: string | null
  name: string
  type: string
  path: string
  created_at: string
}

// Gallery types
export type ImageProvider = 'comfyui' | 'openai' | 'replicate'
export type GenerationMode = 'creative' | 'ui-design'
export type DeviceSize = 'mobile' | 'tablet' | 'desktop'

export interface GeneratedImage {
  id: string
  prompt: string
  negativePrompt: string
  provider: ImageProvider
  mode: GenerationMode
  deviceSize: DeviceSize
  width: number
  height: number
  imageUrl: string
  localPath?: string
  thumbnailPath?: string
  timestamp: string
  cost: number | null
  favorite: boolean
  tags: string[]
  collectionId: string | null
}

export interface GeneratedImageSummary {
  id: string
  prompt: string
  provider: ImageProvider
  mode: GenerationMode
  imageUrl: string
  localPath?: string
  thumbnailPath?: string
  timestamp: string
  favorite: boolean
  width: number
  height: number
}

export interface ImageCollection {
  id: string
  name: string
  description: string
  color: string
  createdAt: string
  updatedAt: string
  coverImageId: string | null
  imageCount?: number
}

export interface GalleryFilters {
  search?: string
  providers?: ImageProvider[]
  modes?: GenerationMode[]
  favorites?: boolean
  collectionId?: string | null
  tags?: string[]
}

export type GallerySortBy = 'timestamp' | 'cost' | 'prompt' | 'favorite'
export type GallerySortOrder = 'asc' | 'desc'

export interface ListGenerationsOptions {
  limit?: number
  offset?: number
  filters?: GalleryFilters
  sortBy?: GallerySortBy
  sortOrder?: GallerySortOrder
}

// ============ VIDEO TYPES ============

export type VideoModel = 'wan-t2v' | 'wan-i2v' | 'ltx-t2v' | 'ltx-i2v'

export interface GeneratedVideo {
  id: string
  prompt: string
  negativePrompt: string
  model: VideoModel
  duration: number
  width: number
  height: number
  fps: number
  filePath: string
  thumbnailPath?: string
  videoUrl: string
  timestamp: string
  favorite: boolean
  tags: string[]
  projectId: string | null
  initImagePath?: string
  metadata: {
    steps?: number
    seed?: number
    guidanceScale?: number
    motionStrength?: number
    shotPrompts?: string[] // Director mode: the per-shot prompts stitched into this video
  }
}

export interface GeneratedVideoSummary {
  id: string
  prompt: string
  model: VideoModel
  filePath: string
  thumbnailPath?: string
  videoUrl: string
  timestamp: string
  favorite: boolean
  width: number
  height: number
  duration: number
  fps: number
}

export interface VideoFilters {
  search?: string
  model?: VideoModel
  favorites?: boolean
}

export interface ListVideosOptions {
  limit?: number
  offset?: number
  filters?: VideoFilters
}

interface DatabaseData {
  projects: Project[]
  assets: Asset[]
  generations: GeneratedImage[]
  collections: ImageCollection[]
  workspaces: Workspace[]
  customTemplates: ProjectTemplate[]
  videos: GeneratedVideo[]
}

class DatabaseService {
  private dataPath: string = ''
  private data: DatabaseData = { projects: [], assets: [], generations: [], collections: [], workspaces: [], customTemplates: [], videos: [] }

  initialize() {
    // Get user data path
    const userDataPath = app.getPath('userData')
    const dataDir = path.join(userDataPath, 'data')

    // Ensure data directory exists
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true })
    }

    this.dataPath = path.join(dataDir, 'forgeui.json')
    this.load()

    return this
  }

  private load() {
    try {
      if (fs.existsSync(this.dataPath)) {
        const content = fs.readFileSync(this.dataPath, 'utf-8')
        this.data = JSON.parse(content)
      }
    } catch (error) {
      console.error('Failed to load database:', error)
      this.data = { projects: [], assets: [], generations: [], collections: [], workspaces: [], customTemplates: [] }
    }

    // Ensure new arrays exist for migration from older data
    if (!this.data.generations) this.data.generations = []
    if (!this.data.collections) this.data.collections = []
    if (!this.data.workspaces) this.data.workspaces = []
    if (!this.data.customTemplates) this.data.customTemplates = []
    if (!this.data.videos) this.data.videos = []
  }

  private save() {
    try {
      fs.writeFileSync(this.dataPath, JSON.stringify(this.data, null, 2), 'utf-8')
    } catch (error) {
      console.error('Failed to save database:', error)
    }
  }

  // Project operations
  createProject(id: string, name: string, data: string = '{}'): Project {
    const now = new Date().toISOString()
    const project: Project = {
      id,
      name,
      created_at: now,
      updated_at: now,
      thumbnail: null,
      data
    }

    this.data.projects.push(project)
    this.save()

    return project
  }

  getProject(id: string): Project | null {
    return this.data.projects.find(p => p.id === id) || null
  }

  listProjects(): ProjectSummary[] {
    return this.data.projects
      .map(p => ({
        id: p.id,
        name: p.name,
        created_at: p.created_at,
        updated_at: p.updated_at,
        thumbnail: p.thumbnail
      }))
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
  }

  updateProject(id: string, updates: Partial<Pick<Project, 'name' | 'data' | 'thumbnail'>>): Project | null {
    const index = this.data.projects.findIndex(p => p.id === id)
    if (index === -1) return null

    const project = this.data.projects[index]

    if (updates.name !== undefined) project.name = updates.name
    if (updates.data !== undefined) project.data = updates.data
    if (updates.thumbnail !== undefined) project.thumbnail = updates.thumbnail

    project.updated_at = new Date().toISOString()

    this.save()
    return project
  }

  deleteProject(id: string): boolean {
    const initialLength = this.data.projects.length
    this.data.projects = this.data.projects.filter(p => p.id !== id)
    // Also delete associated assets
    this.data.assets = this.data.assets.filter(a => a.project_id !== id)

    if (this.data.projects.length < initialLength) {
      this.save()
      return true
    }
    return false
  }

  // Asset operations
  addAsset(id: string, projectId: string | null, name: string, type: string, filePath: string): void {
    const asset: Asset = {
      id,
      project_id: projectId,
      name,
      type,
      path: filePath,
      created_at: new Date().toISOString()
    }

    this.data.assets.push(asset)
    this.save()
  }

  getProjectAssets(projectId: string): { id: string; name: string; type: string; path: string }[] {
    return this.data.assets
      .filter(a => a.project_id === projectId)
      .map(a => ({ id: a.id, name: a.name, type: a.type, path: a.path }))
  }

  deleteAsset(id: string): boolean {
    const initialLength = this.data.assets.length
    this.data.assets = this.data.assets.filter(a => a.id !== id)

    if (this.data.assets.length < initialLength) {
      this.save()
      return true
    }
    return false
  }

  close() {
    // No-op for JSON storage, but keeping for API compatibility
  }

  // ============ GENERATION OPERATIONS ============

  addGeneration(generation: GeneratedImage): GeneratedImage {
    this.data.generations.push(generation)
    this.save()
    return generation
  }

  getGeneration(id: string): GeneratedImage | null {
    return this.data.generations.find(g => g.id === id) || null
  }

  listGenerations(options?: ListGenerationsOptions): { items: GeneratedImageSummary[]; total: number } {
    let filtered = [...this.data.generations]

    // Apply filters
    if (options?.filters) {
      const f = options.filters

      if (f.search) {
        const searchLower = f.search.toLowerCase()
        filtered = filtered.filter(g =>
          g.prompt.toLowerCase().includes(searchLower)
        )
      }

      if (f.providers && f.providers.length > 0) {
        filtered = filtered.filter(g => f.providers!.includes(g.provider))
      }

      if (f.modes && f.modes.length > 0) {
        filtered = filtered.filter(g => f.modes!.includes(g.mode))
      }

      if (f.favorites !== undefined && f.favorites !== null) {
        filtered = filtered.filter(g => g.favorite === f.favorites)
      }

      if (f.collectionId !== undefined) {
        filtered = filtered.filter(g => g.collectionId === f.collectionId)
      }

      if (f.tags && f.tags.length > 0) {
        filtered = filtered.filter(g =>
          f.tags!.some(tag => g.tags.includes(tag))
        )
      }
    }

    // Sort
    const sortBy = options?.sortBy || 'timestamp'
    const sortOrder = options?.sortOrder || 'desc'

    filtered.sort((a, b) => {
      let comparison = 0
      switch (sortBy) {
        case 'timestamp':
          comparison = new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
          break
        case 'cost':
          comparison = (a.cost || 0) - (b.cost || 0)
          break
        case 'prompt':
          comparison = a.prompt.localeCompare(b.prompt)
          break
        case 'favorite':
          comparison = (a.favorite ? 1 : 0) - (b.favorite ? 1 : 0)
          break
      }
      return sortOrder === 'desc' ? -comparison : comparison
    })

    const total = filtered.length

    // Paginate
    if (options?.offset) {
      filtered = filtered.slice(options.offset)
    }
    if (options?.limit) {
      filtered = filtered.slice(0, options.limit)
    }

    // Map to summary
    const items: GeneratedImageSummary[] = filtered.map(g => ({
      id: g.id,
      prompt: g.prompt,
      provider: g.provider,
      mode: g.mode,
      imageUrl: g.imageUrl,
      localPath: g.localPath,
      thumbnailPath: g.thumbnailPath,
      timestamp: g.timestamp,
      favorite: g.favorite,
      width: g.width,
      height: g.height,
    }))

    return { items, total }
  }

  updateGeneration(id: string, updates: Partial<GeneratedImage>): GeneratedImage | null {
    const index = this.data.generations.findIndex(g => g.id === id)
    if (index === -1) return null

    this.data.generations[index] = {
      ...this.data.generations[index],
      ...updates,
    }
    this.save()
    return this.data.generations[index]
  }

  deleteGeneration(id: string): boolean {
    const initialLength = this.data.generations.length
    this.data.generations = this.data.generations.filter(g => g.id !== id)
    if (this.data.generations.length < initialLength) {
      this.save()
      return true
    }
    return false
  }

  bulkDeleteGenerations(ids: string[]): number {
    const initialLength = this.data.generations.length
    this.data.generations = this.data.generations.filter(g => !ids.includes(g.id))
    const deletedCount = initialLength - this.data.generations.length
    if (deletedCount > 0) {
      this.save()
    }
    return deletedCount
  }

  // ============ COLLECTION OPERATIONS ============

  createCollection(collection: Omit<ImageCollection, 'imageCount'>): ImageCollection {
    const newCollection: ImageCollection = {
      ...collection,
      imageCount: 0,
    }
    this.data.collections.push(newCollection)
    this.save()
    return newCollection
  }

  getCollection(id: string): ImageCollection | null {
    const collection = this.data.collections.find(c => c.id === id)
    if (!collection) return null
    return {
      ...collection,
      imageCount: this.data.generations.filter(g => g.collectionId === id).length,
    }
  }

  listCollections(): ImageCollection[] {
    return this.data.collections.map(c => ({
      ...c,
      imageCount: this.data.generations.filter(g => g.collectionId === c.id).length,
    }))
  }

  updateCollection(id: string, updates: Partial<ImageCollection>): ImageCollection | null {
    const index = this.data.collections.findIndex(c => c.id === id)
    if (index === -1) return null

    this.data.collections[index] = {
      ...this.data.collections[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    }
    this.save()
    return {
      ...this.data.collections[index],
      imageCount: this.data.generations.filter(g => g.collectionId === id).length,
    }
  }

  deleteCollection(id: string): boolean {
    const initialLength = this.data.collections.length
    this.data.collections = this.data.collections.filter(c => c.id !== id)

    // Remove collection reference from images (don't delete images)
    this.data.generations = this.data.generations.map(g =>
      g.collectionId === id ? { ...g, collectionId: null } : g
    )

    if (this.data.collections.length < initialLength) {
      this.save()
      return true
    }
    return false
  }

  // ============ UTILITY OPERATIONS ============

  getAllTags(): string[] {
    const tagSet = new Set<string>()
    this.data.generations.forEach(g => g.tags.forEach(t => tagSet.add(t)))
    return Array.from(tagSet).sort()
  }

  getGenerationStats(): {
    total: number
    byProvider: Record<string, number>
    byMode: Record<string, number>
    totalCost: number
    favorites: number
  } {
    const generations = this.data.generations
    return {
      total: generations.length,
      byProvider: {
        comfyui: generations.filter(g => g.provider === 'comfyui').length,
        openai: generations.filter(g => g.provider === 'openai').length,
        replicate: generations.filter(g => g.provider === 'replicate').length,
      },
      byMode: {
        creative: generations.filter(g => g.mode === 'creative').length,
        'ui-design': generations.filter(g => g.mode === 'ui-design').length,
      },
      totalCost: generations.reduce((sum, g) => sum + (g.cost || 0), 0),
      favorites: generations.filter(g => g.favorite).length,
    }
  }

  // ============ FULL PROJECT OPERATIONS ============

  createFullProject(
    name: string,
    workspaceId?: string | null,
    template?: ProjectTemplate
  ): FullProject {
    const now = new Date().toISOString()
    const id = uuidv4()

    const fullProject: FullProject = {
      metadata: {
        id,
        name,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        thumbnail: null,
        workspaceId: workspaceId || null,
        templateId: template?.id,
        version: 1,
        tags: []
      },
      canvas: template?.canvasState
        ? JSON.parse(JSON.stringify(template.canvasState))
        : { ...DEFAULT_CANVAS_STATE },
      aiHistory: { ...DEFAULT_AI_HISTORY, pipelineRuns: [], imageGenerations: [], codeGenerations: [] },
      settings: {
        ...DEFAULT_PROJECT_SETTINGS,
        ...template?.defaultSettings
      },
      assets: []
    }

    // Store in legacy format for backward compatibility
    const dbProject: Project = {
      id,
      name,
      created_at: now,
      updated_at: now,
      thumbnail: null,
      data: JSON.stringify(fullProject)
    }

    this.data.projects.push(dbProject)
    this.save()

    return fullProject
  }

  getFullProject(id: string): FullProject | null {
    const project = this.data.projects.find(p => p.id === id)
    if (!project) return null

    try {
      const parsed = JSON.parse(project.data)
      // Check if it's already a FullProject or legacy format
      if (parsed.metadata) {
        // Already a FullProject, update lastOpenedAt
        parsed.metadata.lastOpenedAt = new Date().toISOString()
        return parsed as FullProject
      } else {
        // Legacy format - migrate
        return this.migrateToFullProject(parsed, project)
      }
    } catch {
      // Empty or invalid data - create minimal project
      return this.migrateToFullProject({ objects: [] }, project)
    }
  }

  private migrateToFullProject(legacyData: any, rawProject: Project): FullProject {
    const now = new Date().toISOString()

    return {
      metadata: {
        id: rawProject.id,
        name: rawProject.name,
        createdAt: rawProject.created_at,
        updatedAt: rawProject.updated_at,
        lastOpenedAt: now,
        thumbnail: rawProject.thumbnail,
        workspaceId: null,
        version: 1,
        tags: []
      },
      canvas: {
        objects: legacyData.objects || [],
        zoom: legacyData.zoom || 1,
        panX: legacyData.panX || 0,
        panY: legacyData.panY || 0,
        selectedIds: []
      },
      aiHistory: { ...DEFAULT_AI_HISTORY, pipelineRuns: [], imageGenerations: [], codeGenerations: [] },
      settings: { ...DEFAULT_PROJECT_SETTINGS },
      assets: []
    }
  }

  saveFullProject(project: FullProject): void {
    const index = this.data.projects.findIndex(p => p.id === project.metadata.id)
    if (index === -1) return

    project.metadata.updatedAt = new Date().toISOString()

    this.data.projects[index] = {
      ...this.data.projects[index],
      name: project.metadata.name,
      updated_at: project.metadata.updatedAt,
      thumbnail: project.metadata.thumbnail,
      data: JSON.stringify(project)
    }

    this.save()
  }

  duplicateProject(id: string, newName?: string): FullProject | null {
    const original = this.getFullProject(id)
    if (!original) return null

    const duplicated = this.createFullProject(
      newName || `${original.metadata.name} (Copy)`,
      original.metadata.workspaceId
    )

    // Deep copy content with new IDs
    duplicated.canvas = JSON.parse(JSON.stringify(original.canvas))
    duplicated.aiHistory = JSON.parse(JSON.stringify(original.aiHistory))
    duplicated.settings = JSON.parse(JSON.stringify(original.settings))
    duplicated.assets = JSON.parse(JSON.stringify(original.assets))

    // Regenerate IDs for canvas objects
    const idMap = new Map<string, string>()
    duplicated.canvas.objects = duplicated.canvas.objects.map(obj => {
      const newId = uuidv4()
      idMap.set(obj.id, newId)
      return { ...obj, id: newId }
    })
    duplicated.canvas.selectedIds = []

    this.saveFullProject(duplicated)
    return duplicated
  }

  // ============ RECENT PROJECTS ============

  getRecentProjects(limit: number = 10): RecentProject[] {
    return this.data.projects
      .map(p => {
        try {
          const data = JSON.parse(p.data)
          const workspaceId = data.metadata?.workspaceId
          const workspace = workspaceId
            ? this.data.workspaces.find(w => w.id === workspaceId)
            : null

          return {
            projectId: p.id,
            projectName: p.name,
            workspaceName: workspace?.name,
            lastOpenedAt: data.metadata?.lastOpenedAt || p.updated_at,
            thumbnail: p.thumbnail
          }
        } catch {
          return {
            projectId: p.id,
            projectName: p.name,
            lastOpenedAt: p.updated_at,
            thumbnail: p.thumbnail
          }
        }
      })
      .sort((a, b) => new Date(b.lastOpenedAt).getTime() - new Date(a.lastOpenedAt).getTime())
      .slice(0, limit)
  }

  // ============ WORKSPACE OPERATIONS ============

  createWorkspace(workspace: Omit<Workspace, 'id' | 'createdAt' | 'updatedAt'>): Workspace {
    const now = new Date().toISOString()
    const newWorkspace: Workspace = {
      id: uuidv4(),
      ...workspace,
      createdAt: now,
      updatedAt: now
    }
    this.data.workspaces.push(newWorkspace)
    this.save()
    return newWorkspace
  }

  getWorkspace(id: string): Workspace | null {
    return this.data.workspaces.find(w => w.id === id) || null
  }

  listWorkspaces(): Workspace[] {
    return [...this.data.workspaces].sort((a, b) => a.sortOrder - b.sortOrder)
  }

  updateWorkspace(id: string, updates: Partial<Workspace>): Workspace | null {
    const index = this.data.workspaces.findIndex(w => w.id === id)
    if (index === -1) return null

    this.data.workspaces[index] = {
      ...this.data.workspaces[index],
      ...updates,
      updatedAt: new Date().toISOString()
    }
    this.save()
    return this.data.workspaces[index]
  }

  deleteWorkspace(id: string): boolean {
    // Move all projects in this workspace to root (null workspaceId)
    this.data.projects = this.data.projects.map(p => {
      try {
        const data = JSON.parse(p.data)
        if (data.metadata?.workspaceId === id) {
          data.metadata.workspaceId = null
          p.data = JSON.stringify(data)
        }
      } catch {
        // Skip if can't parse
      }
      return p
    })

    // Also handle child workspaces - move them to root
    this.data.workspaces = this.data.workspaces.map(w => {
      if (w.parentId === id) {
        return { ...w, parentId: null, updatedAt: new Date().toISOString() }
      }
      return w
    })

    const initialLength = this.data.workspaces.length
    this.data.workspaces = this.data.workspaces.filter(w => w.id !== id)

    if (this.data.workspaces.length < initialLength) {
      this.save()
      return true
    }
    return false
  }

  getProjectsInWorkspace(workspaceId: string | null): ProjectSummary[] {
    return this.data.projects
      .filter(p => {
        try {
          const data = JSON.parse(p.data)
          return data.metadata?.workspaceId === workspaceId
        } catch {
          return workspaceId === null // Legacy projects go to root
        }
      })
      .map(p => ({
        id: p.id,
        name: p.name,
        created_at: p.created_at,
        updated_at: p.updated_at,
        thumbnail: p.thumbnail,
        workspaceId
      }))
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
  }

  // ============ TEMPLATE OPERATIONS ============

  getTemplates(): ProjectTemplate[] {
    return [
      ...BUILT_IN_TEMPLATES,
      ...this.data.customTemplates
    ]
  }

  getTemplate(id: string): ProjectTemplate | null {
    return (
      BUILT_IN_TEMPLATES.find((t: ProjectTemplate) => t.id === id) ||
      this.data.customTemplates.find(t => t.id === id) ||
      null
    )
  }

  createTemplateFromProject(
    projectId: string,
    name: string,
    description: string,
    category: 'custom' = 'custom'
  ): ProjectTemplate | null {
    const project = this.getFullProject(projectId)
    if (!project) return null

    const template: ProjectTemplate = {
      id: uuidv4(),
      name,
      description,
      category,
      thumbnail: project.metadata.thumbnail || '',
      canvasState: JSON.parse(JSON.stringify(project.canvas)),
      defaultSettings: project.settings,
      isBuiltIn: false,
      createdAt: new Date().toISOString()
    }

    this.data.customTemplates.push(template)
    this.save()

    return template
  }

  deleteTemplate(id: string): boolean {
    const initialLength = this.data.customTemplates.length
    this.data.customTemplates = this.data.customTemplates.filter(t => t.id !== id)

    if (this.data.customTemplates.length < initialLength) {
      this.save()
      return true
    }
    return false
  }

  // ============ AI HISTORY OPERATIONS ============

  appendAIOutput(
    projectId: string,
    output: {
      type: 'pipeline' | 'image' | 'code'
      data: PipelineRunRecord | GenerationRecord | CodeGenerationRecord
    }
  ): boolean {
    const project = this.getFullProject(projectId)
    if (!project) return false

    switch (output.type) {
      case 'pipeline':
        project.aiHistory.pipelineRuns.push(output.data as PipelineRunRecord)
        break
      case 'image':
        project.aiHistory.imageGenerations.push(output.data as GenerationRecord)
        break
      case 'code':
        project.aiHistory.codeGenerations.push(output.data as CodeGenerationRecord)
        break
    }

    this.saveFullProject(project)
    return true
  }

  // ============ VIDEO OPERATIONS ============

  addVideo(video: GeneratedVideo): GeneratedVideo {
    this.data.videos.push(video)
    this.save()
    return video
  }

  getVideo(id: string): GeneratedVideo | null {
    return this.data.videos.find(v => v.id === id) || null
  }

  listVideos(options?: ListVideosOptions): { items: GeneratedVideoSummary[]; total: number } {
    let filtered = [...this.data.videos]

    if (options?.filters) {
      const f = options.filters

      if (f.search) {
        const searchLower = f.search.toLowerCase()
        filtered = filtered.filter(v => v.prompt.toLowerCase().includes(searchLower))
      }

      if (f.model) {
        filtered = filtered.filter(v => v.model === f.model)
      }

      if (f.favorites !== undefined && f.favorites !== null) {
        filtered = filtered.filter(v => v.favorite === f.favorites)
      }
    }

    filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

    const total = filtered.length

    if (options?.offset) filtered = filtered.slice(options.offset)
    if (options?.limit) filtered = filtered.slice(0, options.limit)

    const items: GeneratedVideoSummary[] = filtered.map(v => ({
      id: v.id,
      prompt: v.prompt,
      model: v.model,
      filePath: v.filePath,
      thumbnailPath: v.thumbnailPath,
      videoUrl: v.videoUrl,
      timestamp: v.timestamp,
      favorite: v.favorite,
      width: v.width,
      height: v.height,
      duration: v.duration,
      fps: v.fps,
    }))

    return { items, total }
  }

  updateVideo(id: string, updates: Partial<GeneratedVideo>): GeneratedVideo | null {
    const index = this.data.videos.findIndex(v => v.id === id)
    if (index === -1) return null
    this.data.videos[index] = { ...this.data.videos[index], ...updates }
    this.save()
    return this.data.videos[index]
  }

  deleteVideo(id: string): boolean {
    const initialLength = this.data.videos.length
    this.data.videos = this.data.videos.filter(v => v.id !== id)
    if (this.data.videos.length < initialLength) {
      this.save()
      return true
    }
    return false
  }
}

export const databaseService = new DatabaseService()
