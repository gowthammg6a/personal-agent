import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
export default defineConfig({
  root,
  envDir: false,
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: {strict: true, allow: [root, fileURLToPath(new URL('../node_modules', import.meta.url))]},
    proxy: {'/api': {target: 'http://127.0.0.1:8000', changeOrigin: true}},
  },
  build: {outDir:'dist', emptyOutDir:true}
})
