import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 天文馆互动星图 —— Vite + Vue 3
export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
})
