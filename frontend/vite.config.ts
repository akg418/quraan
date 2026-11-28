import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5310,
    strictPort: true,
    fs: { allow: ['..'] }, // the surah lists are imported from backend/app/data
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
})
