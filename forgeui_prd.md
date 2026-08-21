# ForgeUI - Product Requirements Document

## Executive Summary

ForgeUI is a local-first, AI-powered design tool that combines the best capabilities of Google Stitch, v0, Visily, Penpot, UX Pilot, and Figma—running entirely on your desktop with no API costs or usage limits. It enables world-class UI/UX design through text-to-UI generation, sketch-to-design conversion, production-ready code export, and AI-generated assets, all powered by open-source models running on your RTX 4080 Super.

## Problem Statement

Current AI design tools have critical limitations:
- **Google Stitch/v0/Visily**: Cloud-based with generation limits (50-350/month), no offline access, vendor lock-in
- **Figma**: $15-45/editor/month, no AI generation, proprietary format
- **Midjourney**: $10-60/month for asset generation, cloud-only
- **Penpot**: Open-source but lacks AI capabilities

DIY landlords, startup founders, and indie developers need unlimited, free, private design generation without subscriptions or rate limits.

## Solution Overview

A desktop application that:
1. Generates complete UI designs from natural language prompts
2. Converts hand-drawn sketches and wireframes into polished interfaces
3. Produces production-ready React/HTML/CSS/Tailwind code
4. Creates custom icons, illustrations, and image assets via local Stable Diffusion
5. Provides a full-featured design canvas comparable to Figma/Penpot
6. Runs 100% locally on consumer hardware (RTX 4080 Super, 32GB RAM)

## Target Users

**Primary:** Fred (and users like him)
- Technical founders building products
- Need rapid prototyping without design expertise
- Value privacy and cost elimination
- Have capable local hardware

**Secondary:**
- Indie developers needing UI mockups
- Small teams wanting unlimited design iteration
- Designers seeking AI augmentation without subscriptions

## Core Features

### Phase 1: MVP (Weeks 1-6)

| Feature | Description | Priority | Complexity |
|---------|-------------|----------|------------|
| Text-to-UI Generation | Generate complete screen designs from natural language prompts | P0 | High |
| Design Canvas | Vector-based infinite canvas with layers, frames, basic shapes | P0 | High |
| Code Export | Export designs as React + Tailwind, HTML/CSS, or SVG | P0 | Medium |
| Component Library | Pre-built UI components (buttons, inputs, cards, navbars) | P0 | Medium |
| Local LLM Integration | Ollama-powered code generation via Qwen2.5-Coder | P0 | Medium |
| Local Image Generation | SDXL-Lightning for icons, illustrations, backgrounds | P0 | Medium |
| Project Management | Create, save, organize design projects locally | P0 | Low |

### Phase 2: Enhancement (Weeks 7-12)

| Feature | Description | Priority | Complexity |
|---------|-------------|----------|------------|
| Sketch-to-UI | Upload hand-drawn wireframes, convert to polished UI | P1 | High |
| Screenshot-to-Design | Reverse-engineer existing UIs from screenshots | P1 | High |
| Multi-Screen Flows | Design connected user journeys with navigation | P1 | Medium |
| Interactive Prototyping | Add click interactions, transitions between screens | P1 | Medium |
| Design Tokens | Define and apply color palettes, typography, spacing | P1 | Medium |
| Component Variants | Create button states, responsive variations | P1 | Medium |
| Figma Import | Import .fig files for migration | P1 | High |
| Asset Generation | Generate custom icons, illustrations on-demand | P1 | Medium |

### Phase 3: Scale (Weeks 13-20)

| Feature | Description | Priority | Complexity |
|---------|-------------|----------|------------|
| Design System Builder | Create reusable design systems with tokens + components | P2 | High |
| AI Design Assistant | Chat interface for iterative design refinement | P2 | Medium |
| Plugin System | Extensibility for custom AI models, export formats | P2 | High |
| Version History | Track design changes, restore previous versions | P2 | Medium |
| Collaboration (Local Network) | Share projects on local network | P2 | High |
| Mobile Preview | Live preview on mobile devices via local server | P2 | Medium |
| Code Playground | Edit generated code with live preview | P2 | Medium |

## Technical Architecture

### System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        ForgeUI Desktop App                       │
│                         (Electron + React)                       │
├─────────────────────────────────────────────────────────────────┤
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
│  │ Design Canvas │  │  AI Studio   │  │   Code Generator     │   │
│  │  (Fabric.js)  │  │   (Chat UI)  │  │  (Monaco Editor)     │   │
│  └──────────────┘  └──────────────┘  └──────────────────────┘   │
├─────────────────────────────────────────────────────────────────┤
│                         Core Services                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
│  │ Project Store │  │Asset Manager │  │  Export Service      │   │
│  │  (SQLite)     │  │ (File System)│  │ (React/HTML/SVG)     │   │
│  └──────────────┘  └──────────────┘  └──────────────────────┘   │
├─────────────────────────────────────────────────────────────────┤
│                      Local AI Backend                            │
│  ┌──────────────────────┐  ┌────────────────────────────────┐   │
│  │    Ollama Server     │  │      ComfyUI / SD WebUI        │   │
│  │  (Qwen2.5-Coder-14B) │  │   (SDXL-Lightning / Flux)      │   │
│  │  (Llava for Vision)  │  │                                │   │
│  └──────────────────────┘  └────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
                              │
                    ┌─────────┴─────────┐
                    │   Local Hardware   │
                    │  RTX 4080 Super    │
                    │  16GB VRAM         │
                    │  32GB RAM          │
                    └───────────────────┘
```

### Tech Stack

| Layer | Technology | Rationale |
|-------|------------|-----------|
| **Desktop Runtime** | Electron 33+ | Cross-platform desktop app, access to local filesystem, GPU |
| **Frontend Framework** | React 18 + TypeScript | Component-based UI, strong typing, massive ecosystem |
| **Styling** | Tailwind CSS 4 | Utility-first, matches export format, rapid development |
| **Design Canvas** | Fabric.js 6 | Mature canvas library, object manipulation, SVG support, performant |
| **Code Editor** | Monaco Editor | VS Code's editor, syntax highlighting, autocomplete |
| **State Management** | Zustand | Lightweight, TypeScript-friendly, good for complex state |
| **Local Database** | SQLite (via better-sqlite3) | Fast, zero-config, handles project/asset metadata |
| **File Storage** | Local filesystem | Projects stored as JSON + assets, portable |
| **LLM Runtime** | Ollama | Simple local LLM hosting, model management, REST API |
| **Code Generation Model** | Qwen2.5-Coder-14B-Instruct (Q4_K_M) | Best open-source code model that fits 16GB VRAM (~10GB) |
| **Vision Model** | Llava 13B or Qwen2-VL-7B | Sketch/screenshot understanding, fits alongside code model |
| **Image Generation** | ComfyUI + SDXL-Lightning | Fast generation (1-4 steps), high quality, extensive control |
| **UI Component Library** | shadcn/ui + Radix | Copy-paste components, matches generated code style |

### Hardware Requirements (Minimum)

| Component | Requirement | Fred's Setup |
|-----------|-------------|--------------|
| GPU | NVIDIA RTX 3060+ (8GB+ VRAM) | RTX 4080 Super (16GB) ✓ |
| RAM | 16GB | 32GB ✓ |
| Storage | 50GB free (models + projects) | TBD |
| CPU | 8+ cores recommended | Ryzen 7 9800X3D ✓ |
| OS | Windows 10/11, Linux, macOS | Windows 11 ✓ |

### Data Model

```typescript
// Core entities

interface Project {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  screens: Screen[];
  designTokens: DesignTokens;
  components: Component[];
}

interface Screen {
  id: string;
  name: string;
  width: number;
  height: number;
  elements: DesignElement[];
  interactions: Interaction[];
}

interface DesignElement {
  id: string;
  type: 'frame' | 'text' | 'image' | 'shape' | 'component-instance';
  x: number;
  y: number;
  width: number;
  height: number;
  styles: StyleProperties;
  children?: DesignElement[];
  componentId?: string; // If instance of component
}

interface Component {
  id: string;
  name: string;
  category: string;
  variants: ComponentVariant[];
  defaultVariant: string;
}

interface DesignTokens {
  colors: Record<string, string>;
  typography: Record<string, TypographyStyle>;
  spacing: Record<string, number>;
  radii: Record<string, number>;
  shadows: Record<string, string>;
}

interface GenerationRequest {
  id: string;
  prompt: string;
  type: 'text-to-ui' | 'sketch-to-ui' | 'screenshot-to-ui' | 'asset';
  inputImage?: string; // Base64 for sketch/screenshot
  targetScreen?: string;
  context?: {
    designTokens: DesignTokens;
    existingComponents: string[];
    deviceType: 'mobile' | 'tablet' | 'desktop';
  };
}
```

### API Specifications

#### Internal APIs (Electron IPC)

```typescript
// AI Generation
invoke('ai:generateUI', { prompt: string, context: GenerationContext }): Promise<GeneratedUI>
invoke('ai:analyzeImage', { image: base64, type: 'sketch' | 'screenshot' }): Promise<UIDescription>
invoke('ai:generateAsset', { prompt: string, type: 'icon' | 'illustration' | 'background' }): Promise<base64>
invoke('ai:generateCode', { elements: DesignElement[], format: 'react' | 'html' | 'vue' }): Promise<string>

// Project Management
invoke('project:create', { name: string }): Promise<Project>
invoke('project:save', { project: Project }): Promise<void>
invoke('project:load', { id: string }): Promise<Project>
invoke('project:export', { id: string, format: 'figma' | 'svg' | 'png' }): Promise<string>

// Ollama Integration
invoke('ollama:generate', { model: string, prompt: string, stream: boolean }): Promise<string>
invoke('ollama:vision', { model: string, prompt: string, images: base64[] }): Promise<string>

// ComfyUI Integration  
invoke('comfyui:generate', { workflow: ComfyWorkflow, params: ImageGenParams }): Promise<base64>
```

#### External Integrations (Local Services)

| Service | Port | Purpose |
|---------|------|---------|
| Ollama | 11434 | LLM inference (code gen, UI description) |
| ComfyUI | 8188 | Image generation (SDXL-Lightning) |
| ForgeUI Backend | 3333 | Optional: Mobile preview server |

### Third-Party Dependencies

| Dependency | Purpose | License | Cost |
|------------|---------|---------|------|
| Electron | Desktop runtime | MIT | Free |
| Fabric.js | Canvas rendering | MIT | Free |
| Ollama | LLM hosting | MIT | Free |
| ComfyUI | Image gen UI | GPL-3.0 | Free |
| SDXL-Lightning | Fast image model | OpenRAIL++ | Free |
| Qwen2.5-Coder | Code generation | Apache 2.0 | Free |
| Llava/Qwen2-VL | Vision understanding | Apache 2.0 / Qwen License | Free |
| shadcn/ui | UI components | MIT | Free |
| **Total** | | | **$0/month** |

## User Flows

### Flow 1: Text-to-UI Generation

1. User opens ForgeUI, creates new project
2. User selects device type (mobile/desktop) and creates new screen
3. User types prompt: "Property management dashboard with rent collection stats, maintenance tickets list, and tenant overview cards"
4. System sends prompt + context (device, tokens) to Qwen2.5-Coder
5. LLM returns structured UI description (JSON)
6. System renders elements on canvas
7. User reviews, adjusts positioning/styling
8. User clicks "Generate Code" → gets React + Tailwind

### Flow 2: Sketch-to-UI Conversion

1. User draws wireframe on paper or whiteboard
2. User takes photo, uploads to ForgeUI
3. System sends image to Llava vision model
4. Vision model describes UI structure
5. Description passed to Qwen2.5-Coder for refinement
6. System generates polished UI matching sketch layout
7. User fine-tunes colors, typography using design tokens
8. User exports production code

### Flow 3: Asset Generation

1. User is designing a screen, needs custom icon
2. User right-clicks → "Generate Asset"
3. User types: "Minimalist house icon with heart inside, line art style"
4. System sends to SDXL-Lightning with icon-optimized settings
5. Generates 4 variants in ~2 seconds
6. User picks favorite, system auto-removes background
7. Icon added to project assets, placed on canvas

### Flow 4: Iterative Design Refinement

1. User has existing screen design
2. User opens AI Assistant panel
3. User types: "Make the card shadows more subtle and increase spacing between sections"
4. LLM analyzes current design, generates modifications
5. Changes applied, user can undo/accept
6. User continues: "Now generate mobile responsive version"
7. System creates mobile screen with adapted layout

## Non-Functional Requirements

### Performance

| Metric | Target | Measurement |
|--------|--------|-------------|
| UI generation (text-to-UI) | < 10 seconds | Time from prompt submit to canvas render |
| Image generation | < 3 seconds | SDXL-Lightning 4-step generation |
| Code export | < 2 seconds | Full screen to React code |
| Canvas operations | 60 FPS | Smooth drag, zoom, pan with 100+ elements |
| App startup | < 5 seconds | Cold start to usable canvas |
| Model loading | < 30 seconds | First-time model load (subsequent: instant) |

### Resource Utilization

| Resource | Idle | Active Generation | Max |
|----------|------|-------------------|-----|
| GPU VRAM | 2GB | 12-14GB | 16GB |
| System RAM | 1GB | 4-6GB | 8GB |
| CPU | 5% | 30-50% | 80% |
| Disk I/O | Minimal | Moderate during saves | - |

### Security

- **Local-only processing**: No data leaves the machine
- **No telemetry**: Zero analytics or tracking
- **Portable projects**: JSON + assets, no proprietary formats
- **Model integrity**: Checksum verification for downloaded models

### Reliability

- **Auto-save**: Every 30 seconds + on significant changes
- **Crash recovery**: Restore last auto-save on unexpected quit
- **Offline-first**: 100% functionality without internet after initial setup
- **Model fallbacks**: Graceful degradation if GPU unavailable (CPU inference)

## Success Metrics

| Metric | Target | Measurement Method |
|--------|--------|-------------------|
| Generation quality | 80%+ usable on first attempt | User acceptance rate of generated UIs |
| Time savings | 5x faster than manual design | Time to complete standard screens vs Figma |
| Daily active usage | Fred uses 3+ days/week | Local usage tracking (opt-in) |
| Code export accuracy | 95%+ renders correctly | Automated visual regression tests |
| Model inference speed | Matches cloud alternatives | Benchmark vs v0/Stitch generation times |

## Cost Estimates

### Development

| Phase | Hours | Notes |
|-------|-------|-------|
| Phase 1 (MVP) | 120-160 | Canvas, basic AI integration, code export |
| Phase 2 (Enhancement) | 100-140 | Vision models, prototyping, design tokens |
| Phase 3 (Scale) | 80-120 | Plugin system, collaboration, polish |
| **Total** | **300-420** | Using Cursor with AI assistance |

### Operations (Monthly)

| Item | Cost |
|------|------|
| Electricity (GPU usage) | ~$5-10 |
| Cloud services | $0 |
| API costs | $0 |
| Subscriptions | $0 |
| **Total** | **~$5-10/month** |

### One-Time Costs

| Item | Cost |
|------|------|
| Model downloads | Free (bandwidth only) |
| Dependencies | Free (open source) |
| **Total** | **$0** |

## Risks & Mitigations

| Risk | Impact | Likelihood | Mitigation |
|------|--------|------------|------------|
| LLM output quality inconsistent | High | Medium | Fine-tune prompts, add examples, implement retry logic with temp variation |
| VRAM limitations with multiple models | High | Medium | Implement model swapping, don't load vision + code + image simultaneously |
| Canvas performance with complex designs | Medium | Medium | Implement virtualization, lazy rendering for off-screen elements |
| Ollama/ComfyUI setup complexity | Medium | High | Bundle pre-configured installers, one-click setup scripts |
| Model updates break compatibility | Medium | Low | Pin model versions, test updates before recommending |
| Electron app size bloated | Low | High | Lazy-load features, exclude unused dependencies, ~200MB acceptable |

## Timeline & Milestones

| Week | Milestone | Deliverables |
|------|-----------|--------------|
| 1-2 | Foundation | Electron app shell, Fabric.js canvas, basic shapes/frames |
| 3-4 | AI Integration | Ollama connection, Qwen2.5-Coder prompting, basic text-to-UI |
| 5-6 | MVP Complete | Code export, component library, project save/load, SDXL integration |
| 7-8 | Vision Features | Llava integration, sketch-to-UI, screenshot analysis |
| 9-10 | Design System | Design tokens, component variants, multi-screen flows |
| 11-12 | Prototyping | Interactions, transitions, preview mode |
| 13-16 | Polish | Performance optimization, UX refinement, documentation |
| 17-20 | Advanced | Plugin system, version history, mobile preview |

## Open Questions

- [ ] Should we bundle Ollama/ComfyUI or require separate installation?
- [ ] Include Figma import in MVP or defer to Phase 2?
- [ ] Support Vue/Svelte code export or focus on React only initially?
- [ ] Implement collaborative features via local network or skip entirely?
- [ ] Use Fabric.js or explore alternatives (Konva.js, custom WebGL)?

## Appendix

### A. Recommended AI Models for RTX 4080 Super (16GB VRAM)

| Use Case | Model | Size | VRAM Usage | Notes |
|----------|-------|------|------------|-------|
| Code Generation | Qwen2.5-Coder-14B-Instruct-Q4_K_M | ~10GB | 10-11GB | Best quality/size ratio |
| Code Generation (Alt) | DeepSeek-Coder-V2-Lite-Instruct | ~12GB | 8-10GB | Lower active params, fast |
| Vision/Sketch | Llava-v1.6-34B-Q4 | ~20GB | Won't fit | Need to swap models |
| Vision/Sketch | Qwen2-VL-7B-Instruct | ~8GB | 6-8GB | Fits alongside code model |
| Image Generation | SDXL-Lightning (4-step) | ~7GB | 6-8GB | 1024x1024 in <3s |
| Image Generation (Alt) | Flux.1-schnell | ~12GB | 10-12GB | Better quality, slower |

**Recommended Strategy**: 
- Keep Qwen2.5-Coder loaded by default
- Swap to Qwen2-VL when processing images
- Load SDXL-Lightning on-demand for asset generation
- Implement model queue to prevent OOM

### B. Sample Prompts for UI Generation

**System Prompt for Qwen2.5-Coder:**
```
You are ForgeUI, an expert UI/UX designer that generates structured UI designs as JSON.

Given a user's description, output a JSON object with this structure:
{
  "screenName": "string",
  "deviceType": "mobile" | "desktop",
  "elements": [
    {
      "type": "frame" | "text" | "button" | "input" | "image" | "card" | "list",
      "id": "unique-id",
      "x": number,
      "y": number,
      "width": number,
      "height": number,
      "styles": {
        "backgroundColor": "hex or tailwind class",
        "borderRadius": number,
        "padding": number,
        "fontSize": number,
        "fontWeight": number,
        "color": "hex",
        "shadow": "none" | "sm" | "md" | "lg"
      },
      "content": "string for text/button",
      "children": [] // nested elements
    }
  ]
}

Design principles:
- Use consistent spacing (8px grid)
- Mobile: 375px width, Desktop: 1440px
- Modern, clean aesthetic similar to Linear, Vercel, Stripe
- Proper visual hierarchy
- Accessible color contrast
```

### C. Code Export Template (React + Tailwind)

```tsx
// Generated by ForgeUI
import React from 'react';

export const {{ screenName }}: React.FC = () => {
  return (
    <div className="{{ containerClasses }}">
      {{#each elements}}
      <{{ componentType }} className="{{ tailwindClasses }}">
        {{ content }}
        {{#if children}}
        {{> elements children}}
        {{/if}}
      </{{ componentType }}>
      {{/each}}
    </div>
  );
};
```

### D. Directory Structure

```
forgeui/
├── src/
│   ├── main/                 # Electron main process
│   │   ├── index.ts
│   │   ├── ipc-handlers/
│   │   │   ├── ai.ts         # Ollama/ComfyUI integration
│   │   │   ├── project.ts    # Project management
│   │   │   └── export.ts     # Code/asset export
│   │   └── services/
│   │       ├── ollama.ts
│   │       ├── comfyui.ts
│   │       └── database.ts
│   ├── renderer/             # React frontend
│   │   ├── App.tsx
│   │   ├── components/
│   │   │   ├── Canvas/
│   │   │   ├── Toolbar/
│   │   │   ├── Sidebar/
│   │   │   ├── AIAssistant/
│   │   │   └── CodePanel/
│   │   ├── hooks/
│   │   ├── stores/
│   │   └── utils/
│   └── shared/               # Shared types
│       └── types.ts
├── resources/
│   ├── components/           # Pre-built UI components
│   ├── templates/            # Code export templates
│   └── workflows/            # ComfyUI workflows
├── scripts/
│   ├── setup-ollama.ps1
│   ├── setup-comfyui.ps1
│   └── download-models.ps1
├── package.json
├── electron-builder.yml
└── README.md
```

### E. First-Run Setup Script (Windows)

```powershell
# setup-forgeui.ps1
# One-click setup for ForgeUI dependencies

Write-Host "🚀 Setting up ForgeUI..." -ForegroundColor Cyan

# Check for Ollama
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Host "Installing Ollama..." -ForegroundColor Yellow
    winget install Ollama.Ollama
}

# Pull required models
Write-Host "Downloading AI models (this may take a while)..." -ForegroundColor Yellow
ollama pull qwen2.5-coder:14b-instruct-q4_K_M
ollama pull qwen2-vl:7b

# Check for ComfyUI (manual step)
$comfyPath = "$env:USERPROFILE\ComfyUI"
if (-not (Test-Path $comfyPath)) {
    Write-Host "ComfyUI not found. Please install from: https://github.com/comfyanonymous/ComfyUI" -ForegroundColor Red
    Write-Host "After installation, download SDXL-Lightning from: https://huggingface.co/ByteDance/SDXL-Lightning" -ForegroundColor Yellow
}

Write-Host "✅ Setup complete! Launch ForgeUI to start designing." -ForegroundColor Green
```

---

## Cursor Implementation Prompt

Use this prompt to begin development in Cursor:

```
I'm building ForgeUI, a local AI-powered design tool. Start with Phase 1 MVP.

Tech stack:
- Electron 33+ with electron-vite
- React 18 + TypeScript
- Tailwind CSS 4
- Fabric.js 6 for canvas
- Zustand for state
- better-sqlite3 for local DB

First task: Set up the Electron + React project structure with:
1. Main process with IPC handlers skeleton
2. Renderer with basic layout (toolbar, canvas area, right sidebar)
3. Fabric.js canvas initialized in the main area
4. Basic shape tools (rectangle, ellipse, text)

Follow the directory structure in the PRD appendix. Use electron-vite for fast dev experience.
```