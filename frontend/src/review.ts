import { TOTAL_PAGES, type Division, type Surah } from './api'
import { allPages, dayNo, dayOf, planStore, rowOf, rowsFrom, seq, spread, today, whole, type Part, type Row } from './plan'

// A plan for reviewing what one has memorized: whole juz, surahs, or both, over so many days (plan.ts)
export type Choice = { juz: number[]; surahs: number[]; days: number }
export type Plan = Choice & { start: string; rows: Row[] }
export const MAX_DAYS = 365

const ints = (v: unknown, max: number): v is number[] => Array.isArray(v) && v.every((n, i) => whole(n, 1, max) && (!i || n > v[i - 1]))
// as it was kept on its first day: the pages, and the portions done, each with how many of the pages were done by then
function fromOld(days: number, start: string, pages: unknown, log: unknown): Row[] | null {
  if (!ints(pages, TOTAL_PAGES) || !pages.length || !Array.isArray(log)) return null
  const rows: Row[] = []
  let at = 0, first = dayNo(start)
  for (const l of log) {
    const d = dayNo(l?.day)
    if (Number.isNaN(d) || !whole(l.to, at + 1, pages.length) || (rows.length && d < first)) return null
    rows.push(rowOf(d, pages.slice(at, l.to), true))
    at = l.to
    first = d + 1
  }
  return [...rows, ...spread(pages.slice(at), seq(first, Math.max(first, dayNo(start) + days - 1)))]
}

export const review = planStore<Plan>('review.plan', o => {
  const { juz, surahs, days, start } = o as Partial<Plan>
  if (!ints(juz, 30) || !ints(surahs, 114) || !whole(days, 1, MAX_DAYS) || typeof start !== 'string' || Number.isNaN(dayNo(start))) return null
  const rows = rowsFrom(o.rows) ?? fromOld(days, start, o.pages, o.log)
  return rows && { juz, surahs, days, start, rows }
})

// every page once, where two of the choice share it
export const pagesOf = (c: Pick<Choice, 'juz' | 'surahs'>, surahs: Surah[], juz: Division[]) =>
  [...new Set([...juz.filter(j => c.juz.includes(j.number)), ...surahs.filter(s => c.surahs.includes(s.id))].flatMap(x => seq(x.startPage, x.endPage)))].sort((a, b) => a - b)

export const startReview = ({ juz, surahs, days }: Choice, pages: number[]) => { const n = dayNo(today()); if (pages.length) review.set({ juz, surahs, days, start: dayOf(n), rows: spread(pages, seq(n, n + days - 1)) }) }
export const againReview = () => { const p = review.get(); if (p) startReview(p, allPages(p.rows)) }
export const endReview = () => review.set(null)

// A portion in words: its pages in runs, each with the chosen surahs on it («النبأ – عبس»، «الإخلاص، الناس»)
export function partsOf(c: Pick<Choice, 'juz' | 'surahs'>, pages: number[], surahs: Surah[], juz: Division[]): Part[] {
  const chosen = juz.filter(j => c.juz.includes(j.number))
  const on = (p: number) => surahs.filter(s => s.startPage <= p && p <= s.endPage
    && (c.surahs.includes(s.id) || chosen.some(j => j.startPage <= p && p <= j.endPage && j.first.s <= s.id && s.id <= j.last.s)))
  const parts: { from: number; to: number; ids: number[] }[] = []
  for (const p of pages) {
    const last = parts.at(-1), ids = on(p).map(s => s.id)
    if (last && last.to === p - 1) { last.to = p; last.ids.push(...ids.filter(i => !last.ids.includes(i))) } else parts.push({ from: p, to: p, ids })
  }
  const name = (id: number) => surahs[id - 1]?.name ?? ''
  return parts.map(({ from, to, ids }) => {
    const runs: number[][] = []
    for (const id of ids) { const r = runs.at(-1); if (r && r.at(-1) === id - 1) r.push(id); else runs.push([id]) }
    return { from, to, surah: ids[0], names: runs.map(r => (r.length > 2 ? `${name(r[0])} – ${name(r.at(-1)!)}` : r.map(name).join('، '))).join('، ') }
  })
}
