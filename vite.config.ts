import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `vite build` : application servie par le serveur.
// `vite build --mode essai` : un seul fichier HTML, à ouvrir par double-clic, sans serveur.
export default defineConfig(({ mode }) => {
  const essai = mode === 'essai'
  return {
    base: './',
    plugins: [react(), ...(essai ? [viteSingleFile()] : [])],
    define: { __ESSAI__: JSON.stringify(essai) },
    build: { outDir: essai ? 'dist-essai' : 'dist', target: 'es2023', chunkSizeWarningLimit: 1500 },
    server: { proxy: { '/api': 'http://localhost:3000' } },
  }
})
