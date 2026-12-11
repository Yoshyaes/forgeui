/**
 * URLs for the `local-file:` protocol, shared by the renderer (which builds them) and the
 * main process (which resolves them).
 *
 * The scheme is registered as "standard", so Chromium parses whatever follows `//` as a
 * host: `local-file://C:/Users/...` arrives as `local-file://c/Users/...`, drive colon gone.
 * Every URL therefore uses the fixed host `abs` and carries the absolute path as one
 * percent-encoded segment, which Chromium leaves untouched.
 *
 * The main process decides which folders may be served (see services/files/localFileProtocol).
 */
const PREFIX = 'local-file://abs/'

export function toLocalFileUrl(absolutePath: string): string {
  return PREFIX + encodeURIComponent(absolutePath)
}

/** The absolute path a `local-file:` URL names, or null when the URL is not in this format. */
export function parseLocalFileUrl(url: string): string | null {
  if (typeof url !== 'string' || url.slice(0, PREFIX.length).toLowerCase() !== PREFIX) return null
  const segment = url.slice(PREFIX.length).split(/[?#]/)[0]
  if (!segment || segment.includes('/')) return null
  try {
    const decoded = decodeURIComponent(segment)
    return decoded.includes('\0') ? null : decoded
  } catch {
    return null
  }
}
