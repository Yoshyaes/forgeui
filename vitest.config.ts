/**
 * Vitest root config — shared options + coverage.
 *
 * Project/environment splitting (node vs jsdom) lives in `vitest.workspace.ts`,
 * which Vitest auto-detects. This file holds the global coverage settings that
 * apply across every project.
 *
 * NOTE: This is intentionally separate from the build-time `vite.*.config.ts`
 * files, which are owned by Electron Forge's vite plugin. Reusing those would
 * pull in build externals and break test resolution.
 */
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: './coverage',
      // 0% baseline — report only, no thresholds yet (see plan §5).
      // Ratchet later with thresholds.autoUpdate scoped to covered modules.
      // Focus the report on hand-written source. Build output and config are noise.
      include: ['src/**'],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/*.d.ts',
        'test/**',
        'coverage/**',
        '**/.vite/**', // Electron Forge build output (main.js, preload.js, renderer assets)
        '**/index.ts', // barrel re-exports
        'src/preload.ts',
        '**/*.config.{ts,js,mjs,cts}',
        'vitest.workspace.ts',
        'forge.config.ts',
      ],
    },
  },
})
