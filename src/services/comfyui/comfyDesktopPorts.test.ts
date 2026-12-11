import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addressFromLog, discoverComfyDesktopAddresses, portFromLaunchArgs } from './comfyDesktopPorts'

let appData: string
const desktop = () => path.join(appData, 'Comfy Desktop')
function write(rel: string, content: string, mtimeMs?: number) {
  const file = path.join(appData, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  if (mtimeMs) fs.utimesSync(file, mtimeMs / 1000, mtimeMs / 1000)
  return file
}
const ports = () => discoverComfyDesktopAddresses({ appDataDir: appData }).map((a) => a.port)

beforeEach(() => {
  appData = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-comfy-desktop-'))
})
afterEach(() => {
  fs.rmSync(appData, { recursive: true, force: true })
})

describe("Comfy Desktop's port, read from its own files", () => {
  it('finds nothing (and does not throw) when Comfy Desktop is not installed', () => {
    expect(discoverComfyDesktopAddresses({ appDataDir: appData })).toEqual([])
    expect(discoverComfyDesktopAddresses({ appDataDir: path.join(appData, 'missing') })).toEqual([])
  })

  it('reads the running server from comfy-procs, the layout Comfy Desktop writes today', () => {
    // The shape of C:\Users\...\AppData\Roaming\Comfy Desktop\comfy-procs\inst-*.json
    write(
      'Comfy Desktop/comfy-procs/inst-1787163900431.json',
      JSON.stringify({ v: 1, installationId: 'inst-1787163900431', port: 8002, spawnedAt: 1797014451621, childPid: 27380 })
    )
    expect(discoverComfyDesktopAddresses({ appDataDir: appData })).toEqual([
      { host: '127.0.0.1', port: 8002, source: 'comfy-procs/inst-1787163900431.json' },
    ])
  })

  it('reads a port reserved in port-locks', () => {
    write('Comfy Desktop/port-locks/port-8003.json', JSON.stringify({ pid: 1, installationName: 'ComfyUI', timestamp: 1797014475199 }))
    expect(ports()).toEqual([8003])
  })

  it("reads --port from an install's launchArgs", () => {
    write(
      'Comfy Desktop/installations.json',
      JSON.stringify([
        { id: 'a', launchArgs: '--port 8000 --lowvram --cache-classic', lastLaunchedAt: 1 },
        { id: 'cloud', remoteUrl: 'https://cloud.comfy.org/' },
        { id: 'b', launchArgs: '--lowvram --port=8124', lastLaunchedAt: 2 },
      ])
    )
    expect(ports()).toEqual([8124, 8000])
  })

  it('reads the last "To see the GUI go to" line of the Desktop log', () => {
    write(
      'Comfy Desktop/logs/app.log',
      [
        '[INFO] To see the GUI go to: http://127.0.0.1:8000',
        '... Desktop quit and relaunched; 8000 was still taken ...',
        '[INFO] To see the GUI go to: http://127.0.0.1:8005',
        '[INFO] got prompt',
      ].join('\n')
    )
    expect(ports()).toEqual([8005])
  })

  it('reads only the end of a large log', () => {
    write('Comfy Desktop/logs/app.log', 'To see the GUI go to: http://127.0.0.1:8007\n' + 'x'.repeat(100_000))
    expect(discoverComfyDesktopAddresses({ appDataDir: appData, logTailBytes: 4096 })).toEqual([])
  })

  it('reads the older Desktop: its logs and the port in comfy.settings.json', () => {
    const base = path.join(appData, 'Documents', 'ComfyUI')
    write('ComfyUI/config.json', JSON.stringify({ installState: 'installed', basePath: base }), 1_000)
    write('ComfyUI/logs/main.log', 'To see the GUI go to: http://localhost:8010\n', 2_000)
    write(path.relative(appData, path.join(base, 'user', 'default', 'comfy.settings.json')), JSON.stringify({ 'Comfy.Server.LaunchArgs': { port: '8011', lowvram: '' } }), 3_000)
    expect(ports()).toEqual([8011, 8010])
  })

  it('puts the newest evidence first and lists each port once', () => {
    write('Comfy Desktop/comfy-procs/old.json', JSON.stringify({ port: 8000, spawnedAt: 1_000 }))
    write('Comfy Desktop/comfy-procs/new.json', JSON.stringify({ port: 8002, spawnedAt: 5_000 }))
    write('Comfy Desktop/port-locks/port-8002.json', JSON.stringify({ timestamp: 5_100 }))
    write('Comfy Desktop/installations.json', JSON.stringify([{ launchArgs: '--port 8000', lastLaunchedAt: 900 }]))
    expect(ports()).toEqual([8002, 8000])
  })

  it('ignores broken files, remote hosts and nonsense ports', () => {
    write('Comfy Desktop/comfy-procs/broken.json', '{ not json')
    write('Comfy Desktop/comfy-procs/zero.json', JSON.stringify({ port: 0 }))
    write('Comfy Desktop/port-locks/port-99999.json', '{}')
    write('Comfy Desktop/installations.json', '{"not": "an array"}')
    write('Comfy Desktop/logs/app.log', 'To see the GUI go to: http://192.168.1.20:8188\n')
    expect(discoverComfyDesktopAddresses({ appDataDir: appData })).toEqual([])
    expect(fs.existsSync(desktop())).toBe(true)
  })
})

describe('parsing helpers', () => {
  it('portFromLaunchArgs', () => {
    expect(portFromLaunchArgs('--port 8000 --lowvram')).toBe(8000)
    expect(portFromLaunchArgs('--lowvram --port=8123')).toBe(8123)
    expect(portFromLaunchArgs('--lowvram')).toBeNull()
    expect(portFromLaunchArgs('--portable 1')).toBeNull()
    expect(portFromLaunchArgs(undefined)).toBeNull()
  })

  it('addressFromLog keeps the last match', () => {
    expect(addressFromLog('To see the GUI go to: http://127.0.0.1:8000\nTo see the GUI go to: http://0.0.0.0:8001')).toEqual({ host: '0.0.0.0', port: 8001 })
    expect(addressFromLog('nothing here')).toBeNull()
  })
})
