import { useCallback, useEffect, useRef, useState } from 'react'
import { useConnectionStore } from '../../../stores/connectionStore'
import type { GenerationProgress } from '../../../types/global'
import { useStudioSession } from './studioSession'
import { modelLoadingNotice } from './modelLoading'
import type { StudioCaps } from './studioOptions'

/**
 * Everything the Generate tab needs from the Studio engine: what is installed,
 * the running generation (progress, elapsed time, cancel) and the session's results.
 */
export function useStudioGeneration() {
  const comfyuiConnected = useConnectionStore(s => s.comfyuiConnected)
  const session = useStudioSession()
  const setProgress = useStudioSession(s => s.setProgress)

  const [capabilities, setCapabilities] = useState<StudioCaps | null>(null)
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(true)
  const requestId = useRef(0)

  const refreshCapabilities = useCallback(async () => {
    const id = ++requestId.current
    setCapabilitiesLoading(true)
    let caps: StudioCaps | null = null
    try {
      caps = ((await window.forgeAPI?.comfyui?.getStudioCapabilities?.()) as StudioCaps | undefined) ?? null
    } catch (err) {
      console.error('[Generate] Failed to read Studio capabilities:', err)
    }
    if (id !== requestId.current) return
    setCapabilities(caps)
    setCapabilitiesLoading(false)
  }, [])

  // Re-read whenever the app's own connection check flips: models may have appeared or gone.
  useEffect(() => {
    void refreshCapabilities()
    return () => {
      requestId.current++
    }
  }, [comfyuiConnected, refreshCapabilities])

  useEffect(() => {
    const unsubscribe = window.forgeAPI?.comfyui?.onProgress?.((progress: GenerationProgress) => setProgress(progress))
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe()
    }
  }, [setProgress])

  const { isGenerating, startedAt } = session
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  useEffect(() => {
    if (!isGenerating || !startedAt) {
      setElapsedSeconds(0)
      return
    }
    const tick = () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000))
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [isGenerating, startedAt])

  return {
    ...session,
    capabilities,
    capabilitiesLoading,
    refreshCapabilities,
    /** The engine's own answer when we have one; the app-wide connection check until then. */
    online: capabilities ? capabilities.connected : comfyuiConnected,
    elapsedSeconds,
    /** "Loading model, first run is slow" after a minute of loading; re-read on every elapsed tick. */
    loadingNotice: isGenerating ? modelLoadingNotice(session.loadingSince, Date.now()) : null,
  }
}
