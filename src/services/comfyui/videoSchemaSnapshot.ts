/**
 * The saved /object_info snapshot the offline schema test checks the video graphs against.
 * Refresh it from a running ComfyUI with:
 *
 *   npm run test:comfy-schema -- --write-snapshot
 */
import type { ObjectInfo } from './nodeSchema'

/** Relative to the repo root (where vitest runs). */
export const VIDEO_SNAPSHOT_PATH = 'src/services/comfyui/__fixtures__/objectInfo.video.json'

/**
 * Keeps only what the check reads (input names, input types, outputs). Lists of choices
 * (model files, samplers) become [] so the snapshot does not depend on which files are installed.
 */
export function trimObjectInfo(info: ObjectInfo): ObjectInfo {
  const out: ObjectInfo = {}
  for (const type of Object.keys(info).sort()) {
    const node = info[type]
    const section = (s?: Record<string, unknown>) => {
      if (!s) return undefined
      const kept: Record<string, [unknown]> = {}
      for (const [name, spec] of Object.entries(s)) {
        const t = Array.isArray(spec) ? spec[0] : undefined
        kept[name] = [typeof t === 'string' && t !== 'COMBO' ? t : []]
      }
      return kept
    }
    out[type] = {
      input: {
        ...(node.input?.required ? { required: section(node.input.required) as never } : {}),
        ...(node.input?.optional ? { optional: section(node.input.optional) as never } : {}),
        ...(node.input?.hidden ? { hidden: Object.fromEntries(Object.keys(node.input.hidden).map(k => [k, 'HIDDEN'])) } : {}),
      },
      output: node.output ?? [],
    }
  }
  return out
}
