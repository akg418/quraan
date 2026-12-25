import { useSyncExternalStore } from 'react'
import { listOf, mapOf, nums, whenStored } from './stored'

// Two kinds of reader marks, unlimited and kept in this browser:
//  - فواصل: named, coloured bookmarks, each sitting on one verse and moved along as you read (ورد، ختمة…)
//  - تحديد: verses coloured without a name, one or many at once (pick.ts)

type Spot = { s: number; a: number; page: number; at: number }
// back: where it sat before its last moves, newest last, so a mistaken move can be undone
export type Fasil = Spot & { id: string; name: string; color: string; back?: Spot[] }
export type Highlight = { color: string; page: number; at: number }

export const COLORS = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff', '#8e4ec6', '#d6409f']

type State = { fawasil: Fasil[]; hl: Record<string, Highlight>; palette: string[] }
const KEYS: Record<keyof State, string> = { fawasil: 'fawasil', hl: 'highlights', palette: 'hl.palette' }
const colors = () => { try { const v = JSON.parse(localStorage.getItem(KEYS.palette) ?? 'null'); return Array.isArray(v) ? v.filter(c => typeof c === 'string') : COLORS } catch { return COLORS } }
const read = (): State => ({
  fawasil: listOf<Fasil>(KEYS.fawasil, f => typeof f.id === 'string' && nums(f, 's', 'a')),
  hl: mapOf<Highlight>(KEYS.hl, h => typeof h.color === 'string'),
  palette: colors(),
})
let st = read()
const subs = new Set<() => void>()
const save = (p: Partial<State>) => {
  st = { ...st, ...p }
  try {
    for (const k of Object.keys(p) as (keyof State)[]) localStorage.setItem(KEYS[k], JSON.stringify(st[k]))
  } catch { /* storage full or blocked */ }
  subs.forEach(f => f())
}
whenStored(Object.values(KEYS), () => { st = read(); subs.forEach(f => f()) })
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

// ---- تحديد ----
// colours the verses (null: takes their colour off) and returns what they had, for restoreColors
export function colorVerses(vs: { s: number; a: number; page: number }[], color: string | null) {
  const hl = { ...st.hl }, before: Record<string, Highlight | undefined> = {}, at = Date.now()
  for (const { s, a, page } of vs) {
    const k = vkey(s, a)
    before[k] = hl[k]
    if (color) hl[k] = { color, page, at }
    else delete hl[k]
  }
  save({ hl })
  return before
}
export function restoreColors(before: Record<string, Highlight | undefined>) {
  const hl = { ...st.hl }
  for (const [k, h] of Object.entries(before)) { if (h) hl[k] = h; else delete hl[k] }
  save({ hl })
}
// the coloured verses in the mushaf's order, those that follow one another in one colour as one (a coloured page is one line)
export type HlRange = Highlight & { s: number; a: number; to: number }
export function hlRanges(hl: Record<string, Highlight>): HlRange[] {
  const out: HlRange[] = []
  const all = Object.entries(hl).map(([k, h]) => { const [s, a] = k.split(':').map(Number); return { ...h, s, a, to: a } }).sort((x, y) => x.s - y.s || x.a - y.a)
  for (const x of all) {
    const last = out[out.length - 1]
    if (last && last.s === x.s && last.to === x.a - 1 && last.color === x.color) { last.to = x.a; last.at = Math.max(last.at, x.at) }
    else out.push(x)
  }
  return out
}
export function removeHighlight(s: number, a: number) {
  const hl = { ...st.hl }
  delete hl[vkey(s, a)]
  save({ hl })
}
export const addColor = (c: string) => { if (!st.palette.includes(c)) save({ palette: [...st.palette, c] }) }
export const removeColor = (c: string) => save({ palette: st.palette.filter(x => x !== c) })
export const resetPalette = () => save({ palette: COLORS })
