import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { installForgeAPIMock } from '../../../test/mocks/forgeAPI'
import { useJobFolder } from './useJobFolder'
import { JOB_WATCH_KEY, jobChipText, useJobStore } from '../stores/jobStore'
import { useStudioSession } from '../components/ai/generate/studioSession'
import { StatusBar } from '../components/layout/StatusBar'
import { PreferencesDialog } from '../components/dialogs/PreferencesDialog'
import { studioResult } from '../components/gameassets/testFixtures'
import type { JobFolderStatus } from '../../shared/jobs'

let api: any

const status = (over: Partial<JobFolderStatus> = {}): JobFolderStatus => ({
  watching: true,
  queued: 0,
  running: null,
  waitingForComfy: false,
  folder: 'C:\\Docs\\ForgeUI\\jobs',
  ...over,
})

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.clear()
  api = installForgeAPIMock()
  useJobStore.setState({ watchEnabled: true, status: null })
  useStudioSession.getState().reset()
})

describe('useJobFolder', () => {
  it('listens for jobs before telling the main process to send them', async () => {
    renderHook(() => useJobFolder())
    await waitFor(() => expect(api.jobs.setWatching).toHaveBeenCalledWith(true))
    expect(api.jobs.onRun.mock.invocationCallOrder[0]).toBeLessThan(api.jobs.setWatching.mock.invocationCallOrder[0])
    await waitFor(() => expect(useJobStore.getState().status).toMatchObject({ watching: true }))
  })

  it('runs a job it is sent and reports the outcome with the same request id', async () => {
    api.comfyui.generateStudio.mockResolvedValue(studioResult(1))
    renderHook(() => useJobFolder())
    const onRun = api.jobs.onRun.mock.calls[0][0]
    act(() => onRun({ requestId: 'req-9', attempt: 1, job: { id: 'j1', prompt: 'a fox', aspectRatio: '1:1', count: 1, quality: 'draft', model: 'auto' } }))
    await waitFor(() => expect(api.jobs.reportResult).toHaveBeenCalledTimes(1))
    expect(api.jobs.reportResult).toHaveBeenCalledWith('req-9', expect.objectContaining({ ok: true, prompt: 'POSITIVE SENT' }))
    expect(useStudioSession.getState().runs[0].jobId).toBe('j1')
  })

  it('follows the setting, and stops listening when unmounted', async () => {
    const offRun = vi.fn()
    api.jobs.onRun.mockReturnValue(offRun)
    const { unmount } = renderHook(() => useJobFolder())
    await waitFor(() => expect(api.jobs.setWatching).toHaveBeenLastCalledWith(true))
    act(() => useJobStore.getState().setWatchEnabled(false))
    await waitFor(() => expect(api.jobs.setWatching).toHaveBeenLastCalledWith(false))
    expect(localStorage.getItem(JOB_WATCH_KEY)).toBe('off')
    unmount()
    expect(offRun).toHaveBeenCalled()
  })

  it('pushes status updates into the store', () => {
    renderHook(() => useJobFolder())
    act(() => api.jobs.onStatus.mock.calls[0][0](status({ queued: 2 })))
    expect(useJobStore.getState().status?.queued).toBe(2)
  })
})

describe('job chip', () => {
  it('words the status', () => {
    expect(jobChipText(null)).toBeNull()
    expect(jobChipText(status({ watching: false, queued: 3 }))).toBeNull()
    expect(jobChipText(status())).toBe('Jobs idle')
    expect(jobChipText(status({ queued: 2 }))).toBe('Jobs 2 queued')
    expect(jobChipText(status({ queued: 2, running: { id: 'a', attempt: 1, startedAt: 0 } }))).toBe('Jobs 1 running · 2 queued')
    expect(jobChipText(status({ running: { id: 'a', attempt: 1, startedAt: 0 } }))).toBe('Jobs 1 running')
    expect(jobChipText(status({ queued: 1, running: { id: 'a', attempt: 1, startedAt: 0 }, waitingForComfy: true }))).toBe('Jobs 2 waiting for ComfyUI')
  })

  it('shows in the status bar and opens the job folder', async () => {
    useJobStore.setState({ status: status({ queued: 2, last: { id: 'old', ok: false, error: 'bad seed', at: 1 } }) })
    render(<StatusBar />)
    const chip = screen.getByRole('button', { name: 'Jobs 2 queued. Open job folder' })
    expect(chip).toHaveAttribute('title', expect.stringContaining('Last job: old, failed: bad seed'))
    await userEvent.click(chip)
    expect(api.jobs.openFolder).toHaveBeenCalledTimes(1)
  })

  it('is hidden while watching is off', () => {
    useJobStore.setState({ status: status({ watching: false }) })
    render(<StatusBar />)
    expect(screen.queryByRole('button', { name: /Open job folder/ })).toBeNull()
  })
})

describe('Watch job folder setting', () => {
  it('is a labelled switch, on by default', async () => {
    useJobStore.setState({ status: status() })
    render(<PreferencesDialog open onClose={() => {}} />)
    const toggle = screen.getByRole('switch', { name: 'Watch job folder' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle).toHaveAccessibleDescription(/C:\\Docs\\ForgeUI\\jobs\\inbox/)
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(useJobStore.getState().watchEnabled).toBe(false)
  })
})
