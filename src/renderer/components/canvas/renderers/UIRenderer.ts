import { v4 as uuidv4 } from 'uuid'
import { useCanvasStore, CanvasObject } from '../../../stores'

export interface GeneratedComponent {
  type: string
  name?: string
  label?: string
  text?: string
  x?: number
  y?: number
  width?: number
  height?: number
  rotation?: number
  fill?: string
  backgroundColor?: string
  background?: string
  stroke?: string
  borderColor?: string
  border?: string
  strokeWidth?: number
  borderWidth?: number
  opacity?: number
  borderRadius?: number
  fontSize?: number
  fontWeight?: string
  children?: GeneratedComponent[]
}

export interface GeneratedUI {
  components?: GeneratedComponent[]
  elements?: GeneratedComponent[]
  ui?: GeneratedComponent[]
  layout?: GeneratedComponent[]
}

export interface RenderOptions {
  offsetX?: number
  offsetY?: number
  createFrame?: boolean
  frameWidth?: number
  frameHeight?: number
  frameName?: string
}

const DEFAULT_COLORS: Record<string, { fill: string; stroke: string }> = {
  button: { fill: '#3b82f6', stroke: '#2563eb' },
  input: { fill: '#ffffff', stroke: '#d1d5db' },
  card: { fill: '#ffffff', stroke: '#e5e7eb' },
  container: { fill: '#f9fafb', stroke: '#e5e7eb' },
  header: { fill: '#1f2937', stroke: 'transparent' },
  nav: { fill: '#111827', stroke: 'transparent' },
  footer: { fill: '#f3f4f6', stroke: '#e5e7eb' },
  text: { fill: '#111827', stroke: 'transparent' },
  label: { fill: '#374151', stroke: 'transparent' },
  link: { fill: '#2563eb', stroke: 'transparent' },
  image: { fill: '#e5e7eb', stroke: '#d1d5db' },
  avatar: { fill: '#9ca3af', stroke: '#6b7280' },
  icon: { fill: '#6b7280', stroke: 'transparent' },
  divider: { fill: '#e5e7eb', stroke: 'transparent' },
  default: { fill: '#3b82f6', stroke: '#1d4ed8' },
}

export class UIRenderer {
  /**
   * Parse AI response and extract UI components
   */
  static parseResponse(response: string): GeneratedComponent[] {
    // Try different JSON extraction patterns
    const patterns = [
      /```json\s*([\s\S]*?)```/,
      /```\s*([\s\S]*?)```/,
      /(\{[\s\S]*\})/,
      /(\[[\s\S]*\])/,
    ]

    for (const pattern of patterns) {
      const match = response.match(pattern)
      if (match) {
        try {
          const jsonStr = match[1] || match[0]
          const parsed = JSON.parse(jsonStr)

          // Handle different response structures
          if (Array.isArray(parsed)) {
            return parsed
          }

          const ui = parsed as GeneratedUI
          return ui.components || ui.elements || ui.ui || ui.layout || [parsed]
        } catch {
          continue
        }
      }
    }

    return []
  }

  /**
   * Map component type string to canvas object type
   */
  static mapType(typeStr: string): CanvasObject['type'] {
    const lower = typeStr.toLowerCase()

    // Ellipse types
    if (lower.includes('circle') || lower.includes('avatar') || lower.includes('ellipse') || lower.includes('dot')) {
      return 'ellipse'
    }

    // Text types
    if (lower.includes('text') || lower.includes('label') || lower.includes('heading') ||
        lower.includes('title') || lower.includes('paragraph') || lower.includes('h1') ||
        lower.includes('h2') || lower.includes('h3') || lower.includes('span')) {
      return 'text'
    }

    // Line types
    if (lower.includes('line') || lower.includes('divider') || lower.includes('separator') || lower.includes('hr')) {
      return 'line'
    }

    // Frame types
    if (lower.includes('frame') || lower.includes('screen') || lower.includes('page') ||
        lower.includes('artboard') || lower.includes('viewport')) {
      return 'frame'
    }

    // Default to rectangle for most UI elements
    return 'rectangle'
  }

  /**
   * Get default colors for a component type
   */
  static getColors(typeStr: string): { fill: string; stroke: string } {
    const lower = typeStr.toLowerCase()

    for (const [key, colors] of Object.entries(DEFAULT_COLORS)) {
      if (lower.includes(key)) {
        return colors
      }
    }

    return DEFAULT_COLORS.default
  }

  /**
   * Generate a display name from component type and index
   */
  static generateName(comp: GeneratedComponent, index: number): string {
    if (comp.name) return comp.name
    if (comp.label) return comp.label

    const type = comp.type || 'Element'
    const capitalType = type.charAt(0).toUpperCase() + type.slice(1)
    return `${capitalType} ${index + 1}`
  }

  /**
   * Render components to the canvas
   */
  static render(
    components: GeneratedComponent[],
    options: RenderOptions = {}
  ): string[] {
    const {
      offsetX = 100,
      offsetY = 100,
      createFrame = true,
      frameWidth = 1440,
      frameHeight = 900,
      frameName = 'Generated UI',
    } = options

    const { addObject } = useCanvasStore.getState()
    const createdIds: string[] = []

    // Create container frame if requested
    if (createFrame) {
      const frameId = uuidv4()
      addObject({
        id: frameId,
        type: 'frame',
        name: frameName,
        x: offsetX,
        y: offsetY,
        width: frameWidth,
        height: frameHeight,
        rotation: 0,
        fill: '#ffffff',
        stroke: '#e5e5e5',
        strokeWidth: 1,
        opacity: 1,
        visible: true,
        locked: false,
      })
      createdIds.push(frameId)
    }

    // Render each component
    components.forEach((comp, index) => {
      const id = uuidv4()
      const type = this.mapType(comp.type || 'rectangle')
      const colors = this.getColors(comp.type || 'default')

      // For text elements, use the text content as the name
      const displayName = type === 'text' && comp.text
        ? comp.text
        : this.generateName(comp, index)

      const canvasObj: CanvasObject = {
        id,
        type,
        name: displayName,
        x: offsetX + (comp.x || 20),
        y: offsetY + (comp.y || 20 + index * 60),
        width: comp.width || (type === 'text' ? 200 : 150),
        height: comp.height || (type === 'text' ? 30 : 50),
        rotation: comp.rotation || 0,
        fill: comp.fill || comp.backgroundColor || comp.background || colors.fill,
        stroke: comp.stroke || comp.borderColor || comp.border || colors.stroke,
        strokeWidth: comp.strokeWidth || comp.borderWidth || (type === 'frame' ? 1 : 0),
        opacity: comp.opacity || 1,
        visible: true,
        locked: false,
      }

      // Add text content for text elements (used by IText in canvas)
      if (type === 'text' && comp.text) {
        (canvasObj as CanvasObject & { textContent?: string }).textContent = comp.text
      }

      // Add font properties if provided
      if (comp.fontSize) {
        (canvasObj as CanvasObject & { fontSize?: number }).fontSize = comp.fontSize
      }
      if (comp.fontWeight) {
        (canvasObj as CanvasObject & { fontWeight?: string }).fontWeight = comp.fontWeight
      }

      addObject(canvasObj)
      createdIds.push(id)

      // Recursively render children
      if (comp.children && Array.isArray(comp.children)) {
        const childIds = this.render(comp.children, {
          offsetX: canvasObj.x,
          offsetY: canvasObj.y,
          createFrame: false,
        })
        createdIds.push(...childIds)
      }
    })

    return createdIds
  }

  /**
   * Parse response and render in one step
   */
  static parseAndRender(response: string, options: RenderOptions = {}): string[] {
    const components = this.parseResponse(response)
    if (components.length === 0) {
      return []
    }
    return this.render(components, options)
  }
}

export default UIRenderer
