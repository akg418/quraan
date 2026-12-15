import { useEffect, useState, useSyncExternalStore } from 'react'

// Qira'at (القراءات المتواترة) + Tawjih (حجة القراءات — ابن زنجلة), fetched per page only when opt-in feature is enabled.

export type QiraaFace = [text: string, rawiIds: number[], audio?: string]
export type QiraaWord = [pos: number, len: number, wordText: string, faces: QiraaFace[]]
export type VerseQiraat = { w: QiraaWord[]; t?: number[]; n?: number[]; u?: string[] }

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
  usulIndex?: UsulTocItem[]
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

const pageCache = new Map<number, Promise<PageQiraat>>()
const pageData = new Map<number, PageQiraat>()

export function loadPageQiraat(page: number): Promise<PageQiraat> {
  let p = pageCache.get(page)
  if (!p) {
    p = fetch(`/api/qiraat/${page}`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then((d: PageQiraat) => { pageData.set(page, d); return d })
    p.catch(() => pageCache.delete(page))
    pageCache.set(page, p)
  }
  return p
}

export function usePageQiraat(page?: number, enabled = false): PageQiraat | null {
  const cached = page && enabled ? pageData.get(page) ?? null : null
  const [loaded, setLoaded] = useState<{ page: number; data: PageQiraat } | null>(null)
  useEffect(() => {
    if (!page || !enabled || pageData.has(page)) return
    let live = true
    loadPageQiraat(page).then(d => { if (live) setLoaded({ page, data: d }) }).catch(() => {})
    return () => { live = false }
  }, [page, enabled])
  if (!page || !enabled) return null
  return cached ?? (loaded?.page === page ? loaded.data : null)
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
  return !!entry && (entry.w.length > 0 || (entry.t?.length ?? 0) > 0)
}

export function cachedPageQiraat(page: number): PageQiraat | null {
  return pageData.get(page) ?? null
}

// ---- Qiraat modal state ----
export type QiraatTarget = { s: number; a: number; p: number; page: number } | null
let modalTarget: QiraatTarget = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
export const openQiraat = (t: NonNullable<QiraatTarget>) => { modalTarget = t; emit() }
export const closeQiraat = () => { modalTarget = null; emit() }
export const useQiraatModal = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => modalTarget)
