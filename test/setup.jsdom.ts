/**
 * jsdom-project test setup (renderer: Zustand stores, React, canvas utils, components).
 *
 * - jest-dom matchers (toBeInTheDocument, toBeDisabled, ...) for component tests.
 * - React Testing Library cleanup after each test (Vitest doesn't auto-clean).
 *
 * Milestone 1–4 jsdom tests need no special globals — Vitest's jsdom env provides
 * window/document/crypto/Buffer, and node-canvas gives a real 2D context. M2 store
 * tests install a window.forgeAPI mock per-file (test/mocks/forgeAPI.ts).
 */
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
})
