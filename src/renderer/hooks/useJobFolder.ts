/**
 * Job folder: connects this window to the main process's job queue.
 *
 * Mounted once at the app root (not in the Generate panel, which unmounts with its tab).
 * Listens for jobs before telling the main process it may send them, and follows the
 * "Watch job folder" setting.
 */
import { useEffect } from 'react'
import { useJobStore } from '../stores/jobStore'
import { runJobInPanel } from '../lib/jobs/runJob'

export function useJobFolder(): void {
  const watchEnabled = useJobStore(s => s.watchEnabled)
  const setStatus = useJobStore(s => s.setStatus)

  useEffect(() => {
    const jobs = window.forgeAPI?.jobs
    if (!jobs) return
    const offStatus = jobs.onStatus(setStatus)
    const offRun = jobs.onRun(payload => {
      void runJobInPanel(payload)
        .catch(err => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }))
        .then(outcome => jobs.reportResult(payload.requestId, outcome))
    })
    return () => {
      offStatus()
      offRun()
    }
  }, [setStatus])

  useEffect(() => {
    const jobs = window.forgeAPI?.jobs
    if (!jobs) return
    let current = true
    Promise.resolve(jobs.setWatching(watchEnabled))
      .then(status => {
        if (current && status) setStatus(status)
      })
      .catch(err => console.error('[jobs] could not change job folder watching:', err))
    return () => {
      current = false
    }
  }, [watchEnabled, setStatus])
}
