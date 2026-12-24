import { useSyncExternalStore } from 'react'
import { HIZB, JUZ, SURAHS, fetchPage, openLayout, type VerseRef } from '../api'
import { APP_BUILD, IN_APP } from '../app'
import { key, reveal, setFrom, setTest } from '../hifz'
import { indexOf, loadCfg, ls, poolOf, type Pool } from '../recitePool'
import { openPlayer, stop as stopPlayer } from '../player'
import { hapticConfirm, hapticTick } from '../haptics'
import { fold } from './fold'
import { Listener, type Event, type Hit, type Start } from './listen'
import type { DecodeOut } from './mel'
import { openMic } from './mic'
import { openers } from './openers'
import type { Expected } from './track'
import { MODEL_SIZE, type FromWorker, type ToWorker } from './worker'

// Recitation by voice (beta): press the microphone, recite from anywhere; the verse is found and followed word by
// word, the text can stay hidden until it is said, and a wrong or missed word stops you. Remarks on vowels and tajweed
// may be wrong: they are advice, never counted as slips. Speech never leaves the device.
export const MODEL_MB = Math.round(MODEL_SIZE / 1e6)
export { MODEL_SIZE }
export type Stop = { at: Expected; kind: 'skip' | 'word' | 'extra' | 'verse'; heard?: Hit }
export type RemarkNote = { at: Expected; kind: 'tashkeel' | 'tajweed'; rule: string; msg: string; id: number }
type State = {
  status: 'off' | 'notice' | 'intro' | 'loading' | 'finding' | 'following' | 'finished'
  got: number // bytes of the model downloaded; 0 when it only has to be opened
  error: string
  hide: boolean // the words ahead stay covered until they are said
  tajweed: boolean // check tashkeel & tajweed rules on confirmed words
  said: Expected | null // the last word recited rightly
  saying: Expected | null // the word begun after it, lit before it is over
  next: Expected | null
  wrong: Stop | null
  remark: RemarkNote | null // latest tashkeel / tajweed remark (non-blocking)
  hits: Start[] // several verses begin with what was heard: the reader picks
  mistakes: number
  unsure: boolean // what was heard is neither the words due nor a verse that could be found
  right: boolean // a slip has just been corrected
  paused: boolean // the microphone is closed, the place kept
  drill: Drill | null
}
// The test: a verse from the chosen scope is shown, or said by the reciter, and they go on from it.
export type Drill = {
  want: number // verses to recite before the next question; 0: as far as they like
  phase: 'loading' | 'say' | 'going' | 'done' // say: waiting for them to choose the verse by reciting it
  ask: (VerseRef & { text: string }) | null // the verse shown
  from: VerseRef | null // the first verse to recite
  to: VerseRef | null // and the last, when their number is set
  said: number // verses of it recited
}
const TAJWEED_KEY = 'voice.tajweed'
const loadTajweed = () => ls.get<boolean>(TAJWEED_KEY, true)
const idle: State = { status: 'off', got: 0, error: '', hide: false, tajweed: loadTajweed(), said: null, saying: null, next: null, wrong: null, remark: null, hits: [], mistakes: 0, unsure: false, right: false, paused: false, drill: null }
let st = idle
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const getVoice = () => st
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useVoice = () => useSyncExternalStore(subscribe, () => st)
// For a mushaf page: what was said, the wrong word and any active tajweed remark only while they are on the page (`on`)
const QUIET: Pick<State, 'said' | 'saying' | 'wrong' | 'remark' | 'hide'> = { said: null, saying: null, wrong: null, remark: null, hide: false }
export const useVoiceOn = (on: (v: VerseRef) => boolean): Pick<State, 'said' | 'saying' | 'wrong' | 'remark' | 'hide'> =>
  useSyncExternalStore(subscribe, () => ((st.said && on(st.said)) || (st.saying && on(st.saying)) || (st.wrong && on(st.wrong.at)) || (st.remark && on(st.remark.at)) ? st : QUIET))


export const VOICE_OLD_APP = IN_APP && (APP_BUILD ?? 0) < 23 // the app before build 23 can't pass the microphone on
const supported = () => !!navigator.mediaDevices?.getUserMedia && typeof WebAssembly === 'object' && typeof AudioWorkletNode === 'function' && 'caches' in window

const HAVE = 'voice.ready.v2'
const have = () => { try { return localStorage.getItem(HAVE) === '1' } catch { return false } }

// ---- the model, loaded once per visit ----
const EMPTY: DecodeOut = { symbols: [], endT: 0 }
let worker: Worker | null = null, loaded: Promise<void> | null = null, ids = 0
const waiting = new Map<number, (out: DecodeOut) => void>()
const ONE_THREAD = 'voice.oneThread' // the threads did not start in this browser: not tried again
function loadModel() {
  return (loaded ??= new Promise<void>((ok, fail) => open(!ls.get<boolean>(ONE_THREAD, false), ok, fail)))
}
function open(threads: boolean, ok: () => void, fail: (e: Error) => void) {
  let slow = 0
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const again = () => { if (!threads) return; clearTimeout(slow); worker?.terminate(); ls.set(ONE_THREAD, true); open(false, ok, fail) }
  const dead = (why: string) => { clearTimeout(slow); worker?.terminate(); worker = null; loaded = null; waiting.forEach(f => f(EMPTY)); waiting.clear(); fail(new Error(why)) }
  worker.onerror = e => dead(e.message)
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data
    if (m.type === 'progress') set({ got: m.got })
    else if (m.type === 'opening') slow = window.setTimeout(again, 25000)
    else if (m.type === 'stuck') again()
    else if (m.type === 'ready') { clearTimeout(slow); try { localStorage.setItem(HAVE, '1') } catch { /* blocked */ } ok() }
    else if (m.type === 'failed') dead(m.why)
    else { waiting.get(m.id)?.(m.type === 'heard' ? m.out : EMPTY); waiting.delete(m.id) }
  }
  worker.postMessage({ type: 'load', threads } satisfies ToWorker)
}
const read = (wave: Float32Array) => new Promise<DecodeOut>(done => {
  if (!worker) { done(EMPTY); return }
  const id = ++ids
  waiting.set(id, done)
  worker.postMessage({ type: 'read', id, wave } satisfies ToWorker, [wave.buffer as ArrayBuffer])
})

const BASMALA = ['بِسْمِ', 'ٱللَّهِ', 'ٱلرَّحْمَـٰنِ', 'ٱلرَّحِيمِ']
type Text = { s: number; a: number; page: number; w: string[] }[]
let lastText: { k: string; p: Promise<Text> } | null = null // a question's text and the words after it are one answer
function textFrom(s: number, a: number): Promise<Text> {
  const k = `${s}:${a}`
  if (lastText?.k === k) return lastText.p
  const p = fetch(`/api/voice/words?s=${s}&a=${a}`).then(async r => { if (!r.ok) throw new Error(String(r.status)); return (await r.json()).verses as Text })
  p.catch(() => { if (lastText?.p === p) lastText = null })
  lastText = { k, p }
  return p
}
async function words(s: number, a: number): Promise<Expected[]> {
  return (await textFrom(s, a)).flatMap(v => [
    // the basmala that opens a surah may be said or left out
    ...(v.a === 1 && v.s !== 1 && v.s !== 9 ? BASMALA.map((t, i) => ({ s: v.s, a: 0, p: i + 1, page: v.page, t, f: fold(t), optional: true })) : []),
    ...v.w.map((t, i) => openers({ s: v.s, a: v.a, p: i + 1, page: v.page, t, f: fold(t) })),
  ])
}
async function search<T>(letters: string, more = ''): Promise<T[]> {
  const r = await fetch(`/api/voice/find?q=${encodeURIComponent(letters)}${more}`)
  if (!r.ok) throw new Error(String(r.status))
  return (await r.json()).hits
}
const find = (letters: string) => search<Hit>(letters), begins = (letters: string) => search<Start>(letters, '&start=1')

// the words of the open page and a little after it, where the reciter most likely is
let around: { page: number; layout: string; w: Promise<Expected[]> } | null = null
function near(): Promise<Expected[]> {
  const page = Number(location.hash.match(/^#\/\w+\/\d+\/(\d+)/)?.[1])
  if (!page) return Promise.resolve([])
  const layout = openLayout()
  if (around?.page !== page || around.layout !== layout) {
    const w = fetchPage(page, layout).then(p => {
      const first = p.lines.flatMap(l => (l.type === 'text' ? l.words : [])).find(x => x.a > 0)
      return first ? words(first.s, first.a) : []
    })
    const mine = around = { page, layout, w }
    w.catch(() => { if (around === mine) around = null })
  }
  return around!.w
}

// ---- listening ----
let listener: Listener | null = null, closeMic: (() => void) | null = null, run = 0, opening = 0
let hear: (x: Float32Array) => void = () => {}
export const speaking = () => listener?.speaking ?? false

// ---- what was recited lately ----
export type Past = VerseRef & { n: number; m: number; at: number } // from this verse, n verses, m slips
const PAST = 'voice.history', PAST_MAX = 30
let past: Past[] = ls.get(PAST, []), now: { p: Past; verses: Set<string> } | null = null
const pastSubs = new Set<() => void>()
const setPast = (x: Past[]) => { past = x; ls.set(PAST, x); pastSubs.forEach(f => f()) }
export const usePast = () => useSyncExternalStore(f => { pastSubs.add(f); return () => { pastSubs.delete(f) } }, () => past)
export const clearPast = () => { now = null; setPast([]) }
const begin = (at: VerseRef) => { now = { p: { s: at.s, a: Math.max(1, at.a), n: 0, m: 0, at: Date.now() }, verses: new Set() } }
function note(slip = false) {
  if (!now) return
  const p = now.p, rest = past.filter(x => x !== p)
  now.p = { ...p, n: now.verses.size, m: p.m + (slip ? 1 : 0) }
  setPast([now.p, ...rest].slice(0, PAST_MAX))
}

// ---- the test ----
const ix = indexOf(SURAHS)
let pool: Pool = [], asked: number[] = [], nextTimer = 0
export const voicePool = (segs = loadCfg().segs): Pool => poolOf(segs, ix, SURAHS, JUZ, HIZB, ix.total - 1)
// a question needs a verse after it inside the scope
const askable = (p: Pool) => p.reduce((n, [lo, hi]) => n + hi - lo, 0)
export const canAsk = (p: Pool) => askable(p) > 0
export function startDrill(p: Pool, want: number, say = false) {
  pool = p
  asked = []
  set({ mistakes: 0, remark: null, drill: { want, phase: 'loading', ask: null, from: null, to: null, said: 0 } })
  if (say) sayVerse()
  else askRandom()
}
export function endDrill() { clearTimeout(nextTimer); set({ drill: null }); if (!st.next) findAgain(); else listener?.hold(st.paused) }
// the reciter says a verse themselves, and goes on from it
export function sayVerse() {
  clearTimeout(nextTimer)
  if (st.drill) set({ drill: { ...st.drill, phase: 'say', ask: null, from: null, to: null, said: 0 } })
  findAgain()
}
export function askRandom() {
  const d = st.drill, size = askable(pool)
  if (!d || !size) return
  clearTimeout(nextTimer)
  let g = 0
  for (let t = 0; t < 30; t++) {
    let k = Math.floor(Math.random() * size)
    for (const [lo, hi] of pool) { if (k < hi - lo) { g = lo + k; break } k -= hi - lo }
    if (!asked.includes(g)) break
  }
  asked = [g, ...asked].slice(0, Math.min(40, size >> 1))
  ask(g)
  resumeVoice()
}
async function ask(g: number) {
  const my = run, mine = g
  asking = g
  listener?.hold(true)
  if (!st.hide) set({ hide: true }) // what comes next must not be read off the page
  set({ drill: { ...st.drill!, phase: 'loading', ask: null, said: 0 }, error: '', wrong: null, remark: null, hits: [], unsure: false })
  const at = ix.ref(g), first = ix.ref(g + 1)
  try {
    const text = (await textFrom(at.s, at.a))[0].w.join(' ')
    if (my !== run || asking !== mine || !st.drill) return
    const end = pool.find(([lo, hi]) => g >= lo && g <= hi)?.[1] ?? g + 1
    round = { ...st.drill, phase: 'going', ask: { ...at, text }, from: first, to: st.drill.want ? ix.ref(Math.min(end, g + st.drill.want)) : null, said: 0 }
    await listener?.goTo({ ...first, p: 1 }, false, at)
    if (st.paused) listener?.hold(true)
  } catch { if (my === run && asking === mine) set({ error: 'تعذّر التحميل، أعد المحاولة' }) }
}
let asking = -1, round: Drill | null = null // the question about to begin, until the listener is at its place
function roundOver() {
  const d = st.drill
  if (!d || d.phase !== 'going' || !d.want || st.wrong) return
  listener?.hold(true)
  set({ drill: { ...d, phase: 'done' } })
  nextTimer = window.setTimeout(() => { if (!st.paused) askRandom() }, 2200) // paused meanwhile: when it is resumed
}
// recite again from a verse of the history
export const reciteFrom = (v: VerseRef) => { endDrill(); set({ mistakes: 0, remark: null }); if (st.paused) resumeVoice(); listener?.goTo({ ...v, p: 1 }).catch(() => set({ error: 'تعذّر التحميل' })) }

// cover everything from this verse on, but what was already said of it
function cover(at: Expected, saidUpTo = 0) {
  setTest(true)
  setFrom({ s: at.s, a: Math.max(1, at.a) })
  reveal(Array.from({ length: saidUpTo }, (_, i) => key(at.s, at.a, i + 1)))
}

function chime(freq = 220, peak = 0.12) { // a low, short tone: the eyes may be off the screen
  try {
    const c = new AudioContext(), o = c.createOscillator(), g = c.createGain()
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, c.currentTime)
    g.gain.exponentialRampToValueAtTime(peak, c.currentTime + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.25)
    o.connect(g).connect(c.destination)
    o.start(); o.stop(c.currentTime + 0.28)
    o.onended = () => { c.close().catch(() => {}) }
  } catch { /* no sound */ }
}

let rightTimer = 0, remarkTimer = 0, chimed = 0, remarkSeq = 0
function corrected() {
  set({ right: true })
  clearTimeout(rightTimer)
  rightTimer = window.setTimeout(() => set({ right: false }), 2500)
}
// Those of one breath come together, and are shown one after the other
type Note = Omit<RemarkNote, 'id'>
let notes: Note[] = []
function showRemark() {
  clearTimeout(remarkTimer)
  const n = notes.shift()
  set({ remark: n ? { ...n, id: ++remarkSeq } : null })
  if (n) remarkTimer = window.setTimeout(showRemark, notes.length ? 4000 : 6500)
}
export const dismissRemark = () => showRemark()

function on(e: Event) {
  if (e.type === 'lost') set({ status: 'finding', said: null, saying: null, next: null, wrong: null, remark: null, hits: [], unsure: false, ...(st.drill ? { drill: { ...st.drill, phase: 'say' as const, ask: null } } : {}) })
  else if (e.type === 'unsure') set({ unsure: true })
  else if (e.type === 'back') set({ said: null, saying: null, next: e.at, wrong: null, remark: null, unsure: false, hits: [] })
  else if (e.type === 'found') {
    begin(e.at)
    if (st.drill) {
      const from = { s: e.at.s, a: Math.max(1, e.at.a) }, want = st.drill.want
      // found by ear: the verse said, then as many after it as were asked for
      set({ drill: round ?? { ...st.drill, phase: 'going', ask: null, from, to: want ? ix.ref(Math.min(ix.total - 1, ix.gi(from.s, from.a) + want)) : null, said: 0 } })
      round = null
    }
    set({ status: 'following', next: e.at, said: null, saying: null, wrong: null, remark: null, hits: [], unsure: false, error: '' })
    if (st.hide) cover(e.at, e.at.p - 1)
  } else if (e.type === 'saying') set({ saying: e.at })
  else if (e.type === 'done') {
    const last = e.words.at(-1)!, w = st.wrong?.at
    const fixed = !!w && !listener?.tracker?.wrong // words before the one stopped at may be said again on the way to it
    const ahead = st.saying && (st.saying.s - last.s || st.saying.a - last.a || st.saying.p - last.p) > 0
    set({ said: last, saying: ahead ? st.saying : null, next: e.next, unsure: false, error: '', ...(fixed ? { wrong: null } : {}) })
    if (fixed) corrected()
    if (st.hide) reveal(e.words.map(w => key(w.s, w.a, w.p)))
    // verses whose last word has now been said
    const ended = e.words.filter((w, i) => { const n = e.words[i + 1] ?? e.next; return !n || n.s !== w.s || n.a !== w.a })
    if (ended.length && now) {
      const first = ix.gi(now.p.s, now.p.a), size = now.verses.size
      ended.forEach(w => { if (ix.gi(w.s, w.a) >= first) now!.verses.add(key(w.s, w.a, 0)) }) // the verse shown may be said too
      if (now.verses.size !== size) {
        note()
        if (st.drill) set({ drill: { ...st.drill, said: now.verses.size } })
      }
      const to = st.drill?.to
      if (to && ended.some(w => ix.gi(w.s, w.a) >= ix.gi(to.s, to.a))) { // its last word is still to be listened to closely
        clearTimeout(nextTimer)
        nextTimer = window.setTimeout(roundOver, 1500)
      }
    }
  } else if (e.type === 'remark') {
    if (st.wrong) return // the stop comes first
    if (!st.remark) notes = []
    notes.push({ at: e.at, kind: e.remark.kind, rule: e.remark.rule, msg: e.remark.msg })
    if (!st.remark) showRemark()
    if (Date.now() - chimed >= 2500) {
      chimed = Date.now()
      chime(330, 0.08) // gentler, higher tone than a hard word stop
      hapticTick()
    }
  } else if (e.type === 'mistake') {
    const w = st.wrong?.at, again = !!w && w.s === e.at.s && w.a === e.at.a && w.p === e.at.p
    if (e.again) { // still stopped
      if (Date.now() - chimed >= 5000) { chimed = Date.now(); chime() }
      return
    }
    clearTimeout(remarkTimer)
    set({ saying: null, wrong: { at: e.at, kind: e.kind, heard: e.heard }, remark: null, mistakes: st.mistakes + (again ? 0 : 1), unsure: false, right: false })
    if (st.hide) showWord() // with the text hidden, a wrong word is uncovered too, in red
    if (!again) note(true)
    if (again && Date.now() - chimed < 5000) return // reminded, not nagged
    chimed = Date.now()
    chime(220, 0.12)
    hapticConfirm()
  } else if (e.type === 'choose') set({ hits: e.hits })
  else if (e.type === 'finished' && st.drill?.phase !== 'done') { listener?.hold(true); set({ status: 'finished', next: null }) }
}

// said once, the first time: what the recitation check can and can't be relied on for
const NOTICE = 'voice.notice'
export function startVoice() {
  try {
    if (!localStorage.getItem(NOTICE)) { localStorage.setItem(NOTICE, '1'); set({ ...idle, tajweed: st.tajweed, status: 'notice' }); return }
  } catch { /* blocked: it can't be known whether it was said */ }
  if (VOICE_OLD_APP || !have() || !supported()) { set({ ...idle, tajweed: st.tajweed, status: 'intro', error: supported() || VOICE_OLD_APP ? '' : 'هذا المتصفح لا يدعم التسميع بالصوت' }); return }
  beginVoice()
}

export async function beginVoice() {
  const my = ++run
  stopPlayer()
  openPlayer(false)
  set({ ...idle, status: 'loading', hide: st.hide, tajweed: st.tajweed })
  const early: Float32Array[] = [] // said while the model was still opening
  let l: Listener | null = null, looking = false
  const pump = async () => {
    if (looking || !l) return
    looking = true
    try { while (my === run && l.ready && st.status !== 'finished') await l.look() } catch { if (my === run) set({ error: 'انقطع الاتصال، أعد المحاولة' }) }
    looking = false
  }
  try {
    hear = x => { if (l) { l.push(x); pump() } else { early.push(x); if (early.length > 120) early.shift() } }
    const close = await openMic(x => hear(x))
    if (my !== run) { close(); return }
    closeMic = close
  } catch (e) {
    if (my === run) set({ ...idle, tajweed: st.tajweed, status: 'intro', error: (e as Error).name === 'NotAllowedError' ? 'اسمح باستخدام الميكروفون لهذا الموقع ثم أعد المحاولة' : 'تعذّر فتح الميكروفون' })
    return
  }
  try {
    // both ready before the first words are heard
    near().catch(() => {})
    for (const f of [begins, find]) f('الحمدللهربالعالمين').catch(() => {})
    navigator.storage?.persist?.().catch(() => {}) // ask the browser not to drop the model when space is short
    await loadModel()
  } catch {
    if (my === run) { stopVoice(); set({ status: 'intro', error: 'تعذّر تنزيل نموذج التسميع. تأكد من الاتصال والمساحة ثم أعد المحاولة' }) }
    return
  }
  if (my !== run) return
  l = listener = new Listener({ read, find, begins, words, near }, e => { if (my === run) on(e) })
  l.checkTajweed = st.tajweed
  if (have()) early.splice(0).forEach(x => l!.push(x))
  set({ status: 'finding', got: 0 })
  pump()
}

// Close the microphone and keep the place; open it again to go on.
export function pauseVoice() {
  if (st.paused || st.status === 'loading') return
  opening++
  closeMic?.()
  closeMic = null
  listener?.hold(true)
  set({ paused: true })
}
export async function resumeVoice() {
  if (!st.paused) return
  const my = run, mine = ++opening
  set({ paused: false, error: '' })
  try {
    const close = await openMic(x => hear(x))
    if (my !== run || mine !== opening) { close(); return }
    closeMic = close
  } catch { if (my === run && mine === opening) set({ paused: true, error: 'تعذّر فتح الميكروفون' }); return }
  if (st.drill?.phase === 'done') askRandom()
  else if (st.drill?.phase !== 'loading') listener?.hold(false)
}

export function stopVoice() {
  run++
  opening++
  clearTimeout(nextTimer)
  clearTimeout(rightTimer)
  clearTimeout(remarkTimer)
  round = now = null
  closeMic?.()
  closeMic = listener = null
  if (st.hide) setTest(false)
  set({ ...idle, tajweed: st.tajweed })
}

export function setHide(hide: boolean) {
  set({ hide })
  if (!hide) setTest(false)
  else if (st.next) cover(st.next, st.next.p - 1)
}
export function setTajweed(tajweed: boolean) {
  ls.set(TAJWEED_KEY, tajweed)
  if (listener) listener.checkTajweed = tajweed
  set({ tajweed, ...(tajweed ? {} : { remark: null }) })
}
export const pickVerse = (h: { s: number; a: number; p: number }) => { listener?.goTo(h).catch(() => set({ error: 'تعذّر التحميل' })) }
// recite from anywhere again
export function findAgain() { listener?.restart(); if (st.hide) setTest(false); set({ status: 'finding', wrong: null, remark: null, said: null, saying: null, next: null, hits: [], error: '', unsure: false }); resumeVoice() }
const showWord = () => { const w = st.wrong?.at; if (w) reveal([key(w.s, w.a, w.p)]) }
export function passWord() {
  showWord()
  listener?.skip()
  const t = listener?.tracker
  const next = t?.words[t.cur] ?? null, to = st.drill?.to
  set({ wrong: null, remark: null, unsure: false, next })
  if (to && (!next || ix.gi(next.s, Math.max(1, next.a)) > ix.gi(to.s, to.a))) roundOver() // it was the last word asked for
}
