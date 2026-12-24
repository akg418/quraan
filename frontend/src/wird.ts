import { useSyncExternalStore } from 'react'
import { whenStored } from './stored'

// Daily Wird (الورد اليومي) and dignified streak with a 1-day weekly freeze, stored locally.

// its card is out of the side menu until it finds a better place; the pages read are still counted, so nothing is lost
export const WIRD_SHOWN: boolean = false

export const WIRD_GOALS = [
  { id: 'rub', label: 'ربع حزب', pages: 3 },
  { id: 'half', label: 'نصف حزب', pages: 5 },
  { id: 'hizb', label: 'حزب', pages: 10 },
  { id: 'juz', label: 'جزء', pages: 20 },
] as const

type Stored = {
  goalPages: number
  days: Record<string, number[]>
  completed: string[] // dates explicitly marked as "تم الورد"
  freezes: string[] // dates bridged by a 1-day weekly freeze
  bestStreak: number
}

const KEY = 'wird.v1'

function dayKey(offsetDays = 0): string {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offsetDays)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<Stored>
      return {
        goalPages: typeof p.goalPages === 'number' && p.goalPages >= 1 && p.goalPages <= 604 ? p.goalPages : 5,
        days: p.days && typeof p.days === 'object' ? Object.fromEntries(Object.entries(p.days).filter(([, v]) => Array.isArray(v))) : {},
        completed: Array.isArray(p.completed) ? p.completed : [],
        freezes: Array.isArray(p.freezes) ? p.freezes : [],
        bestStreak: typeof p.bestStreak === 'number' ? p.bestStreak : 0,
      }
    }
  } catch {
    /* ignore */
  }
  return { goalPages: 5, days: {}, completed: [], freezes: [], bestStreak: 0 }
}

function prune(s: Stored): Stored {
  const cutoff = dayKey(-90)
  const days: Record<string, number[]> = {}
  for (const [k, v] of Object.entries(s.days)) {
    if (k >= cutoff) days[k] = v
  }
  const completed = s.completed.filter(d => d >= cutoff)
  const freezes = s.freezes.filter(f => f >= cutoff)
  return { ...s, days, completed, freezes }
}

function save(s: Stored) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* blocked */
  }
}

export type WirdSnapshot = {
  goalPages: number
  todayCount: number
  doneToday: boolean
  progress: number // 0..1
  streak: number
  bestStreak: number
  freezeAvailable: boolean
  freezeUsedRecently: boolean
}

function compute(s: Stored): WirdSnapshot {
  const today = dayKey(0)
  const todayCount = s.days[today]?.length ?? 0
  const completedSet = new Set(s.completed)
  const doneToday = todayCount >= s.goalPages || completedSet.has(today)
  const freezeSet = new Set(s.freezes)

  const isCompleted = (k: string) => (s.days[k]?.length ?? 0) >= s.goalPages || completedSet.has(k)

  // Walk backwards from today (if done) or yesterday (if today is still in progress)
  let streak = 0
  let offset = doneToday ? 0 : -1
  let usedWeeklyFreeze = false

  while (offset >= -90) {
    const k = dayKey(offset)
    if (isCompleted(k)) {
      streak++
      offset--
      continue
    }
    if (freezeSet.has(k)) {
      // Frozen day bridges the gap without adding an extra day to the streak count
      usedWeeklyFreeze = true
      offset--
      continue
    }
    // Check if an automatic 1-day freeze can bridge a single missed day (only once in the last 7 days)
    const prevKey = dayKey(offset - 1)
    const weekAgo = dayKey(-7)
    const recentFreeze = s.freezes.some(f => f >= weekAgo)
    if (!usedWeeklyFreeze && !recentFreeze && offset === -1 && doneToday && isCompleted(prevKey)) {
      usedWeeklyFreeze = true
      offset--
      continue
    }
    break
  }

  const weekAgo = dayKey(-7)
  const freezeUsedRecently = s.freezes.some(f => f >= weekAgo)
  const bestStreak = Math.max(s.bestStreak, streak)

  return {
    goalPages: s.goalPages,
    todayCount,
    doneToday,
    progress: doneToday ? 1 : Math.min(1, todayCount / Math.max(1, s.goalPages)),
    streak,
    bestStreak,
    freezeAvailable: !freezeUsedRecently,
    freezeUsedRecently,
  }
}

let raw = load()
let snap = compute(raw)
const subs = new Set<() => void>()

whenStored([KEY], () => { raw = load(); snap = compute(raw); subs.forEach(f => f()) })

function emit() {
  raw = prune(raw)
  snap = compute(raw)
  if (snap.bestStreak > raw.bestStreak) {
    raw = { ...raw, bestStreak: snap.bestStreak }
    snap = { ...snap, bestStreak: raw.bestStreak }
  }
  save(raw)
  subs.forEach(f => f())
}

function applyWeeklyFreezeIfNeeded(nextDays: Record<string, number[]>, nextCompleted: string[], nextFreezes: string[]): string[] {
  const yest = dayKey(-1)
  const dayBefore = dayKey(-2)
  const weekAgo = dayKey(-7)
  const done = (k: string) => (nextDays[k]?.length ?? 0) >= raw.goalPages || nextCompleted.includes(k)
  const recentFreeze = nextFreezes.some(f => f >= weekAgo)
  if (!done(yest) && done(dayBefore) && !recentFreeze && !nextFreezes.includes(yest)) {
    return [...nextFreezes, yest]
  }
  return nextFreezes
}

export function recordPageRead(page: number) {
  if (page < 1 || page > 604) return
  const today = dayKey(0)
  const list = raw.days[today] ?? []
  if (list.includes(page)) return

  const nextList = [...list, page]
  const nextDays = { ...raw.days, [today]: nextList }
  const nextFreezes = nextList.length >= raw.goalPages
    ? applyWeeklyFreezeIfNeeded(nextDays, raw.completed, raw.freezes)
    : raw.freezes

  raw = { ...raw, days: nextDays, freezes: nextFreezes }
  emit()
}

export function completeTodayWird() {
  const today = dayKey(0)
  const nextCompleted = raw.completed.includes(today) ? raw.completed : [...raw.completed, today]
  const nextFreezes = applyWeeklyFreezeIfNeeded(raw.days, nextCompleted, raw.freezes)
  raw = { ...raw, completed: nextCompleted, freezes: nextFreezes }
  emit()
}

export function setWirdGoal(pages: number) {
  if (pages < 1 || pages > 604) return
  raw = { ...raw, goalPages: pages }
  emit()
}

export const useWird = () =>
  useSyncExternalStore(
    f => {
      subs.add(f)
      return () => { subs.delete(f) }
    },
    () => snap,
  )
