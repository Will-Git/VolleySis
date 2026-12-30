import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

/** The browser itself refuses any connection from the page: nothing can leave the computer. */
const offline: Plugin = {
  name: 'offline',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<head>', `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src blob:; base-uri 'none'; form-action 'none'" />`),
}

// The build is a single HTML file, opened with a double click.
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile(), offline],
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
})
