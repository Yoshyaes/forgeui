// Core entity types for ForgeUI

export interface Project {
  id: string
  name: string
  createdAt: Date
  updatedAt: Date
  screens: Screen[]
  designTokens: DesignTokens
  components: ComponentDefinition[]
}

export interface Screen {
  id: string
  name: string
  width: number
  height: number
  elements: DesignElement[]
  interactions: Interaction[]
}

export interface DesignElement {
  id: string
  type: 'frame' | 'text' | 'image' | 'shape' | 'component-instance'
  x: number
  y: number
  width: number
  height: number
  styles: StyleProperties
  children?: DesignElement[]
  componentId?: string
}

export interface StyleProperties {
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  borderRadius?: number
  fontSize?: number
  fontWeight?: number
  fontFamily?: string
  textAlign?: 'left' | 'center' | 'right'
  lineHeight?: number
  letterSpacing?: number
  shadow?: ShadowStyle
}

export interface ShadowStyle {
  x: number
  y: number
  blur: number
  spread: number
  color: string
}

export interface Interaction {
  id: string
  trigger: 'click' | 'hover' | 'drag'
  action: 'navigate' | 'overlay' | 'animation'
  targetId?: string
}

export interface ComponentDefinition {
  id: string
  name: string
  category: string
  variants: ComponentVariant[]
  defaultVariant: string
}

export interface ComponentVariant {
  id: string
  name: string
  props: Record<string, unknown>
  styles: StyleProperties
}

export interface DesignTokens {
  colors: Record<string, string>
  typography: Record<string, TypographyStyle>
  spacing: Record<string, number>
  radii: Record<string, number>
  shadows: Record<string, string>
}

export interface TypographyStyle {
  fontFamily: string
  fontSize: number
  fontWeight: number
  lineHeight: number
  letterSpacing: number
}

// AI Generation types
export interface GenerationRequest {
  id: string
  prompt: string
  type: 'text-to-ui' | 'sketch-to-ui' | 'screenshot-to-ui' | 'asset'
  inputImage?: string
  targetScreen?: string
  context?: GenerationContext
}

export interface GenerationContext {
  designTokens?: DesignTokens
  existingComponents?: string[]
  deviceType: 'mobile' | 'tablet' | 'desktop'
}

export interface GeneratedUI {
  screenName: string
  deviceType: 'mobile' | 'tablet' | 'desktop'
  elements: GeneratedElement[]
}

export interface GeneratedElement {
  type: string
  id: string
  x: number
  y: number
  width: number
  height: number
  styles: Record<string, unknown>
  content?: string
  children?: GeneratedElement[]
}

// Tool types
export type ToolType = 'select' | 'pan' | 'frame' | 'rectangle' | 'ellipse' | 'line' | 'text'

// Export format types
export type ExportFormat = 'react' | 'html' | 'svg'
