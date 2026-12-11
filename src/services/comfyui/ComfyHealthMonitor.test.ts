import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComfyHealthMonitor } from './ComfyHealthMonitor'
import type { ComfyHealth } from '../../shared/comfyHealth'

let up: boolean
let url: string
let busy: boolean
let probe: ReturnType<typeof vi.fn<() => Promise<{ connected: boolean; url?: string }>>>
let changes: ComfyHealth[]
let reconnects: number
let log: { log: ReturnType<typeof vi.fn> }
let monitor: ComfyHealthMonitor

function make() {
  return new ComfyHealthMonitor({
    probe,
    isBusy: () => busy,
    onChange: h => changes.push(h),
    onReconnect: () => void reconnects++,
    log,
  })
}

/** Lets the probe's promise and the follow-up scheduling run. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  up = true
  url = 'http://127.0.0.1:8000'
  busy = false
  probe = vi.fn(async () => (up ? { connected: true, url } : { connected: false }))
  changes = []
  reconnects = 0
  log = { log: vi.fn() }
  monitor = make()
})

afterEach(() => {
  monitor.stop()
  vi.useRealTimers()
})

describe('ComfyHealthMonitor', () => {
  it('checks at start and reports the address it found', async () => {
    monitor.start()
    await settle()
    expect(probe).toHaveBeenCalledTimes(1)
    expect(monitor.get()).toMatchObject({ connected: true, url: 'http://127.0.0.1:8000' })
    expect(changes).toHaveLength(1)
    expect(log.log).toHaveBeenCalledWith('[ComfyUI] Connected at http://127.0.0.1:8000')
  })

  it('polls every 15s when idle and every 5s while busy', async () => {
    monitor.start()
    await settle()
    await vi.advanceTimersByTimeAsync(14_999)
    expect(probe).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(probe).toHaveBeenCalledTimes(2)

    busy = true
    await vi.advanceTimersByTimeAsync(15_000) // this wait was scheduled while idle
    expect(probe).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(probe).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(probe).toHaveBeenCalledTimes(5)
  })

  it('poke brings the next check forward when work starts', async () => {
    monitor.start()
    await settle()
    await vi.advanceTimersByTimeAsync(1_000)
    busy = true
    monitor.poke()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('poke does nothing when idle or when the next check is already soon', async () => {
    monitor.start()
    await settle()
    monitor.poke() // idle: stays on the 15s clock
    await vi.advanceTimersByTimeAsync(5_000)
    expect(probe).toHaveBeenCalledTimes(1)
    busy = true
    await vi.advanceTimersByTimeAsync(10_000) // the idle check fires; the next is busy (5s)
    expect(probe).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(4_000)
    monitor.poke() // due in 1s: not pushed back
    await vi.advanceTimersByTimeAsync(1_000)
    expect(probe).toHaveBeenCalledTimes(3)
  })

  it('turns red on a drop and green on its own when ComfyUI is back, on any port', async () => {
    monitor.start()
    await settle()

    up = false
    await vi.advanceTimersByTimeAsync(15_000)
    expect(monitor.get().connected).toBe(false)
    expect(monitor.get().url).toBeUndefined()
    expect(log.log).toHaveBeenLastCalledWith('[ComfyUI] Lost connection to http://127.0.0.1:8000; checking in the background.')

    up = true
    url = 'http://127.0.0.1:8001'
    await vi.advanceTimersByTimeAsync(15_000)
    expect(monitor.get()).toMatchObject({ connected: true, url: 'http://127.0.0.1:8001' })
    expect(log.log).toHaveBeenLastCalledWith('[ComfyUI] Back at http://127.0.0.1:8001')
    expect(reconnects).toBe(1)
    expect(changes.map(c => c.connected)).toEqual([true, false, true])
  })

  it('logs and reports changes only, not every check', async () => {
    monitor.start()
    await settle()
    await vi.advanceTimersByTimeAsync(15_000 * 10)
    expect(probe).toHaveBeenCalledTimes(11)
    expect(log.log).toHaveBeenCalledTimes(1)
    expect(changes).toHaveLength(1)
    expect(monitor.get().checkedAt).toBe(Date.now())
    expect(monitor.get().since).toBe(1_000_000)
  })

  it('reports a new address while connected', async () => {
    monitor.start()
    await settle()
    url = 'http://localhost:8000'
    await monitor.checkNow()
    expect(changes.map(c => c.url)).toEqual(['http://127.0.0.1:8000', 'http://localhost:8000'])
    expect(reconnects).toBe(0)
  })

  it('does not call onReconnect for the first check', async () => {
    up = false
    monitor.start()
    await settle()
    expect(reconnects).toBe(0)
    expect(log.log).toHaveBeenCalledWith('[ComfyUI] Not reachable yet; checking in the background.')
    up = true
    await monitor.checkNow()
    expect(reconnects).toBe(1)
  })

  it('joins a check that is already running instead of probing twice', async () => {
    let release!: () => void
    probe.mockImplementationOnce(() => new Promise(resolve => (release = () => resolve({ connected: true, url }))))
    const a = monitor.checkNow()
    const b = monitor.checkNow()
    release()
    expect(await a).toEqual(await b)
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('counts a probe that throws as unreachable', async () => {
    probe.mockRejectedValueOnce(new Error('boom'))
    expect((await monitor.checkNow()).connected).toBe(false)
  })

  it('stops polling when stopped', async () => {
    monitor.start()
    await settle()
    monitor.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(probe).toHaveBeenCalledTimes(1)
  })
})
