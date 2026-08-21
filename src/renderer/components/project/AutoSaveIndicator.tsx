import { FC } from 'react'
import { Cloud, CloudOff, Loader2, Check, AlertCircle } from 'lucide-react'
import { useAutoSaveStore } from '../../stores/autoSaveStore'
import { useProjectStore } from '../../stores/projectStore'

export const AutoSaveIndicator: FC = () => {
  const { status, lastAutoSave, isEnabled } = useAutoSaveStore()
  const { isDirty, currentProject } = useProjectStore()

  // Don't show anything if no project is open
  if (!currentProject) {
    return null
  }

  const formatTime = (date: Date | null) => {
    if (!date) return ''
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)

    if (diffMins < 1) return 'just now'
    if (diffMins === 1) return '1m ago'
    if (diffMins < 60) return `${diffMins}m ago`

    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  if (!isEnabled) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-neutral-500" title="Auto-save disabled">
        <CloudOff size={12} />
        <span>Auto-save off</span>
      </div>
    )
  }

  // Saving state
  if (status === 'saving') {
    return (
      <div className="flex items-center gap-1.5 text-xs text-blue-400">
        <Loader2 size={12} className="animate-spin" />
        <span>Saving...</span>
      </div>
    )
  }

  // Saved state (and not dirty)
  if (status === 'saved' && !isDirty) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-neutral-500" title={`Saved ${formatTime(lastAutoSave)}`}>
        <Check size={12} className="text-green-500" />
        <span>Saved {formatTime(lastAutoSave)}</span>
      </div>
    )
  }

  // Pending/dirty state
  if (isDirty) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-yellow-500" title="Unsaved changes">
        <Cloud size={12} />
        <span>Unsaved</span>
      </div>
    )
  }

  // Error state
  if (status === 'error') {
    return (
      <div className="flex items-center gap-1.5 text-xs text-red-400" title="Save failed">
        <AlertCircle size={12} />
        <span>Save failed</span>
      </div>
    )
  }

  // Idle state (no unsaved changes)
  return (
    <div className="flex items-center gap-1.5 text-xs text-neutral-500">
      <Cloud size={12} />
      <span>All saved</span>
    </div>
  )
}
