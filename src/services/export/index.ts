import { exportToReact, CanvasObjectData as ReactCanvasObjectData } from './ReactExporter'
import { exportToHTML, CanvasObjectData as HTMLCanvasObjectData } from './HTMLExporter'
import { exportToSVG, CanvasObjectData as SVGCanvasObjectData } from './SVGExporter'

export type CanvasObjectData = ReactCanvasObjectData & HTMLCanvasObjectData & SVGCanvasObjectData

export type ExportFormat = 'react' | 'html' | 'svg'

export interface ExportResult {
  format: ExportFormat
  code: string
  filename: string
}

export class ExportService {
  static export(objects: CanvasObjectData[], format: ExportFormat): ExportResult {
    let code: string
    let filename: string

    switch (format) {
      case 'react':
        code = exportToReact(objects)
        filename = 'Component.tsx'
        break
      case 'html':
        code = exportToHTML(objects)
        filename = 'index.html'
        break
      case 'svg':
        code = exportToSVG(objects)
        filename = 'design.svg'
        break
      default:
        throw new Error(`Unknown export format: ${format}`)
    }

    return { format, code, filename }
  }

  static exportReact(objects: CanvasObjectData[]): string {
    return exportToReact(objects)
  }

  static exportHTML(objects: CanvasObjectData[]): string {
    return exportToHTML(objects)
  }

  static exportSVG(objects: CanvasObjectData[]): string {
    return exportToSVG(objects)
  }
}

export { exportToReact } from './ReactExporter'
export { exportToHTML } from './HTMLExporter'
export { exportToSVG } from './SVGExporter'
