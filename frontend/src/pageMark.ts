import { useSyncExternalStore } from 'react'

// The page mark ("where I stopped"): one page that moves along, or several saved pages.
// null = not chosen yet: the reader is asked the first time a new mark would replace an old one.
export type PageMarkMode = 'one' | 'many' | null
const KEY = 'bookmark.mode'

const read = (): PageMarkMode => {
  try { const v = localStorage.getItem(KEY); return v === 'one' || v === 'many' ? v : null } catch { return null }
}
let st = read()
const subs = new Set<() => void>()
export function setPageMarkMode(m: 'one' | 'many') {
  st = m
  try { localStorage.setItem(KEY, m) } catch { /* blocked */ }
  subs.forEach(f => f())
}
export const usePageMarkMode = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)

// With several marks: what the mark button does on another page after reading was opened from a mark.
export type FromMark = 'ask' | 'move' | 'new'
const FROM_KEY = 'bookmark.from'
let fromSt: FromMark = (() => { try { const v = localStorage.getItem(FROM_KEY); return v === 'move' || v === 'new' ? v : 'ask' } catch { return 'ask' } })()
export function setFromMark(m: FromMark) {
  fromSt = m
  try { localStorage.setItem(FROM_KEY, m) } catch { /* blocked */ }
  subs.forEach(f => f())
}
export const useFromMark = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => fromSt)

// The page of the mark this reading was opened from (0: none). Kept for the tab, so a reload doesn't lose it.
const ORIGIN = 'bookmark.origin'
export const getMarkFrom = () => { try { return Number(sessionStorage.getItem(ORIGIN)) || 0 } catch { return 0 } }
export const setMarkFrom = (page: number) => { try { sessionStorage.setItem(ORIGIN, String(page)) } catch { /* blocked */ } }
