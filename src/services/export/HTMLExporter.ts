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

function generateInlineStyles(obj: CanvasObjectData, isChild: boolean = false, parent?: CanvasObjectData): string {
  const styles: string[] = []

  if (isChild && parent) {
    styles.push(`position: absolute`)
    styles.push(`left: ${Math.round(obj.x - parent.x)}px`)
    styles.push(`top: ${Math.round(obj.y - parent.y)}px`)
  }

  styles.push(`width: ${Math.round(obj.width)}px`)
  styles.push(`height: ${Math.round(obj.height)}px`)

  if (obj.fill && obj.fill !== 'transparent') {
    styles.push(`background-color: ${obj.fill}`)
  }

  if (obj.stroke && obj.stroke !== 'transparent' && obj.strokeWidth > 0) {
    styles.push(`border: ${obj.strokeWidth}px solid ${obj.stroke}`)
  }

  if (obj.type === 'rectangle' || obj.type === 'frame') {
    styles.push('border-radius: 8px')
  } else if (obj.type === 'ellipse') {
    styles.push('border-radius: 50%')
  }

  if (obj.opacity < 1) {
    styles.push(`opacity: ${obj.opacity}`)
  }

  if (obj.rotation !== 0) {
    styles.push(`transform: rotate(${obj.rotation}deg)`)
  }

  return styles.join('; ')
}

export function exportToHTML(objects: CanvasObjectData[]): string {
  if (objects.length === 0) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Generated UI</title>
</head>
<body>
  <p>No components to export</p>
</body>
</html>`
  }

  const frames = objects.filter(obj => obj.type === 'frame')
  const nonFrames = objects.filter(obj => obj.type !== 'frame')

  let bodyContent = ''

  if (frames.length > 0) {
    const frame = frames[0]
    const frameStyles = generateInlineStyles(frame)
    bodyContent = `  <div style="position: relative; ${frameStyles}">\n`

    nonFrames.forEach(obj => {
      const styles = generateInlineStyles(obj, true, frame)
      if (obj.type === 'text') {
        bodyContent += `    <span style="${styles}">${obj.name}</span>\n`
      } else {
        bodyContent += `    <div style="${styles}"></div>\n`
      }
    })

    bodyContent += `  </div>`
  } else {
    bodyContent = `  <div style="display: flex; flex-direction: column; gap: 16px; padding: 16px;">\n`
    nonFrames.forEach(obj => {
      const styles = generateInlineStyles(obj)
      if (obj.type === 'text') {
        bodyContent += `    <span style="${styles}">${obj.name}</span>\n`
      } else {
        bodyContent += `    <div style="${styles}"></div>\n`
      }
    })
    bodyContent += `  </div>`
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Generated UI</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
      background-color: #f5f5f5;
      min-height: 100vh;
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 20px;
    }
  </style>
</head>
<body>
${bodyContent}
</body>
</html>`
}
