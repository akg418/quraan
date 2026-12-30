import { useSyncExternalStore } from 'react'
import { SURAHS } from './api'
import { vkey } from './marks'

// تحديد الآيات: verses that follow one another being picked on the page, to be coloured together. While it is on, a tap
// on a verse takes the pick to it and does nothing else (App.tsx); it stays while pages are turned.
export type Picked = { s: number; a: number; page: number }
type State = { on: boolean; from: Picked | null; to: Picked | null; sel: ReadonlySet<string>; color?: string } // color: tried on them, not saved until the reader says so
const off: State = { on: false, from: null, to: null, sel: new Set() }
let st = off
const subs = new Set<() => void>()
const set = (s: State) => { if (s !== st) { st = s; subs.forEach(f => f()) } }

const order = (x: Picked, y: Picked) => x.s - y.s || x.a - y.a
export function versesOf(from: Picked, to: Picked) {
  const out: { s: number; a: number }[] = []
  for (let s = from.s; s <= to.s; s++) {
    const end = s === to.s ? to.a : SURAHS[s - 1].versesCount
    for (let a = s === from.s ? from.a : 1; a <= end; a++) out.push({ s, a })
  }
  return out
}
const range = (from: Picked, to: Picked) => set({ ...st, on: true, from, to, sel: new Set(versesOf(from, to).map(v => vkey(v.s, v.a))) })
const FAR = 20 // pages, a juz: a verse further than that starts a new pick

export const MARKER = 'M9 14l-3 3v3h4l2-3M9 14l8-10 4 3.5-8 9.5zM3 21h4' // its icon
export const getPick = () => st
export const usePick = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const startPick = (v: Picked) => range(v, v)
export const stopPick = () => set(off)
export const tryColor = (color: string) => { if (st.on) set({ ...st, color }) }
// a verse was tapped: it becomes the last one, or the first when it comes before them
export function extendPick(v: Picked) {
  const { from, to } = st
  if (!from || !to || Math.abs(v.page - from.page) >= FAR || Math.abs(v.page - to.page) >= FAR) startPick(v)
  else if (order(v, from) < 0) range(v, to)
  else range(from, v)
}
// one end is being dragged; it stops at the other. Whether it moved
export function dragPick(end: 'from' | 'to', v: Picked) {
  const { from, to } = st
  if (!from || !to || order(v, st[end]!) === 0) return false
  if (end === 'from') { if (order(v, to) > 0) { if (order(from, to) === 0) return false; v = to } range(v, to) }
  else { if (order(v, from) < 0) { if (order(from, to) === 0) return false; v = from } range(from, v) }
  return true
}
