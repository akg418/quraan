import { useSyncExternalStore } from 'react'

// One note per verse, kept in localStorage. `page` is where the verse sits, to jump back to it.
export type Note = { s: number; a: number; page: number; text: string; at: number }
export type NoteTarget = { s: number; a: number; page: number }

const KEY = 'notes'
const read = (): Note[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] } }

let notes: Note[] = read()
let editing: NoteTarget | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

const order = (x: Note, y: Note) => x.s - y.s || x.a - y.a

export function saveNote(t: NoteTarget, text: string) {
  const rest = notes.filter(n => !(n.s === t.s && n.a === t.a))
  notes = text.trim() ? [...rest, { ...t, text: text.trim(), at: Date.now() }].sort(order) : rest
  try { localStorage.setItem(KEY, JSON.stringify(notes)) } catch { /* storage full or blocked */ }
  emit()
}
export const deleteNote = (t: NoteTarget) => saveNote(t, '')
export const openNote = (t: NoteTarget) => { editing = t; emit() }
export const closeNote = () => { editing = null; emit() }

export const useNotes = () => useSyncExternalStore(subscribe, () => notes)
export const useEditing = () => useSyncExternalStore(subscribe, () => editing)
export const noteKey = (s: number, a: number) => `${s}:${a}`
