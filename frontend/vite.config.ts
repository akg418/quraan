import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      // the reader, plus the plain-HTML site pages under /about/
      input: ['index.html', 'about/index.html', 'about/features/index.html', 'about/download/index.html', 'about/report/index.html'],
    },
  },
  server: {
    host: true,
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' }, // as in vercel.json: the speech model runs on threads
    port: 5310,
    strictPort: true,
    fs: { allow: ['..'] }, // the surah lists are imported from backend/app/data
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
})
