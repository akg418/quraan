import { useSyncExternalStore } from 'react'
import { TOTAL_PAGES, countNoun, toArabicDigits, type Division, type Surah } from './api'
import { dayNo, today, whole } from './khatma'
import { whenStored } from './stored'

// A plan for reviewing what one has memorized: whole juz, surahs, or both, spread over so many days as the khatma is
// (khatma.ts): each day has what is left over the days left, and a day counts only when the reader says so. Kept in this
// browser.
export type Choice = { juz: number[]; surahs: number[]; days: number }
export type Plan = Choice & {
  pages: number[] // those of the choice, in the mushaf's order
  start: string // the first day, YYYY-MM-DD
  log: { day: string; to: number }[] // the portions done: the day, and how many of the pages were done by then
}
export type Row = { day: string; pages: number[]; done: boolean }
export const MAX_DAYS = 365
const KEY = 'review.plan'

const ints = (v: unknown, max: number): v is number[] => Array.isArray(v) && v.every((n, i) => whole(n, 1, max) && (!i || n > v[i - 1]))
function read(): Plan | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!p || !ints(p.juz, 30) || !ints(p.surahs, 114) || !ints(p.pages, TOTAL_PAGES) || !p.pages.length || !whole(p.days, 1, MAX_DAYS) || Number.isNaN(dayNo(p.start)) || !Array.isArray(p.log)) return null
    let to = 0
    for (const l of p.log) { if (Number.isNaN(dayNo(l?.day)) || !whole(l.to, to + 1, p.pages.length)) return null; to = l.to }
    return { juz: p.juz, surahs: p.surahs, pages: p.pages, days: p.days, start: p.start, log: p.log.map((l: Plan['log'][number]) => ({ day: l.day, to: l.to })) }
  } catch { return null }
}
let plan = read()
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
whenStored([KEY], () => { plan = read(); emit() })
function set(p: Plan | null) {
  plan = p
  try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY) } catch { /* blocked */ }
  emit()
}
export const useReview = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => plan)

const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
// every page once, where two of the choice share it
export const pagesOf = (c: Pick<Choice, 'juz' | 'surahs'>, surahs: Surah[], juz: Division[]) =>
  [...new Set([...juz.filter(j => c.juz.includes(j.number)), ...surahs.filter(s => c.surahs.includes(s.id))].flatMap(x => run(x.startPage, x.endPage)))].sort((a, b) => a - b)

export const doneOf = (p: Plan) => p.log.at(-1)?.to ?? 0
export const doneToday = (p: Plan) => p.log.at(-1)?.day === today()
// The table: the portions done, then what is left from today on, or from tomorrow once today's is done
export function rowsOf(p: Plan): Row[] {
  const rows: Row[] = p.log.map((l, i) => ({ day: l.day, pages: p.pages.slice(p.log[i - 1]?.to ?? 0, l.to), done: true }))
  const now = dayNo(today()), first = now + (doneToday(p) ? 1 : 0)
  let at = doneOf(p), left = Math.max(1, dayNo(p.start) + p.days - first)
  for (let d = first; at < p.pages.length; d++, left = Math.max(1, left - 1)) {
    const n = Math.ceil((p.pages.length - at) / left)
    rows.push({ day: new Date(d * 86400000).toISOString().slice(0, 10), pages: p.pages.slice(at, at + n), done: false })
    at += n
  }
  return rows
}

export const startReview = (c: Choice, pages: number[]) => { if (pages.length) set({ ...c, pages, start: today(), log: [] }) }
export const againReview = () => { if (plan) set({ ...plan, start: today(), log: [] }) }
export const endReview = () => set(null)
export function markReview() {
  const next = plan && !doneToday(plan) && rowsOf(plan).find(r => !r.done)
  if (plan && next) set({ ...plan, log: [...plan.log, { day: today(), to: doneOf(plan) + next.pages.length }] })
}
export const unmarkReview = () => { if (plan && doneToday(plan)) set({ ...plan, log: plan.log.slice(0, -1) }) }

// A portion in words: its pages in runs, each with the chosen surahs on it («النبأ – عبس»، «الإخلاص، الناس»)
export function partsOf(c: Pick<Choice, 'juz' | 'surahs'>, pages: number[], surahs: Surah[], juz: Division[]) {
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
export const pagesWord = (n: number) => (n === 1 ? 'صفحة واحدة' : n === 2 ? 'صفحتان' : `${toArabicDigits(n)} ${countNoun(n, 'صفحة', 'صفحات')}`)
