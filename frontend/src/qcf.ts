import { useEffect, useState } from 'react'
import { TOTAL_PAGES } from './api'
import { retryDelay } from './retry'
import { THEMES, getSettings, themeOf } from './settings'
import type { MushafId, ThemeId } from './settings'

// The printed Madinah mushafs are drawn with the King Fahd Complex page fonts (one font per page, each
// word a single glyph), served by quran.com's CDN with CORS. Fonts load on demand and stay registered.

const CDN = 'https://verses.quran.foundation/fonts/quran/hafs'
const loaded = new Map<string, Promise<void>>()
const ready = new Set<string>()

// Chrome on Windows closes the tab after some 130 tajweed pages: every font shown in another palette than its first
// (CSS `font-palette`, whatever the colours, and with far pages' fonts given back too) brings the fall nearer. So there each
// font is given its colours inside (inkFont.ts), one family for each look (`qcf-v4-p5-dark`), and no palette is asked for.
// Other browsers have the font as it is and the palettes in CSS.
const INKED = typeof navigator !== 'undefined' && /Windows NT.*Chrome\//.test(navigator.userAgent)
const plain = new Set<number>() // pages whose font could not be given its colours: the CSS way
export const isInked = (family?: string) => !!family && /^qcf-v4-p\d+-/.test(family)

const familyOf = (m: MushafId, page: number, look = lookOf(getSettings().theme)) =>
  `qcf-${m}-p${page}${m === 'v4' && INKED && !plain.has(page) ? `-${look}` : ''}`
// what to draw the page with: just after a change of theme, the font of the one before until its own is ready
export function fontFamily(m: MushafId, page: number) {
  const own = familyOf(m, page)
  if (ready.has(own) || !isInked(own)) return own
  return LOOKS.filter(l => l.name !== 'h').map(l => familyOf(m, page, l.name)).find(f => ready.has(f)) ?? own
}

export function url(m: MushafId, page: number) {
  if (m === 'm1441') return `${location.origin}/fonts/m1441/p${page}.woff2?v=1` // ours: scripts/build-mushaf-1441.py
  if (m === 'v4') return `${CDN}/v4/colrv1/woff2/p${page}.woff2`
  return `${CDN}/${m}/woff2/p${page}.woff2`
}

const makeFace = (m: MushafId, page: number) =>
  new FontFace(`qcf-${m}-p${page}`, `url(${url(m, page)}) format('woff2')`, { display: 'block' })

// Each font made known to the browser makes it lay out every word on screen again, and one at a time that was a freeze at
// every page turned. So a mushaf's fonts are all made known together; but making 604 of them takes a while too, so the
// pages asked for first get theirs alone, and the others are made a few at a time while the browser rests.
// Only of the mushaf being read: for the names in the fonts panel, each in its own print, one page's font is enough.
const faces = new Map<MushafId, FontFace[]>() // by page - 1; holes until they are made
const whole = new Set<MushafId>() // those whose fonts are all made, or being made
const SLICE = 6 // ms of making them at a time
const rest = (f: () => void) => { if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 1000 }); else setTimeout(f, 60) }
function makeRest(m: MushafId, all: FontFace[]) {
  const made: [number, FontFace][] = []
  let i = 0
  const some = () => {
    const end = performance.now() + SLICE
    for (; i < TOTAL_PAGES && performance.now() < end; i++) if (!all[i]) made.push([i, makeFace(m, i + 1)])
    if (i < TOTAL_PAGES) { rest(some); return }
    for (const [at, face] of made) if (!all[at]) document.fonts.add(all[at] = face)
  }
  setTimeout(() => rest(some), 1500) // the page being opened comes first
}
function faceOf(m: MushafId, page: number) {
  let all = faces.get(m)
  if (!all) faces.set(m, all = new Array<FontFace>(TOTAL_PAGES))
  if (!whole.has(m) && getSettings().mushaf === m) {
    whole.add(m)
    makeRest(m, all)
  }
  const face = all[page - 1]
  if (face && face.status !== 'error') return face
  // it failed before (offline): a face can't be asked twice
  if (face) document.fonts.delete(face)
  document.fonts.add(all[page - 1] = makeFace(m, page))
  return all[page - 1]
}

// A font that comes this way can't be made known with the others beforehand, and each time one is, all the words on the
// screen are laid out again (a tenth of a second and more). So those fetched ahead wait until the page has been still for
// a while, and are then made known together; one that is needed now lets them all go.
const STILL = 700 // ms
let waiting: (() => void)[] = [], still = 0
const goOn = () => { clearTimeout(still); const all = waiting; waiting = []; all.forEach(f => f()) }
const calm = () => new Promise<void>(f => { waiting.push(f); clearTimeout(still); still = window.setTimeout(goOn, STILL) })
let coming: Promise<void> | null = null
let made: FontFace[] = []
const makeKnown = (face: FontFace) => {
  made.push(face)
  return coming ??= new Promise<void>(done => setTimeout(() => { for (const f of made) document.fonts.add(f); made = []; coming = null; done() }, 30))
}
async function loadInked(fam: string, page: number, look: string, ahead: boolean) {
  const [file, { inkFont }] = await Promise.all([
    fetch(url('v4', page)).then(r => { if (!r.ok) throw new Error(`font: ${r.status}`); return r.arrayBuffer() }),
    import('./inkFont'),
  ])
  if (ahead) await calm()
  const { from, colours } = LOOKS.find(l => l.name === look)!
  let font: ArrayBuffer
  try { font = inkFont(file, from, colours) } catch { plain.add(page); return loadPageFont('v4', page) }
  const face = new FontFace(fam, font, { display: 'block' })
  await face.load()
  await makeKnown(face)
}

// ahead: for a page not on the screen yet
export function loadPageFont(m: MushafId, page: number, ahead = false, look?: string): Promise<void> {
  if (m === 'default') return Promise.resolve()
  const fam = familyOf(m, page, look)
  let p = loaded.get(fam)
  if (p && !ahead && !ready.has(fam) && isInked(fam)) goOn()
  if (!p) {
    const inked = isInked(fam)
    p = (inked ? loadInked(fam, page, look ?? lookOf(getSettings().theme), ahead) : faceOf(m, page).load()).then(() => { ready.add(fam) })
    if (m === 'v4' && !inked) paletteRules(page)
    p.catch(() => loaded.delete(fam))
    loaded.set(fam, p)
  }
  return p
}

// colour tajweed fonts: the font's own dark palette for dark themes, with the theme's ink in place of its pure white and
// lighter colours where its own are too dark to read there (TAJWEED in DisplaySettings.tsx says what each one is); on
// light themes a darker grey for the letters that are not pronounced, as its own is too pale; and a see-through one for words hidden in the
// memorization test (CSS colour can't hide colour-font layers)
export const NIGHT = { lazim: '#ff5a4a', ghunna: '#3cc270', tafkhim: '#6ea8ee' }
export const DAY_GREY = '#6c6c6c'
const same = (at: number[], colour: string) => Object.fromEntries(at.map(i => [i, colour]))
const LOOKS: { name: string; from: number; colours: Record<number, string> }[] = [
  ...THEMES.filter(t => t.base === 'dark').map(t => ({ name: t.id, from: 1, colours: { ...same([0, 13, 14], t.ink), 3: NIGHT.lazim, 6: NIGHT.ghunna, 7: NIGHT.tafkhim } })),
  { name: 'day', from: 0, colours: same([1, 2, 15], DAY_GREY) },
  { name: 'h', from: 0, colours: same(Array.from({ length: 16 }, (_, i) => i), 'transparent') },
]
const lookOf = (theme: ThemeId) => (themeOf(theme).base === 'dark' ? theme : 'day')
export const tajweedPalette = (m: MushafId, fam: string, theme: ThemeId) => (m === 'v4' && !isInked(fam) ? `--${fam}-${lookOf(theme)}` : undefined)
// for the glow of the word being recited: its letters see-through
export function glowLook(fam: string, page: number): Record<string, string> {
  if (!isInked(fam)) return { '--hp': `--${fam}-h` }
  const clear = familyOf('v4', page, 'h')
  if (ready.has(clear)) return { '--hf': clear }
  loadPageFont('v4', page, false, 'h').catch(() => {}) // the next word has it
  return {}
}
// Some pages' at once, while the first font of them is on its way: every change to these rules makes the browser lay out
// all that is on the screen again, and a page's written as its font came was a freeze at every page turned. Never all 604
// together: the browser goes over the rules it has again and again, and the lines were seconds late
const TOGETHER = 24
const written = new Set<number>()
function paletteRules(near: number) {
  const part = Math.floor((near - 1) / TOGETHER)
  if (written.has(part)) return
  written.add(part)
  const looks = LOOKS.map(l => [l.name, `base-palette:${l.from};override-colors:${Object.entries(l.colours).map(([at, c]) => `${at} ${c}`).join(',')}`])
  let css = ''
  for (let page = part * TOGETHER + 1; page <= Math.min(TOTAL_PAGES, (part + 1) * TOGETHER); page++) {
    const fam = `qcf-v4-p${page}`
    for (const [name, look] of looks) css += `@font-palette-values --${fam}-${name}{font-family:'${fam}';${look}}`
  }
  const sheet = document.createElement('style')
  sheet.textContent = css
  document.head.appendChild(sheet)
}

// Fonts that would not come (offline and not kept on the phone yet): their pages are set in Amiri, which comes with the
// app, until they do
const absent = new Set<string>()
if (typeof window !== 'undefined') window.addEventListener('online', () => absent.clear())
const PATIENCE = 8000 // ms: connected, but nothing arrives

export function usePageFont(m: MushafId, page?: number): 'ready' | 'waiting' | 'absent' {
  const fam = page ? familyOf(m, page) : ''
  const [, tick] = useState(0)
  const [gaveUp, giveUp] = useState('')
  useEffect(() => {
    if (!page || m === 'default' || ready.has(fam)) return
    let live = true, tries = 0, timer = 0
    const missing = () => { if (live && !ready.has(fam)) { absent.add(fam); giveUp(fam) } }
    const patience = setTimeout(missing, PATIENCE)
    // a printed page can't be drawn as in print without its font: asked for again until it comes, at once when back online
    const ask = () => {
      clearTimeout(timer)
      timer = 0
      loadPageFont(m, page).then(() => { absent.delete(fam); if (live) tick(n => n + 1) }, () => { missing(); if (live) timer = window.setTimeout(ask, retryDelay(tries++)) })
    }
    const online = () => { if (timer) { tries = 0; ask() } }
    ask()
    window.addEventListener('online', online)
    return () => { live = false; clearTimeout(timer); clearTimeout(patience); window.removeEventListener('online', online) }
  }, [m, page, fam])
  if (m === 'default' || (page && ready.has(fontFamily(m, page)))) return 'ready'
  return page && (gaveUp === fam || absent.has(fam)) ? 'absent' : 'waiting'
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
