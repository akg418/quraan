import { useSyncExternalStore } from 'react'
import { layoutOf } from './api'
import { getSettings } from './settings'

// Word meanings (غريب القرآن, from quranpedia.net) fetched per mushaf page, and the tafsir panel's state.

export type MeaningRow = [pos: number, len: number, book: number, text: string, meaning: string]
type PageMeanings = { books: string[]; v: Record<string, MeaningRow[]> }

const pages = new Map<string, Promise<PageMeanings>>() // "layout:page": the v1 and v2 prints break pages at different verses
const verses = new Map<string, MeaningRow[]>() // "s:a" → rows, filled as pages load
let books: string[] = []

export function loadPageMeanings(page: number): Promise<PageMeanings> {
  const layout = layoutOf(getSettings().mushaf)
  const k = `${layout}:${page}`
  let p = pages.get(k)
  if (!p) {
    p = fetch(`/api/meanings/${page}${layout === 'v2' ? '?m=v2' : ''}`).then(r => r.json()).then((d: PageMeanings) => {
      books = d.books
      for (const [k, rows] of Object.entries(d.v)) verses.set(k, rows)
      return d
    })
    p.catch(() => pages.delete(k))
    pages.set(k, p)
  }
  return p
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
let st: Tafsir = { open: false, s: 1, a: 1, source: load('tafsir.source', 16), width: load('tafsir.width', 460), tab: 'tafsir', gharib: load('gharib.book', 1), over: false }
const subs = new Set<() => void>()
const set = (p: Partial<Tafsir>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const useTafsir = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const openTafsir = (s: number, a: number, tab: PanelTab = 'tafsir', over = false) => set({ open: true, s, a, tab, over })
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
