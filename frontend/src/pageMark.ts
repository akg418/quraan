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
