/**
 * Polls ComfyUI's health from the main process: every 5s while a generation or job is
 * running, every 15s otherwise. Each check re-detects the host and port (the probe tries
 * the last good address first), so the status light turns green on its own when ComfyUI
 * comes back, even on another port.
 *
 * Logs one line per change, never one per check.
 */
import { COMFY_HEALTH_BUSY_MS, COMFY_HEALTH_IDLE_MS, type ComfyHealth } from '../../shared/comfyHealth'

export interface ComfyHealthMonitorOptions {
  /** Reachability check that may switch host or port. Must not throw; a throw counts as unreachable. */
  probe: () => Promise<{ connected: boolean; url?: string }>
  /** True while a generation or job is running: polls use busyMs instead of idleMs. */
  isBusy: () => boolean
  /** Called when `connected` or `url` changes, and after the first check. */
  onChange?: (health: ComfyHealth) => void
  /** Called when ComfyUI answers again after being unreachable (not on the first check). */
  onReconnect?: (health: ComfyHealth) => void
  busyMs?: number
  idleMs?: number
  now?: () => number
  log?: Pick<Console, 'log'>
}

export class ComfyHealthMonitor {
  private readonly o: Required<Omit<ComfyHealthMonitorOptions, 'onChange' | 'onReconnect'>> &
    Pick<ComfyHealthMonitorOptions, 'onChange' | 'onReconnect'>
  private health: ComfyHealth = { connected: false, checkedAt: 0, since: 0 }
  private running = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private dueAt = 0
  private inFlight: Promise<ComfyHealth> | null = null

  constructor(options: ComfyHealthMonitorOptions) {
    this.o = {
      busyMs: COMFY_HEALTH_BUSY_MS,
      idleMs: COMFY_HEALTH_IDLE_MS,
      now: () => Date.now(),
      log: console,
      ...options,
    }
  }

  /** Checks now, then keeps polling. */
  start(): void {
    if (this.running) return
    this.running = true
    void this.checkNow()
  }

  stop(): void {
    this.running = false
    this.clearTimer()
  }

  get(): ComfyHealth {
    return { ...this.health }
  }

  /** Checks right away (joining a check already under way) and restarts the poll clock. */
  checkNow(): Promise<ComfyHealth> {
    if (this.inFlight) return this.inFlight
    this.clearTimer()
    this.inFlight = this.runCheck().finally(() => {
      this.inFlight = null
      this.schedule()
    })
    return this.inFlight
  }

  /** Call when work starts: if the next check is further away than the busy interval, bring it forward. */
  poke(): void {
    if (!this.running || this.inFlight || !this.o.isBusy()) return
    if (this.timer && this.dueAt - this.o.now() <= this.o.busyMs) return
    this.schedule()
  }

  private async runCheck(): Promise<ComfyHealth> {
    let result: { connected: boolean; url?: string }
    try {
      result = await this.o.probe()
    } catch {
      result = { connected: false }
    }
    const now = this.o.now()
    const before = this.health
    const first = before.checkedAt === 0
    const connected = result.connected === true
    const url = connected ? result.url : undefined
    const flipped = first || connected !== before.connected
    this.health = { connected, ...(url ? { url } : {}), checkedAt: now, since: flipped ? now : before.since }

    if (flipped) {
      if (connected) this.o.log.log(first ? `[ComfyUI] Connected at ${url ?? 'unknown address'}` : `[ComfyUI] Back at ${url ?? 'unknown address'}`)
      else this.o.log.log(first ? '[ComfyUI] Not reachable yet; checking in the background.' : `[ComfyUI] Lost connection${before.url ? ` to ${before.url}` : ''}; checking in the background.`)
    }
    if (flipped || url !== before.url) this.o.onChange?.(this.get())
    if (connected && !first && !before.connected) this.o.onReconnect?.(this.get())
    return this.get()
  }

  private schedule(): void {
    this.clearTimer()
    if (!this.running) return
    const ms = this.o.isBusy() ? this.o.busyMs : this.o.idleMs
    this.dueAt = this.o.now() + ms
    this.timer = setTimeout(() => {
      this.timer = null
      void this.checkNow()
    }, ms)
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }
}
