/**
 * Job folder: the "Watch job folder" setting (kept in this window's storage, on by default)
 * and the latest status from the main process, for the status bar chip.
 */
import { create } from 'zustand'
import type { JobFolderStatus } from '../../shared/jobs'

export const JOB_WATCH_KEY = 'forgeui.jobs.watch.v1'

function loadWatchEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem(JOB_WATCH_KEY) !== 'off'
  } catch {
    return true
  }
}

interface JobState {
  watchEnabled: boolean
  status: JobFolderStatus | null
  setWatchEnabled: (on: boolean) => void
  setStatus: (status: JobFolderStatus | null) => void
}

export const useJobStore = create<JobState>(set => ({
  watchEnabled: loadWatchEnabled(),
  status: null,
  setWatchEnabled: on => {
    try {
      globalThis.localStorage?.setItem(JOB_WATCH_KEY, on ? 'on' : 'off')
    } catch {
      // Storage unavailable: the choice lasts until the app closes.
    }
    set({ watchEnabled: on })
  },
  setStatus: status => set({ status }),
}))

/** Short text for the status bar chip, e.g. "Jobs 2 queued". null when the chip is hidden. */
export function jobChipText(status: JobFolderStatus | null): string | null {
  if (!status?.watching) return null
  if (status.waitingForComfy) return `Jobs ${status.queued + (status.running ? 1 : 0)} waiting for ComfyUI`
  if (status.running) return status.queued > 0 ? `Jobs 1 running · ${status.queued} queued` : 'Jobs 1 running'
  if (status.queued > 0) return `Jobs ${status.queued} queued`
  return 'Jobs idle'
}
