import { useSyncExternalStore } from 'react'

// Two kinds of reader marks, unlimited and kept in this browser:
//  - فواصل: named, coloured bookmarks, each sitting on one verse and moved along as you read (ورد، ختمة…)
//  - تمييز: verses coloured like a highlighter; any colour on as many verses as you like

type Spot = { s: number; a: number; page: number; at: number }
// back: where it sat before its last moves, newest last, so a mistaken move can be undone
export type Fasil = Spot & { id: string; name: string; color: string; back?: Spot[] }
export type Highlight = { color: string; page: number; at: number }

export const COLORS = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff', '#8e4ec6', '#d6409f']

type State = { fawasil: Fasil[]; hl: Record<string, Highlight>; palette: string[] }
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }
let st: State = { fawasil: load('fawasil', []), hl: load('highlights', {}), palette: load('hl.palette', COLORS) }
const subs = new Set<() => void>()
const save = (p: Partial<State>) => {
  st = { ...st, ...p }
  try {
    localStorage.setItem('fawasil', JSON.stringify(st.fawasil))
    localStorage.setItem('highlights', JSON.stringify(st.hl))
    localStorage.setItem('hl.palette', JSON.stringify(st.palette))
  } catch { /* storage full or blocked */ }
  subs.forEach(f => f())
}
export const useMarks = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const vkey = (s: number, a: number) => `${s}:${a}`

// ---- فواصل ----
export function addFasil(name: string, color: string, at: { s: number; a: number; page: number }) {
  const f: Fasil = { id: Math.random().toString(36).slice(2, 10), name: name.trim() || 'فاصل', color, ...at, at: Date.now() }
  save({ fawasil: [...st.fawasil, f] })
  return f
}
export const moveFasil = (id: string, to: { s: number; a: number; page: number }) =>
  save({ fawasil: st.fawasil.map(f => (f.id === id ? { ...f, ...to, at: Date.now(), back: [...(f.back ?? []), { s: f.s, a: f.a, page: f.page, at: f.at }].slice(-10) } : f)) })
export const undoFasil = (id: string) =>
  save({ fawasil: st.fawasil.map(f => (f.id === id && f.back?.length ? { ...f, ...f.back[f.back.length - 1], back: f.back.slice(0, -1) } : f)) })
export const editFasil = (id: string, p: Partial<Pick<Fasil, 'name' | 'color'>>) =>
  save({ fawasil: st.fawasil.map(f => (f.id === id ? { ...f, ...p } : f)) })
export const deleteFasil = (id: string) => save({ fawasil: st.fawasil.filter(f => f.id !== id) })
export function reorderFasil(id: string, d: -1 | 1) {
  const i = st.fawasil.findIndex(f => f.id === id), j = i + d
  if (i < 0 || j < 0 || j >= st.fawasil.length) return
  const next = [...st.fawasil];
  [next[i], next[j]] = [next[j], next[i]]
  save({ fawasil: next })
}

// ---- تمييز ----
export function setHighlight(s: number, a: number, page: number, color: string | null) {
  const hl = { ...st.hl }
  if (color) hl[vkey(s, a)] = { color, page, at: Date.now() }
  else delete hl[vkey(s, a)]
  save({ hl })
}
export const addColor = (c: string) => { if (!st.palette.includes(c)) save({ palette: [...st.palette, c] }) }
export const removeColor = (c: string) => save({ palette: st.palette.filter(x => x !== c) })
export const resetPalette = () => save({ palette: COLORS })
