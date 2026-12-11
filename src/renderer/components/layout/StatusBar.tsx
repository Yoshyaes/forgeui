import { FC, useEffect, useState } from 'react'
import { Wifi, WifiOff, Cpu, RefreshCw, Inbox } from 'lucide-react'
import { useConnectionStore, useCanvasStore } from '../../stores'
import { jobChipText, useJobStore } from '../../stores/jobStore'
import { COMFY_HEALTH_IDLE_MS } from '../../../shared/comfyHealth'

const OLLAMA_POLL_MS = 15_000

export const StatusBar: FC = () => {
  const { ollamaConnected, comfyuiConnected, comfyuiError, comfyuiUrl, checkConnections, checkOllama, applyComfyHealth } = useConnectionStore()
  const { objects, zoom } = useCanvasStore()
  const objectCount = objects.size
  const zoomPercent = Math.round(zoom * 100)
  const [isChecking, setIsChecking] = useState(false)
  const jobStatus = useJobStore(s => s.status)
  const jobText = jobChipText(jobStatus)

  useEffect(() => {
    const comfy = window.forgeAPI?.comfyui
    if (comfy?.onHealth && comfy.getHealth) {
      // The main process polls ComfyUI (5s during a job, 15s idle) and pushes every change.
      const unsubscribe = comfy.onHealth(applyComfyHealth)
      void Promise.resolve(comfy.getHealth())
        .then(health => {
          if (health?.checkedAt) applyComfyHealth(health)
        })
        .catch(() => {})
      void checkOllama()
      const interval = setInterval(checkOllama, OLLAMA_POLL_MS)
      return () => {
        if (typeof unsubscribe === 'function') unsubscribe()
        clearInterval(interval)
      }
    }
    // Older preload without the health monitor: poll both from here.
    void checkConnections()
    const interval = setInterval(checkConnections, 10000)
    return () => clearInterval(interval)
  }, [checkConnections, checkOllama, applyComfyHealth])

  const handleRefresh = async () => {
    setIsChecking(true)
    await checkConnections()
    setIsChecking(false)
  }

  const comfyuiTitle = comfyuiConnected
    ? `ComfyUI connected${comfyuiUrl ? ` at ${comfyuiUrl}` : ''}`
    : `${comfyuiError ?? 'ComfyUI is not reachable'}. ForgeUI checks every ${COMFY_HEALTH_IDLE_MS / 1000} seconds and turns this green when ComfyUI is back.`

  return (
    <div className="h-6 bg-neutral-900 border-t border-neutral-800 flex items-center px-3 text-xs text-neutral-500">
      {/* Left side - Connection status */}
      <div className="flex items-center gap-4">
        <button
          onClick={handleRefresh}
          className="flex items-center gap-1.5 hover:text-neutral-300 transition-colors"
          title="Click to refresh connection status"
        >
          <RefreshCw size={10} className={isChecking ? 'animate-spin' : ''} />
        </button>
        <div className="flex items-center gap-1.5" title={ollamaConnected ? 'Ollama connected' : 'Ollama not connected'}>
          {ollamaConnected ? (
            <Wifi size={12} className="text-green-500" />
          ) : (
            <WifiOff size={12} className="text-neutral-600" />
          )}
          <span>Ollama</span>
        </div>
        <div className="flex items-center gap-1.5" title={comfyuiTitle}>
          {comfyuiConnected ? (
            <Cpu size={12} className="text-green-500" />
          ) : (
            <Cpu size={12} className="text-neutral-600" />
          )}
          <span>ComfyUI</span>
          <span className="sr-only">{comfyuiConnected ? 'connected' : 'not reachable'}</span>
        </div>
        {jobText && jobStatus && (
          <button
            type="button"
            onClick={() => void window.forgeAPI?.jobs?.openFolder()}
            className={`flex items-center gap-1.5 px-1.5 rounded hover:text-neutral-300 hover:bg-neutral-800 transition-colors ${
              jobStatus.running || jobStatus.queued ? 'text-blue-300' : ''
            }`}
            aria-label={`${jobText}. Open job folder`}
            title={
              `Watching ${jobStatus.folder}\\inbox. Click to open the folder.` +
              (jobStatus.last ? `\nLast job: ${jobStatus.last.id}, ${jobStatus.last.ok ? 'done' : `failed: ${jobStatus.last.error ?? ''}`}` : '')
            }
          >
            <Inbox size={11} aria-hidden="true" />
            <span>{jobText}</span>
          </button>
        )}
      </div>

      <div className="flex-1" />

      {/* Right side - Canvas info */}
      <div className="flex items-center gap-4">
        <span>{objectCount} object{objectCount !== 1 ? 's' : ''}</span>
        <span>{zoomPercent}%</span>
      </div>
    </div>
  )
}
