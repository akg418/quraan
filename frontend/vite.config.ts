import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { DOT, LETTERS, PEN } from './src/introArt.ts'

// The opening, بالحق أنزلناه written out by a pen, is in the reader's page itself: it shows from the first moment, while
// the app is still on its way. The letters are uncovered through a mask of pen strokes, by a worker where the browser can
// (src/intro/) and by CSS elsewhere. components/Intro.tsx ends it.
const script = (name: string) => readFileSync(new URL(`src/intro/${name}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').trim()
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
      `<path d="${d}" pathLength="1" stroke-width="${w}"${DOT.test(d) ? ' stroke-linecap="butt"' : ''} style="animation-delay:${at}s;animation-duration:${dur}s"/>`).join('')}</g></mask><path d="${LETTERS}" fill-rule="evenodd" fill="var(--opening-ink)" mask="url(#intro-pen)"/></svg></div>
    <script>${script('start.js').replace('(PEN)', () => `(${JSON.stringify(script('pen.js'))})`)}</script>`),
})

// The app is fetched as ever, and runs once the pen writes (src/intro/app.js), or at once where there is no pen
const afterPen = (): Plugin => ({
  name: 'after-pen',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: html => {
      const app = html.match(/<script type="module" crossorigin src="([^"]+)"><\/script>/)
      if (!app || !html.includes('id="intro"')) return html
      return html.replace(app[0], () => `<link rel="modulepreload" crossorigin href="${app[1]}">`)
        .replace('<div id="root"></div>', root => `${root}\n    <script>${script('app.js').replace('(APP)', () => `(${JSON.stringify(app[1])})`)}</script>`)
    },
  },
})

export default defineConfig({
  plugins: [react(), tailwindcss(), intro(), afterPen()],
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
