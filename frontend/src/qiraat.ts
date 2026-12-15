import { useEffect, useState, useSyncExternalStore } from 'react'
import { layoutOf } from './api'
import { getSettings } from './settings'

// Qira'at (القراءات المتواترة) + Tawjih (حجة القراءات لابن زنجلة، شرح طيبة النشر للنويري), fetched per page only when the opt-in feature is on.

// audio: the whole verse from the recorded mushaf of audioRawi, a rawi who reads only this face of the word
export type QiraaFace = [text: string, rawiIds: number[], audio?: string, audioRawi?: number]
// usul: the أصول chapters this word's readings fall under (worked out when the data is built)
export type QiraaWord = [pos: number, len: number, wordText: string, faces: QiraaFace[], usul?: string[]]
// t / n: tawjih texts (ابن زنجلة / النويري) attached to the verse; tm / nm: for each of them, the indexes of the
// verse's words it actually discusses (empty: it names none of them)
export type VerseQiraat = { w: QiraaWord[]; t?: number[]; n?: number[]; tm?: number[][]; nm?: number[][]; u?: string[] }

export type QiraatSource = { id: number; name: string; author: string; edition: string }
export type UsulTocItem = { id: string; title: string; summary?: string; sectionCount?: number }
export type UsulChapter = {
  source?: QiraatSource
  id: string
  title: string
  sections: { title: string; html: string }[]
}

export type PageQiraat = {
  tawjihBook: string
  nuwayriBook?: string
  sources?: QiraatSource[]
  audioBase: string
  rawis: [rawiName: string, qiraaShort: string][]
  tawjih: Record<string, string>
  nuwayri?: Record<string, string>
  v: Record<string, VerseQiraat>
}

let usulListCache: Promise<{ quranpedia_dump_version?: string; source?: QiraatSource; chapters: UsulTocItem[] }> | null = null
const usulChapterCache = new Map<string, Promise<UsulChapter>>()

export function loadUsulList() {
  if (!usulListCache) {
    usulListCache = fetch('/api/qiraat/usul').then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
    usulListCache.catch(() => { usulListCache = null })
  }
  return usulListCache
}

export function loadUsulChapter(id: string) {
  let p = usulChapterCache.get(id)
  if (!p) {
    p = fetch(`/api/qiraat/usul/${encodeURIComponent(id)}`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
    p.catch(() => usulChapterCache.delete(id))
    usulChapterCache.set(id, p)
  }
  return p
}

// keyed by layout too: the v1 and v2 prints break pages at different verses (36 pages differ)
const pageCache = new Map<string, Promise<PageQiraat>>()
const pageData = new Map<string, PageQiraat>()
const pageKey = (page: number) => `${layoutOf(getSettings().mushaf)}:${page}`

export function loadPageQiraat(page: number): Promise<PageQiraat> {
  const k = pageKey(page)
  let p = pageCache.get(k)
  if (!p) {
    const v2 = k.startsWith('v2:')
    p = fetch(`/api/qiraat/${page}${v2 ? '?m=v2' : ''}`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then((d: PageQiraat) => { pageData.set(k, d); return d })
    p.catch(() => pageCache.delete(k))
    pageCache.set(k, p)
  }
  return p
}

export function usePageQiraat(page?: number, enabled = false): PageQiraat | null {
  const k = page ? pageKey(page) : ''
  const cached = page && enabled ? pageData.get(k) ?? null : null
  const [loaded, setLoaded] = useState<{ k: string; data: PageQiraat } | null>(null)
  useEffect(() => {
    if (!page || !enabled || pageData.has(k)) return
    let live = true
    loadPageQiraat(page).then(d => { if (live) setLoaded({ k, data: d }) }).catch(() => {})
    return () => { live = false }
  }, [page, enabled, k])
  if (!page || !enabled) return null
  return cached ?? (loaded?.k === k ? loaded.data : null)
}

export function wordHasQiraat(data: PageQiraat | null, s: number, a: number, p?: number): boolean {
  if (!data || !p) return false
  const entry = data.v[`${s}:${a}`]
  if (!entry) return false
  return entry.w.some(([pos, len]) => pos > 0 && p >= pos && p < pos + Math.max(1, len))
}

export function verseHasUnmatchedQiraat(data: PageQiraat | null, s: number, a: number): boolean {
  if (!data) return false
  const entry = data.v[`${s}:${a}`]
  if (!entry) return false
  return entry.w.some(([pos]) => pos === 0)
}

export function verseHasAnyQiraat(data: PageQiraat | null, s: number, a: number): boolean {
  if (!data) return false
  const entry = data.v[`${s}:${a}`]
  return !!entry && (entry.w.length > 0 || !!entry.t?.length || !!entry.n?.length || !!entry.u?.length)
}

export function cachedPageQiraat(page: number): PageQiraat | null {
  return pageData.get(pageKey(page)) ?? null
}

// ---- Qiraat modal state ----
export type QiraatTarget = { s: number; a: number; p: number; page: number } | null
let modalTarget: QiraatTarget = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
export const openQiraat = (t: NonNullable<QiraatTarget>) => { modalTarget = t; emit() }
export const closeQiraat = () => { modalTarget = null; emit() }
export const useQiraatModal = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => modalTarget)
