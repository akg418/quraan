import type { Division, Surah } from './api'

// What to be tested on: runs of juz or hizb and verse ranges, chosen by the user. Shared by the recitation drill page
// and the test by voice.
export type Seg =
  | { kind: 'juz'; from: number; to: number }
  | { kind: 'hizb'; from: number; to: number }
  | { kind: 'surah'; s: number; from: number; to: number }
export type Cfg = { segs: Seg[] }
export type Pool = [number, number][]

export const CFG_KEY = 'recite.cfg2'
export const ls = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* blocked */ } },
}
export function loadCfg(): Cfg {
  const v = ls.get<Cfg | null>(CFG_KEY, null)
  if (Array.isArray(v?.segs) && v.segs.length) return v
  // the old drill kept surah ranges only
  const old = ls.get<{ ranges?: { s: number; from: number; to: number }[] } | null>('recite.cfg', null)
  if (Array.isArray(old?.ranges) && old.ranges.length) return { segs: old.ranges.map(r => ({ kind: 'surah' as const, ...r })) }
  return { segs: [{ kind: 'juz', from: 30, to: 30 }] }
}


// ---- verse numbering: every verse of the mushaf gets a global index 0..6235 ----
export function indexOf(surahs: Surah[]) {
  const off: number[] = [0]
  surahs.forEach(s => off.push(off.at(-1)! + s.versesCount))
  const total = off.at(-1)!
  const gi = (s: number, a: number) => off[s - 1] + a - 1
  const ref = (g: number) => { let lo = 0, hi = surahs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (off[m] <= g) lo = m; else hi = m - 1 } return { s: lo + 1, a: g - off[lo] + 1 } }
  return { gi, ref, total }
}
export type Ix = ReturnType<typeof indexOf>

// The scope as sorted, merged [lo, hi] runs of global indices. The very last verse has nothing after it, so it is
// left out unless asked for.
export function poolOf(segs: Seg[], ix: Ix, surahs: Surah[], juz: Division[], hizb: Division[], last = ix.total - 2): Pool {
  const runs: Pool = []
  for (const g of segs) {
    if (g.kind === 'surah') {
      const n = surahs[g.s - 1]?.versesCount ?? 0
      const lo = Math.max(1, Math.min(g.from, g.to)), hi = Math.min(n, Math.max(g.from, g.to))
      if (n && lo <= hi) runs.push([ix.gi(g.s, lo), ix.gi(g.s, hi)])
    } else {
      const list = g.kind === 'juz' ? juz : hizb
      const a = list[Math.min(g.from, g.to) - 1], b = list[Math.max(g.from, g.to) - 1]
      if (a && b) runs.push([ix.gi(a.first.s, a.first.a), ix.gi(b.last.s, b.last.a)])
    }
  }
  runs.sort((x, y) => x[0] - y[0])
  const out: Pool = []
  for (const r of runs) {
    const hi = Math.min(r[1], last)
    if (r[0] > hi) continue
    const prev = out.at(-1)
    if (prev && r[0] <= prev[1] + 1) prev[1] = Math.max(prev[1], hi)
    else out.push([r[0], hi])
  }
  return out
}
export const inPool = (pool: Pool, g: number) => pool.some(([lo, hi]) => g >= lo && g <= hi)
// the next (dir 1) or previous (dir -1) verse of the scope, crossing into the next run; null at the ends
export function stepIn(pool: Pool, g: number, dir: 1 | -1): number | null {
  const t = g + dir
  if (inPool(pool, t)) return t
  if (dir > 0) { const r = pool.find(([lo]) => lo > g); return r ? r[0] : null }
  const r = [...pool].reverse().find(([, hi]) => hi < g); return r ? r[1] : null
}
