/**
 * Layout-Aware Generation Workflow
 *
 * Implements precise UI component placement using:
 * 1. GLIGEN - Spatial grounding for bounding boxes (https://arxiv.org/abs/2301.07093)
 * 2. ControlNet Scribble - Wireframe-to-design generation
 *
 * This enables generating UI designs that match exact layout specifications,
 * critical for consistent UI mockup generation.
 *
 * Requirements:
 * - ComfyUI-GLIGEN: https://github.com/AUTOMATIC1111/ComfyUI_GLIGEN
 * - ControlNet nodes for scribble/sketch input
 */

import { ComfyUIWorkflow, GenerateImageOptions } from './ComfyUIService'
import { SamplerConfig, ADVANCED_SAMPLERS, PAGConfig } from './QualityPresetsV2'

/**
 * GLIGEN bounding box specification
 */
export interface GLIGENBox {
  label: string         // What should appear in this box (e.g., "navigation bar")
  x: number            // Left position (0-1 normalized or pixel)
  y: number            // Top position (0-1 normalized or pixel)
  width: number        // Box width
  height: number       // Box height
  normalized?: boolean // If true, coordinates are 0-1, otherwise pixels
}

/**
 * UI Layout specification
 */
export interface UILayout {
  boxes: GLIGENBox[]
  width: number       // Canvas width in pixels
  height: number      // Canvas height in pixels
}

/**
 * Common UI layout components
 */
export const UI_COMPONENTS = {
  'navbar': 'navigation bar with logo and menu items',
  'sidebar': 'sidebar navigation menu with icons',
  'header': 'page header with title',
  'footer': 'page footer with links',
  'card': 'content card with image and text',
  'button': 'clickable button',
  'input': 'text input field',
  'table': 'data table with rows and columns',
  'chart': 'data visualization chart',
  'modal': 'popup modal dialog',
  'form': 'form with input fields',
  'image': 'placeholder image',
  'avatar': 'user avatar circle',
  'search': 'search input with icon',
  'tabs': 'tab navigation',
  'breadcrumb': 'breadcrumb navigation',
}

export interface LayoutGenerateOptions extends GenerateImageOptions {
  layout: UILayout
  sampler?: SamplerConfig
  pag?: PAGConfig
  gligen?: {
    weight?: number        // 0.0-1.0, strength of GLIGEN guidance
    startPercent?: number  // When to start applying (0.0-1.0)
    endPercent?: number    // When to stop applying (0.0-1.0)
  }
}

export interface ScribbleGenerateOptions extends GenerateImageOptions {
  scribbleImageFilename: string  // Wireframe/sketch image
  controlnetStrength?: number    // 0.0-1.0
  sampler?: SamplerConfig
  pag?: PAGConfig
}

/**
 * Normalize box coordinates to pixel values
 */
function normalizeBox(box: GLIGENBox, canvasWidth: number, canvasHeight: number): [number, number, number, number] {
  if (box.normalized) {
    return [
      Math.round(box.x * canvasWidth),
      Math.round(box.y * canvasHeight),
      Math.round(box.width * canvasWidth),
      Math.round(box.height * canvasHeight),
    ]
  }
  return [box.x, box.y, box.width, box.height]
}

/**
 * Create GLIGEN workflow for layout-aware generation
 */
export function createGLIGENLayoutWorkflow(
  prompt: string,
  negativePrompt: string = '',
  options: LayoutGenerateOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 1024,
    height = 1024,
    steps = 25,
    cfg = 7.0,
    seed = Math.floor(Math.random() * 2147483647),
    layout,
    sampler = ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
    pag,
    gligen = { weight: 1.0, startPercent: 0.0, endPercent: 1.0 },
  } = options

  // Prepare GLIGEN boxes in ComfyUI format
  const gligenBoxes = layout.boxes.map(box => {
    const [bx, by, bw, bh] = normalizeBox(box, layout.width, layout.height)
    return {
      x: bx,
      y: by,
      width: bw,
      height: bh,
      prompt: box.label,
    }
  })

  const workflow: Record<string, any> = {
    // Load checkpoint
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: {
        ckpt_name: 'sdxl_lightning_8step.safetensors',
      },
    },
    // Load GLIGEN model
    '2': {
      class_type: 'GLIGENLoader',
      inputs: {
        gligen_name: 'gligen_sd14_textbox_pruned.safetensors',  // GLIGEN model
      },
    },
    // Positive prompt
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: prompt,
        clip: ['1', 1],
      },
    },
    // Negative prompt
    '4': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt || 'blurry, low quality, distorted',
        clip: ['1', 1],
      },
    },
    // Empty latent
    '5': {
      class_type: 'EmptyLatentImage',
      inputs: {
        width,
        height,
        batch_size: 1,
      },
    },
  }

  let modelOutput: [string, number] = ['1', 0]
  let positiveOutput: [string, number] = ['3', 0]
  let nodeId = 6

  // Apply PAG if enabled
  if (pag?.enabled) {
    workflow[String(nodeId)] = {
      class_type: 'PerturbedAttention',
      inputs: {
        model: modelOutput,
        scale: pag.scale,
      },
    }
    modelOutput = [String(nodeId), 0]
    nodeId++
  }

  // Apply GLIGEN boxes
  for (let i = 0; i < gligenBoxes.length; i++) {
    const box = gligenBoxes[i]
    const gligenNodeId = String(nodeId++)

    workflow[gligenNodeId] = {
      class_type: 'GLIGENTextBoxApply',
      inputs: {
        conditioning_to: positiveOutput,
        clip: ['1', 1],
        gligen_textbox_model: ['2', 0],
        text: box.prompt,
        width: box.width,
        height: box.height,
        x: box.x,
        y: box.y,
      },
    }

    positiveOutput = [gligenNodeId, 0]
  }

  // KSampler
  const samplerNodeId = String(nodeId++)
  workflow[samplerNodeId] = {
    class_type: 'KSampler',
    inputs: {
      seed,
      steps,
      cfg,
      sampler_name: sampler.sampler,
      scheduler: sampler.scheduler,
      denoise: 1,
      model: modelOutput,
      positive: positiveOutput,
      negative: ['4', 0],
      latent_image: ['5', 0],
    },
  }

  // VAE Decode
  const vaeNodeId = String(nodeId++)
  workflow[vaeNodeId] = {
    class_type: 'VAEDecode',
    inputs: {
      samples: [samplerNodeId, 0],
      vae: ['1', 2],
    },
  }

  // Save Image
  const saveNodeId = String(nodeId++)
  workflow[saveNodeId] = {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'ForgeUI_Layout_GLIGEN',
      images: [vaeNodeId, 0],
    },
  }

  workflow._saveNodeId = saveNodeId

  return {
    prompt: workflow,
    client_id: clientId,
  }
}

/**
 * Create scribble/wireframe ControlNet workflow
 * Takes a rough sketch/wireframe and generates a polished UI
 */
export function createScribbleToUIWorkflow(
  prompt: string,
  negativePrompt: string = '',
  options: ScribbleGenerateOptions,
  clientId: string
): ComfyUIWorkflow {
  const {
    width = 1024,
    height = 1024,
    steps = 25,
    cfg = 7.0,
    seed = Math.floor(Math.random() * 2147483647),
    scribbleImageFilename,
    controlnetStrength = 0.8,
    sampler = ADVANCED_SAMPLERS['dpmpp_2m_sde_karras'],
    pag,
  } = options

  const workflow: Record<string, any> = {
    // Load checkpoint
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: {
        ckpt_name: 'sdxl_lightning_8step.safetensors',
      },
    },
    // Load scribble/wireframe image
    '2': {
      class_type: 'LoadImage',
      inputs: {
        image: scribbleImageFilename,
      },
    },
    // Preprocess for scribble ControlNet
    '3': {
      class_type: 'ScribblePreprocessor',
      inputs: {
        image: ['2', 0],
        resolution: Math.min(width, height),
      },
    },
    // Load Scribble ControlNet
    '4': {
      class_type: 'ControlNetLoader',
      inputs: {
        control_net_name: 'control_v11p_sd15_scribble.pth',  // Or SDXL scribble
      },
    },
    // Positive prompt
    '5': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: prompt,
        clip: ['1', 1],
      },
    },
    // Negative prompt
    '6': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt || 'blurry, low quality, distorted layout',
        clip: ['1', 1],
      },
    },
    // Apply ControlNet
    '7': {
      class_type: 'ControlNetApplyAdvanced',
      inputs: {
        positive: ['5', 0],
        negative: ['6', 0],
        control_net: ['4', 0],
        image: ['3', 0],
        strength: controlnetStrength,
        start_percent: 0.0,
        end_percent: 1.0,
      },
    },
    // Empty latent
    '8': {
      class_type: 'EmptyLatentImage',
      inputs: {
        width,
        height,
        batch_size: 1,
      },
    },
  }

  let modelOutput: [string, number] = ['1', 0]
  let nodeId = 9

  // Apply PAG if enabled
  if (pag?.enabled) {
    workflow[String(nodeId)] = {
      class_type: 'PerturbedAttention',
      inputs: {
        model: modelOutput,
        scale: pag.scale,
      },
    }
    modelOutput = [String(nodeId), 0]
    nodeId++
  }

  // KSampler
  const samplerNodeId = String(nodeId++)
  workflow[samplerNodeId] = {
    class_type: 'KSampler',
    inputs: {
      seed,
      steps,
      cfg,
      sampler_name: sampler.sampler,
      scheduler: sampler.scheduler,
      denoise: 1.0,
      model: modelOutput,
      positive: ['7', 0],
      negative: ['7', 1],
      latent_image: ['8', 0],
    },
  }

  // VAE Decode
  const vaeNodeId = String(nodeId++)
  workflow[vaeNodeId] = {
    class_type: 'VAEDecode',
    inputs: {
      samples: [samplerNodeId, 0],
      vae: ['1', 2],
    },
  }

  // Save Image
  const saveNodeId = String(nodeId++)
  workflow[saveNodeId] = {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'ForgeUI_Scribble_UI',
      images: [vaeNodeId, 0],
    },
  }

  workflow._saveNodeId = saveNodeId

  return {
    prompt: workflow,
    client_id: clientId,
  }
}

/**
 * Create a standard UI layout template
 */
export function createStandardLayoutTemplate(
  type: 'dashboard' | 'landing' | 'mobile-app' | 'admin-panel' | 'ecommerce',
  width: number = 1024,
  height: number = 1024
): UILayout {
  const templates: Record<string, UILayout> = {
    'dashboard': {
      width,
      height,
      boxes: [
        { label: UI_COMPONENTS.navbar, x: 0, y: 0, width, height: 64, normalized: false },
        { label: UI_COMPONENTS.sidebar, x: 0, y: 64, width: 256, height: height - 64, normalized: false },
        { label: UI_COMPONENTS.header, x: 256, y: 64, width: width - 256, height: 80, normalized: false },
        { label: UI_COMPONENTS.card, x: 270, y: 160, width: 300, height: 200, normalized: false },
        { label: UI_COMPONENTS.card, x: 590, y: 160, width: 300, height: 200, normalized: false },
        { label: UI_COMPONENTS.chart, x: 270, y: 380, width: 620, height: 300, normalized: false },
        { label: UI_COMPONENTS.table, x: 270, y: 700, width: 620, height: 280, normalized: false },
      ],
    },
    'landing': {
      width,
      height,
      boxes: [
        { label: UI_COMPONENTS.navbar, x: 0, y: 0, width, height: 80, normalized: false },
        { label: 'hero section with headline and call to action', x: 0, y: 80, width, height: 400, normalized: false },
        { label: 'feature cards section', x: 0, y: 500, width, height: 300, normalized: false },
        { label: UI_COMPONENTS.footer, x: 0, y: 820, width, height: 200, normalized: false },
      ],
    },
    'mobile-app': {
      width: 390,
      height: 844,
      boxes: [
        { label: 'status bar', x: 0, y: 0, width: 390, height: 47, normalized: false },
        { label: UI_COMPONENTS.navbar, x: 0, y: 47, width: 390, height: 56, normalized: false },
        { label: UI_COMPONENTS.search, x: 16, y: 119, width: 358, height: 44, normalized: false },
        { label: UI_COMPONENTS.card, x: 16, y: 179, width: 358, height: 200, normalized: false },
        { label: UI_COMPONENTS.card, x: 16, y: 395, width: 358, height: 200, normalized: false },
        { label: 'bottom tab bar navigation', x: 0, y: 760, width: 390, height: 84, normalized: false },
      ],
    },
    'admin-panel': {
      width,
      height,
      boxes: [
        { label: UI_COMPONENTS.navbar, x: 0, y: 0, width, height: 56, normalized: false },
        { label: UI_COMPONENTS.sidebar, x: 0, y: 56, width: 240, height: height - 56, normalized: false },
        { label: UI_COMPONENTS.breadcrumb, x: 256, y: 72, width: 400, height: 32, normalized: false },
        { label: 'page title and action buttons', x: 256, y: 120, width: width - 280, height: 48, normalized: false },
        { label: 'filter and search bar', x: 256, y: 184, width: width - 280, height: 48, normalized: false },
        { label: UI_COMPONENTS.table, x: 256, y: 248, width: width - 280, height: height - 300, normalized: false },
      ],
    },
    'ecommerce': {
      width,
      height,
      boxes: [
        { label: 'ecommerce header with logo, search, and cart', x: 0, y: 0, width, height: 80, normalized: false },
        { label: 'category navigation menu', x: 0, y: 80, width, height: 48, normalized: false },
        { label: 'hero banner with promotion', x: 0, y: 128, width, height: 300, normalized: false },
        { label: 'product card with image and price', x: 20, y: 448, width: 230, height: 320, normalized: false },
        { label: 'product card with image and price', x: 270, y: 448, width: 230, height: 320, normalized: false },
        { label: 'product card with image and price', x: 520, y: 448, width: 230, height: 320, normalized: false },
        { label: 'product card with image and price', x: 770, y: 448, width: 230, height: 320, normalized: false },
        { label: UI_COMPONENTS.footer, x: 0, y: 800, width, height: 224, normalized: false },
      ],
    },
  }

  return templates[type] || templates['dashboard']
}

/**
 * Create a custom layout from bounding boxes
 */
export function createCustomLayout(
  boxes: Array<{ component: keyof typeof UI_COMPONENTS | string; x: number; y: number; w: number; h: number }>,
  width: number = 1024,
  height: number = 1024
): UILayout {
  return {
    width,
    height,
    boxes: boxes.map(box => ({
      label: UI_COMPONENTS[box.component as keyof typeof UI_COMPONENTS] || box.component,
      x: box.x,
      y: box.y,
      width: box.w,
      height: box.h,
      normalized: false,
    })),
  }
}
