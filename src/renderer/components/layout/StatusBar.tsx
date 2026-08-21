import { FC, useEffect, useState } from 'react'
import { Wifi, WifiOff, Cpu, RefreshCw } from 'lucide-react'
import { useConnectionStore, useCanvasStore } from '../../stores'

export const StatusBar: FC = () => {
  const { ollamaConnected, comfyuiConnected, comfyuiError, checkConnections } = useConnectionStore()
  const { objects, zoom } = useCanvasStore()
  const objectCount = objects.size
  const zoomPercent = Math.round(zoom * 100)
  const [isChecking, setIsChecking] = useState(false)

  useEffect(() => {
    checkConnections()
    // Check every 10 seconds for faster detection
    const interval = setInterval(checkConnections, 10000)
    return () => clearInterval(interval)
  }, [checkConnections])

  const handleRefresh = async () => {
    setIsChecking(true)
    await checkConnections()
    setIsChecking(false)
  }

  const comfyuiTitle = comfyuiConnected
    ? 'ComfyUI connected'
    : comfyuiError
      ? `ComfyUI: ${comfyuiError}`
      : 'ComfyUI not connected - start ComfyUI locally on port 8188'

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
        </div>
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
