import { useSyncExternalStore } from 'react'
import { TOTAL_PAGES, countNoun, toArabicDigits } from './api'
import { whenStored } from './stored'

// What the khatma and the review plan share (khatma.ts, review.ts): a table of days, each with its pages, made once and
// then kept as it is, so that it stays the same as one on paper. The reader ticks each day by itself, in any order. A
// day missed stays in its place, and is spread over the days left only when asked (rearranged).
export type Run = [from: number, to: number] // pages side by side
export type Row = { day: string; runs: Run[]; done?: true } // day: YYYY-MM-DD
export type Part = { from: number; to: number; surah: number; names: string } // a run in words, and the surah it opens at

export const dayOf = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const dayNo = (k: string) => Math.round(Date.parse(`${k}T00:00:00Z`) / 86400000)
export const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max

export const seq = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
export const pagesIn = (r: Row) => r.runs.flatMap(([a, b]) => seq(a, b))
export const countIn = (rows: Row[]) => rows.reduce((n, r) => n + r.runs.reduce((m, [a, b]) => m + b - a + 1, 0), 0)
export const allPages = (rows: Row[]) => rows.flatMap(pagesIn).sort((a, b) => a - b)
export function rowOf(day: number, pages: number[], done = false): Row {
  const runs: Run[] = []
  for (const p of pages) { const l = runs.at(-1); if (l && l[1] === p - 1) l[1] = p; else runs.push([p, p]) }
  return done ? { day: dayOf(day), runs, done: true } : { day: dayOf(day), runs }
}
// each day has what is left over the days left; pages fewer than the days end before them
export function spread(pages: number[], days: number[], done = false): Row[] {
  const rows: Row[] = []
  for (let i = 0, at = 0; i < days.length && at < pages.length; i++) {
    const n = Math.ceil((pages.length - at) / (days.length - i))
    rows.push(rowOf(days[i], pages.slice(at, at + n), done))
    at += n
  }
  return rows
}

export const missedOf = (rows: Row[]) => { const now = today(); return rows.filter(r => !r.done && r.day < now) }
// What is not done yet over the days left, from today; when none is left, over new ones with the pages a day had at first
export function rearranged(rows: Row[]): Row[] {
  const kept = rows.filter(r => r.done), rest = allPages(rows.filter(r => !r.done))
  const taken = new Set(kept.map(r => dayNo(r.day))), now = dayNo(today())
  let days = seq(now, dayNo(rows.at(-1)!.day)).filter(d => !taken.has(d))
  if (!days.length) {
    const n = Math.ceil(rest.length / Math.ceil(countIn(rows) / rows.length))
    days = seq(now, now + n + taken.size).filter(d => !taken.has(d)).slice(0, n)
  }
  return [...kept, ...spread(rest, days)].sort((a, b) => (a.day < b.day ? -1 : 1))
}

// rows as they were kept, or null if anything in them is not as it should be
export function rowsFrom(v: unknown): Row[] | null {
  if (!Array.isArray(v) || !v.length) return null
  const seen = new Set<number>(), rows: Row[] = []
  for (const r of v) {
    if (typeof r?.day !== 'string' || Number.isNaN(dayNo(r.day)) || (rows.length && r.day <= rows.at(-1)!.day) || !Array.isArray(r.runs) || !r.runs.length) return null
    for (const x of r.runs) {
      if (!Array.isArray(x) || !whole(x[0], 1, TOTAL_PAGES) || !whole(x[1], x[0], TOTAL_PAGES)) return null
      for (const p of seq(x[0], x[1])) { if (seen.has(p)) return null; seen.add(p) }
    }
    const runs = r.runs.map((x: Run): Run => [x[0], x[1]])
    rows.push(r.done === true ? { day: r.day, runs, done: true } : { day: r.day, runs })
  }
  return rows
}

// A plan kept in this browser. `written` is what is saved of it, where that is more than the plan itself.
export type Store<T extends { rows: Row[] }> = ReturnType<typeof planStore<T>>
export function planStore<T extends { rows: Row[] }>(key: string, from: (o: Record<string, unknown>) => T | null, written: (p: T) => unknown = p => p) {
  const read = (): T | null => {
    try { const o = JSON.parse(localStorage.getItem(key) ?? 'null'); return o && typeof o === 'object' ? from(o) : null } catch { return null }
  }
  let plan = read()
  const subs = new Set<() => void>()
  const emit = () => subs.forEach(f => f())
  const hear = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
  whenStored([key], () => { plan = read(); emit() })
  const set = (p: T | null) => {
    plan = p
    try { if (p) localStorage.setItem(key, JSON.stringify(written(p))); else localStorage.removeItem(key) } catch { /* blocked */ }
    emit()
  }
  const rows = (f: (rows: Row[]) => Row[]) => { if (plan) set({ ...plan, rows: f(plan.rows) }) }
  return {
    get: () => plan,
    set,
    use: () => useSyncExternalStore(hear, () => plan),
    toggle: (day: string) => rows(all => all.map(r => (r.day !== day ? r : r.done ? { day, runs: r.runs } : { ...r, done: true }))),
    rearrange: () => rows(rearranged),
  }
}

export const pagesWord = (n: number) => (n === 1 ? 'صفحة واحدة' : n === 2 ? 'صفحتان' : `${toArabicDigits(n)} ${countNoun(n, 'صفحة', 'صفحات')}`)
export const daysWord = (n: number) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : `${toArabicDigits(n)} ${n % 100 < 3 ? 'يوم' : countNoun(n, 'يومًا', 'أيام')}`)
export const pagesRun = ({ from, to }: { from: number; to: number }) => (from === to ? `ص ${toArabicDigits(from)}` : `ص ${toArabicDigits(from)} – ${toArabicDigits(to)}`)
const dayName = new Intl.DateTimeFormat('ar-EG-u-ca-gregory-nu-arab', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
export const dayWord = (day: string) => dayName.format(dayNo(day) * 86400000)

// the menu's line opens the home page at the plans' cards, not where the index was left
let wanted = false
export const wantPlans = () => { wanted = true }
export const plansWaiting = () => wanted // the same, without taking it
export const plansWanted = () => { const w = wanted; wanted = false; return w }
