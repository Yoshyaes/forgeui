# ForgeUI Development Plan

## Overview

ForgeUI is a local-first, AI-powered design tool combining text-to-UI generation, sketch-to-design conversion, and production-ready code export - all running locally on your RTX 4080 Super with no API costs.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Desktop Runtime | Electron 33+ with electron-vite |
| Frontend | React 18 + TypeScript |
| Styling | Tailwind CSS 4 |
| Design Canvas | Fabric.js 6 |
| State Management | Zustand |
| Local Database | SQLite (better-sqlite3) |
| Code Editor | Monaco Editor |
| UI Components | shadcn/ui + Radix |
| LLM Runtime | Ollama (Qwen2.5-Coder-14B) |
| Image Generation | ComfyUI + SDXL-Lightning |

---

## Phase 1: MVP Implementation Plan

### Milestone 1: Project Foundation
**Goal:** Electron + React app scaffold with basic structure

**Files to create:**
```
forgeui/
├── package.json
├── electron.vite.config.ts
├── tsconfig.json / tsconfig.node.json / tsconfig.web.json
├── tailwind.config.ts
├── postcss.config.js
├── .gitignore
├── electron-builder.yml
├── src/
│   ├── main/
│   │   ├── index.ts              # Main process entry
│   │   └── preload.ts            # Context bridge for IPC
│   ├── renderer/
│   │   ├── index.html
│   │   ├── main.tsx              # React entry
│   │   ├── App.tsx
│   │   └── index.css             # Tailwind imports
│   └── shared/
│       └── types/index.ts
└── resources/
    └── icon.png
```

**Verification:** App launches with blank window, hot reload works

---

### Milestone 2: Application Shell Layout
**Goal:** Create main UI layout with toolbar, sidebars, canvas area

**Files to create:**
```
src/renderer/components/
├── layout/
│   ├── AppShell.tsx              # Main layout container
│   ├── TitleBar.tsx              # Custom title bar
│   ├── Toolbar.tsx               # Top toolbar
│   ├── LeftSidebar.tsx           # Layers, components panel
│   ├── RightSidebar.tsx          # Properties panel
│   └── StatusBar.tsx             # Bottom status bar
└── ui/
    ├── Button.tsx
    ├── Input.tsx
    └── Tooltip.tsx
```

**Verification:** All panels visible and resizable

---

### Milestone 3: Fabric.js Canvas Integration
**Goal:** Initialize canvas with zoom, pan, grid, and basic interactions

**Files to create:**
```
src/renderer/
├── components/canvas/
│   ├── DesignCanvas.tsx          # Main canvas wrapper
│   ├── CanvasContext.tsx         # Canvas context provider
│   ├── hooks/
│   │   ├── useCanvasSetup.ts     # Canvas initialization
│   │   ├── useCanvasZoom.ts      # Mouse wheel zoom
│   │   └── useCanvasPan.ts       # Space+drag pan
│   └── utils/
│       ├── canvasHelpers.ts
│       └── gridRenderer.ts       # Background grid
└── stores/
    └── canvasStore.ts            # Zustand canvas state
```

**Verification:** Canvas renders, zoom/pan works, grid visible

---

### Milestone 4: Shape Tools
**Goal:** Implement basic shape creation (frame, rectangle, ellipse, text, line)

**Files to create:**
```
src/renderer/components/canvas/
├── tools/
│   ├── SelectTool.ts
│   ├── FrameTool.ts              # Artboard tool
│   ├── RectangleTool.ts
│   ├── EllipseTool.ts
│   ├── TextTool.ts
│   ├── LineTool.ts
│   └── index.ts                  # Tool registry
├── objects/
│   ├── Frame.ts                  # Custom Frame class
│   └── DesignText.ts
└── toolbar/
    ├── ToolButton.tsx
    └── ToolGroup.tsx
```

**Verification:** Can draw shapes by click+drag, objects selectable/movable

---

### Milestone 5: Layers Panel
**Goal:** Layer tree showing object hierarchy with visibility/lock toggles

**Files to create:**
```
src/renderer/components/panels/
├── LayersPanel.tsx               # Main layers panel
├── LayerItem.tsx                 # Individual layer row
└── LayerGroup.tsx                # Group/frame container
```

**Verification:** Layers sync with canvas, click selects, visibility/lock work

---

### Milestone 6: Properties Panel
**Goal:** Edit selected object properties (position, size, fill, stroke, text)

**Files to create:**
```
src/renderer/components/panels/
├── PropertiesPanel.tsx
├── properties/
│   ├── TransformSection.tsx      # X, Y, W, H, rotation
│   ├── FillSection.tsx           # Fill color, opacity
│   ├── StrokeSection.tsx         # Stroke color, width
│   ├── TextSection.tsx           # Font, size, weight
│   └── CornerSection.tsx         # Border radius
└── inputs/
    ├── ColorPicker.tsx
    ├── NumberInput.tsx
    └── SelectInput.tsx
```

**Verification:** Property changes update canvas in real-time

---

### Milestone 7: Ollama Service Integration
**Goal:** Connect to local Ollama for LLM inference

**Files to create:**
```
src/main/
├── services/ollama/
│   ├── OllamaService.ts          # REST client
│   ├── OllamaTypes.ts
│   └── PromptTemplates.ts        # System prompts for UI gen
└── ipc-handlers/
    ├── ai.ts                     # AI IPC handlers
    └── index.ts
```

**Key implementation:**
- REST client for `http://localhost:11434`
- Stream response handling via `webContents.send`
- System prompts for UI generation (JSON output)
- Model: `qwen2.5-coder:14b-instruct-q4_K_M`

**Verification:** App connects to Ollama, shows connection status

---

### Milestone 8: Text-to-UI Generation
**Goal:** AI Studio panel with prompt input and generation flow

**Files to create:**
```
src/renderer/
├── components/ai/
│   ├── AIStudioPanel.tsx         # Main AI panel
│   ├── PromptInput.tsx           # Text input
│   ├── GenerationStatus.tsx      # Loading/streaming indicator
│   └── DeviceSelector.tsx        # Mobile/tablet/desktop
├── hooks/
│   ├── useAIGeneration.ts
│   └── useOllamaStatus.ts
└── stores/
    └── aiStore.ts
```

**Verification:** Can type prompts, see streaming response

---

### Milestone 9: UI Rendering from AI Output
**Goal:** Convert LLM JSON output to Fabric.js canvas objects

**Files to create:**
```
src/renderer/components/canvas/renderers/
├── UIRenderer.ts                 # Main renderer
├── ElementFactory.ts             # Create Fabric objects from JSON
└── StyleMapper.ts                # Map JSON styles to Fabric

src/shared/types/
└── generation.ts                 # Generated UI types
```

**Verification:** AI-generated JSON renders as interactive canvas objects

---

### Milestone 10: Code Export
**Goal:** Export designs as React+Tailwind, HTML/CSS, SVG

**Files to create:**
```
src/main/services/export/
├── ExportService.ts              # Main coordinator
├── ReactExporter.ts              # React + Tailwind
├── HTMLExporter.ts               # Plain HTML/CSS
├── SVGExporter.ts
└── TailwindMapper.ts             # Styles to Tailwind classes

src/main/ipc-handlers/
└── export.ts

src/renderer/components/code/
├── CodePanel.tsx                 # Monaco editor panel
├── CodeTabs.tsx                  # Format selector
├── ExportButton.tsx
└── CopyButton.tsx
```

**Verification:** Export works, code displays with syntax highlighting

---

### Milestone 11: Component Library
**Goal:** Pre-built UI components (buttons, inputs, cards, navbars)

**Files to create:**
```
src/renderer/
├── components/library/
│   ├── ComponentLibrary.tsx      # Component browser
│   ├── ComponentCard.tsx         # Preview card
│   ├── ComponentCategories.tsx
│   └── ComponentSearch.tsx
├── data/components/
│   ├── index.ts                  # Registry
│   ├── buttons.ts
│   ├── inputs.ts
│   ├── cards.ts
│   └── navigation.ts
└── hooks/
    └── useComponentDrag.ts

resources/components/
├── buttons.json
├── inputs.json
├── cards.json
└── navigation.json
```

**Verification:** Can drag components from library to canvas

---

### Milestone 12: Project Management
**Goal:** SQLite database for project persistence

**Files to create:**
```
src/main/services/database/
├── DatabaseService.ts            # SQLite connection
├── migrations/001_initial.sql
└── repositories/
    ├── ProjectRepository.ts
    └── AssetRepository.ts

src/main/ipc-handlers/
└── project.ts

src/renderer/
├── components/project/
│   ├── ProjectList.tsx
│   ├── ProjectCard.tsx
│   ├── NewProjectDialog.tsx
│   └── ProjectSettings.tsx
└── stores/
    └── projectStore.ts
```

**Database schema:**
```sql
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at DATETIME,
  updated_at DATETIME,
  thumbnail TEXT,
  data TEXT NOT NULL  -- JSON canvas state
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  name TEXT,
  type TEXT,
  path TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);
```

**Verification:** Create, save, load, delete projects; data persists across restarts

---

### Milestone 13: ComfyUI Integration
**Goal:** Local image generation with SDXL-Lightning

**Files to create:**
```
src/main/services/comfyui/
├── ComfyUIService.ts             # REST + WebSocket client
├── WorkflowBuilder.ts
└── workflows/
    ├── icon.json
    ├── illustration.json
    └── background.json

src/main/ipc-handlers/
└── imageGen.ts

src/renderer/components/ai/
├── ImageGenerator.tsx
├── ImagePromptInput.tsx
└── ImagePreviewGrid.tsx
```

**Verification:** Generate images via ComfyUI, add to canvas

---

## Final Directory Structure

```
forgeui/
├── package.json
├── electron.vite.config.ts
├── tsconfig.json
├── tailwind.config.ts
├── electron-builder.yml
├── src/
│   ├── main/
│   │   ├── index.ts
│   │   ├── preload.ts
│   │   ├── services/
│   │   │   ├── ollama/
│   │   │   ├── comfyui/
│   │   │   ├── export/
│   │   │   └── database/
│   │   └── ipc-handlers/
│   ├── renderer/
│   │   ├── App.tsx
│   │   ├── components/
│   │   │   ├── layout/
│   │   │   ├── canvas/
│   │   │   ├── panels/
│   │   │   ├── ai/
│   │   │   ├── code/
│   │   │   ├── library/
│   │   │   ├── project/
│   │   │   └── ui/
│   │   ├── hooks/
│   │   ├── stores/
│   │   └── data/
│   └── shared/types/
├── resources/
│   ├── components/
│   ├── templates/
│   └── workflows/
└── scripts/
    ├── setup-ollama.ps1
    └── setup-comfyui.ps1
```

---

## Critical Implementation Notes

### IPC Security
- Use `contextBridge` with explicit API in preload.ts
- Never expose `ipcRenderer` directly
- Validate all inputs in main process handlers

### Fabric.js Considerations
- Extend Fabric classes for Frame/custom components
- Register with `classRegistry` for serialization
- Use `subTargetCheck` for nested selection

### AI Streaming
- Stream chunks via `webContents.send`
- Show partial results during generation
- Clean up listeners on unmount

### State Architecture
- Zustand for UI state (canvas, selection, tools)
- SQLite for persistent data (projects)
- IPC bridges main ↔ renderer

---

## Verification Plan

After MVP completion, verify:

1. **Canvas Operations:** Create shapes, select, move, resize, delete
2. **AI Generation:** Enter prompt → see streaming → UI appears on canvas
3. **Code Export:** Select frame → export → valid React/Tailwind code
4. **Component Library:** Browse → drag → drop onto canvas
5. **Project Management:** Create → edit → save → close → reopen → data intact
6. **Image Generation:** Enter prompt → ComfyUI generates → image on canvas

---

## Key Decisions

| Decision | Choice |
|----------|--------|
| AI Setup | Separate installation (Ollama/ComfyUI installed by user) |
| Code Export | All three formats: React+Tailwind, HTML/CSS, SVG |
| Bundling | Ollama/ComfyUI not bundled - easier updates, smaller app |

---

## Prerequisites (User Setup)

Before running the app, user must:
1. Install Ollama and pull `qwen2.5-coder:14b-instruct-q4_K_M` model
2. Install ComfyUI with SDXL-Lightning checkpoint
3. Have Node.js 20+ installed

Setup scripts will be provided in `/scripts` to automate model downloads.
