import { useEffect, useState } from 'react'
import { TOTAL_PAGES } from './api'
import { retryDelay } from './retry'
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

const makeFace = (m: MushafId, page: number) =>
  new FontFace(fontFamily(m, page), `url(${url(m, page)}) format('woff2')`, { display: 'block' })

// All of a mushaf's fonts are made known at once, before any is downloaded: each addition makes the browser lay out
// every word on screen again, and one font at a time that was a freeze at every page turned.
const faces = new Map<MushafId, FontFace[]>()
function faceOf(m: MushafId, page: number) {
  let all = faces.get(m)
  if (!all) {
    all = Array.from({ length: TOTAL_PAGES }, (_, i) => makeFace(m, i + 1))
    for (const f of all) document.fonts.add(f)
    faces.set(m, all)
  }
  const face = all[page - 1]
  if (face.status !== 'error') return face
  // it failed before (offline): a face can't be asked twice
  document.fonts.delete(face)
  document.fonts.add(all[page - 1] = makeFace(m, page))
  return all[page - 1]
}

export function loadPageFont(m: MushafId, page: number): Promise<void> {
  if (m === 'default') return Promise.resolve()
  const fam = fontFamily(m, page)
  let p = loaded.get(fam)
  if (!p) {
    p = faceOf(m, page).load().then(() => {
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
    let live = true, tries = 0, timer = 0
    // without its font a printed page can't be drawn: asked for again until it comes, at once when back online
    const ask = () => {
      clearTimeout(timer)
      timer = 0
      loadPageFont(m, page).then(() => live && tick(n => n + 1), () => { if (live) timer = window.setTimeout(ask, retryDelay(tries++)) })
    }
    const online = () => { if (timer) { tries = 0; ask() } }
    ask()
    window.addEventListener('online', online)
    return () => { live = false; clearTimeout(timer); window.removeEventListener('online', online) }
  }, [m, page, fam])
  return m === 'default' || (!!page && ready.has(fam))
}

// Surah names in Thuluth: the King Fahd Complex surah-name font, from the same CDN as the page fonts (so the
// Android app keeps it for offline reading). U+E000 is "سورة"; each name is U+E000 plus the surah number
// written as hex digits (المائدة, 5, is U+E005; الناس, 114, is U+E114). The glyphs are left-to-right
// characters, so the name comes first in the string to land on the left: "سورة المائدة" read right to left.
// (The font's "surah005" ligatures draw the words the other way round.) Show it with direction: ltr.
export const SURAH_FONT = 'qcf-surah-names'
export const SURAH_FONT_URL = `https://verses.quran.foundation/fonts/quran/surah-names/v1/sura_names.woff2`
export const surahGlyph = (id: number) =>
  String.fromCodePoint(0xe000 + parseInt(String(id).padStart(3, '0'), 16)) + String.fromCodePoint(0xe000)
let surahFont: Promise<void> | null = null
let surahReady = false

function loadSurahFont() {
  surahFont ??= new FontFace(SURAH_FONT, `url(${SURAH_FONT_URL}) format('woff2')`, { display: 'block' }).load()
    .then(f => { document.fonts.add(f); surahReady = true })
    .catch(() => { surahFont = null }) // offline and not kept yet: try again next time
  return surahFont
}

// true once the Thuluth font can draw; until then callers show the name in the text font
export function useSurahFont() {
  const [ready, setReady] = useState(surahReady)
  useEffect(() => {
    if (surahReady) return
    let live = true
    loadSurahFont().then(() => live && setReady(surahReady))
    return () => { live = false }
  }, [])
  return ready
}
