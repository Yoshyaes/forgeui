import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { localFileRoots, resolveLocalFileRequest, isPathInside } from './localFileProtocol'
import { parseLocalFileUrl, toLocalFileUrl } from '../../shared/localFileUrl'

let base: string
let userData: string
let documents: string
let roots: string[]

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-localfile-'))
  userData = path.join(base, 'userData')
  documents = path.join(base, 'Documents')
  roots = localFileRoots({ userData, documents })
  for (const root of roots) fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(userData, 'images', 'abc.png'), 'png')
  fs.mkdirSync(path.join(userData, 'secrets'), { recursive: true })
  fs.writeFileSync(path.join(userData, 'secrets', 'gallery.db'), 'db')
})

afterAll(() => {
  fs.rmSync(base, { recursive: true, force: true })
})

describe('local-file URLs', () => {
  it('round-trip an absolute Windows path, spaces and percent signs included', () => {
    const p = 'C:\\Users\\me\\AppData\\Roaming\\forgeui\\images\\a b%.png'
    const url = toLocalFileUrl(p)
    expect(url.startsWith('local-file://abs/')).toBe(true)
    expect(parseLocalFileUrl(url)).toBe(p)
  })

  it('reject URLs in any other shape', () => {
    expect(parseLocalFileUrl('local-file://c/Users/me/x.png')).toBeNull()
    expect(parseLocalFileUrl('local-file://abs/a/b')).toBeNull()
    expect(parseLocalFileUrl('local-file://abs/')).toBeNull()
    expect(parseLocalFileUrl('local-file://abs/%E0%A4%A')).toBeNull()
    expect(parseLocalFileUrl('http://127.0.0.1/abs/x')).toBeNull()
  })
})

describe('resolveLocalFileRequest', () => {
  it('serves a cached gallery image', () => {
    const file = path.join(userData, 'images', 'abc.png')
    expect(resolveLocalFileRequest(toLocalFileUrl(file), roots)).toEqual({ path: file })
  })

  it('serves from the videos and jobs folders', () => {
    const thumb = path.join(userData, 'videos', 'v_thumb.png')
    const job = path.join(documents, 'ForgeUI', 'jobs', 'done', 'j1', 'out_1.png')
    expect(resolveLocalFileRequest(toLocalFileUrl(thumb), roots)).toEqual({ path: thumb })
    expect(resolveLocalFileRequest(toLocalFileUrl(job), roots)).toEqual({ path: job })
  })

  it('refuses files outside the allowed folders', () => {
    const db = path.join(userData, 'secrets', 'gallery.db')
    expect(resolveLocalFileRequest(toLocalFileUrl(db), roots)).toEqual({ error: 'outside-allowed-folders' })
    expect(resolveLocalFileRequest(toLocalFileUrl(path.join(userData, 'images')), roots)).toEqual({ error: 'outside-allowed-folders' })
  })

  it('refuses ".." traversal out of an allowed folder', () => {
    const sneaky = path.join(userData, 'images') + `${path.sep}..${path.sep}secrets${path.sep}gallery.db`
    expect(resolveLocalFileRequest(toLocalFileUrl(sneaky), roots)).toEqual({ error: 'outside-allowed-folders' })
  })

  it('refuses a sibling folder that only shares the prefix', () => {
    const sibling = path.join(userData, 'images-evil', 'x.png')
    expect(resolveLocalFileRequest(toLocalFileUrl(sibling), roots)).toEqual({ error: 'outside-allowed-folders' })
  })

  it('refuses relative paths and the old drive-letter form', () => {
    expect(resolveLocalFileRequest(toLocalFileUrl('images/abc.png'), roots)).toEqual({ error: 'not-absolute' })
    expect(resolveLocalFileRequest('local-file://c/Users/me/x.png', roots)).toEqual({ error: 'bad-url' })
  })

  it('refuses a junction inside an allowed folder that points outside it', () => {
    const link = path.join(userData, 'images', 'escape')
    try {
      fs.symlinkSync(path.join(userData, 'secrets'), link, 'junction')
    } catch {
      return // the OS does not allow creating the link here; nothing to check
    }
    const target = path.join(link, 'gallery.db')
    expect(resolveLocalFileRequest(toLocalFileUrl(target), roots)).toEqual({ error: 'outside-allowed-folders' })
  })

  it.runIf(process.platform === 'win32')('compares Windows paths case-insensitively', () => {
    const upper = path.join(userData, 'images', 'abc.png').toUpperCase()
    expect(resolveLocalFileRequest(toLocalFileUrl(upper), roots)).toHaveProperty('path')
  })

  it('isPathInside does not count a file named like ".." prefixes as outside', () => {
    expect(isPathInside(path.join(base, 'r', '..x.png'), path.join(base, 'r'))).toBe(true)
  })
})
