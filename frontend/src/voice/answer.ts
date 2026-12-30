import { useSyncExternalStore } from 'react'
import { SURAHS, type VerseRef } from '../api'
import { hapticConfirm } from '../haptics'
import { stop as stopPlayer } from '../player'
import { indexOf } from '../recitePool'
import { Listener, type Event } from './listen'
import { openMic } from './mic'
import type { Expected } from './track'
import { takeSound } from '../sound'
import { VOICE_OLD_APP, begins, chime, find, getVoice, have, loadModel, read, stopVoice, supported, useVoice, words } from './voice'

// Answering a question by voice: some verses are due, the reciter says them, and is told when they are done and where
// they slipped. For the completion drill and the contest; reciting from the mushaf itself is in voice.ts, which owns the
// speech model. Words are judged, not vowels or tajweed.
const ix = indexOf(SURAHS)
const HEAD = 3 // words said of a verse when only its opening is wanted; a verse of one more is said whole

export type Due = { text: Expected[]; ask: Expected[] } // text: the verses in full. ask: the words to say
const cache = new Map<string, Promise<Expected[]>>()
// a verse's words, with the few after it that come in the same answer kept too
function verse({ s, a }: VerseRef): Promise<Expected[]> {
  const k = `${s}:${a}`
  let p = cache.get(k)
  if (!p) {
    p = words(s, a).then(ws => {
      const by = new Map<string, Expected[]>()
      for (const w of ws) if (w.a) { const x = `${w.s}:${w.a}`; by.set(x, [...by.get(x) ?? [], w]) }
      by.forEach((v, x) => { if (x !== k && !cache.has(x)) cache.set(x, Promise.resolve(v)) })
      return by.get(k)!
    })
    p.catch(() => cache.delete(k))
    cache.set(k, p)
    while (cache.size > 600) cache.delete(cache.keys().next().value!)
  }
  return p
}
export const verseWords = (g: number) => verse(ix.ref(g))

// The verses after g, up to `to`. A verse of nothing but «الٓمٓ» can't be judged by ear: the one after it is asked for as well.
export async function dueAfter(g: number, to: number, opening: boolean): Promise<Due> {
  const text: Expected[] = [], ask: Expected[] = []
  for (let k = g + 1; k < ix.total && (k <= to || ask.every(w => w.optional)); k++) {
    const ws = await verseWords(k)
    text.push(...ws)
    ask.push(...(opening && ws.length > HEAD + 1 ? ws.slice(0, HEAD) : ws))
  }
  return { text, ask }
}

// ---- the ear: the microphone and the model, open for as long as there are questions ----
type State = {
  status: 'off' | 'loading' | 'ready' | 'listening' | 'done'
  error: string
  said: ReadonlySet<Expected> // the words said right
  wrong: Expected | null // stopped at this word, until it is said right
  slips: Expected[]
}
const none: ReadonlySet<Expected> = new Set()
const idle: State = { status: 'off', error: '', said: none, wrong: null, slips: [] }
let st = idle
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const getEar = () => st
export const useEar = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export const useModelGot = () => useVoice().got // bytes of the model come so far
export const hasModel = have
export const canHear = () => supported() && !VOICE_OLD_APP

let run = 0, asked = 0, closeMic: (() => void) | null = null, listener: Listener | null = null, looking = false

export async function openEar(): Promise<boolean> {
  if (st.status !== 'off') return st.status !== 'loading'
  if (!canHear()) { set({ error: VOICE_OLD_APP ? 'حدّث التطبيق لتستخدم التسميع بالصوت' : 'هذا المتصفح لا يدعم التسميع بالصوت' }); return false }
  const my = ++run
  if (getVoice().status !== 'off') stopVoice()
  stopPlayer()
  takeSound()
  set({ ...idle, status: 'loading' })
  try {
    const close = await openMic(x => { if (listener) { listener.push(x); pump() } })
    if (my !== run) { close(); return false }
    closeMic = close
  } catch (e) {
    if (my === run) set({ ...idle, error: (e as Error).name === 'NotAllowedError' ? 'اسمح باستخدام الميكروفون لهذا الموقع ثم أعد المحاولة' : 'تعذّر فتح الميكروفون' })
    return false
  }
  try { await loadModel() } catch {
    if (my === run) { closeEar(); set({ error: 'تعذّر تنزيل نموذج التسميع. تأكد من الاتصال والمساحة ثم أعد المحاولة' }) }
    return false
  }
  if (my !== run) return false
  set({ status: 'ready' })
  return true
}
export function closeEar() {
  run++
  hush()
  closeMic?.()
  closeMic = null
  set(idle)
}
// no question: nothing is listened to
export function hush() {
  asked++
  listener?.hold(true)
  listener = null
  if (st.status === 'listening' || st.status === 'done') set({ status: 'ready' })
}

async function pump() {
  if (looking) return
  looking = true
  try { while (listener?.ready && st.status === 'listening') await listener.look() } catch { /* the next piece of sound tries again */ }
  looking = false
}

// listen for these words; `done` is told once, when the last has been said
export async function listenFor({ ask }: Due, done: (slips: Expected[]) => void) {
  if (st.status === 'off' || st.status === 'loading') return
  hush()
  const my = asked
  set({ status: 'listening', said: none, wrong: null, slips: [], error: '' })
  const on = (e: Event) => {
    if (my !== asked) return
    if (e.type === 'right') set({ said: new Set([...st.said, ...e.words]) })
    else if (e.type === 'done') { if (st.wrong && !l.tracker?.wrong) set({ wrong: null }) }
    else if (e.type === 'back') set({ wrong: null })
    else if (e.type === 'mistake' && !e.again) {
      const from = ask.indexOf(e.at)
      set({ wrong: e.at, slips: st.slips.includes(e.at) ? st.slips : [...st.slips, e.at], said: new Set([...st.said].filter(w => ask.indexOf(w) < from)) })
      chime()
      hapticConfirm()
    } else if (e.type === 'finished') {
      l.hold(true)
      set({ status: 'done', wrong: null, said: new Set(ask) })
      done(st.slips)
    }
  }
  const l = new Listener({ read, find, begins, words: () => Promise.resolve(ask) }, on)
  l.checkTajweed = false
  await l.goTo(ask[0])
  if (my === asked) listener = l
}
