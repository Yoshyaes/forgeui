import { FC, useState, useEffect } from 'react'
import { Copy, Check, Download, Code2 } from 'lucide-react'
import { useCanvasStore } from '../../stores'

type ExportFormat = 'react' | 'html' | 'svg'

const formatLabels: Record<ExportFormat, string> = {
  react: 'React + Tailwind',
  html: 'HTML/CSS',
  svg: 'SVG',
}

const formatFilenames: Record<ExportFormat, string> = {
  react: 'Component.tsx',
  html: 'index.html',
  svg: 'design.svg',
}

export const CodePanel: FC = () => {
  const [format, setFormat] = useState<ExportFormat>('react')
  const [code, setCode] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  const { objects, selectedIds } = useCanvasStore()

  // Get objects to export (selected or all)
  const allObjects = Array.from(objects.values())
  const objectsToExport = selectedIds.length > 0
    ? allObjects.filter(obj => selectedIds.includes(obj.id))
    : allObjects

  // Generate code when format or selection changes
  useEffect(() => {
    const generateCode = async () => {
      if (objectsToExport.length === 0) {
        setCode('')
        return
      }

      setIsLoading(true)
      try {
        const exportData = objectsToExport.map(obj => ({
          id: obj.id,
          type: obj.type,
          name: obj.name,
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
          fill: obj.fill,
          stroke: obj.stroke,
          strokeWidth: obj.strokeWidth,
          opacity: obj.opacity,
        }))

        let result = ''
        switch (format) {
          case 'react':
            result = await window.forgeAPI.export.react(exportData)
            break
          case 'html':
            result = await window.forgeAPI.export.html(exportData)
            break
          case 'svg':
            result = await window.forgeAPI.export.svg(exportData)
            break
        }
        setCode(result)
      } catch (error) {
        console.error('Export failed:', error)
        setCode('// Export failed')
      } finally {
        setIsLoading(false)
      }
    }

    generateCode()
  }, [format, objectsToExport])

  const handleCopy = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      console.error('Copy failed:', error)
    }
  }

  const handleDownload = () => {
    if (!code) return
    const blob = new Blob([code], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = formatFilenames[format]
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-2 border-b border-neutral-700 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <Code2 size={14} className="text-neutral-400" />
          <span className="text-xs text-neutral-400">
            {selectedIds.length > 0 ? `${selectedIds.length} selected` : 'All objects'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={handleCopy}
            disabled={!code}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
            title="Copy to clipboard"
          >
            {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
          </button>
          <button
            onClick={handleDownload}
            disabled={!code}
            className="p-1.5 hover:bg-neutral-700 rounded text-neutral-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
            title="Download file"
          >
            <Download size={14} />
          </button>
        </div>
      </div>

      {/* Format tabs */}
      <div className="flex border-b border-neutral-700">
        {(['react', 'html', 'svg'] as ExportFormat[]).map(f => (
          <button
            key={f}
            onClick={() => setFormat(f)}
            className={`flex-1 py-2 px-3 text-xs transition-colors ${
              format === f
                ? 'bg-neutral-800 text-white border-b-2 border-blue-500'
                : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
            }`}
          >
            {formatLabels[f]}
          </button>
        ))}
      </div>

      {/* Code display */}
      <div className="flex-1 overflow-auto bg-neutral-950 p-3">
        {isLoading ? (
          <div className="text-neutral-500 text-sm">Generating code...</div>
        ) : objectsToExport.length === 0 ? (
          <div className="text-neutral-500 text-sm text-center py-8">
            <p>No objects to export</p>
            <p className="text-xs mt-1">Draw shapes or generate UI to see code</p>
          </div>
        ) : (
          <pre className="text-xs text-neutral-300 font-mono whitespace-pre-wrap break-all">
            {code}
          </pre>
        )}
      </div>
    </div>
  )
}
