import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Some tests simulate hundreds of game hours; the default five seconds are too tight on a busy computer.
  test: { testTimeout: 30_000, setupFiles: ['./scripts/test-engine.ts'] },
})
