import {fileURLToPath, URL} from 'node:url'
import {defineConfig} from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  // Fast Refresh injects browser-only preamble code that Vitest does not need.
  plugins: [react({fastRefresh: false})],
  resolve: {
    // Vite 3/Rollup 2 does not resolve the "imports" field used by vfile.
    alias: {
      '#minpath': fileURLToPath(new URL('./node_modules/vfile/lib/minpath.browser.js', import.meta.url)),
      '#minproc': fileURLToPath(new URL('./node_modules/vfile/lib/minproc.browser.js', import.meta.url)),
      '#minurl': fileURLToPath(new URL('./node_modules/vfile/lib/minurl.browser.js', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts'
  }
})
