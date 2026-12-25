import { useSyncExternalStore } from 'react'
import { vkey } from './marks'

// تحديد الآية: verses being picked on the page, to be coloured together. While it is on, a tap on a verse picks it or
// lets it go, and does nothing else (App.tsx); what is picked stays while pages are turned.
export type Picked = { s: number; a: number; page: number }
type State = { on: boolean; sel: ReadonlyMap<string, Picked> }
const off: State = { on: false, sel: new Map() }
let st = off
const subs = new Set<() => void>()
const set = (s: State) => { if (s !== st) { st = s; subs.forEach(f => f()) } }

export const MARKER = 'M9 14l-3 3v3h4l2-3M9 14l8-10 4 3.5-8 9.5zM3 21h4' // its icon
export const getPick = () => st
export const usePick = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const startPick = (v: Picked) => set({ on: true, sel: new Map([[vkey(v.s, v.a), v]]) })
export const stopPick = () => set(off)
export function togglePick(v: Picked) {
  const sel = new Map(st.sel), k = vkey(v.s, v.a)
  if (!sel.delete(k)) sel.set(k, v)
  set({ on: true, sel })
}
