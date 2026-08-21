import { useEffect, useRef, useCallback } from 'react'
import { useProjectStore } from '../stores/projectStore'
import { useCanvasStore } from '../stores/canvasStore'
import { useAutoSaveStore } from '../stores/autoSaveStore'
import { useAIHistoryStore } from '../stores/aiHistoryStore'

export function useAutoSave() {
  const { currentProject, isDirty, saveProject } = useProjectStore()
  const { objects, zoom, panX, panY } = useCanvasStore()
  const { isEnabled, intervalMs, status, markPending, scheduleNextSave } = useAutoSaveStore()
  const { pipelineRuns, imageGenerations, codeGenerations } = useAIHistoryStore()

  const timeoutRef = useRef<NodeJS.Timeout | null>(null)
  const lastSaveSnapshotRef = useRef<string | null>(null)
  const isMountedRef = useRef(true)

  // Create a snapshot of the current state for comparison
  const createSnapshot = useCallback(() => {
    return JSON.stringify({
      objectCount: objects.size,
      zoom,
      panX,
      panY,
      pipelineRunCount: pipelineRuns.length,
      imageGenCount: imageGenerations.length,
      codeGenCount: codeGenerations.length
    })
  }, [objects.size, zoom, panX, panY, pipelineRuns.length, imageGenerations.length, codeGenerations.length])

  // Perform the actual save
  const performAutoSave = useCallback(async () => {
    if (!isMountedRef.current) return
    if (!currentProject) return
    if (!isDirty) return

    const currentSnapshot = createSnapshot()

    // Only save if state has actually changed since last save
    if (currentSnapshot === lastSaveSnapshotRef.current) {
      return
    }

    const success = await saveProject()
    if (success) {
      lastSaveSnapshotRef.current = currentSnapshot
    }
  }, [currentProject, isDirty, saveProject, createSnapshot])

  // Debounced auto-save trigger
  const scheduleAutoSave = useCallback(() => {
    if (!isEnabled || !currentProject) return

    // Clear existing timer
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }

    // Mark as pending
    markPending()

    // Schedule new save
    timeoutRef.current = setTimeout(() => {
      performAutoSave()
    }, intervalMs)

    scheduleNextSave(intervalMs)
  }, [isEnabled, currentProject, intervalMs, markPending, scheduleNextSave, performAutoSave])

  // Watch for dirty state changes
  useEffect(() => {
    if (isDirty && isEnabled && currentProject) {
      scheduleAutoSave()
    }
  }, [isDirty, isEnabled, currentProject, scheduleAutoSave])

  // Handle beforeunload - warn about unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty && currentProject) {
        e.preventDefault()
        e.returnValue = 'You have unsaved changes. Are you sure you want to leave?'

        // Attempt to save synchronously (best effort)
        saveProject(true)
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty, currentProject, saveProject])

  // Cleanup on unmount
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  // Manual save function
  const manualSave = useCallback(async () => {
    if (!currentProject) return false
    const success = await saveProject(true)
    if (success) {
      lastSaveSnapshotRef.current = createSnapshot()
    }
    return success
  }, [currentProject, saveProject, createSnapshot])

  return {
    isAutoSaveEnabled: isEnabled,
    autoSaveStatus: status,
    manualSave,
    isDirty,
    hasProject: !!currentProject
  }
}
