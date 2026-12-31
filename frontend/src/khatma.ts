import { useSyncExternalStore } from 'react'
import { TOTAL_PAGES } from './api'
import { whenStored } from './stored'

// A khatma in so many days: each day's portion is what is left over the days left, so a missed day is spread over the rest.
// A portion counts only when the reader says it was read. Kept in this browser.
type Plan = {
  days: number
  start: string // the first day, YYYY-MM-DD
  done: number // pages read, from the first
  last?: { day: string; from: number } // the portion marked last, and the pages read before it: for taking it back
}
const KEY = 'khatma'
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const dayNo = (k: string) => Math.round(Date.parse(`${k}T00:00:00Z`) / 86400000)
export const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max

function read(): Plan | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!p || !whole(p.days, 1, 604) || !whole(p.done, 0, TOTAL_PAGES) || Number.isNaN(Date.parse(p.start))) return null
    const l = p.last
    return { days: p.days, start: p.start, done: p.done, last: l && whole(l.from, 0, p.done) && typeof l.day === 'string' ? { day: l.day, from: l.from } : undefined }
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
export const useKhatma = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => plan)

// the portion to read now: today's, or tomorrow's once today's is marked
export function portion(p: Plan) {
  const doneToday = p.last?.day === today()
  const left = Math.max(1, p.days - Math.max(0, dayNo(today()) - dayNo(p.start)) - (doneToday ? 1 : 0))
  const n = Math.ceil((TOTAL_PAGES - p.done) / left)
  return { from: p.done + 1, to: p.done + n, left, doneToday }
}
export const startKhatma = (days: number) => set({ days, start: today(), done: 0 })
export const endKhatma = () => set(null)
export function markPortion() {
  if (!plan || plan.done >= TOTAL_PAGES) return
  set({ ...plan, done: portion(plan).to, last: { day: today(), from: plan.done } })
}
// the menu's line opens the home page at the plans' cards (this one and review.ts), not where the index was left
let wanted = false
export const wantKhatma = () => { wanted = true }
export const khatmaWaiting = () => wanted // the same, without taking it
export const khatmaWanted = () => { const w = wanted; wanted = false; return w }
export const unmarkPortion = () => { if (plan?.last) set({ ...plan, done: plan.last.from, last: undefined }) }
