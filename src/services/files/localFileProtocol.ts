/**
 * Which files the main process will hand to the renderer: only files inside the folders
 * ForgeUI itself writes (cached gallery images, cached videos and their thumbnails, the
 * job folder). Anything else is refused. Used by the `local-file:` protocol and by
 * gallery:get-image-data.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseLocalFileUrl } from '../../shared/localFileUrl'

export type LocalFileResolution = { path: string } | { error: 'bad-url' | 'bad-path' | 'not-absolute' | 'outside-allowed-folders' }

/** The folders whose files may be handed to the renderer. */
export function localFileRoots(paths: { userData: string; documents: string }): string[] {
  return [
    path.join(paths.userData, 'images'),
    path.join(paths.userData, 'videos'),
    path.join(paths.documents, 'ForgeUI', 'jobs'),
  ]
}

/** True when `target` is strictly inside `root` (case-insensitive on Windows, like the filesystem). */
export function isPathInside(target: string, root: string): boolean {
  const rel = path.relative(root, target)
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

function realpathOrSelf(p: string): string {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return p
  }
}

/**
 * Checks a file path against the allowed folders. Used by the `local-file:` protocol and by
 * IPC handlers that read files for the renderer (gallery:get-image-data).
 */
export function resolveAllowedPath(requested: string, roots: string[]): LocalFileResolution {
  if (typeof requested !== 'string' || !requested || requested.includes('\0')) return { error: 'bad-path' }
  if (!path.isAbsolute(requested)) return { error: 'not-absolute' }

  // path.resolve collapses any ".." before the containment check.
  const resolved = path.resolve(requested)
  const lexicalRoots = roots.map((root) => path.resolve(root))
  if (!lexicalRoots.some((root) => isPathInside(resolved, root))) return { error: 'outside-allowed-folders' }

  // A junction or symlink inside an allowed folder must not lead out of it.
  if (fs.existsSync(resolved)) {
    const real = realpathOrSelf(resolved)
    const realRoots = lexicalRoots.map(realpathOrSelf)
    if (!realRoots.some((root) => isPathInside(real, root))) return { error: 'outside-allowed-folders' }
  }
  return { path: resolved }
}

export function resolveLocalFileRequest(url: string, roots: string[]): LocalFileResolution {
  const requested = parseLocalFileUrl(url)
  if (requested === null) return { error: 'bad-url' }
  return resolveAllowedPath(requested, roots)
}
