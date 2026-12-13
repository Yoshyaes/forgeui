/**
 * Live node-schema test: checks every video graph ForgeUI builds against a running
 * ComfyUI's /object_info. Run it after updating a custom node pack:
 *
 *   npm run test:comfy-schema                                   (ComfyUI at http://127.0.0.1:8000)
 *   npm run test:comfy-schema -- --url http://127.0.0.1:8188
 *   npm run test:comfy-schema -- --write-snapshot               (also refreshes the offline snapshot)
 *
 * Skipped unless COMFY_LIVE is set (the script sets it), so `npm test` never needs ComfyUI.
 * Read-only: it only GETs /object_info and never queues anything.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkWorkflowSchema, fetchObjectInfoFor, type ObjectInfo, type WorkflowNodes } from './nodeSchema'
import { buildVideoGraphVariants } from './videoGraphVariants'
import { trimObjectInfo, VIDEO_SNAPSHOT_PATH } from './videoSchemaSnapshot'

const live = !!process.env.COMFY_LIVE
const baseUrl = (process.env.COMFY_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')

describe.runIf(live)(`video graphs against the live ComfyUI at ${baseUrl}`, () => {
  const variants = buildVideoGraphVariants()
  let info: ObjectInfo = {}

  it('reads /object_info for every node type the video graphs use', async () => {
    const all: WorkflowNodes = {}
    variants.forEach((v, i) => Object.entries(v.prompt).forEach(([id, n]) => (all[`${i}:${id}`] = n)))
    info = await fetchObjectInfoFor(baseUrl, all)
    expect(Object.keys(info).length).toBeGreaterThan(0)
    if (process.env.COMFY_WRITE_SNAPSHOT) {
      fs.writeFileSync(path.resolve(VIDEO_SNAPSHOT_PATH), JSON.stringify(trimObjectInfo(info), null, 1) + '\n')
    }
  })

  for (const variant of variants) {
    it(`${variant.name} matches the installed nodes`, () => {
      const problems = checkWorkflowSchema(variant.prompt, info).map(p => p.message)
      expect(problems).toEqual([])
    })
  }
})
