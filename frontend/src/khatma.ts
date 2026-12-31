import { TOTAL_PAGES, surahAtPage, type Surah } from './api'
import { countIn, dayNo, dayOf, pagesIn, planStore, rowOf, rowsFrom, seq, spread, today, whole, type Part, type Row } from './plan'

// A khatma in so many days (plan.ts)
type Plan = { days: number; start: string; rows: Row[] }
// Before the table it was kept as the pages read from the first, and the portion marked last. The copy of the site inside
// an app not updated yet still reads it so when there is no internet: both are written.
type Old = { done: number; last?: { day: string; from: number } }

function fromOld(days: number, start: string, { done, last }: Old): Row[] {
  const s = dayNo(start), at = last ? dayNo(last.day) : s + Math.round(days * done / TOTAL_PAGES)
  const before = last ? last.from : done
  const rows = spread(seq(1, before), at > s ? seq(s, at - 1) : [at - 1], true)
  if (last && done > before) rows.push(rowOf(at, seq(before + 1, done), true))
  const first = last ? at + 1 : before ? Math.max(at, s) : s
  return [...rows, ...spread(seq(done + 1, TOTAL_PAGES), seq(first, Math.max(first, s + days - 1)))]
}
// the days done one after the other from the first page on
function toOld(rows: Row[]): Old {
  let done = 0, last: Old['last']
  for (const r of rows) { const p = pagesIn(r); if (!r.done || p[0] !== done + 1 || p.at(-1) !== done + p.length) break; last = { day: r.day, from: done }; done += p.length }
  return { done, last }
}

export const khatma = planStore<Plan>('khatma', o => {
  const { days, start, done, last } = o as Partial<Plan & Old>
  if (!whole(days, 1, 604) || typeof start !== 'string' || Number.isNaN(dayNo(start))) return null
  const rows = rowsFrom(o.rows)
  if (rows && countIn(rows) === TOTAL_PAGES) return { days, start, rows }
  if (!whole(done, 0, TOTAL_PAGES)) return null
  const l = last && whole(last.from, 0, done) && typeof last.day === 'string' && dayNo(last.day) >= dayNo(start) ? last : undefined
  return { days, start, rows: fromOld(days, start, { done, last: l }) }
}, p => ({ days: p.days, start: p.start, ...toOld(p.rows), rows: p.rows }))

export const startKhatma = (days: number) => { const n = dayNo(today()); khatma.set({ days, start: dayOf(n), rows: spread(seq(1, TOTAL_PAGES), seq(n, n + days - 1)) }) }
export const endKhatma = () => khatma.set(null)

export const khatmaParts = (r: Row, surahs: Surah[]): Part[] => r.runs.map(([from, to]) => {
  const a = surahAtPage(surahs, from), b = surahAtPage(surahs, to)
  return { from, to, surah: a?.id ?? 1, names: a && b ? (a === b ? a.name : `${a.name} – ${b.name}`) : '' }
})
