// Runs the live node-schema test (src/services/comfyui/nodeSchema.live.test.ts) against a
// running ComfyUI. Usage: npm run test:comfy-schema [-- --write-snapshot] [-- --url http://127.0.0.1:8188]
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const env = { ...process.env, COMFY_LIVE: '1' }
const url = args.indexOf('--url')
if (url >= 0 && args[url + 1]) env.COMFY_URL = args[url + 1]
if (args.includes('--write-snapshot')) env.COMFY_WRITE_SNAPSHOT = '1'

const result = spawnSync('npx', ['vitest', 'run', '--project', 'node', 'src/services/comfyui/nodeSchema.live.test.ts'], {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
})
process.exit(result.status ?? 1)
