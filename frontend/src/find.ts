import { useSyncExternalStore } from 'react'
import { pageOf } from './api'

// Search inside the reader: every occurrence of the query in mushaf order, and which one is selected.
export type Occ = { s: number; a: number; p: number; w: number[]; c: string }
type State = { q: string; occ: Occ[]; idx: number; loading: boolean; error: string; keys: Set<string>; cur: Set<string> }

const empty: State = { q: '', occ: [], idx: -1, loading: false, error: '', keys: new Set(), cur: new Set() }
let st = empty
const subs = new Set<() => void>()
const set = (p: Partial<State>) => {
  st = { ...st, ...p }
  if ('occ' in p) st.keys = new Set(st.occ.flatMap(o => o.w.map(w => wordKey(o.s, o.a, w))))
  if ('occ' in p || 'idx' in p) { const o = st.occ[st.idx]; st.cur = new Set(o ? o.w.map(w => wordKey(o.s, o.a, w)) : []) }
  subs.forEach(f => f())
}
export const wordKey = (s: number, a: number, p: number) => `${s}:${a}:${p}`
export const useFind = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const getFind = () => st

let ctl: AbortController | null = null
// Fetch all occurrences; `here` (current page) picks the nearest one at or after the reader.
export async function runFind(q: string, here: number): Promise<Occ | undefined> {
  ctl?.abort()
  if (!q.trim()) { set({ ...empty }); return }
  const my = (ctl = new AbortController())
  set({ q, loading: true, error: '' })
  try {
    const r = await fetch(`/api/find?q=${encodeURIComponent(q)}`, { signal: my.signal })
    if (!r.ok && r.status !== 400) throw new Error(String(r.status))
    const occ: Occ[] = (await r.json()).occ ?? [] // 400: only signs or digits, which no verse has
    let idx = occ.findIndex(o => pageOf(o) >= here)
    if (idx < 0) idx = occ.length ? 0 : -1 // nothing after: wrap to the first
    set({ occ, idx, loading: false })
    return occ[idx]
  } catch (e) {
    if ((e as Error).name !== 'AbortError') set({ occ: [], idx: -1, loading: false, error: (e as Error).message })
  }
}
export function selectFind(i: number): Occ | undefined {
  if (!st.occ.length) return
  const idx = (i + st.occ.length) % st.occ.length // wrap around at both ends
  set({ idx })
  return st.occ[idx]
}
export const clearFind = () => { ctl?.abort(); set({ ...empty }) }
