import { useEffect, useState } from 'react'
import type { MushafId } from './settings'

// The printed Madinah mushafs are drawn with the King Fahd Complex page fonts (one font per page, each
// word a single glyph), served by quran.com's CDN with CORS. Fonts load on demand and stay registered.

const CDN = 'https://verses.quran.foundation/fonts/quran/hafs'
const loaded = new Map<string, Promise<void>>()
const ready = new Set<string>()

export const fontFamily = (m: MushafId, page: number) => `qcf-${m}-p${page}`

export function url(m: MushafId, page: number) {
  if (m === 'v4') return `${CDN}/v4/colrv1/woff2/p${page}.woff2`
  return `${CDN}/${m}/woff2/p${page}.woff2`
}

export function loadPageFont(m: MushafId, page: number): Promise<void> {
  if (m === 'default') return Promise.resolve()
  const fam = fontFamily(m, page)
  let p = loaded.get(fam)
  if (!p) {
    const face = new FontFace(fam, `url(${url(m, page)}) format('woff2')`, { display: 'block' })
    p = face.load().then(f => {
      document.fonts.add(f)
      if (m === 'v4') paletteRules(fam)
      ready.add(fam)
    })
    p.catch(() => loaded.delete(fam))
    loaded.set(fam, p)
  }
  return p
}

// colour tajweed fonts: a dark palette for dark themes, and a see-through one for words hidden in the
// memorization test (CSS colour can't hide colour-font layers)
let sheet: HTMLStyleElement | null = null
function paletteRules(fam: string) {
  if (!sheet) { sheet = document.createElement('style'); document.head.appendChild(sheet) }
  const clear = Array.from({ length: 24 }, (_, i) => `${i} transparent`).join(',')
  sheet.textContent += `@font-palette-values --${fam}-d{font-family:'${fam}';base-palette:1}@font-palette-values --${fam}-h{font-family:'${fam}';override-colors:${clear}}`
}

export function usePageFont(m: MushafId, page?: number) {
  const fam = page ? fontFamily(m, page) : ''
  const [, tick] = useState(0)
  useEffect(() => {
    if (!page || m === 'default' || ready.has(fam)) return
    let live = true
    loadPageFont(m, page).then(() => live && tick(n => n + 1)).catch(() => {})
    return () => { live = false }
  }, [m, page, fam])
  return m === 'default' || (!!page && ready.has(fam))
}
