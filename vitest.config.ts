import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Nuxt path aliases so tests can import real app/server modules that use them
  // (e.g. `~~/shared/...`) instead of re-implementing their logic. Mirrors the
  // `~` (srcDir = app/) and `~~` (rootDir) aliases Nuxt provides at runtime.
  resolve: {
    alias: {
      '~~': fileURLToPath(new URL('.', import.meta.url)),
      '@@': fileURLToPath(new URL('.', import.meta.url)),
      '~': fileURLToPath(new URL('./app', import.meta.url)),
      '@': fileURLToPath(new URL('./app', import.meta.url)),
    },
  },
  test: {
    setupFiles: ['./tests/setup.ts'],
    // ee/tests holds the Enterprise Edition's tests; absent from the Community Edition.
    include: ['tests/**/*.test.ts', 'ee/tests/**/*.test.ts'],
  },
})
