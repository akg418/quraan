import { useSyncExternalStore } from 'react'

// Word meanings (غريب القرآن, from quranpedia.net) fetched per mushaf page, and the tafsir panel's state.

export type MeaningRow = [pos: number, len: number, book: number, text: string, meaning: string]
type PageMeanings = { books: string[]; v: Record<string, MeaningRow[]> }

const pages = new Map<number, Promise<PageMeanings>>()
const verses = new Map<string, MeaningRow[]>() // "s:a" → rows, filled as pages load
let books: string[] = []

export function loadPageMeanings(page: number): Promise<PageMeanings> {
  let p = pages.get(page)
  if (!p) {
    p = fetch(`/api/meanings/${page}`).then(r => r.json()).then((d: PageMeanings) => {
      books = d.books
      for (const [k, rows] of Object.entries(d.v)) verses.set(k, rows)
      return d
    })
    p.catch(() => pages.delete(page))
    pages.set(page, p)
  }
  return p
}
export const bookName = (i: number) => books[i] ?? ''
export const verseMeanings = (s: number, a: number) => verses.get(`${s}:${a}`)

// meanings covering word p of verse s:a, one per book (the first book is the most concise)
export function wordMeanings(s: number, a: number, p: number): MeaningRow[] {
  const rows = verses.get(`${s}:${a}`) ?? []
  const seen = new Set<number>()
  const rank = (b: number) => (b === st.gharib ? -1 : b) // the reader's chosen غريب book first
  return rows.filter(r => r[0] > 0 && p >= r[0] && p < r[0] + r[1]).sort((x, y) => rank(x[2]) - rank(y[2]) || x[1] - y[1]).filter(r => !seen.has(r[2]) && (seen.add(r[2]), true))
}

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
type Tafsir = { open: boolean; s: number; a: number; source: number; page: boolean; width: number; tab: PanelTab; gharib: number } // width: the page-tafsir panel, dragged by its edge // page: the docked whole-page tafsir
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }
let st: Tafsir = { open: false, s: 1, a: 1, source: load('tafsir.source', 16), page: load('tafsir.page', false), width: load('tafsir.width', 420), tab: 'tafsir', gharib: load('gharib.book', 1) }
const subs = new Set<() => void>()
const set = (p: Partial<Tafsir>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const useTafsir = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const openTafsir = (s: number, a: number, tab: PanelTab = 'tafsir') => set({ open: true, s, a, tab })
export const setPanelTab = (tab: PanelTab) => set({ tab })
// غريب القرآن book shown first (default: كلمات القرآن لحسنين مخلوف)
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
export const closeTafsir = () => set({ open: false })
export const setTafsirWidth = (width: number, save = false) => { if (save) { try { localStorage.setItem('tafsir.width', String(Math.round(width))) } catch { /* blocked */ } } set({ width }) }
export const setPageTafsir = (page: boolean) => { try { localStorage.setItem('tafsir.page', JSON.stringify(page)) } catch { /* blocked */ } set({ page }) }

// a whole mushaf page of tafsir in one request: [{ key: "s:a", html }]
const pageCache = new Map<string, Promise<{ key: string; html: string }[]>>()
export function fetchPageTafsir(source: number, page: number) {
  const k = `${source}/${page}`
  let p = pageCache.get(k)
  if (!p) {
    p = fetch(`https://api.quran.com/api/v4/tafsirs/${source}/by_page/${page}?per_page=60`).then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => (d.tafsirs ?? []).map((x: { verse_key: string; text: string }) => ({ key: x.verse_key, html: sanitize(x.text ?? '') })))
    p.catch(() => pageCache.delete(k))
    pageCache.set(k, p)
  }
  return p
}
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
