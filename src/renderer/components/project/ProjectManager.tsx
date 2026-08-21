import { FC, useState, useEffect } from 'react'
import { Plus, FolderOpen, Trash2, Edit2, X, Save, Clock } from 'lucide-react'
import { useProjectStore, useCanvasStore } from '../../stores'

interface ProjectSummary {
  id: string
  name: string
  created_at: string
  updated_at: string
  thumbnail: string | null
}

export const ProjectManager: FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [newProjectName, setNewProjectName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  const { currentProjectId, setCurrentProject, clearProject } = useProjectStore()
  const { objects, clearAll } = useCanvasStore()

  useEffect(() => {
    if (isOpen) {
      loadProjects()
    }
  }, [isOpen])

  const loadProjects = async () => {
    setIsLoading(true)
    try {
      const list = await window.forgeAPI.project.list()
      setProjects(list)
    } catch (error) {
      console.error('Failed to load projects:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const createProject = async () => {
    if (!newProjectName.trim()) return

    try {
      const project = await window.forgeAPI.project.create(newProjectName.trim())
      setNewProjectName('')
      await loadProjects()
      // Open the new project
      openProject(project.id)
    } catch (error) {
      console.error('Failed to create project:', error)
    }
  }

  const openProject = async (id: string) => {
    try {
      const project = await window.forgeAPI.project.open(id)
      if (project) {
        // Clear current canvas
        clearAll()

        // Load project data
        if (project.data) {
          try {
            const data = JSON.parse(project.data)
            if (data.objects && Array.isArray(data.objects)) {
              const { addObject } = useCanvasStore.getState()
              data.objects.forEach((obj: any) => addObject(obj))
            }
          } catch {
            console.log('No valid canvas data in project')
          }
        }

        setCurrentProject(project.id, project.name)
        onClose()
      }
    } catch (error) {
      console.error('Failed to open project:', error)
    }
  }

  const saveCurrentProject = async () => {
    if (!currentProjectId) return

    try {
      const data = JSON.stringify({ objects: objects })
      await window.forgeAPI.project.save(currentProjectId, data)
      await loadProjects()
    } catch (error) {
      console.error('Failed to save project:', error)
    }
  }

  const deleteProject = async (id: string) => {
    if (!confirm('Are you sure you want to delete this project?')) return

    try {
      await window.forgeAPI.project.delete(id)
      if (currentProjectId === id) {
        clearProject()
        clearAll()
      }
      await loadProjects()
    } catch (error) {
      console.error('Failed to delete project:', error)
    }
  }

  const startRename = (project: ProjectSummary) => {
    setEditingId(project.id)
    setEditingName(project.name)
  }

  const saveRename = async () => {
    if (!editingId || !editingName.trim()) return

    try {
      await window.forgeAPI.project.rename(editingId, editingName.trim())
      setEditingId(null)
      setEditingName('')
      await loadProjects()
    } catch (error) {
      console.error('Failed to rename project:', error)
    }
  }

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
      <div className="bg-neutral-900 border border-neutral-700 rounded-lg w-[600px] max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-neutral-700">
          <h2 className="text-lg font-semibold text-white">Projects</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-neutral-800 rounded text-neutral-400 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        {/* New project */}
        <div className="p-4 border-b border-neutral-700">
          <div className="flex gap-2">
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && createProject()}
              placeholder="New project name..."
              className="flex-1 bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={createProject}
              disabled={!newProjectName.trim()}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-700 disabled:text-neutral-500 rounded text-white text-sm flex items-center gap-2"
            >
              <Plus size={16} />
              Create
            </button>
          </div>
        </div>

        {/* Current project save */}
        {currentProjectId && (
          <div className="px-4 py-2 bg-neutral-800/50 border-b border-neutral-700 flex items-center justify-between">
            <span className="text-sm text-neutral-400">
              Current: <span className="text-white">{useProjectStore.getState().currentProjectName}</span>
            </span>
            <button
              onClick={saveCurrentProject}
              className="px-3 py-1 text-xs bg-green-600 hover:bg-green-500 rounded text-white flex items-center gap-1"
            >
              <Save size={12} />
              Save
            </button>
          </div>
        )}

        {/* Project list */}
        <div className="flex-1 overflow-y-auto p-4">
          {isLoading ? (
            <div className="text-neutral-500 text-center py-8">Loading projects...</div>
          ) : projects.length === 0 ? (
            <div className="text-neutral-500 text-center py-8">
              <p>No projects yet</p>
              <p className="text-xs mt-1">Create a new project to get started</p>
            </div>
          ) : (
            <div className="space-y-2">
              {projects.map((project) => (
                <div
                  key={project.id}
                  className={`p-3 rounded-lg border transition-colors ${
                    currentProjectId === project.id
                      ? 'bg-blue-900/30 border-blue-600'
                      : 'bg-neutral-800 border-neutral-700 hover:border-neutral-600'
                  }`}
                >
                  {editingId === project.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && saveRename()}
                        autoFocus
                        className="flex-1 bg-neutral-700 border border-neutral-600 rounded px-2 py-1 text-sm text-white focus:outline-none focus:border-blue-500"
                      />
                      <button
                        onClick={saveRename}
                        className="p-1 hover:bg-neutral-700 rounded text-green-500"
                      >
                        <Save size={16} />
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="p-1 hover:bg-neutral-700 rounded text-neutral-400"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-medium text-white truncate">{project.name}</h3>
                        <p className="text-xs text-neutral-500 flex items-center gap-1 mt-1">
                          <Clock size={12} />
                          {formatDate(project.updated_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => openProject(project.id)}
                          className="p-2 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
                          title="Open project"
                        >
                          <FolderOpen size={16} />
                        </button>
                        <button
                          onClick={() => startRename(project)}
                          className="p-2 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white"
                          title="Rename"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          onClick={() => deleteProject(project.id)}
                          className="p-2 hover:bg-neutral-700 rounded text-neutral-400 hover:text-red-500"
                          title="Delete"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
