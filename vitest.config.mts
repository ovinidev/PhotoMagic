import { resolve } from 'node:path'
import v8 from 'node:v8'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Node 24's V8 Maglev tier can crash Vitest workers with 0x80000003 on Windows.
// worker_threads rejects --no-maglev in execArgv, so disable it process-wide here
// before Vitest spawns the default threads pool.
if (Number(process.versions.node.split('.')[0]) === 24) {
  v8.setFlagsFromString('--no-maglev')
}

const alias = {
  '@shared': resolve(import.meta.dirname, 'src/shared'),
  '@brand': resolve(import.meta.dirname, 'assets/brand'),
  '@renderer': resolve(import.meta.dirname, 'src/renderer'),
}

export default defineConfig({
  resolve: { alias },
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.d.ts', 'src/renderer/test/**'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/shared/**/*.test.ts', 'src/main/**/*.test.ts', 'scripts/**/*.test.mjs'],
        },
      },
      {
        extends: true,
        plugins: [react()],
        test: {
          name: 'renderer',
          environment: 'jsdom',
          include: ['src/renderer/**/*.test.{ts,tsx}'],
          setupFiles: ['src/renderer/test/setup.ts'],
        },
      },
    ],
  },
})
