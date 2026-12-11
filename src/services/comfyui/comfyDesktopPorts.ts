/**
 * Where is Comfy Desktop's ComfyUI listening? Desktop picks another port when its usual
 * one is taken (installations.json: portConflict "auto"), so after a quit and relaunch
 * it can come back somewhere other than 8188/8000/8001. Desktop writes the port it chose
 * to its own files; this reads them, newest first:
 *
 * 1. Comfy Desktop\comfy-procs\*.json       the running server: { port, spawnedAt }
 * 2. Comfy Desktop\port-locks\port-N.json   the port Desktop reserved
 * 3. Comfy Desktop\installations.json       "--port N" in an install's launchArgs
 * 4. Comfy Desktop\logs\app.log             "To see the GUI go to: http://host:port"
 * 5. ComfyUI\logs\{comfyui,main}.log        the same line from the older Desktop
 * 6. <basePath>\user\default\comfy.settings.json  Comfy.Server.LaunchArgs.port (older Desktop)
 *
 * Read-only, never throws, and returns nothing on machines without Comfy Desktop.
 * The caller still tries its fixed list of usual ports after these.
 */
import nodeFs from 'node:fs'
import nodePath from 'node:path'
import os from 'node:os'

export interface DiscoveredComfyAddress {
  host: string
  port: number
  /** Which file said so, for logs and tests. */
  source: string
}

type Fs = Pick<typeof nodeFs, 'readdirSync' | 'readFileSync' | 'statSync' | 'openSync' | 'readSync' | 'closeSync'>

export interface DiscoverOptions {
  /** %APPDATA% on Windows, ~/Library/Application Support on macOS, ~/.config on Linux. */
  appDataDir?: string
  fs?: Fs
  /** How much of the end of each log file to read. */
  logTailBytes?: number
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '0.0.0.0', '::1', '[::1]'])

export function defaultAppDataDir(): string {
  if (process.env.APPDATA) return process.env.APPDATA
  if (process.platform === 'darwin') return nodePath.join(os.homedir(), 'Library', 'Application Support')
  return process.env.XDG_CONFIG_HOME || nodePath.join(os.homedir(), '.config')
}

const validPort = (n: unknown): number | null => {
  const port = typeof n === 'string' ? Number(n) : n
  return typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65536 ? port : null
}

/** "--port 8123" or "--port=8123" in a launch-args string. */
export function portFromLaunchArgs(args: unknown): number | null {
  if (typeof args !== 'string') return null
  const match = args.match(/(?:^|\s)--port(?:=|\s+)(\d{1,5})(?=\s|$)/)
  return match ? validPort(match[1]) : null
}

/** The last "To see the GUI go to: http://host:port" in a log's text. */
export function addressFromLog(text: string): { host: string; port: number } | null {
  const re = /To see the GUI go to:\s*https?:\/\/(\[[^\]]+\]|[^/:\s]+):(\d{1,5})/g
  let last: { host: string; port: number } | null = null
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const port = validPort(m[2])
    if (port) last = { host: m[1], port }
  }
  return last
}

export function discoverComfyDesktopAddresses(options: DiscoverOptions = {}): DiscoveredComfyAddress[] {
  const fs = options.fs ?? nodeFs
  const appData = options.appDataDir ?? defaultAppDataDir()
  const tailBytes = options.logTailBytes ?? 64 * 1024
  const desktop = nodePath.join(appData, 'Comfy Desktop')
  const legacy = nodePath.join(appData, 'ComfyUI')
  const found: Array<DiscoveredComfyAddress & { at: number; rank: number }> = []

  const mtime = (file: string): number => {
    try {
      return fs.statSync(file).mtimeMs
    } catch {
      return 0
    }
  }
  const readJson = (file: string): any => {
    try {
      return JSON.parse(String(fs.readFileSync(file, 'utf8')).replace(/^﻿/, ''))
    } catch {
      return null
    }
  }
  const list = (dir: string): string[] => {
    try {
      return (fs.readdirSync(dir) as unknown as string[]).filter((n) => /\.json$/i.test(String(n))).map(String)
    } catch {
      return []
    }
  }
  const readTail = (file: string): string => {
    let fd: number | null = null
    try {
      const size = fs.statSync(file).size
      const length = Math.min(size, tailBytes)
      const buffer = Buffer.alloc(length)
      fd = fs.openSync(file, 'r')
      fs.readSync(fd, buffer, 0, length, size - length)
      return buffer.toString('utf8')
    } catch {
      return ''
    } finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd)
        } catch {
          // already closed
        }
      }
    }
  }
  const add = (host: string, port: number | null, source: string, at: number, rank: number) => {
    if (!port) return
    const h = host.replace(/^\[|\]$/g, '')
    if (!LOCAL_HOSTS.has(h) && !LOCAL_HOSTS.has(host)) return
    // ComfyUI listening on 0.0.0.0 or ::1 is still reached through 127.0.0.1.
    found.push({ host: '127.0.0.1', port, source, at, rank })
  }

  // 1. Running servers.
  const procs = nodePath.join(desktop, 'comfy-procs')
  for (const name of list(procs)) {
    const file = nodePath.join(procs, name)
    const data = readJson(file)
    add('127.0.0.1', validPort(data?.port), `comfy-procs/${name}`, Number(data?.spawnedAt) || mtime(file), 1)
  }
  // 2. Reserved ports.
  const locks = nodePath.join(desktop, 'port-locks')
  for (const name of list(locks)) {
    const file = nodePath.join(locks, name)
    const data = readJson(file)
    const port = validPort(name.match(/^port-(\d+)\.json$/i)?.[1])
    add('127.0.0.1', port, `port-locks/${name}`, Number(data?.timestamp) || mtime(file), 2)
  }
  // 3. Configured ports, most recently launched install first.
  const installs = readJson(nodePath.join(desktop, 'installations.json'))
  if (Array.isArray(installs)) {
    for (const inst of installs) {
      add('127.0.0.1', portFromLaunchArgs(inst?.launchArgs), 'installations.json', Number(inst?.lastLaunchedAt) || 0, 3)
    }
  }
  // 4-5. What the server printed when it started.
  const logs: Array<[string, number]> = [
    [nodePath.join(desktop, 'logs', 'app.log'), 4],
    [nodePath.join(legacy, 'logs', 'comfyui.log'), 5],
    [nodePath.join(legacy, 'logs', 'main.log'), 5],
  ]
  for (const [file, rank] of logs) {
    const address = addressFromLog(readTail(file))
    if (address) add(address.host, address.port, nodePath.relative(appData, file), mtime(file), rank)
  }
  // 6. Older Desktop: launch args in the ComfyUI settings file.
  const basePath = readJson(nodePath.join(legacy, 'config.json'))?.basePath
  if (typeof basePath === 'string' && basePath) {
    const settingsFile = nodePath.join(basePath, 'user', 'default', 'comfy.settings.json')
    const launchArgs = readJson(settingsFile)?.['Comfy.Server.LaunchArgs']
    add('127.0.0.1', validPort(launchArgs?.port ?? launchArgs?.['--port']), 'comfy.settings.json', mtime(settingsFile), 6)
  }

  // Newest evidence first; between equally new sources, the more direct one.
  found.sort((a, b) => b.at - a.at || a.rank - b.rank)
  const seen = new Set<string>()
  const result: DiscoveredComfyAddress[] = []
  for (const f of found) {
    const key = `${f.host}:${f.port}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ host: f.host, port: f.port, source: f.source })
  }
  return result
}
