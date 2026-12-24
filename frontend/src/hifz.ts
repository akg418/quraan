import { useSyncExternalStore } from 'react'
import { countNoun, toArabicDigits } from './api'
import { mapOf, nums, whenStored } from './stored'

// Memorization: a test mode that hides the words on the mushaf page, per-word mistake marks, and a
// spaced-repetition schedule per page (SM-2). Everything stays in this browser (localStorage).

export type MarkKind = 'mistake' | 'stuck'
export type WordMark = { s: number; a: number; p: number; page: number; t: string; kind: MarkKind; count: number; at: number }
export type Card = { page: number; ease: number; interval: number; due: number; reps: number; lapses: number; last: number; grade: number }
export type Grade = 0 | 3 | 4 | 5 // نسيت / صعب / جيد / ممتاز
export type Unit = 'word' | 'line' | 'ayah' // how much one reveal (Space) uncovers

type State = {
  test: boolean // hide words on the page
  hint: boolean // show hidden words faintly instead of not at all
  unit: Unit
  from: { s: number; a: number } | null // recite from this verse: earlier words on the page stay visible
  revealed: Set<string> // words uncovered in this session
  marks: Record<string, WordMark>
  cards: Record<number, Card>
}

const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }
const persist = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage full or blocked */ } }

const readMarks = () => mapOf<WordMark>('hifz.marks', m => nums(m, 's', 'a', 'p'))
const readCards = (): Record<number, Card> => mapOf<Card>('hifz.cards', c => nums(c, 'page', 'ease', 'interval', 'due', 'reps', 'lapses'))

let st: State = { test: false, hint: false, unit: (u => (u === 'line' || u === 'ayah' ? u : 'word'))(load<string>('hifz.unit', 'word')), from: null, revealed: new Set(), marks: readMarks(), cards: readCards() }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
whenStored(['hifz.marks', 'hifz.cards'], () => set({ marks: readMarks(), cards: readCards() }))
export const useHifz = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const getHifz = () => st
export const key = (s: number, a: number, p: number) => `${s}:${a}:${p}`

// ---- test mode ----
export const setTest = (on: boolean) => set({ test: on, revealed: new Set(), from: null })
export const setFrom = (from: State['from']) => set({ from })
export const beforeFrom = (s: number, a: number) => !!st.from && (s < st.from.s || (s === st.from.s && a < st.from.a))
export const toggleHint = () => set({ hint: !st.hint })
export const setUnit = (unit: Unit) => { persist('hifz.unit', unit); set({ unit }) }
export const hideAll = () => set({ revealed: new Set() })
export const showOnly = (keys: Iterable<string>) => set({ revealed: new Set(keys) })
export const reveal = (keys: string[]) => {
  if (!keys.length) return
  const r = new Set(st.revealed)
  keys.forEach(k => r.add(k))
  set({ revealed: r })
}

// ---- mistake marks: clicking a revealed word cycles none → mistake → stuck → none ----
export function cycleMark(w: Omit<WordMark, 'kind' | 'count' | 'at'>) {
  const k = key(w.s, w.a, w.p)
  const cur = st.marks[k]
  const marks = { ...st.marks }
  if (!cur) marks[k] = { ...w, kind: 'mistake', count: 1, at: Date.now() }
  else if (cur.kind === 'mistake') marks[k] = { ...cur, kind: 'stuck', at: Date.now() }
  else delete marks[k]
  persist('hifz.marks', marks)
  set({ marks })
}
export function clearMark(k: string) {
  const marks = { ...st.marks }
  delete marks[k]
  persist('hifz.marks', marks)
  set({ marks })
}

// ---- spaced repetition (SM-2) per page ----
export const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000) // local day number

export function gradePages(pages: number[], q: Grade) {
  const cards = { ...st.cards }
  const t = today()
  let next = 0
  for (const page of pages) {
    const c: Card = cards[page] ?? { page, ease: 2.5, interval: 0, due: t, reps: 0, lapses: 0, last: t, grade: q }
    if (q < 3) { c.reps = 0; c.interval = 1; c.lapses++ }
    else {
      c.reps++
      c.interval = c.reps === 1 ? 1 : c.reps === 2 ? 3 : Math.round(c.interval * c.ease)
      if (q === 3) c.interval = Math.max(1, Math.round(c.interval * 0.6)) // hard: come back sooner
    }
    c.ease = Math.max(1.3, c.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
    c.due = t + c.interval
    c.last = t
    c.grade = q
    cards[page] = { ...c }
    next = c.interval
  }
  persist('hifz.cards', cards)
  set({ cards })
  return next // days until the next review (of the last page graded)
}
export function forgetPage(page: number) {
  const cards = { ...st.cards }
  delete cards[page]
  persist('hifz.cards', cards)
  set({ cards })
}

export const dueCards = () => Object.values(st.cards).filter(c => c.due <= today()).sort((a, b) => a.due - b.due || a.page - b.page)
export const lateWord = (n: number) => `متأخرة ${n === 1 ? 'يومًا' : n === 2 ? 'يومين' : `${toArabicDigits(n)} ${countNoun(n, 'يومًا', 'أيام')}`}`
export const marksWord = (n: number) => (n === 1 ? 'علامة واحدة' : n === 2 ? 'علامتان' : `${toArabicDigits(n)} ${countNoun(n, 'علامة', 'علامات')}`)
export const daysWord = (n: number) => (n <= 0 ? 'اليوم' : n === 1 ? 'غدًا' : n === 2 ? 'بعد يومين' : n <= 10 ? `بعد ${toArabicDigits(n)} أيام` : `بعد ${toArabicDigits(n)} يومًا`)
