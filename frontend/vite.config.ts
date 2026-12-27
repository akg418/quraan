import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { DOT, LETTERS, PEN } from './src/introArt.ts'

// The opening, بالحق أنزلناه written out by a pen, is in the reader's page itself: it shows from the first moment, while
// the app is still on its way. The letters are uncovered through a mask of pen strokes. components/Intro.tsx ends it.
const intro = (): Plugin => ({
  name: 'intro',
  transformIndexHtml: html => html.replace('<!--intro-->', () => `<style>
      #intro { display: none; }
      .intro #intro { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; background: var(--opening); }
      #intro svg { width: min(70vw, 60vh, 420px); }
      #intro mask path { stroke-dasharray: 1; stroke-dashoffset: 1; animation: intro-draw linear forwards; }
      @keyframes intro-draw { to { stroke-dashoffset: 0; } }
    </style>
    <div id="intro" aria-hidden="true"><svg viewBox="250 250 1500 1500"><mask id="intro-pen" maskUnits="userSpaceOnUse" x="0" y="0" width="2000" height="2000"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${PEN.map(([d, w, at, dur]) =>
      `<path d="${d}" pathLength="1" stroke-width="${w}"${DOT.test(d) ? ' stroke-linecap="butt"' : ''} style="animation-delay:${at}s;animation-duration:${dur}s"/>`).join('')}</g></mask><path d="${LETTERS}" fill-rule="evenodd" fill="var(--opening-ink)" mask="url(#intro-pen)"/></svg></div>`),
})

export default defineConfig({
  plugins: [react(), tailwindcss(), intro()],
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
