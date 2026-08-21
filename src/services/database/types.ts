// Project Framework Types for ForgeUI
// Supports workspaces, templates, and AI history persistence

import type { CanvasObject } from '../../renderer/types/canvas'

// ============ IMAGE PROVIDERS ============

export type ImageProvider = 'comfyui' | 'openai' | 'replicate'
export type CodeProvider = 'openai' | 'anthropic' | 'local'
export type GenerationMode = 'creative' | 'ui-design'
export type DeviceSize = 'mobile' | 'tablet' | 'desktop'

// ============ PROJECT METADATA ============

export interface ProjectMetadata {
  id: string
  name: string
  description?: string
  createdAt: string
  updatedAt: string
  lastOpenedAt: string
  thumbnail: string | null
  workspaceId: string | null
  templateId?: string
  version: number
  tags: string[]
}

// ============ CANVAS STATE ============

export interface ProjectCanvasState {
  objects: CanvasObject[]
  zoom: number
  panX: number
  panY: number
  selectedIds: string[]
}

// ============ AI HISTORY ============

export interface PipelineConfig {
  imageProvider: ImageProvider | 'local'
  codeProvider: CodeProvider
  generateImage: boolean
  generateCode: boolean
  analyzeDesign: boolean
  extractComponents: boolean
}

export interface PipelineStepResult {
  success: boolean
  imageUrl?: string
  code?: string
  error?: string
  provider: string
  cost?: number
}

export interface PipelineStep {
  id: string
  name: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  result?: PipelineStepResult
  error?: string
}

export interface GeneratedComponent {
  type: string
  name?: string
  text?: string
  x?: number
  y?: number
  width?: number
  height?: number
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  children?: GeneratedComponent[]
}

export interface PipelineResult {
  success: boolean
  imageUrl?: string
  code?: string
  analysis?: {
    text: string
    suggestions: string[]
  }
  components?: GeneratedComponent[]
  totalCost: number
  steps: PipelineStep[]
}

export interface PipelineRunRecord {
  id: string
  timestamp: string
  prompt: string
  config: PipelineConfig
  result: PipelineResult
  linkedCanvasObjectIds: string[]
}

export interface GenerationRecord {
  id: string
  timestamp: string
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
  cost: number | null
  addedToCanvas: boolean
  canvasObjectId?: string
}

export interface CodeGenerationRecord {
  id: string
  timestamp: string
  sourceImageId?: string
  prompt?: string
  provider: CodeProvider
  code: string
  language: 'react' | 'html' | 'vue'
  cost: number | null
}

export interface ProjectAIHistory {
  pipelineRuns: PipelineRunRecord[]
  imageGenerations: GenerationRecord[]
  codeGenerations: CodeGenerationRecord[]
}

// ============ PROJECT SETTINGS ============

export interface GridSettings {
  showGrid: boolean
  snapToGrid: boolean
  gridSize: number
}

export interface ProjectSettings {
  autoSaveEnabled: boolean
  autoSaveIntervalMs: number
  defaultImageProvider: ImageProvider
  defaultCodeProvider: CodeProvider
  gridSettings: GridSettings
}

// ============ FULL PROJECT ============

export interface ProjectAsset {
  id: string
  name: string
  type: 'image' | 'font' | 'icon' | 'component'
  path: string
  source: 'imported' | 'generated' | 'built-in'
  generationId?: string
  createdAt: string
}

export interface FullProject {
  metadata: ProjectMetadata
  canvas: ProjectCanvasState
  aiHistory: ProjectAIHistory
  settings: ProjectSettings
  assets: ProjectAsset[]
}

// ============ WORKSPACES ============

export interface Workspace {
  id: string
  name: string
  description?: string
  color: string
  icon?: string
  parentId: string | null
  createdAt: string
  updatedAt: string
  sortOrder: number
}

// ============ RECENT PROJECTS ============

export interface RecentProject {
  projectId: string
  projectName: string
  workspaceName?: string
  lastOpenedAt: string
  thumbnail: string | null
}

// ============ TEMPLATES ============

export type TemplateCategory = 'blank' | 'mobile' | 'tablet' | 'desktop' | 'dashboard' | 'landing' | 'custom'

export interface ProjectTemplate {
  id: string
  name: string
  description: string
  category: TemplateCategory
  thumbnail: string
  canvasState: ProjectCanvasState
  defaultSettings: Partial<ProjectSettings>
  isBuiltIn: boolean
  createdAt: string
}

// ============ BUILT-IN TEMPLATES ============

export const BUILT_IN_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Canvas',
    description: 'Start from scratch with an empty canvas',
    category: 'blank',
    thumbnail: '',
    canvasState: {
      objects: [],
      zoom: 1,
      panX: 0,
      panY: 0,
      selectedIds: []
    },
    defaultSettings: {},
    isBuiltIn: true,
    createdAt: '2024-01-01T00:00:00Z'
  },
  {
    id: 'mobile-ios',
    name: 'iPhone 15 Pro',
    description: 'iPhone 15 Pro frame (393x852)',
    category: 'mobile',
    thumbnail: '',
    canvasState: {
      objects: [
        {
          id: 'iphone-frame',
          type: 'frame',
          name: 'iPhone 15 Pro',
          x: 100,
          y: 50,
          width: 393,
          height: 852,
          rotation: 0,
          fill: '#FFFFFF',
          stroke: '#E5E5E5',
          strokeWidth: 1,
          opacity: 1,
          visible: true,
          locked: false
        }
      ],
      zoom: 1,
      panX: 0,
      panY: 0,
      selectedIds: []
    },
    defaultSettings: {},
    isBuiltIn: true,
    createdAt: '2024-01-01T00:00:00Z'
  },
  {
    id: 'mobile-android',
    name: 'Android Phone',
    description: 'Standard Android phone frame (360x800)',
    category: 'mobile',
    thumbnail: '',
    canvasState: {
      objects: [
        {
          id: 'android-frame',
          type: 'frame',
          name: 'Android Phone',
          x: 100,
          y: 50,
          width: 360,
          height: 800,
          rotation: 0,
          fill: '#FFFFFF',
          stroke: '#E5E5E5',
          strokeWidth: 1,
          opacity: 1,
          visible: true,
          locked: false
        }
      ],
      zoom: 1,
      panX: 0,
      panY: 0,
      selectedIds: []
    },
    defaultSettings: {},
    isBuiltIn: true,
    createdAt: '2024-01-01T00:00:00Z'
  },
  {
    id: 'tablet-ipad',
    name: 'iPad',
    description: 'iPad frame (820x1180)',
    category: 'tablet',
    thumbnail: '',
    canvasState: {
      objects: [
        {
          id: 'ipad-frame',
          type: 'frame',
          name: 'iPad',
          x: 100,
          y: 50,
          width: 820,
          height: 1180,
          rotation: 0,
          fill: '#FFFFFF',
          stroke: '#E5E5E5',
          strokeWidth: 1,
          opacity: 1,
          visible: true,
          locked: false
        }
      ],
      zoom: 0.7,
      panX: 0,
      panY: 0,
      selectedIds: []
    },
    defaultSettings: {},
    isBuiltIn: true,
    createdAt: '2024-01-01T00:00:00Z'
  },
  {
    id: 'desktop-1440',
    name: 'Desktop (1440p)',
    description: 'Desktop frame (1440x900)',
    category: 'desktop',
    thumbnail: '',
    canvasState: {
      objects: [
        {
          id: 'desktop-frame',
          type: 'frame',
          name: 'Desktop',
          x: 50,
          y: 50,
          width: 1440,
          height: 900,
          rotation: 0,
          fill: '#FFFFFF',
          stroke: '#E5E5E5',
          strokeWidth: 1,
          opacity: 1,
          visible: true,
          locked: false
        }
      ],
      zoom: 0.6,
      panX: 0,
      panY: 0,
      selectedIds: []
    },
    defaultSettings: {},
    isBuiltIn: true,
    createdAt: '2024-01-01T00:00:00Z'
  },
  {
    id: 'dashboard',
    name: 'Dashboard Layout',
    description: 'Pre-configured dashboard with sidebar and header',
    category: 'dashboard',
    thumbnail: '',
    canvasState: {
      objects: [
        {
          id: 'dashboard-container',
          type: 'frame',
          name: 'Dashboard',
          x: 50,
          y: 50,
          width: 1440,
          height: 900,
          rotation: 0,
          fill: '#F5F5F5',
          stroke: '#E5E5E5',
          strokeWidth: 1,
          opacity: 1,
          visible: true,
          locked: false
        },
        {
          id: 'dashboard-sidebar',
          type: 'rectangle',
          name: 'Sidebar',
          x: 50,
          y: 50,
          width: 240,
          height: 900,
          rotation: 0,
          fill: '#1F2937',
          stroke: 'transparent',
          strokeWidth: 0,
          opacity: 1,
          visible: true,
          locked: false
        },
        {
          id: 'dashboard-header',
          type: 'rectangle',
          name: 'Header',
          x: 290,
          y: 50,
          width: 1200,
          height: 64,
          rotation: 0,
          fill: '#FFFFFF',
          stroke: '#E5E5E5',
          strokeWidth: 1,
          opacity: 1,
          visible: true,
          locked: false
        }
      ],
      zoom: 0.6,
      panX: 0,
      panY: 0,
      selectedIds: []
    },
    defaultSettings: {},
    isBuiltIn: true,
    createdAt: '2024-01-01T00:00:00Z'
  }
]

// ============ DEFAULT VALUES ============

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  autoSaveEnabled: true,
  autoSaveIntervalMs: 30000,
  defaultImageProvider: 'replicate',
  defaultCodeProvider: 'openai',
  gridSettings: {
    showGrid: true,
    snapToGrid: true,
    gridSize: 10
  }
}

export const DEFAULT_CANVAS_STATE: ProjectCanvasState = {
  objects: [],
  zoom: 1,
  panX: 0,
  panY: 0,
  selectedIds: []
}

export const DEFAULT_AI_HISTORY: ProjectAIHistory = {
  pipelineRuns: [],
  imageGenerations: [],
  codeGenerations: []
}
