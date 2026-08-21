import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type {
  FullProject,
  ProjectSettings,
  Workspace,
  RecentProject,
  ProjectTemplate
} from '../../services/database/types'
import { useCanvasStore } from './canvasStore'
import { useAIHistoryStore } from './aiHistoryStore'
import { useAutoSaveStore } from './autoSaveStore'

interface ProjectState {
  // Current project state
  currentProject: FullProject | null
  isLoading: boolean
  isSaving: boolean
  isDirty: boolean
  lastSaved: Date | null

  // Workspaces
  workspaces: Workspace[]
  currentWorkspaceId: string | null

  // Recent projects
  recentProjects: RecentProject[]

  // Templates
  templates: ProjectTemplate[]

  // Actions - Project lifecycle
  createProject: (name: string, templateId?: string, workspaceId?: string) => Promise<FullProject | null>
  openProject: (id: string) => Promise<boolean>
  saveProject: (force?: boolean) => Promise<boolean>
  closeProject: () => void
  deleteProject: (id: string) => Promise<boolean>
  duplicateProject: (id: string, newName?: string) => Promise<FullProject | null>

  // Actions - Project metadata
  setCurrentProject: (id: string | null, name: string) => void
  setProjectName: (name: string) => void
  updateProjectSettings: (settings: Partial<ProjectSettings>) => void
  moveToWorkspace: (workspaceId: string | null) => void

  // Actions - Dirty state
  markDirty: () => void
  markClean: (savedAt?: Date) => void
  clearProject: () => void

  // Actions - Workspaces
  loadWorkspaces: () => Promise<void>
  createWorkspace: (name: string, color?: string, parentId?: string) => Promise<Workspace | null>
  updateWorkspace: (id: string, updates: Partial<Workspace>) => Promise<boolean>
  deleteWorkspace: (id: string) => Promise<boolean>

  // Actions - Recent projects
  loadRecentProjects: () => Promise<void>
  clearRecentProjects: () => void

  // Actions - Templates
  loadTemplates: () => Promise<void>
  createTemplateFromProject: (name: string, description: string) => Promise<ProjectTemplate | null>

  // Legacy compatibility
  currentProjectId: string | null
  currentProjectName: string
}

export const useProjectStore = create<ProjectState>()(
  subscribeWithSelector((set, get) => ({
    currentProject: null,
    isLoading: false,
    isSaving: false,
    isDirty: false,
    lastSaved: null,
    workspaces: [],
    currentWorkspaceId: null,
    recentProjects: [],
    templates: [],

    // Legacy compatibility getters
    get currentProjectId() {
      return get().currentProject?.metadata.id ?? null
    },
    get currentProjectName() {
      return get().currentProject?.metadata.name ?? 'Untitled Project'
    },

    // ============ PROJECT LIFECYCLE ============

    createProject: async (name, templateId, workspaceId) => {
      set({ isLoading: true })
      try {
        const project = await window.forgeAPI?.project.createFull(name, templateId, workspaceId)
        if (project) {
          // Clear current canvas and load new project
          useCanvasStore.getState().clearAll()
          useAIHistoryStore.getState().clear()

          // Load canvas objects from template
          if (project.canvas?.objects?.length > 0) {
            const { addObject } = useCanvasStore.getState()
            project.canvas.objects.forEach((obj: any) => addObject(obj))
          }

          set({
            currentProject: project,
            isDirty: false,
            lastSaved: new Date(),
            currentWorkspaceId: project.metadata.workspaceId
          })

          // Refresh recent projects
          get().loadRecentProjects()

          return project
        }
        return null
      } catch (error) {
        console.error('Failed to create project:', error)
        return null
      } finally {
        set({ isLoading: false })
      }
    },

    openProject: async (id) => {
      set({ isLoading: true })
      try {
        const project = await window.forgeAPI?.project.getFull(id)
        if (project) {
          // Clear current state
          useCanvasStore.getState().clearAll()
          useAIHistoryStore.getState().clear()
          useAutoSaveStore.getState().reset()

          // Load canvas objects
          if (project.canvas?.objects?.length > 0) {
            const { addObject } = useCanvasStore.getState()
            project.canvas.objects.forEach((obj: any) => addObject(obj))
          }

          // Load AI history
          if (project.aiHistory) {
            useAIHistoryStore.getState().loadFromProject(project.aiHistory)
          }

          // Apply project settings to auto-save
          if (project.settings) {
            useAutoSaveStore.getState().setEnabled(project.settings.autoSaveEnabled)
            useAutoSaveStore.getState().setInterval(project.settings.autoSaveIntervalMs)
          }

          set({
            currentProject: project,
            isDirty: false,
            lastSaved: new Date(project.metadata.updatedAt),
            currentWorkspaceId: project.metadata.workspaceId
          })

          // Refresh recent projects
          get().loadRecentProjects()

          return true
        }
        return false
      } catch (error) {
        console.error('Failed to open project:', error)
        return false
      } finally {
        set({ isLoading: false })
      }
    },

    saveProject: async (force = false) => {
      const { currentProject, isDirty, isSaving } = get()

      if (!currentProject) return false
      if (isSaving) return false
      if (!force && !isDirty) return true

      set({ isSaving: true })
      useAutoSaveStore.getState().markSaving()

      try {
        // Gather current state
        const canvasObjects = Array.from(useCanvasStore.getState().objects.values())
        const aiHistory = useAIHistoryStore.getState().getHistoryForSave()
        const { zoom, panX, panY } = useCanvasStore.getState()

        // Update project with current state
        const updatedProject: FullProject = {
          ...currentProject,
          canvas: {
            objects: canvasObjects,
            zoom,
            panX,
            panY,
            selectedIds: []
          },
          aiHistory,
          metadata: {
            ...currentProject.metadata,
            updatedAt: new Date().toISOString()
          }
        }

        // Save to database
        await window.forgeAPI?.project.saveFull(updatedProject)

        const savedAt = new Date()
        set({
          currentProject: updatedProject,
          isDirty: false,
          lastSaved: savedAt
        })

        useAutoSaveStore.getState().markSaved()
        return true
      } catch (error) {
        console.error('Failed to save project:', error)
        useAutoSaveStore.getState().markError(String(error))
        return false
      } finally {
        set({ isSaving: false })
      }
    },

    closeProject: () => {
      useCanvasStore.getState().clearAll()
      useAIHistoryStore.getState().clear()
      useAutoSaveStore.getState().reset()

      set({
        currentProject: null,
        isDirty: false,
        lastSaved: null,
        currentWorkspaceId: null
      })
    },

    deleteProject: async (id) => {
      try {
        const success = await window.forgeAPI?.project.delete(id)
        if (success) {
          // If deleting current project, close it
          if (get().currentProject?.metadata.id === id) {
            get().closeProject()
          }
          // Refresh recent projects
          get().loadRecentProjects()
          return true
        }
        return false
      } catch (error) {
        console.error('Failed to delete project:', error)
        return false
      }
    },

    duplicateProject: async (id, newName) => {
      set({ isLoading: true })
      try {
        const duplicated = await window.forgeAPI?.project.duplicate(id, newName)
        if (duplicated) {
          // Refresh recent projects
          get().loadRecentProjects()
          return duplicated
        }
        return null
      } catch (error) {
        console.error('Failed to duplicate project:', error)
        return null
      } finally {
        set({ isLoading: false })
      }
    },

    // ============ PROJECT METADATA ============

    setCurrentProject: (id, name) => {
      const { currentProject } = get()
      if (currentProject && id === currentProject.metadata.id) {
        set({
          currentProject: {
            ...currentProject,
            metadata: { ...currentProject.metadata, name }
          }
        })
      }
    },

    setProjectName: (name) => {
      const { currentProject } = get()
      if (currentProject) {
        set({
          currentProject: {
            ...currentProject,
            metadata: { ...currentProject.metadata, name }
          },
          isDirty: true
        })
      }
    },

    updateProjectSettings: (settings) => {
      const { currentProject } = get()
      if (currentProject) {
        set({
          currentProject: {
            ...currentProject,
            settings: { ...currentProject.settings, ...settings }
          },
          isDirty: true
        })

        // Update auto-save store if relevant settings changed
        if (settings.autoSaveEnabled !== undefined) {
          useAutoSaveStore.getState().setEnabled(settings.autoSaveEnabled)
        }
        if (settings.autoSaveIntervalMs !== undefined) {
          useAutoSaveStore.getState().setInterval(settings.autoSaveIntervalMs)
        }
      }
    },

    moveToWorkspace: (workspaceId) => {
      const { currentProject } = get()
      if (currentProject) {
        set({
          currentProject: {
            ...currentProject,
            metadata: { ...currentProject.metadata, workspaceId }
          },
          currentWorkspaceId: workspaceId,
          isDirty: true
        })
      }
    },

    // ============ DIRTY STATE ============

    markDirty: () => {
      set({ isDirty: true })
      useAutoSaveStore.getState().markPending()
    },

    markClean: (savedAt = new Date()) => {
      set({ isDirty: false, lastSaved: savedAt })
    },

    clearProject: () => {
      set({
        currentProject: null,
        isDirty: false,
        lastSaved: null
      })
    },

    // ============ WORKSPACES ============

    loadWorkspaces: async () => {
      try {
        const workspaces = await window.forgeAPI?.workspace.list()
        set({ workspaces: workspaces || [] })
      } catch (error) {
        console.error('Failed to load workspaces:', error)
      }
    },

    createWorkspace: async (name, color = '#3B82F6', parentId) => {
      try {
        const workspace = await window.forgeAPI?.workspace.create(name, color, parentId)
        if (workspace) {
          set(state => ({ workspaces: [...state.workspaces, workspace] }))
          return workspace
        }
        return null
      } catch (error) {
        console.error('Failed to create workspace:', error)
        return null
      }
    },

    updateWorkspace: async (id, updates) => {
      try {
        const updated = await window.forgeAPI?.workspace.update(id, updates)
        if (updated) {
          set(state => ({
            workspaces: state.workspaces.map(w => w.id === id ? updated : w)
          }))
          return true
        }
        return false
      } catch (error) {
        console.error('Failed to update workspace:', error)
        return false
      }
    },

    deleteWorkspace: async (id) => {
      try {
        const success = await window.forgeAPI?.workspace.delete(id)
        if (success) {
          set(state => ({
            workspaces: state.workspaces.filter(w => w.id !== id)
          }))
          // If current project was in deleted workspace, update its state
          const { currentProject } = get()
          if (currentProject?.metadata.workspaceId === id) {
            set({
              currentProject: {
                ...currentProject,
                metadata: { ...currentProject.metadata, workspaceId: null }
              },
              currentWorkspaceId: null
            })
          }
          return true
        }
        return false
      } catch (error) {
        console.error('Failed to delete workspace:', error)
        return false
      }
    },

    // ============ RECENT PROJECTS ============

    loadRecentProjects: async () => {
      try {
        const recent = await window.forgeAPI?.project.getRecent(10)
        set({ recentProjects: recent || [] })
      } catch (error) {
        console.error('Failed to load recent projects:', error)
      }
    },

    clearRecentProjects: () => {
      set({ recentProjects: [] })
    },

    // ============ TEMPLATES ============

    loadTemplates: async () => {
      try {
        const templates = await window.forgeAPI?.template.list()
        set({ templates: templates || [] })
      } catch (error) {
        console.error('Failed to load templates:', error)
      }
    },

    createTemplateFromProject: async (name, description) => {
      const { currentProject } = get()
      if (!currentProject) return null

      try {
        const template = await window.forgeAPI?.template.createFromProject(
          currentProject.metadata.id,
          name,
          description
        )
        if (template) {
          set(state => ({ templates: [...state.templates, template] }))
          return template
        }
        return null
      } catch (error) {
        console.error('Failed to create template:', error)
        return null
      }
    }
  }))
)

// Subscribe to canvas changes to mark project dirty
useCanvasStore.subscribe(
  (state) => state.objects,
  () => {
    const { currentProject } = useProjectStore.getState()
    if (currentProject) {
      useProjectStore.getState().markDirty()
    }
  }
)
