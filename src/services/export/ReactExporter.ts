export interface CanvasObjectData {
  id: string
  type: 'rectangle' | 'ellipse' | 'text' | 'line' | 'frame'
  name: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  opacity: number
}

function toTailwindColor(hex: string): string {
  // Map common colors to Tailwind classes
  const colorMap: Record<string, string> = {
    '#ffffff': 'white',
    '#000000': 'black',
    '#f9fafb': 'gray-50',
    '#f3f4f6': 'gray-100',
    '#e5e7eb': 'gray-200',
    '#d1d5db': 'gray-300',
    '#9ca3af': 'gray-400',
    '#6b7280': 'gray-500',
    '#4b5563': 'gray-600',
    '#374151': 'gray-700',
    '#1f2937': 'gray-800',
    '#111827': 'gray-900',
    '#ef4444': 'red-500',
    '#f97316': 'orange-500',
    '#eab308': 'yellow-500',
    '#22c55e': 'green-500',
    '#3b82f6': 'blue-500',
    '#6366f1': 'indigo-500',
    '#8b5cf6': 'violet-500',
    '#a855f7': 'purple-500',
    '#ec4899': 'pink-500',
    '#2563eb': 'blue-600',
    '#1d4ed8': 'blue-700',
  }

  const lower = hex.toLowerCase()
  return colorMap[lower] || null as any
}

function generateTailwindClasses(obj: CanvasObjectData): string {
  const classes: string[] = []

  // Width and height
  classes.push(`w-[${Math.round(obj.width)}px]`)
  classes.push(`h-[${Math.round(obj.height)}px]`)

  // Background color
  if (obj.fill && obj.fill !== 'transparent') {
    const twColor = toTailwindColor(obj.fill)
    if (twColor) {
      classes.push(`bg-${twColor}`)
    } else {
      classes.push(`bg-[${obj.fill}]`)
    }
  }

  // Border
  if (obj.stroke && obj.stroke !== 'transparent' && obj.strokeWidth > 0) {
    classes.push(`border-${obj.strokeWidth}`)
    const twBorder = toTailwindColor(obj.stroke)
    if (twBorder) {
      classes.push(`border-${twBorder}`)
    } else {
      classes.push(`border-[${obj.stroke}]`)
    }
  }

  // Border radius for certain types
  if (obj.type === 'rectangle' || obj.type === 'frame') {
    classes.push('rounded-lg')
  } else if (obj.type === 'ellipse') {
    classes.push('rounded-full')
  }

  // Opacity
  if (obj.opacity < 1) {
    classes.push(`opacity-${Math.round(obj.opacity * 100)}`)
  }

  // Rotation
  if (obj.rotation !== 0) {
    classes.push(`rotate-[${obj.rotation}deg]`)
  }

  return classes.join(' ')
}

function sanitizeComponentName(name: string): string {
  // Convert to PascalCase and remove invalid characters
  return name
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .split(/\s+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join('')
    || 'Component'
}

export function exportToReact(objects: CanvasObjectData[]): string {
  if (objects.length === 0) {
    return `export default function EmptyComponent() {
  return <div className="p-4">No components to export</div>
}`
  }

  // Group objects by frame (parent containers)
  const frames = objects.filter(obj => obj.type === 'frame')
  const nonFrames = objects.filter(obj => obj.type !== 'frame')

  // Generate component name from first frame or default
  const componentName = frames.length > 0
    ? sanitizeComponentName(frames[0].name)
    : 'GeneratedUI'

  let jsx = ''

  // If we have frames, use the first one as the container
  if (frames.length > 0) {
    const frame = frames[0]
    const frameClasses = generateTailwindClasses(frame)
    jsx = `    <div className="relative ${frameClasses}">\n`

    // Add non-frame elements as children
    nonFrames.forEach(obj => {
      const classes = generateTailwindClasses(obj)
      const style = `left: ${Math.round(obj.x - frame.x)}px; top: ${Math.round(obj.y - frame.y)}px;`

      if (obj.type === 'text') {
        jsx += `      <span className="absolute ${classes}" style={{ ${style} }}>\n`
        jsx += `        ${obj.name}\n`
        jsx += `      </span>\n`
      } else if (obj.type === 'ellipse') {
        jsx += `      <div className="absolute ${classes}" style={{ ${style} }} />\n`
      } else {
        jsx += `      <div className="absolute ${classes}" style={{ ${style} }} />\n`
      }
    })

    jsx += `    </div>`
  } else {
    // No frames, just render items in a flex container
    jsx = `    <div className="flex flex-col gap-4 p-4">\n`
    nonFrames.forEach(obj => {
      const classes = generateTailwindClasses(obj)
      if (obj.type === 'text') {
        jsx += `      <span className="${classes}">${obj.name}</span>\n`
      } else {
        jsx += `      <div className="${classes}" />\n`
      }
    })
    jsx += `    </div>`
  }

  return `export default function ${componentName}() {
  return (
${jsx}
  )
}`
}
