import { useSyncExternalStore } from 'react'
import { APP_BUILD, IN_APP } from '../app'
import { key, reveal, setFrom, setTest } from '../hifz'
import { openPlayer, stop as stopPlayer } from '../player'
import { hapticConfirm } from '../haptics'
import { fold } from './fold'
import { Listener, type Event, type Hit } from './listen'
import { openMic } from './mic'
import { openers } from './openers'
import type { Expected } from './track'
import type { FromWorker, ToWorker } from './worker'

// Recitation by voice (beta): press the microphone, recite from anywhere; the verse is found and followed word by
// word, the text can stay hidden until it is said, and a wrong or missed word stops you. Speech never leaves the device.
export const MODEL_MB = 174
export type Stop = { at: Expected; kind: 'skip' | 'word' | 'extra' | 'verse'; heard?: Hit }
type State = {
  status: 'off' | 'intro' | 'loading' | 'finding' | 'following' | 'finished'
  got: number // bytes of the model downloaded; 0 when it only has to be opened
  error: string
  hide: boolean // the words ahead stay covered until they are said
  said: Expected | null // the last word recited rightly
  next: Expected | null
  wrong: Stop | null
  hits: Hit[] // several verses begin with what was heard: the reader picks
  mistakes: number
  unsure: boolean // what was heard is neither the words due nor a verse that could be found
  right: boolean // a slip has just been corrected
}
const idle: State = { status: 'off', got: 0, error: '', hide: false, said: null, next: null, wrong: null, hits: [], mistakes: 0, unsure: false, right: false }
let st = idle
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const getVoice = () => st
export const useVoice = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)

// what is being heard, apart from the rest: it changes about every second, and the page need not be drawn again for it
let heard = ''
const heardSubs = new Set<() => void>()
const setHeard = (x: string) => { if (x !== heard) { heard = x; heardSubs.forEach(f => f()) } }
export const useHeard = () => useSyncExternalStore(f => { heardSubs.add(f); return () => { heardSubs.delete(f) } }, () => heard)

export const VOICE_OLD_APP = IN_APP && (APP_BUILD ?? 0) < 23 // the app before build 23 can't pass the microphone on
const supported = () => !!navigator.mediaDevices?.getUserMedia && typeof WebAssembly === 'object' && typeof AudioWorkletNode === 'function' && 'caches' in window

const HAVE = 'voice.ready'
const have = () => { try { return localStorage.getItem(HAVE) === '1' } catch { return false } }

// ---- the model, loaded once per visit ----
let worker: Worker | null = null, loaded: Promise<void> | null = null, ids = 0
const waiting = new Map<number, (letters: { c: string; t: number }[]) => void>()
function loadModel() {
  return (loaded ??= new Promise<void>((ok, fail) => {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    const dead = (why: string) => { worker?.terminate(); worker = null; loaded = null; waiting.forEach(f => f([])); waiting.clear(); fail(new Error(why)) }
    worker.onerror = e => dead(e.message)
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === 'progress') set({ got: m.got })
      else if (m.type === 'ready') { try { localStorage.setItem(HAVE, '1') } catch { /* blocked */ } ok() }
      else if (m.type === 'failed') dead(m.why)
      else { waiting.get(m.id)?.(m.type === 'letters' ? m.letters : []); waiting.delete(m.id) }
    }
    worker.postMessage({ type: 'load' } satisfies ToWorker)
  }))
}
const read = (wave: Float32Array) => new Promise<{ c: string; t: number }[]>(done => {
  if (!worker) { done([]); return }
  const id = ++ids
  waiting.set(id, done)
  worker.postMessage({ type: 'read', id, wave } satisfies ToWorker, [wave.buffer as ArrayBuffer])
})

const BASMALA = ['بِسْمِ', 'ٱللَّهِ', 'ٱلرَّحْمَـٰنِ', 'ٱلرَّحِيمِ']
async function words(s: number, a: number): Promise<Expected[]> {
  const r = await fetch(`/api/voice/words?s=${s}&a=${a}`)
  if (!r.ok) throw new Error(String(r.status))
  const d: { verses: { s: number; a: number; page: number; w: string[] }[] } = await r.json()
  return d.verses.flatMap(v => [
    // the basmala that opens a surah may be said or left out
    ...(v.a === 1 && v.s !== 1 && v.s !== 9 ? BASMALA.map((t, i) => ({ s: v.s, a: 0, p: i + 1, page: v.page, t, f: fold(t), optional: true })) : []),
    ...v.w.map((t, i) => openers({ s: v.s, a: v.a, p: i + 1, page: v.page, t, f: fold(t) })),
  ])
}
async function find(letters: string): Promise<Hit[]> {
  const r = await fetch(`/api/voice/find?q=${encodeURIComponent(letters)}`)
  if (!r.ok) throw new Error(String(r.status))
  return (await r.json()).hits
}

// ---- listening ----
let listener: Listener | null = null, closeMic: (() => void) | null = null, run = 0
export const speaking = () => listener?.speaking ?? false

// cover everything from this verse on, but what was already said of it
function cover(at: Expected, saidUpTo = 0) {
  setTest(true)
  setFrom({ s: at.s, a: Math.max(1, at.a) })
  reveal(Array.from({ length: saidUpTo }, (_, i) => key(at.s, at.a, i + 1)))
}

function chime() { // a low, short tone: the eyes may be off the screen
  try {
    const c = new AudioContext(), o = c.createOscillator(), g = c.createGain()
    o.frequency.value = 220
    g.gain.setValueAtTime(0.0001, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.28)
    o.connect(g).connect(c.destination)
    o.start(); o.stop(c.currentTime + 0.3)
    o.onended = () => { c.close().catch(() => {}) }
  } catch { /* no sound */ }
}

let rightTimer = 0, chimed = 0
function corrected() {
  set({ right: true })
  clearTimeout(rightTimer)
  rightTimer = window.setTimeout(() => set({ right: false }), 2500)
}

function on(e: Event) {
  if (e.type === 'heard') setHeard(e.text)
  else if (e.type === 'lost') set({ status: 'finding', said: null, next: null, wrong: null, hits: [], unsure: false })
  else if (e.type === 'unsure') set({ unsure: true })
  else if (e.type === 'back') set({ said: null, next: e.at, wrong: null, unsure: false, hits: [] })
  else if (e.type === 'found') {
    setHeard('')
    set({ status: 'following', next: e.at, said: null, wrong: null, hits: [], unsure: false })
    if (st.hide) cover(e.at, e.at.p - 1)
  } else if (e.type === 'done') {
    const last = e.words.at(-1)!, w = st.wrong?.at
    const fixed = !!w && !listener?.tracker?.wrong // words before the one stopped at may be said again on the way to it
    setHeard('')
    set({ said: last, next: e.next, unsure: false, ...(fixed ? { wrong: null } : {}) })
    if (fixed && !e.passed) corrected()
    if (st.hide) reveal(e.words.map(w => key(w.s, w.a, w.p)))
  } else if (e.type === 'mistake') {
    const w = st.wrong?.at, again = !!w && w.s === e.at.s && w.a === e.at.a && w.p === e.at.p
    set({ wrong: { at: e.at, kind: e.kind, heard: e.heard }, mistakes: st.mistakes + (again ? 0 : 1), unsure: false, right: false })
    if (again && Date.now() - chimed < 5000) return // reminded, not nagged
    chimed = Date.now()
    chime()
    hapticConfirm()
  } else if (e.type === 'choose') set({ hits: e.hits })
  else if (e.type === 'finished') set({ status: 'finished', next: null })
}

export function startVoice() {
  if (VOICE_OLD_APP || !have() || !supported()) { set({ ...idle, status: 'intro', error: supported() || VOICE_OLD_APP ? '' : 'هذا المتصفح لا يدعم التسميع بالصوت' }); return }
  beginVoice()
}

export async function beginVoice() {
  const my = ++run
  stopPlayer()
  openPlayer(false)
  set({ ...idle, status: 'loading', hide: st.hide })
  const early: Float32Array[] = [] // said while the model was still opening
  let l: Listener | null = null, looking = false
  const pump = async () => {
    if (looking || !l) return
    looking = true
    try { while (my === run && l.ready && st.status !== 'finished') await l.look() } catch { if (my === run) set({ error: 'انقطع الاتصال، أعد المحاولة' }) }
    looking = false
  }
  try {
    const close = await openMic(x => {
      if (l) { l.push(x); pump() } else { early.push(x); if (early.length > 120) early.shift() }
    })
    if (my !== run) { close(); return }
    closeMic = close
  } catch (e) {
    if (my === run) set({ ...idle, status: 'intro', error: (e as Error).name === 'NotAllowedError' ? 'اسمح باستخدام الميكروفون لهذا الموقع ثم أعد المحاولة' : 'تعذّر فتح الميكروفون' })
    return
  }
  try {
    navigator.storage?.persist?.().catch(() => {}) // ask the browser not to drop the model when space is short
    await loadModel()
  } catch {
    if (my === run) { stopVoice(); set({ status: 'intro', error: 'تعذّر تنزيل نموذج التسميع. تأكد من الاتصال والمساحة ثم أعد المحاولة' }) }
    return
  }
  if (my !== run) return
  l = listener = new Listener({ read, find, words }, e => { if (my === run) on(e) })
  if (have()) early.splice(0).forEach(x => l!.push(x))
  set({ status: 'finding', got: 0 })
  pump()
}

export function stopVoice() {
  run++
  closeMic?.()
  closeMic = listener = null
  if (st.hide) setTest(false)
  clearTimeout(rightTimer)
  setHeard('')
  set(idle)
}

export function setHide(hide: boolean) {
  set({ hide })
  if (!hide) setTest(false)
  else if (st.next) cover(st.next, st.next.p - 1)
}
export const pickVerse = (h: Hit) => { listener?.goTo(h).catch(() => set({ error: 'تعذّر التحميل' })) }
// recite from anywhere again
export function findAgain() { listener?.restart(); setHeard(''); if (st.hide) setTest(false); set({ status: 'finding', wrong: null, said: null, next: null, hits: [], error: '', unsure: false }) }
export const showWord = () => { const w = st.wrong?.at; if (w) reveal([key(w.s, w.a, w.p)]) }
export function passWord() {
  showWord()
  listener?.skip()
  const t = listener?.tracker
  set({ wrong: null, unsure: false, next: t?.words[t.cur] ?? null })
}
