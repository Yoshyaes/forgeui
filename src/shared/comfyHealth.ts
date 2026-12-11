/** ComfyUI reachability as the main process's health monitor last saw it. */
export interface ComfyHealth {
  connected: boolean
  /** Where ComfyUI answered, e.g. http://127.0.0.1:8000. Absent while it is unreachable. */
  url?: string
  /** When the last check finished (ms since epoch); 0 before the first check. */
  checkedAt: number
  /** When `connected` last changed (ms since epoch); 0 before the first check. */
  since: number
}

/** Poll intervals: faster while a generation or job is running. */
export const COMFY_HEALTH_BUSY_MS = 5_000
export const COMFY_HEALTH_IDLE_MS = 15_000
