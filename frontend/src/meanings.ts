import { useEffect, useState, useSyncExternalStore } from 'react'
import { layoutOf } from './api'
import { getSettings } from './settings'

// Word meanings (غريب القرآن, from quranpedia.net) fetched per mushaf page, and the tafsir panel's state.

export type MeaningRow = [pos: number, len: number, book: number, text: string, meaning: string]
type PageMeanings = { books: string[]; v: Record<string, MeaningRow[]> }

const pages = new Map<string, Promise<PageMeanings>>() // "layout:page": the v1 and v2 prints break pages at different verses
const verses = new Map<string, MeaningRow[]>() // "s:a" → rows, filled as pages load
let books: string[] = []

// كلمات القرآن was dropped: its source puts meanings on the wrong words in places. Data saved on the device before that
// may still have it, as book 1; the other books keep their numbers
const DROPPED = 1

export function loadPageMeanings(page: number): Promise<PageMeanings> {
  const layout = layoutOf(getSettings().mushaf)
  const k = `${layout}:${page}`
  let p = pages.get(k)
  if (!p) {
    p = fetch(`/api/meanings/${page}${layout === 'v2' ? '?m=v2' : ''}`).then(r => r.json()).then((d: PageMeanings) => {
      books = d.books.map((b, i) => (i === DROPPED ? '' : b))
      for (const [k, rows] of Object.entries(d.v)) d.v[k] = rows.filter(r => r[2] !== DROPPED)
      for (const [k, rows] of Object.entries(d.v)) verses.set(k, rows)
      return d
    })
    p.catch(() => pages.delete(k))
    pages.set(k, p)
  }
  return p
}

// ---- meanings on the page itself (opt-in) ----
// word → its meaning, from السراج. The others are left to the tafsir panel, as they often comment on the verse
// instead of giving the word's meaning; they stand in only where السراج's own copies are not clear.
const ON_PAGE = 0
const STAND_IN: Record<string, number> = { '27:65:13': 2, '31:32:21': 3, '33:37:44': 3 } // word → the book it is taken from
// explained by none of the three: the words of a tafsir, as it has them (الوسيط here)
const FROM_TAFSIR: Record<string, MeaningRow> = { '3:7': [25, 2, -1, 'وَابْتِغَاءَ تَأْوِيلِهِ', 'طلبا لتأويل آيات القرآن تأويلا باطلا، وتفسيرها تفسيرا فاسداً بعيداً عن الحق'] }
type PageWords = Map<string, MeaningRow> // "s:a:p" → its row
const words = new WeakMap<PageMeanings, PageWords>()
function pageWords(d: PageMeanings): PageWords {
  let m = words.get(d)
  if (m) return m
  m = new Map()
  for (const [v, rows] of Object.entries(d.v)) {
    const own = FROM_TAFSIR[v]
    if (own) for (let p = own[0]; p < own[0] + own[1]; p++) m.set(`${v}:${p}`, own)
    for (const r of rows) if (STAND_IN[`${v}:${r[0]}`] === r[2]) m.set(`${v}:${r[0]}`, r)
    for (const r of rows) {
      if (r[2] !== ON_PAGE || !r[0]) continue
      for (let p = r[0]; p < r[0] + r[1]; p++) if (!m.has(`${v}:${p}`)) m.set(`${v}:${p}`, r)
    }
  }
  words.set(d, m)
  return m
}
const ready = new Map<string, PageWords>()
export function usePageMeanings(page?: number, enabled = false): PageWords | null {
  const k = page && enabled ? `${layoutOf(getSettings().mushaf)}:${page}` : ''
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!k || !page || ready.has(k)) return
    let live = true
    loadPageMeanings(page).then(d => { ready.set(k, pageWords(d)); if (live) redraw(n => n + 1) }).catch(() => {})
    return () => { live = false }
  }, [k, page])
  return k ? ready.get(k) ?? null : null
}

type WordTip = { text: string; phrase: boolean; meaning: string; say: () => void; x: number; top: number; bottom: number; qiraat?: { s: number; a: number; page: number; p: number } } | null
let tip: WordTip = null
const tipSubs = new Set<() => void>()
export const useWordTip = () => useSyncExternalStore(f => { tipSubs.add(f); return () => { tipSubs.delete(f) } }, () => tip)
export function closeWordTip(only?: WordTip) { if (tip && (!only || only === tip)) { tip = null; tipSubs.forEach(f => f()) } }
// opens the card on a tapped word; the words it explains are shown as the page writes them. say: speaks the word, on the
// card's own button
export function openWordTip(el: HTMLElement, say: () => void): boolean {
  const pg = el.closest<HTMLElement>('[data-pg]')
  const m = ready.get(`${layoutOf(getSettings().mushaf)}:${pg?.dataset.pg}`)
  const row = m?.get(`${el.dataset.v}:${el.dataset.p}`)
  if (!pg || !row) return false
  const all = Array.from({ length: row[1] }, (_, i) => pg.querySelector<HTMLElement>(`.q-word[data-v="${el.dataset.v}"][data-p="${row[0] + i}"]`)).filter(x => !!x)
  const text = all.map(x => x.dataset.w).join(' ').replace(/\s*[\u06d6-\u06db]/g, '') // without the pause marks
  // it points at the middle of what it explains, on the line that was pressed
  const r = el.getBoundingClientRect(), row1 = all.map(x => x.getBoundingClientRect()).filter(q => Math.abs(q.top - r.top) < r.height / 2)
  const left = Math.min(...row1.map(q => q.left), r.left), right = Math.max(...row1.map(q => q.right), r.right)
  tip = { text, phrase: row[1] > 1, meaning: row[4], say, x: (left + right) / 2, top: r.top, bottom: r.bottom }
  if (el.classList.contains('q-qiraa')) {
    const [s, a] = (el.dataset.v ?? '').split(':').map(Number)
    tip.qiraat = { s, a, page: Number(pg.dataset.pg), p: Number(el.dataset.p) }
  }
  tipSubs.forEach(f => f())
  return true
}

export const bookName = (i: number) => books[i] ?? ''
export const verseMeanings = (s: number, a: number) => verses.get(`${s}:${a}`)

// ---- tafsir panel ----
export const TAFASIR = [
  { id: 16, name: 'الميسّر' },
  { id: 91, name: 'السعدي' },
  { id: 14, name: 'ابن كثير' },
  { id: 15, name: 'الطبري' },
  { id: 90, name: 'القرطبي' },
  { id: 94, name: 'البغوي' },
  { id: 93, name: 'الوسيط (طنطاوي)' },
]
export type PanelTab = 'tafsir' | 'asbab' | 'gharib'
type Tafsir = { open: boolean; s: number; a: number; source: number; width: number; tab: PanelTab; gharib: number; over: boolean } // width: the panel, dragged by its edge. over: opened from the listening screen, above it
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }
let st: Tafsir = { open: false, s: 1, a: 1, source: load('tafsir.source', 16), width: load('tafsir.width', 460), tab: 'tafsir', gharib: load<number>('gharib.book', 0) === DROPPED ? 0 : load<number>('gharib.book', 0), over: false }
const subs = new Set<() => void>()
const set = (p: Partial<Tafsir>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const useTafsir = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const openTafsir = (s: number, a: number, tab: PanelTab = 'tafsir', over = false) => set({ open: true, s, a, tab, over })
export const setPanelTab = (tab: PanelTab) => set({ tab })
// غريب القرآن book shown first (default: السراج)
export const setGharibBook = (gharib: number) => { try { localStorage.setItem('gharib.book', String(gharib)) } catch { /* blocked */ } set({ gharib }) }
export const bookCount = () => books.length

// أسباب النزول of a verse: [{book, html}]
const asbabCache = new Map<string, Promise<{ book: string; html: string }[]>>()
export function fetchAsbab(s: number, a: number) {
  const k = `${s}:${a}`
  let p = asbabCache.get(k)
  if (!p) {
    p = fetch(`/api/asbab?s=${s}&a=${a}`).then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => (d.items ?? []).map((x: { book: string; html: string }) => ({ book: x.book, html: sanitize(x.html) })))
    p.catch(() => asbabCache.delete(k))
    asbabCache.set(k, p)
  }
  return p
}
// Which verses of a page have أسباب نزول at all: one in ten does. null until it is known, and 'failed' when it could not be asked.
type AsbabOn = Set<string> | 'failed'
const asbabOn = new Map<string, Set<string>>()
const asbabAsked = new Map<string, Promise<AsbabOn>>()
const asbabKey = (page: number) => `${layoutOf(getSettings().mushaf)}:${page}`
export function loadPageAsbab(page: number) {
  const k = asbabKey(page)
  let p = asbabAsked.get(k)
  if (!p) {
    p = fetch(`/api/asbab/page/${page}${k.startsWith('v2:') ? '?m=v2' : ''}`).then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then((keys: string[]) => { const on = new Set(keys); asbabOn.set(k, on); return on })
      .catch(() => { asbabAsked.delete(k); return 'failed' as const })
    asbabAsked.set(k, p)
  }
  return p
}
export function usePageAsbab(page?: number, enabled = false): AsbabOn | null {
  const k = page ? asbabKey(page) : ''
  const [got, setGot] = useState<{ k: string; on: AsbabOn } | null>(null)
  useEffect(() => {
    if (!page || !enabled || asbabOn.has(k)) return
    let live = true
    loadPageAsbab(page).then(on => { if (live) setGot({ k, on }) })
    return () => { live = false }
  }, [page, enabled, k])
  if (!page || !enabled) return null
  return asbabOn.get(k) ?? (got?.k === k ? got.on : null)
}
export const closeTafsir = () => set({ open: false })
export const setTafsirWidth = (width: number, save = false) => { if (save) { try { localStorage.setItem('tafsir.width', String(Math.round(width))) } catch { /* blocked */ } } set({ width }) }

export const setTafsirSource = (source: number) => { try { localStorage.setItem('tafsir.source', String(source)) } catch { /* blocked */ } set({ source }) }
export const setTafsirVerse = (s: number, a: number) => set({ s, a })

const tafsirCache = new Map<string, Promise<{ html: string; verses: string[] }>>()
export function fetchTafsir(source: number, s: number, a: number) {
  const k = `${source}/${s}:${a}`
  let p = tafsirCache.get(k)
  if (!p) {
    p = fetch(`https://api.quran.com/api/v4/tafsirs/${source}/by_ayah/${s}:${a}`).then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => ({ html: sanitize(d.tafsir?.text ?? ''), verses: Object.keys(d.tafsir?.verses ?? {}) }))
    p.catch(() => tafsirCache.delete(k))
    tafsirCache.set(k, p)
  }
  return p
}
// keep only paragraphs, line breaks and emphasis from the source HTML
function sanitize(html: string) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const out = document.createElement('div')
  const walk = (from: Node, to: Node) => {
    from.childNodes.forEach(n => {
      if (n.nodeType === Node.TEXT_NODE) { to.appendChild(document.createTextNode(n.textContent ?? '')); return }
      if (n.nodeType !== Node.ELEMENT_NODE) return
      const el = n as HTMLElement, tag = el.tagName.toLowerCase()
      const keep = tag === 'p' || tag === 'br' ? document.createElement(tag)
        : tag === 'span' && /arabic|qpc|blue|quran|tafsir-q/.test(el.className) ? Object.assign(document.createElement('span'), { className: 'tafsir-q' })
        : tag === 'b' || tag === 'strong' || tag === 'h2' || tag === 'h3' ? document.createElement('strong') : null
      if (keep) { walk(el, keep); to.appendChild(keep) } else walk(el, to)
    })
  }
  walk(doc.body.firstChild!, out)
  return out.innerHTML
}
