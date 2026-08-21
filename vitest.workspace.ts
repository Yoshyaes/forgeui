/**
 * Vitest workspace — splits the suite into two projects by environment, because
 * ForgeUI spans Node (main process / services that touch `node:fs`, `node:http`,
 * `electron`) and a browser-ish renderer (Zustand stores, React, canvas).
 *
 * - `node`   : src/services/** and top-level src/*.ts          (environment: node)
 * - `jsdom`  : src/renderer/**                                  (environment: jsdom)
 *
 * The `@/*` alias mirrors vite.renderer.config.ts / tsconfig and is repeated per
 * project because projects don't reliably inherit a root `resolve`.
 */
import { defineWorkspace } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const alias = { '@': resolve(__dirname, 'src/renderer') }

export default defineWorkspace([
  {
    resolve: { alias },
    test: {
      name: 'node',
      environment: 'node',
      include: ['src/services/**/*.test.ts', 'src/*.test.ts'],
      setupFiles: ['./test/setup.node.ts'],
    },
  },
  {
    plugins: [react()],
    resolve: { alias },
    test: {
      name: 'jsdom',
      environment: 'jsdom',
      // resources:'usable' lets jsdom decode data:-URL images (via node-canvas) so
      // HTMLImageElement.onload fires — required by maskUtils' Image-based pixel ops.
      environmentOptions: { jsdom: { resources: 'usable' } },
      include: ['src/renderer/**/*.test.{ts,tsx}'],
      setupFiles: ['./test/setup.jsdom.ts'],
    },
  },
])
