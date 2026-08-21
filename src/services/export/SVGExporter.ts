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

export function exportToSVG(objects: CanvasObjectData[]): string {
  if (objects.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
  <text x="10" y="50" fill="#666">No components</text>
</svg>`
  }

  // Calculate bounding box
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  objects.forEach(obj => {
    minX = Math.min(minX, obj.x)
    minY = Math.min(minY, obj.y)
    maxX = Math.max(maxX, obj.x + obj.width)
    maxY = Math.max(maxY, obj.y + obj.height)
  })

  const padding = 20
  const svgWidth = maxX - minX + padding * 2
  const svgHeight = maxY - minY + padding * 2
  const offsetX = -minX + padding
  const offsetY = -minY + padding

  let elements = ''

  objects.forEach(obj => {
    const x = obj.x + offsetX
    const y = obj.y + offsetY
    const fill = obj.fill === 'transparent' ? 'none' : obj.fill
    const stroke = obj.stroke === 'transparent' ? 'none' : obj.stroke
    const strokeWidth = obj.strokeWidth || 0
    const opacity = obj.opacity < 1 ? ` opacity="${obj.opacity}"` : ''
    const transform = obj.rotation !== 0 ? ` transform="rotate(${obj.rotation} ${x + obj.width/2} ${y + obj.height/2})"` : ''

    switch (obj.type) {
      case 'rectangle':
      case 'frame':
        elements += `  <rect x="${x}" y="${y}" width="${obj.width}" height="${obj.height}" rx="8" ry="8" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${opacity}${transform} />\n`
        break

      case 'ellipse':
        const cx = x + obj.width / 2
        const cy = y + obj.height / 2
        const rx = obj.width / 2
        const ry = obj.height / 2
        elements += `  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${opacity}${transform} />\n`
        break

      case 'text':
        const textY = y + obj.height / 2 + 5 // Approximate vertical centering
        elements += `  <text x="${x}" y="${textY}" fill="${fill}" font-family="sans-serif" font-size="16"${opacity}${transform}>${obj.name}</text>\n`
        break

      case 'line':
        elements += `  <line x1="${x}" y1="${y}" x2="${x + obj.width}" y2="${y + obj.height}" stroke="${stroke || '#000'}" stroke-width="${strokeWidth || 1}"${opacity}${transform} />\n`
        break
    }
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(svgWidth)}" height="${Math.round(svgHeight)}" viewBox="0 0 ${Math.round(svgWidth)} ${Math.round(svgHeight)}">
${elements}</svg>`
}
