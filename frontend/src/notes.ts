import { useSyncExternalStore } from 'react'
import { listOf, nums, whenStored } from './stored'

// One note per verse, kept in localStorage. `page` is where the verse sits, to jump back to it.
export type Note = { s: number; a: number; page: number; text: string; at: number }
export type NoteTarget = { s: number; a: number; page: number }

const KEY = 'notes'
const read = () => listOf<Note>(KEY, n => nums(n, 's', 'a') && typeof n.text === 'string')

let notes: Note[] = read()
let editing: NoteTarget | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

whenStored([KEY], () => { notes = read(); emit() })

// What was typed and not saved: kept as it is typed, so that closing the note, or the site, loses none of it. Saving,
// deleting or giving it up ends it.
const DRAFTS = 'notes.drafts'
type Draft = { s: number; a: number; text: string }
const drafts = () => listOf<Draft>(DRAFTS, d => nums(d, 's', 'a') && typeof d.text === 'string')
export const draftOf = (t: NoteTarget) => drafts().find(d => d.s === t.s && d.a === t.a)?.text
export function keepDraft(t: NoteTarget, text: string | null) {
  const all = drafts(), rest = all.filter(d => !(d.s === t.s && d.a === t.a))
  if (text === null && rest.length === all.length) return
  try { localStorage.setItem(DRAFTS, JSON.stringify(text === null ? rest : [...rest, { s: t.s, a: t.a, text }])) } catch { /* storage full or blocked */ }
}

const order = (x: Note, y: Note) => x.s - y.s || x.a - y.a

export function saveNote(t: NoteTarget, text: string) {
  const rest = notes.filter(n => !(n.s === t.s && n.a === t.a))
  notes = text.trim() ? [...rest, { ...t, text: text.trim(), at: Date.now() }].sort(order) : rest
  try {
    localStorage.setItem(KEY, JSON.stringify(notes))
    keepDraft(t, null) // only once the note itself is in
  } catch { /* storage full or blocked */ }
  emit()
}
export const deleteNote = (t: NoteTarget) => saveNote(t, '')
export const openNote = (t: NoteTarget) => { editing = t; emit() }
export const closeNote = () => { editing = null; emit() }

export const useNotes = () => useSyncExternalStore(subscribe, () => notes)
export const useEditing = () => useSyncExternalStore(subscribe, () => editing)
export const noteKey = (s: number, a: number) => `${s}:${a}`
