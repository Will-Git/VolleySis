import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `vite build`: the application served by the server.
// `vite build --mode trial`: a single HTML file, opened with a double click, without a server.
export default defineConfig(({ mode }) => {
  const trial = mode === 'trial'
  return {
    base: './',
    plugins: [react(), ...(trial ? [viteSingleFile()] : [])],
    define: { __TRIAL__: JSON.stringify(trial) },
    build: { outDir: trial ? 'dist-trial' : 'dist', target: 'es2023', chunkSizeWarningLimit: 1500 },
    server: { proxy: { '/api': 'http://localhost:3000' } },
  }
})
