import { FC, useState, useEffect } from 'react'
import {
  FolderOpen, Plus, Clock, Search, X, ChevronRight, MoreVertical,
  Grid, List, Folder, FolderPlus, Trash2, Edit2, Smartphone, Tablet,
  Monitor, Layout, FileText, Copy
} from 'lucide-react'
import { useProjectStore } from '../../stores/projectStore'
import type { ProjectTemplate, Workspace, RecentProject } from '../../../services/database/types'

interface ProjectBrowserProps {
  isOpen: boolean
  onClose: () => void
}

type TabType = 'recent' | 'all' | 'templates'
type ViewType = 'grid' | 'list'

const categoryIcons: Record<string, FC<{ size: number; className?: string }>> = {
  blank: FileText,
  mobile: Smartphone,
  tablet: Tablet,
  desktop: Monitor,
  dashboard: Layout,
  landing: Layout,
  custom: Plus,
}

export const ProjectBrowser: FC<ProjectBrowserProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<TabType>('recent')
  const [viewType, setViewType] = useState<ViewType>('grid')
  const [searchQuery, setSearchQuery] = useState('')
  const [newProjectName, setNewProjectName] = useState('')
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [showNewWorkspaceInput, setShowNewWorkspaceInput] = useState(false)
  const [newWorkspaceName, setNewWorkspaceName] = useState('')

  const {
    recentProjects,
    workspaces,
    templates,
    loadRecentProjects,
    loadWorkspaces,
    loadTemplates,
    createProject,
    openProject,
    deleteProject,
    createWorkspace
  } = useProjectStore()

  useEffect(() => {
    if (isOpen) {
      loadRecentProjects()
      loadWorkspaces()
      loadTemplates()
    }
  }, [isOpen, loadRecentProjects, loadWorkspaces, loadTemplates])

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) return
    setIsCreating(true)
    try {
      await createProject(
        newProjectName.trim(),
        selectedTemplateId || undefined,
        selectedWorkspaceId || undefined
      )
      onClose()
    } finally {
      setIsCreating(false)
      setNewProjectName('')
      setSelectedTemplateId(null)
    }
  }

  const handleOpenProject = async (projectId: string) => {
    await openProject(projectId)
    onClose()
  }

  const handleCreateWorkspace = async () => {
    if (!newWorkspaceName.trim()) return
    await createWorkspace(newWorkspaceName.trim())
    setNewWorkspaceName('')
    setShowNewWorkspaceInput(false)
  }

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)
    const diffDays = Math.floor(diffMs / 86400000)

    if (diffMins < 1) return 'Just now'
    if (diffMins < 60) return `${diffMins}m ago`
    if (diffHours < 24) return `${diffHours}h ago`
    if (diffDays < 7) return `${diffDays}d ago`
    return date.toLocaleDateString()
  }

  const filteredProjects = recentProjects.filter(p =>
    p.projectName.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const groupedTemplates = templates.reduce((acc, t) => {
    if (!acc[t.category]) acc[t.category] = []
    acc[t.category].push(t)
    return acc
  }, {} as Record<string, ProjectTemplate[]>)

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
      <div className="bg-neutral-900 border border-neutral-700 rounded-lg w-[900px] max-h-[80vh] flex overflow-hidden">
        {/* Sidebar - Workspaces */}
        <div className="w-56 border-r border-neutral-700 flex flex-col">
          <div className="p-3 border-b border-neutral-700">
            <h3 className="text-sm font-medium text-white flex items-center gap-2">
              <Folder size={14} />
              Workspaces
            </h3>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {/* All Projects */}
            <button
              onClick={() => setSelectedWorkspaceId(null)}
              className={`w-full text-left px-3 py-2 rounded text-sm flex items-center gap-2 transition-colors ${
                selectedWorkspaceId === null
                  ? 'bg-blue-600 text-white'
                  : 'text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              <FolderOpen size={14} />
              All Projects
            </button>

            {/* Workspace list */}
            {workspaces.map(workspace => (
              <button
                key={workspace.id}
                onClick={() => setSelectedWorkspaceId(workspace.id)}
                className={`w-full text-left px-3 py-2 rounded text-sm flex items-center gap-2 transition-colors ${
                  selectedWorkspaceId === workspace.id
                    ? 'bg-blue-600 text-white'
                    : 'text-neutral-300 hover:bg-neutral-800'
                }`}
              >
                <div
                  className="w-3 h-3 rounded-sm"
                  style={{ backgroundColor: workspace.color }}
                />
                {workspace.name}
              </button>
            ))}

            {/* New workspace input */}
            {showNewWorkspaceInput ? (
              <div className="mt-2 flex gap-1">
                <input
                  type="text"
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateWorkspace()}
                  placeholder="Workspace name"
                  autoFocus
                  className="flex-1 bg-neutral-800 border border-neutral-600 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <button
                  onClick={handleCreateWorkspace}
                  className="p-1 bg-blue-600 hover:bg-blue-500 rounded text-white"
                >
                  <Plus size={14} />
                </button>
                <button
                  onClick={() => setShowNewWorkspaceInput(false)}
                  className="p-1 hover:bg-neutral-800 rounded text-neutral-400"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowNewWorkspaceInput(true)}
                className="w-full text-left px-3 py-2 rounded text-sm flex items-center gap-2 text-neutral-500 hover:text-neutral-300 hover:bg-neutral-800 transition-colors mt-2"
              >
                <FolderPlus size={14} />
                New Workspace
              </button>
            )}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col">
          {/* Header */}
          <div className="p-4 border-b border-neutral-700 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <h2 className="text-lg font-semibold text-white">Projects</h2>

              {/* Tabs */}
              <div className="flex bg-neutral-800 rounded-lg p-0.5">
                {(['recent', 'all', 'templates'] as const).map(tab => (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                      activeTab === tab
                        ? 'bg-neutral-700 text-white'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {tab === 'recent' && <Clock size={12} className="inline mr-1" />}
                    {tab.charAt(0).toUpperCase() + tab.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Search */}
              <div className="relative">
                <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-neutral-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search projects..."
                  className="pl-8 pr-3 py-1.5 bg-neutral-800 border border-neutral-600 rounded text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500 w-48"
                />
              </div>

              {/* View toggle */}
              <div className="flex bg-neutral-800 rounded p-0.5">
                <button
                  onClick={() => setViewType('grid')}
                  className={`p-1.5 rounded ${viewType === 'grid' ? 'bg-neutral-700' : ''}`}
                >
                  <Grid size={14} className={viewType === 'grid' ? 'text-white' : 'text-neutral-500'} />
                </button>
                <button
                  onClick={() => setViewType('list')}
                  className={`p-1.5 rounded ${viewType === 'list' ? 'bg-neutral-700' : ''}`}
                >
                  <List size={14} className={viewType === 'list' ? 'text-white' : 'text-neutral-500'} />
                </button>
              </div>

              {/* Close */}
              <button
                onClick={onClose}
                className="p-1.5 hover:bg-neutral-800 rounded text-neutral-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* New Project Section */}
          <div className="p-4 border-b border-neutral-700 bg-neutral-800/30">
            <div className="flex gap-3">
              <input
                type="text"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateProject()}
                placeholder="New project name..."
                className="flex-1 bg-neutral-800 border border-neutral-600 rounded px-3 py-2 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-blue-500"
              />
              <button
                onClick={handleCreateProject}
                disabled={!newProjectName.trim() || isCreating}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:bg-neutral-700 disabled:text-neutral-500 rounded text-white text-sm font-medium flex items-center gap-2"
              >
                <Plus size={16} />
                Create
              </button>
            </div>
            {selectedTemplateId && (
              <p className="text-xs text-neutral-500 mt-2">
                Using template: {templates.find(t => t.id === selectedTemplateId)?.name}
              </p>
            )}
          </div>

          {/* Content Area */}
          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === 'recent' && (
              <div className={viewType === 'grid' ? 'grid grid-cols-3 gap-4' : 'space-y-2'}>
                {filteredProjects.length === 0 ? (
                  <div className="col-span-3 text-center py-12">
                    <Clock size={32} className="mx-auto text-neutral-600 mb-3" />
                    <p className="text-neutral-500">No recent projects</p>
                    <p className="text-xs text-neutral-600 mt-1">Create a new project to get started</p>
                  </div>
                ) : (
                  filteredProjects.map(project => (
                    <ProjectCard
                      key={project.projectId}
                      project={project}
                      viewType={viewType}
                      formatDate={formatDate}
                      onOpen={() => handleOpenProject(project.projectId)}
                      onDelete={() => deleteProject(project.projectId)}
                    />
                  ))
                )}
              </div>
            )}

            {activeTab === 'all' && (
              <div className={viewType === 'grid' ? 'grid grid-cols-3 gap-4' : 'space-y-2'}>
                {filteredProjects.map(project => (
                  <ProjectCard
                    key={project.projectId}
                    project={project}
                    viewType={viewType}
                    formatDate={formatDate}
                    onOpen={() => handleOpenProject(project.projectId)}
                    onDelete={() => deleteProject(project.projectId)}
                  />
                ))}
              </div>
            )}

            {activeTab === 'templates' && (
              <div className="space-y-6">
                {Object.entries(groupedTemplates).map(([category, categoryTemplates]) => (
                  <div key={category}>
                    <h3 className="text-sm font-medium text-neutral-300 mb-3 capitalize flex items-center gap-2">
                      {categoryIcons[category] && (
                        <span className="text-neutral-500">
                          {(() => {
                            const Icon = categoryIcons[category]
                            return <Icon size={14} className="" />
                          })()}
                        </span>
                      )}
                      {category}
                    </h3>
                    <div className="grid grid-cols-3 gap-3">
                      {categoryTemplates.map(template => (
                        <button
                          key={template.id}
                          onClick={() => setSelectedTemplateId(
                            selectedTemplateId === template.id ? null : template.id
                          )}
                          className={`p-4 rounded-lg border text-left transition-all ${
                            selectedTemplateId === template.id
                              ? 'border-blue-500 bg-blue-900/20'
                              : 'border-neutral-700 hover:border-neutral-600 bg-neutral-800/50'
                          }`}
                        >
                          <div className="w-full h-20 bg-neutral-700 rounded mb-3 flex items-center justify-center">
                            {(() => {
                              const Icon = categoryIcons[template.category] || FileText
                              return <Icon size={24} className="text-neutral-500" />
                            })()}
                          </div>
                          <h4 className="text-sm font-medium text-white">{template.name}</h4>
                          <p className="text-xs text-neutral-500 mt-1">{template.description}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// Project Card Component
const ProjectCard: FC<{
  project: RecentProject
  viewType: ViewType
  formatDate: (date: string) => string
  onOpen: () => void
  onDelete: () => void
}> = ({ project, viewType, formatDate, onOpen, onDelete }) => {
  const [showMenu, setShowMenu] = useState(false)

  if (viewType === 'list') {
    return (
      <div
        className="flex items-center gap-3 p-3 bg-neutral-800 hover:bg-neutral-750 rounded-lg cursor-pointer group"
        onClick={onOpen}
      >
        <div className="w-12 h-9 bg-neutral-700 rounded flex items-center justify-center flex-shrink-0">
          {project.thumbnail ? (
            <img src={project.thumbnail} alt="" className="w-full h-full object-cover rounded" />
          ) : (
            <FolderOpen size={16} className="text-neutral-500" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-sm text-white truncate">{project.projectName}</h4>
          <p className="text-xs text-neutral-500">
            {project.workspaceName && `${project.workspaceName} · `}
            {formatDate(project.lastOpenedAt)}
          </p>
        </div>
        <div className="relative">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setShowMenu(!showMenu)
            }}
            className="p-1 opacity-0 group-hover:opacity-100 hover:bg-neutral-700 rounded text-neutral-400"
          >
            <MoreVertical size={14} />
          </button>
          {showMenu && (
            <div className="absolute right-0 top-full mt-1 bg-neutral-800 border border-neutral-700 rounded shadow-lg py-1 z-10">
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete()
                  setShowMenu(false)
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-neutral-700 flex items-center gap-2"
              >
                <Trash2 size={12} />
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className="bg-neutral-800 rounded-lg overflow-hidden cursor-pointer group hover:ring-1 hover:ring-neutral-600 transition-all"
      onClick={onOpen}
    >
      <div className="h-32 bg-neutral-700 flex items-center justify-center relative">
        {project.thumbnail ? (
          <img src={project.thumbnail} alt="" className="w-full h-full object-cover" />
        ) : (
          <FolderOpen size={32} className="text-neutral-500" />
        )}
        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setShowMenu(!showMenu)
            }}
            className="p-1 bg-neutral-900/80 hover:bg-neutral-800 rounded text-neutral-300"
          >
            <MoreVertical size={14} />
          </button>
          {showMenu && (
            <div className="absolute right-0 top-full mt-1 bg-neutral-800 border border-neutral-700 rounded shadow-lg py-1 z-10">
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete()
                  setShowMenu(false)
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-neutral-700 flex items-center gap-2"
              >
                <Trash2 size={12} />
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="p-3">
        <h4 className="text-sm font-medium text-white truncate">{project.projectName}</h4>
        <p className="text-xs text-neutral-500 mt-1">
          {project.workspaceName && `${project.workspaceName} · `}
          {formatDate(project.lastOpenedAt)}
        </p>
      </div>
    </div>
  )
}
