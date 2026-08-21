import { FC, useState } from 'react'
import { History, Image, Code, Sparkles, ChevronDown, ChevronRight, Plus, Copy, Trash2 } from 'lucide-react'
import { useAIHistoryStore } from '../../stores/aiHistoryStore'
import { useCanvasStore } from '../../stores/canvasStore'
import { useProjectStore } from '../../stores/projectStore'
import { v4 as uuidv4 } from 'uuid'
import type { PipelineRunRecord, GenerationRecord, CodeGenerationRecord } from '../../../services/database/types'

export const AIHistoryPanel: FC = () => {
  const { pipelineRuns, imageGenerations, codeGenerations } = useAIHistoryStore()
  const { addObject } = useCanvasStore()
  const { currentProject } = useProjectStore()

  const [expandedSections, setExpandedSections] = useState({
    pipeline: true,
    images: true,
    code: false
  })

  const toggleSection = (section: keyof typeof expandedSections) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }))
  }

  const formatTime = (timestamp: string) => {
    const date = new Date(timestamp)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)
    const diffDays = Math.floor(diffMs / 86400000)

    if (diffMins < 1) return 'just now'
    if (diffMins < 60) return `${diffMins}m ago`
    if (diffHours < 24) return `${diffHours}h ago`
    if (diffDays < 7) return `${diffDays}d ago`
    return date.toLocaleDateString()
  }

  const addPipelineImageToCanvas = async (run: PipelineRunRecord) => {
    if (!run.result?.imageUrl) return

    const objectId = uuidv4()
    addObject({
      id: objectId,
      type: 'image',
      name: 'AI Generated UI',
      x: 100,
      y: 100,
      width: 1024,
      height: 768,
      rotation: 0,
      fill: 'transparent',
      stroke: 'transparent',
      strokeWidth: 0,
      opacity: 1,
      visible: true,
      locked: false,
      src: run.result.imageUrl
    })
  }

  const copyCodeToClipboard = (code: string) => {
    navigator.clipboard.writeText(code)
  }

  const totalItems = pipelineRuns.length + imageGenerations.length + codeGenerations.length

  if (!currentProject) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-4 text-center">
        <History size={24} className="text-neutral-600 mb-2" />
        <p className="text-xs text-neutral-500">Open a project to see AI history</p>
      </div>
    )
  }

  if (totalItems === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-4 text-center">
        <Sparkles size={24} className="text-neutral-600 mb-2" />
        <p className="text-xs text-neutral-500">No AI generations yet</p>
        <p className="text-xs text-neutral-600 mt-1">Use the AI Pipeline to generate UI designs</p>
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="p-2 border-b border-neutral-700 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History size={14} className="text-purple-400" />
          <span className="text-xs text-neutral-300">AI History</span>
          <span className="text-xs text-neutral-500">({totalItems})</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Pipeline Runs Section */}
        {pipelineRuns.length > 0 && (
          <div className="border-b border-neutral-700">
            <button
              onClick={() => toggleSection('pipeline')}
              className="w-full p-2 flex items-center gap-2 hover:bg-neutral-800 transition-colors"
            >
              {expandedSections.pipeline ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <Sparkles size={12} className="text-purple-400" />
              <span className="text-xs text-neutral-300">Pipeline Runs</span>
              <span className="text-xs text-neutral-500 ml-auto">{pipelineRuns.length}</span>
            </button>

            {expandedSections.pipeline && (
              <div className="px-2 pb-2 space-y-2">
                {pipelineRuns.slice().reverse().map(run => (
                  <div key={run.id} className="p-2 bg-neutral-800 rounded">
                    <p className="text-xs text-neutral-300 line-clamp-2 mb-1">{run.prompt}</p>
                    <p className="text-[10px] text-neutral-500 mb-2">
                      {formatTime(run.timestamp)} · ${run.result?.totalCost?.toFixed(3) || '0.000'}
                    </p>

                    {run.result?.imageUrl && (
                      <div className="relative group mb-2">
                        <img
                          src={run.result.imageUrl}
                          alt=""
                          className="w-full h-24 object-cover rounded"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none'
                          }}
                        />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <button
                            onClick={() => addPipelineImageToCanvas(run)}
                            className="p-1.5 bg-purple-600 hover:bg-purple-500 rounded text-white"
                            title="Add to canvas"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    )}

                    {run.result?.code && (
                      <button
                        onClick={() => copyCodeToClipboard(run.result?.code || '')}
                        className="w-full text-xs text-blue-400 hover:text-blue-300 flex items-center justify-center gap-1 py-1"
                      >
                        <Copy size={10} />
                        Copy code
                      </button>
                    )}

                    {run.linkedCanvasObjectIds.length > 0 && (
                      <p className="text-[10px] text-green-500 mt-1">
                        Added to canvas ({run.linkedCanvasObjectIds.length})
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Image Generations Section */}
        {imageGenerations.length > 0 && (
          <div className="border-b border-neutral-700">
            <button
              onClick={() => toggleSection('images')}
              className="w-full p-2 flex items-center gap-2 hover:bg-neutral-800 transition-colors"
            >
              {expandedSections.images ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <Image size={12} className="text-blue-400" />
              <span className="text-xs text-neutral-300">Images</span>
              <span className="text-xs text-neutral-500 ml-auto">{imageGenerations.length}</span>
            </button>

            {expandedSections.images && (
              <div className="px-2 pb-2 grid grid-cols-2 gap-2">
                {imageGenerations.slice().reverse().map(gen => (
                  <div key={gen.id} className="relative group">
                    <img
                      src={gen.imageUrl}
                      alt=""
                      className="w-full h-16 object-cover rounded bg-neutral-800"
                      onError={(e) => {
                        e.currentTarget.src = ''
                        e.currentTarget.className = 'w-full h-16 bg-neutral-700 rounded'
                      }}
                    />
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded">
                      <button
                        onClick={() => {
                          addObject({
                            id: uuidv4(),
                            type: 'image',
                            name: 'Generated Image',
                            x: 100,
                            y: 100,
                            width: gen.width || 512,
                            height: gen.height || 512,
                            rotation: 0,
                            fill: 'transparent',
                            stroke: 'transparent',
                            strokeWidth: 0,
                            opacity: 1,
                            visible: true,
                            locked: false,
                            src: gen.imageUrl
                          })
                        }}
                        className="p-1 bg-blue-600 hover:bg-blue-500 rounded text-white"
                        title="Add to canvas"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    {gen.addedToCanvas && (
                      <div className="absolute top-1 right-1 w-2 h-2 bg-green-500 rounded-full" title="Added to canvas" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Code Generations Section */}
        {codeGenerations.length > 0 && (
          <div className="border-b border-neutral-700">
            <button
              onClick={() => toggleSection('code')}
              className="w-full p-2 flex items-center gap-2 hover:bg-neutral-800 transition-colors"
            >
              {expandedSections.code ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <Code size={12} className="text-green-400" />
              <span className="text-xs text-neutral-300">Code</span>
              <span className="text-xs text-neutral-500 ml-auto">{codeGenerations.length}</span>
            </button>

            {expandedSections.code && (
              <div className="px-2 pb-2 space-y-2">
                {codeGenerations.slice().reverse().map(gen => (
                  <div key={gen.id} className="p-2 bg-neutral-800 rounded">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] text-neutral-500">{gen.language}</span>
                      <span className="text-[10px] text-neutral-500">{formatTime(gen.timestamp)}</span>
                    </div>
                    <pre className="text-xs text-neutral-300 overflow-x-auto max-h-20 mb-2">
                      <code>{gen.code.slice(0, 200)}{gen.code.length > 200 ? '...' : ''}</code>
                    </pre>
                    <button
                      onClick={() => copyCodeToClipboard(gen.code)}
                      className="w-full text-xs text-green-400 hover:text-green-300 flex items-center justify-center gap-1 py-1"
                    >
                      <Copy size={10} />
                      Copy full code
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
