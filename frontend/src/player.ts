import { useSyncExternalStore } from 'react'
import type { Division, Surah } from './api'
import { isOn } from './features'
import { isNetError, showOffline } from './notice'
import { takeSound } from './sound'
import { ISMAIL, OLD_ISMAIL, audioBridge, folderOfFile, reciterBase, versePart, wordCounts } from './offline'
import { JUZ_NAMES, SURAH_ALIAS, foldName } from './surahNames'
import { loadTimings, wordTimings } from './timings'

export { WORD_SYNC_COUNT, hasWordSync } from './timings'

// Verse-by-verse recitation from everyayah.com (one mp3 per ayah, CORS-enabled), played as a queue
// from one verse to another, across surahs if needed. The reader highlights and follows the verse.

export type Reciter = { id: string; name: string; alias: string[] }
export const RECITERS: Reciter[] = [
  { id: 'Alafasy_128kbps', name: 'مشاري العفاسي', alias: ['العفاسي', 'عفاسي', 'مشاري'] },
  { id: 'Yasser_Ad-Dussary_128kbps', name: 'ياسر الدوسري', alias: ['الدوسري', 'دوسري', 'ياسر'] },
  { id: 'Husary_128kbps', name: 'محمود خليل الحصري', alias: ['الحصري', 'حصري'] },
  { id: 'Husary_Muallim_128kbps', name: 'الحصري (المعلّم)', alias: ['الحصري المعلم', 'الحصري معلم', 'حصري معلم', 'المعلم', 'معلم', 'تعليم'] },
  { id: 'Minshawy_Murattal_128kbps', name: 'محمد صديق المنشاوي', alias: ['المنشاوي', 'منشاوي'] },
  { id: 'Minshawy_Mujawwad_192kbps', name: 'المنشاوي (مجوّد)', alias: ['المنشاوي مجود', 'منشاوي مجود'] },
  { id: 'Abdul_Basit_Murattal_192kbps', name: 'عبد الباسط عبد الصمد', alias: ['عبد الباسط', 'عبدالباسط'] },
  { id: 'Abdul_Basit_Mujawwad_128kbps', name: 'عبد الباسط (مجوّد)', alias: ['عبد الباسط مجود', 'عبدالباسط مجود'] },
  { id: 'Abdurrahmaan_As-Sudais_192kbps', name: 'عبد الرحمن السديس', alias: ['السديس', 'سديس'] },
  { id: 'Saood_ash-Shuraym_128kbps', name: 'سعود الشريم', alias: ['الشريم', 'شريم'] },
  { id: 'Maher_AlMuaiqly_64kbps', name: 'ماهر المعيقلي', alias: ['المعيقلي', 'معيقلي', 'ماهر'] },
  { id: 'Ghamadi_40kbps', name: 'سعد الغامدي', alias: ['الغامدي', 'غامدي'] },
  { id: 'Abu_Bakr_Ash-Shaatree_128kbps', name: 'أبو بكر الشاطري', alias: ['الشاطري', 'شاطري'] },
  { id: 'Hudhaify_128kbps', name: 'علي الحذيفي', alias: ['الحذيفي', 'حذيفي'] },
  { id: 'Muhammad_Ayyoub_128kbps', name: 'محمد أيوب', alias: ['أيوب', 'ايوب'] },
  { id: ISMAIL, name: 'مصطفى إسماعيل', alias: ['مصطفى إسماعيل', 'مصطفى اسماعيل', 'إسماعيل', 'اسماعيل'] },
  { id: 'Nasser_Alqatami_128kbps', name: 'ناصر القطامي', alias: ['القطامي', 'قطامي'] },
  { id: 'Fares_Abbad_64kbps', name: 'فارس عباد', alias: ['عباد', 'فارس'] },
  { id: 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net', name: 'أحمد العجمي', alias: ['العجمي', 'عجمي'] },
  { id: 'Mohammad_al_Tablaway_128kbps', name: 'محمد الطبلاوي', alias: ['الطبلاوي', 'طبلاوي'] },
  { id: 'Hani_Rifai_192kbps', name: 'هاني الرفاعي', alias: ['الرفاعي', 'رفاعي'] },
]

export type VRef = { s: number; a: number }
type State = {
  open: boolean // control bar visible
  sheet: boolean // and everything it can do, over the page or beside it
  reciter: string
  from: VRef
  to: VRef
  cur: VRef | null // verse playing (or paused on)
  seek: number // goes up when the reader starts, resumes or skips: the page then goes to the verse
  follow: boolean // the page moves along with the recitation, until the reader moves elsewhere by hand
  curWord: number | null // 1-based word position currently spoken (when wordSync is on and segments are available)
  wordSync: boolean
  playing: boolean
  loading: boolean
  repeat: number // times to play each verse
  breath: number // silence after each verse to say it back, in lengths of that verse (feature: breath)
  sleepAt: number // when to stop, once the verse being recited is over; 0: never (feature: sleep)
  volume: number // how loud, 0..1
  loopAll: boolean // start over at the end
  error: string
}

const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }
const persist = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* blocked */ } }

if (load<string>('player.reciter', '') === OLD_ISMAIL) persist('player.reciter', ISMAIL)

let st: State = {
  open: false, sheet: false, reciter: load('player.reciter', RECITERS[0].id), from: { s: 1, a: 1 }, to: { s: 1, a: 7 },
  cur: null, seek: 0, follow: true, curWord: null, wordSync: load('player.wordSync', true), playing: false, loading: false, repeat: load('player.repeat', 1), breath: load('player.breath', 0), sleepAt: 0, volume: load('player.volume', 1), loopAll: false, error: '',
}
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const usePlayer = () => useSyncExternalStore(subscribe, () => st)
// For a mushaf page: the recited verse and word only while that verse is on the page (`on`). The word clock
// moves several times a second, and every other page on screen would otherwise be drawn again with it.
const OFF: Pick<State, 'cur' | 'curWord' | 'wordSync' | 'reciter'> = { cur: null, curWord: null, wordSync: false, reciter: '' }
export const usePlayerOn = (on: (v: VRef) => boolean): typeof OFF =>
  useSyncExternalStore(subscribe, () => (st.cur && on(st.cur) ? st : OFF))
export const getPlayer = () => st

let surahs: Surah[] = []
export const setSurahs = (s: Surah[]) => { surahs = s }
const count = (s: number) => surahs[s - 1]?.versesCount ?? 0
const cmp = (x: VRef, y: VRef) => x.s - y.s || x.a - y.a
const nextRef = (v: VRef): VRef | null => v.a < count(v.s) ? { s: v.s, a: v.a + 1 } : v.s < 114 ? { s: v.s + 1, a: 1 } : null
const prevRef = (v: VRef): VRef | null => v.a > 1 ? { s: v.s, a: v.a - 1 } : v.s > 1 ? { s: v.s - 1, a: count(v.s - 1) } : null
const pad = (n: number) => String(n).padStart(3, '0')
// a = 0 stands for the basmala recited before a surah (the reciter's Al-Fatiha 1 file)
const file = (v: VRef) => (v.a === 0 ? '001001.mp3' : `${pad(v.s)}${pad(v.a)}.mp3`)
// (Mustafa Ismail's is a part of his surah's file: the mark at the end only tells the verses apart)
const url = (v: VRef, r = st.reciter) => r === ISMAIL ? `${reciterBase(r)}${file(v).slice(0, 3)}.mp3#${v.a || 1}` : `${reciterBase(folderOfFile(r, file(v)))}${file(v)}`
// quran.com's copy of the same files, asked too when everyayah.com is slow to answer. It lacks these reciters.
const copyUrl = (v: VRef) => `https://mirrors.quranicaudio.com/everyayah/${st.reciter}/${file(v)}`
const NOT_COPIED = new Set(['Fares_Abbad_64kbps', 'Nasser_Alqatami_128kbps', 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net'])
// Our own copy (Cloudflare R2) of one reciter, used when neither answers.
const MIRROR = (import.meta.env.VITE_AUDIO_MIRROR as string | undefined)?.replace(/\/$/, '')
const MIRRORED = 'Yasser_Ad-Dussary_128kbps'
let primaryDownUntil = 0 // after a failure, go straight to the mirror for a while
const withBasmala = (v: VRef): VRef => (v.a === 1 && v.s !== 1 && v.s !== 9 ? { s: v.s, a: 0 } : v)

const ar = (n: number) => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[+d])

// the word timings of the verse's surah, for the highlighted word
function prefetchSegments(reciter: string, v: VRef) {
  if (st.wordSync && v.a > 0) loadTimings(reciter, v.s)
}

function wordAtMs(reciter: string, v: VRef, ms: number): number | null {
  if (!st.wordSync || v.a <= 0) return null
  const segs = wordTimings(reciter, v.s, v.a)
  if (!segs || !segs.length) return null
  let hit: number | null = null
  for (const [pos, startMs, endMs] of segs) {
    if (ms >= startMs && ms <= endMs) return pos
    if (ms >= startMs) hit = pos
  }
  return hit
}

// ---- gapless engine (Web Audio) ----
// Each verse is decoded ahead of time, its leading/trailing digital silence is trimmed, and the next
// verse is scheduled on the audio clock so that its voice comes a set moment after the voice before it: no gap or
// click between files, and no verse over the end of another.
const FADE = 0.03
// From the last full sound of a verse to the voice of the next one: a fifth of the time the reciter gives a word, so it is
// short after a fast one and longer after a slow one. A voice that dies away is heard to its end first, and then a quarter
// of that pause.
const pauseOf = (perWord: number) => Math.min(0.35, Math.max(0.14, perWord * 0.2))
// lead, tail: the quiet kept before and after the voice; full: from the last full sound to the end of what is played;
// on: the reciter goes on into the next verse with no pause
type Clip = { buf: AudioBuffer; off: number; dur: number; lead: number; tail: number; full: number; on?: boolean }
type Item = { v: VRef; rep: number; start: number; end: number; next: number; off: number; src: AudioBufferSourceNode } // next: when the voice of the following verse is due

let ctx: AudioContext | null = null
const ac = () => (ctx ??= new AudioContext())
// Opening the phone's sound for the first time holds the whole screen for a quarter of a second, and unpacking a file does
// not need it. So a file made ready before play is pressed is unpacked without it, at the rate nearly every device has.
const unpack = (b: ArrayBuffer) => (ctx ?? new OfflineAudioContext(1, 1, 48000)).decodeAudioData(b)
let opening = 0
// Everything heard passes through here on its way out, to be measured.
let meter: AnalyserNode | null = null
let loud: GainNode | null = null // after the meter, whose bars follow the voice and not the volume
const gainOf = (v: number) => v * v // the ear hears it as even steps
const out = () => {
  if (!meter) { meter = new AnalyserNode(ac(), { fftSize: 1024, smoothingTimeConstant: 0 }); loud = new GainNode(ac(), { gain: gainOf(st.volume) }); meter.connect(loud).connect(ac().destination) }
  return meter
}
const wave = new Float32Array(1024), tones = new Float32Array(512)
const loudest = [0.02, 0.02, 0.02]
// How strong the voice is now, 0..1: its middle tones, all of it, its high tones. Each is measured against its own recent
// loudest, so a quiet recording moves as much as a loud one.
export function soundNow(): number[] {
  if (!meter || !st.playing) return [0, 0, 0]
  meter.getFloatTimeDomainData(wave)
  meter.getFloatFrequencyData(tones)
  const hz = meter.context.sampleRate / meter.fftSize
  const band = (a: number, b: number) => { let x = 0; for (let k = Math.round(a / hz); k <= b / hz; k++) x += 10 ** (tones[k] / 10); return Math.sqrt(x) }
  let sum = 0
  for (const x of wave) sum += x * x
  return [band(700, 1600), Math.sqrt(sum / wave.length), band(1600, 4500)].map((x, i) => {
    loudest[i] = Math.max(x, loudest[i] * 0.9985, 0.004)
    return (x / loudest[i]) ** 0.8
  })
}
const clips = new Map<string, Promise<Clip>>()
let items: Item[] = []
let gen = 0 // bumps on every restart/stop; stale async work checks it and bails
let pending = false // the following verse is being fetched/scheduled
// The following verse could not be had: asked again after a while, longer each time, and at once when the connection is
// back. missing: the server has no such file, so asking again is no use.
const LATE = 'تعذّر التحميل، تُعاد المحاولة' // short: a phone's bar shows it on one line
let tries = 0, retryAt = 0, missing = ''
let finished = false // the range was recited to its end
addEventListener('online', () => { retryAt = 0 })
let ticker = 0

// from, to: the seconds of it the verse is within, when it is not all of it
function trim(buf: AudioBuffer, from = 0, to = buf.duration): Clip {
  to = Math.min(to, buf.duration)
  const sr = buf.sampleRate, d = buf.getChannelData(0).subarray(Math.round(from * sr), Math.round(to * sr)), n = Math.round(sr * 0.01)
  // how strong each 10 ms is
  const s = Array.from({ length: Math.max(1, Math.floor(d.length / n)) }, (_, p) => { let x = 0; for (let k = p * n; k < Math.min(d.length, (p + 1) * n); k += 2) x += d[k] * d[k]; return Math.sqrt(2 * x / n) })
  const loudest = s.reduce((a, b) => Math.max(a, b), 0)
  // The voice is what rises above the hiss of an old recording, taken from its quietest moments; never more than a
  // thirtieth of the loudest, so a soft last letter is still voice, also in a file with no quiet in it at all.
  const hiss = [...s].sort((a, b) => a - b)[Math.floor(s.length / 50)], thr = Math.min(loudest / 30, Math.max(0.003, hiss * 2.5))
  let i = 0, j = s.length
  while (i < j - 1 && s[i] < thr) i++
  while (j > i + 1 && s[j - 1] < thr) j--
  let full = j // a tenth of the loudest
  while (full > i + 1 && s[full - 1] < loudest / 10) full--
  const at = (p: number) => (p === s.length ? to : from + p * n / sr)
  const off = Math.max(from, at(i) - 0.05), end = Math.min(to, at(j) + 0.12) // keep a breath of the natural pause
  return { buf, off, dur: end - off, lead: at(i) - off, tail: end - at(j), full: end - at(full) }
}
// The place between two verses of a surah's file whose time (t) may be a little off: the middle of the nearest real pause,
// far from both voices, for a soft first letter («م») is as low as the quiet. None near, and t is in the voice: the
// reciter joined the two.
function between(buf: AudioBuffer, t: number): { at: number; joined: boolean } {
  const sr = buf.sampleRate, d = buf.getChannelData(0), from = Math.max(0, t - 0.5), n = Math.round(sr * 0.01)
  const s: number[] = []
  for (let p = Math.round(from * sr); p + n <= Math.min(d.length, (t + 0.5) * sr); p += n) { let x = 0; for (let k = p; k < p + n; k++) x += d[k] * d[k]; s.push(Math.sqrt(x / n)) }
  const quiet = Math.max(...s) / 25, here = Math.min(s.length - 1, Math.floor((t - from) * 100))
  let best = 36, at = t, joined = s[here] >= quiet // within 0.35 s
  for (let i = 0; i < s.length; i++) {
    let j = i
    while (j < s.length && s[j] < quiet) j++
    const far = Math.max(0, here - j, i - here)
    if (j - i >= 15 && far < best) { best = far; at = from + (i + j) / 200; joined = false }
    i = j
  }
  return { at, joined }
}
// The seconds a reciter gives a word, over the verses made ready so far; about one until some have been.
const paces = new Map<string, { sec: number; words: number }>()
const paceOf = (id: string) => { const p = paces.get(id); return ((p?.sec ?? 0) + 6) / ((p?.words ?? 0) + 6) }
async function learnPace(id: string, v: VRef, c: Clip) {
  const n = (await wordCounts())[v.s - 1]?.[v.a - 1]
  if (!n || n < 2) return // a single word may be letters drawn out («الٓمٓ»)
  const p = paces.get(id) ?? { sec: 0, words: 0 }
  paces.set(id, { sec: p.sec + c.dur - c.lead - c.tail, words: p.words + n })
}
// from the end of what is played of a verse to the next one's voice
const restOf = (c: Clip) => {
  if (c.on) return 0
  const p = pauseOf(paceOf(st.reciter))
  return Math.max(p - c.full, p / 4 - c.tail)
}
// fetch that gives up if the server hasn't started answering within `ms`
async function answer(u: string, ms: number, ctl = new AbortController(), headers?: HeadersInit) {
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(u, { signal: ctl.signal, headers })
    if (!r.ok) throw new Error(String(r.status))
    return r
  } finally { clearTimeout(t) }
}
const PATIENCE = 2000 // ms everyayah.com has to start answering before the copy is asked as well
let slowUntil = 0 // it was late: for a while both are asked at once
// A verse out of its surah's file. A file on the phone is answered by the app from the byte in the address on (206), or
// whole by an app that does not know it; and so may a server that does not cut files.
async function fetchPart(v: VRef): Promise<ArrayBuffer> {
  const { from, to } = await versePart({ s: v.s, a: v.a }), name = `${pad(v.s)}.mp3`, ctl = new AbortController()
  let onPhone = false
  try { onPhone = !!audioBridge?.have(ISMAIL).includes(`"${name}"`) } catch { /* old app */ }
  const r = onPhone ? await answer(`https://everyayah.com/data/${ISMAIL}/${name}?from=${from}`, 6000, ctl)
    : await answer(reciterBase(ISMAIL) + name, 6000, ctl, { Range: `bytes=${from}-${to}` })
  const part = new Uint8Array(to - from + 1), body = r.body!.getReader()
  let at = r.status === 206 ? 0 : -from // where in the part the next bytes go
  while (at < part.length) {
    const { done, value } = await body.read()
    if (done) break
    if (at + value.length > 0) part.set(value.subarray(Math.max(0, -at), part.length - at), Math.max(0, at))
    at += value.length
  }
  ctl.abort() // the rest of the file is not needed
  if (at < part.length) throw new TypeError('cut short')
  return part.buffer
}
// The verse in the chosen reciter's voice, from whichever server answers first; the other request is dropped.
async function fetchVoice(v: VRef): Promise<ArrayBuffer> {
  if (st.reciter === ISMAIL) return fetchPart(v.a ? v : { s: 1, a: 1 })
  const main = new AbortController(), copy = new AbortController()
  const first = answer(url(v), 6000, main)
  if (NOT_COPIED.has(st.reciter)) return (await first).arrayBuffer()
  const u = copyUrl(v), wait = Date.now() < slowUntil ? 0 : PATIENCE
  let won = false
  const win = (loser: AbortController) => (r: Response) => {
    if (won) throw new Error('late')
    won = true
    loser.abort()
    return r
  }
  const second = new Promise<void>(go => { setTimeout(go, wait); first.catch(() => go()) }).then(() => {
    if (won) throw new Error('not needed')
    return answer(u, 6000 - wait, copy)
  })
  const r = await Promise.any([
    first.then(win(copy)),
    second.then(win(main)).then(r => { slowUntil = Date.now() + 5 * 60_000; return r }),
  ]).catch(() => first) // neither has it: everyayah.com's own error says why
  return r.arrayBuffer()
}
const otherVoice = new Set<string>() // files the mirror answered with its own reciter: said when they play
async function fetchVerse(v: VRef): Promise<ArrayBuffer> {
  let down = false
  if (!MIRROR || Date.now() > primaryDownUntil) {
    try { const b = await fetchVoice(v); otherVoice.delete(url(v)); return b } catch (e) {
      if (!MIRROR) throw e
      down = (e as Error).message !== '404' // one missing file is not an outage
    }
  }
  const b = await (await answer(`${MIRROR}/${MIRRORED}/${file(v)}`, 15000)).arrayBuffer()
  if (down) primaryDownUntil = Date.now() + 5 * 60_000 // the mirror answers, so it is that server and not our connection
  if (st.reciter !== MIRRORED) otherVoice.add(url(v))
  return b
}
// Files fetched before they are needed, not decoded yet: a decoded verse takes many times the memory.
const early = new Map<string, Promise<ArrayBuffer>>()
function bytes(v: VRef) {
  const u = url(v)
  let b = early.get(u)
  if (!b) {
    b = fetchVerse(v)
    b.catch(() => early.delete(u))
    early.set(u, b)
    if (early.size > 6) early.delete(early.keys().next().value!)
  }
  return b
}
const AHEAD = 2 // verses whose files are fetched beyond the next one
function fetchAhead(f: { v: VRef; rep: number }) {
  let n: typeof f | null = f
  for (let i = 0; i < AHEAD && (n = following(n.v, st.repeat)); i++) if (!clips.has(url(n.v))) bytes(n.v).catch(() => {})
}
// The reader may be about to listen from this verse: get it ready (and its word timings) before they press play.
// Decoding takes longer than the download, so it is done here too, but for one verse at a time.
let warmed = ''
export function warm(v: VRef) {
  if (st.playing || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
  const first = withBasmala(v), u = url(first)
  if (!clips.has(u)) {
    clips.delete(warmed) // the last one was not listened to
    warmed = u
    clip(first).catch(() => {})
  }
  // and the sound is opened once what was pressed has come up and is still, so that play answers at once
  if (!ctx) { clearTimeout(opening); opening = window.setTimeout(ac, 1000) }
  prefetchSegments(st.reciter, v)
}
// the menu it was got ready for closed without listening: opening the sound now would hold what opens in its place
export const cool = () => clearTimeout(opening)
function clip(v: VRef): Promise<Clip> {
  const u = url(v)
  let c = clips.get(u)
  if (!c) {
    const id = st.reciter
    c = bytes(v).then(b => { early.delete(u); return unpack(b) }).then(async buf => {
      if (id !== ISMAIL || otherVoice.has(u)) return trim(buf)
      const p = await versePart(v.a ? v : { s: 1, a: 1 })
      const end = p.tight[1] ? between(buf, p.end) : { at: p.end, joined: false }
      return { ...trim(buf, p.tight[0] ? between(buf, p.start).at : p.start, end.at), on: end.joined }
    })
    c.then(x => { if (v.a > 0 && !otherVoice.has(u)) return learnPace(id, v, x) }).catch(() => {}) // without it: the usual pause
    c.catch(() => clips.delete(u))
    clips.set(u, c)
    if (clips.size > 12) clips.delete(clips.keys().next().value!) // small LRU-ish cache
  }
  return c
}
// what plays after (v, rep): the same verse again, the next verse in range, the start (loop), or nothing
function following(v: VRef, rep: number): { v: VRef; rep: number } | null {
  if (rep + 1 < st.repeat && v.a > 0) return { v, rep: rep + 1 }
  if (v.a === 0) return { v: { s: v.s, a: 1 }, rep: 0 } // basmala → the surah's first verse
  const n = nextRef(v)
  if (n && cmp(n, st.to) <= 0) return { v: withBasmala(n), rep: 0 }
  return st.loopAll ? { v: withBasmala(st.from), rep: 0 } : null
}
// the silence before what follows this verse
const gapAfter = (it: Item) => (isOn('breath') && it.v.a > 0 ? st.breath * (it.end - it.start) : 0)
const asleep = () => st.sleepAt > 0 && Date.now() >= st.sleepAt
// voice: when its voice is to be heard
async function schedule(v: VRef, rep: number, voice: number, g: number) {
  prefetchSegments(st.reciter, v)
  const c = await clip(v)
  if (g !== gen) return
  tries = 0
  if (st.error === LATE) set({ error: '' })
  if (otherVoice.has(url(v)) && !st.error) set({ error: 'الخادم لا يستجيب حاليًا، المتاح الآن صوت الدوسري فقط' })
  const x = ac(), t = Math.max(voice - c.lead, x.currentTime + 0.01), end = t + c.dur
  const src = x.createBufferSource(), gain = x.createGain()
  src.buffer = c.buf
  src.connect(gain).connect(out())
  gain.gain.setValueAtTime(0, t)
  // the fades stay in the quiet around the voice; a file cut right at it gets only what stops a click
  gain.gain.linearRampToValueAtTime(1, t + Math.min(FADE, Math.max(0.005, c.lead)))
  gain.gain.setValueAtTime(1, end - Math.min(FADE, Math.max(0.01, c.tail)))
  gain.gain.linearRampToValueAtTime(0, end)
  src.start(t, c.off, c.dur)
  items.push({ v, rep, start: t, end, next: end + restOf(c), off: c.off, src })
  const f = following(v, rep)
  if (f) {
    prefetchSegments(st.reciter, f.v)
    clip(f.v).then(() => { if (g === gen) fetchAhead(f) }).catch(() => {}) // decode the next one while this plays
  }
}
const NO_FILE = 'هذا الملف غير متاح لهذا القارئ'
function tick() {
  if (!ctx) return
  const now = ctx.currentTime, g = gen
  items = items.filter((it, i) => it.end > now - 1 || i >= items.length - 2) // the last ones stay: for what follows, and through a silence
  const curIt = [...items].reverse().find(it => it.start <= now + 0.005)
  if (curIt) {
    const ms = (curIt.off + Math.max(0, now - curIt.start)) * 1000
    const nextWord = wordAtMs(st.reciter, curIt.v, ms)
    const verseChanged = !st.cur || cmp(curIt.v, st.cur) !== 0
    if (verseChanged || nextWord !== st.curWord) {
      set({ ...(verseChanged ? { cur: curIt.v } : {}), curWord: nextWord })
    }
  }
  if (asleep() && items.length > 1 && items.at(-1)!.start > now) items.pop()!.src.stop() // set to come next, and not to be heard
  const last = items.at(-1)
  if (st.playing && last && !pending && last.start <= now) { // the last scheduled clip is playing → queue its follower
    const sleep = asleep(), f = sleep ? null : following(last.v, last.rep)
    if (f && missing !== url(f.v)) {
      if (Date.now() >= retryAt) {
        pending = true
        schedule(f.v, f.rep, last.next + gapAfter(last), g).catch(e => {
          if (g !== gen) return
          if ((e as Error).message === '404' || (e as Error).name === 'EncodingError') missing = url(f.v)
          else retryAt = Date.now() + Math.min(8000, 1000 * 2 ** tries++)
        }).finally(() => { if (g === gen) pending = false })
      }
    } else if (now >= last.end) {
      halt()
      clearInterval(ticker)
      finished = !f && !sleep
      if (sleep) set({ sleepAt: 0 })
      set({ playing: false, loading: false, curWord: null, ...(f ? { cur: f.v, error: NO_FILE } : {}) })
      return
    }
  }
  const waiting = st.playing && (!last || now >= Math.max(last.end, last.next))
  if (waiting !== st.loading) set({ loading: waiting })
  if (waiting && tries && !st.error) set({ error: LATE }) // said only once it is heard: it may yet come in time
}
function halt() {
  gen++
  pending = finished = false
  tries = retryAt = 0
  missing = ''
  if (st.error === LATE) set({ error: '' })
  items.forEach(it => { try { it.src.stop() } catch { /* not started */ } })
  items = []
}
// basmala: false goes straight to a surah's first verse
function start(v: VRef, basmala = true) {
  takeSound()
  halt()
  warmed = ''
  if (asleep()) set({ sleepAt: 0 }) // it passed while paused
  const g = gen
  set({ cur: v, seek: st.seek + 1, follow: true, curWord: null, playing: true, loading: true, error: '' })
  const x = ac()
  x.resume()
  clearInterval(ticker)
  ticker = window.setInterval(tick, 40)
  pending = true
  schedule(basmala ? withBasmala(v) : v, 0, x.currentTime + 0.05, g)
    .catch(e => {
      if (g !== gen) return
      const net = isNetError(e)
      set({ playing: false, loading: false, error: net ? 'لا يوجد اتصال بالإنترنت' : NO_FILE })
      if (net) showOffline('recite')
    })
    .finally(() => { if (g === gen) pending = false })
}

// ---- controls ----
// sheet: whether it opens with everything, to choose what to hear. One already open stays as it is
export const openPlayer = (open = true, sheet = !st.cur) => set({ open, sheet: open && (st.open ? st.sheet : sheet) })
export const openSheet = (sheet: boolean) => set({ sheet })
// beside the page: with nothing being recited, no bar is left behind
export const closeSide = () => set({ sheet: false, open: !!st.cur })
export function setRange(from: VRef, to: VRef) {
  if (cmp(from, to) > 0) [from, to] = [to, from]
  set({ from, to })
}
export function setReciter(id: string) {
  persist('player.reciter', id)
  set({ reciter: id })
  if (st.cur && st.playing) start(st.cur) // restart the verse in the new voice
  else if (st.cur && !finished) halt() // paused: it goes on in the new voice, from the start of the verse
}
export const setRepeat = (n: number) => { persist('player.repeat', n); set({ repeat: n }) }
export const setBreath = (n: number) => { persist('player.breath', n); set({ breath: n }) }
export const setSleep = (minutes: number) => set({ sleepAt: minutes ? Date.now() + minutes * 60_000 : 0 })
export function setVolume(volume: number) {
  persist('player.volume', volume)
  set({ volume })
  loud?.gain.setTargetAtTime(gainOf(volume), ac().currentTime, 0.02)
}
export const toggleLoop = () => set({ loopAll: !st.loopAll })
export function toggleWordSync() {
  const next = !st.wordSync
  persist('player.wordSync', next)
  set({ wordSync: next, curWord: next ? st.curWord : null })
  if (next && st.cur) prefetchSegments(st.reciter, st.cur)
}
export function play(from?: VRef, to?: VRef) {
  if (from) setRange(from, to ?? st.to)
  start(from ? st.from : st.cur && cmp(st.cur, st.from) >= 0 && cmp(st.cur, st.to) <= 0 ? st.cur : st.from)
}
// from this verse of the range on
export const playFrom = (v: VRef) => start(v)
export function toggle() {
  if (st.playing) { ctx?.suspend(); set({ playing: false, loading: false }) }
  else if (st.cur && items.length && ctx) { takeSound(); ctx.resume(); set({ playing: true, sleepAt: asleep() ? 0 : st.sleepAt, seek: st.seek + 1, follow: true }) } // resume exactly where it paused
  else if (finished) start(st.from)
  else play()
}
// on: bring the verse being recited back on screen and keep up with it
export const setFollow = (on: boolean) => { if (on) set({ follow: true, seek: st.seek + 1 }); else if (st.follow) set({ follow: false }) }
// the verse about to be recited and the seconds left until it starts (null: nothing follows)
export function upcoming(): { v: VRef; left: number } | null {
  const now = ctx?.currentTime ?? 0
  const it = [...items].reverse().find(x => x.start <= now)
  const f = st.playing && it ? following(it.v, it.rep) : null
  return f && it ? { v: f.v, left: it.next + gapAfter(it) - now } : null
}
// how far into the verse the recitation is, 0..1 (null: nothing is sounding)
export function verseProgress(): number | null {
  const now = ctx?.currentTime ?? 0
  const it = [...items].reverse().find(x => x.start <= now)
  return st.playing && it && now < Math.max(it.end, it.next) ? Math.min(1, (now - it.start) / (it.end - it.start)) : null
}
export function stop() { halt(); clearInterval(ticker); set({ playing: false, loading: false, cur: null, curWord: null }) }
export function skip(dir: 1 | -1) {
  const base = st.cur ?? st.from
  const n = dir > 0 ? nextRef(base) : prevRef(base)
  if (n) { if (cmp(n, st.from) < 0) set({ from: n }); if (cmp(n, st.to) > 0) set({ to: n }); start(n, dir < 0 || base.a > 0) } // on from the basmala, not to it again
}
// continue a recitation that was paused for a tapped word
export const resumeRecitation = () => { if (!st.playing && st.cur && items.length && ctx) { ctx.resume(); set({ playing: true }) } }
export const pauseRecitation = () => { if (st.playing) { ctx?.suspend(); set({ playing: false, loading: false }) } }

// ---- spoken-style command: "شغل الدوسري سورة البقرة من آية ١ لآية ٥" ----
// Tolerant: any word order, Arabic or Latin digits, typos in surah/reciter names, "2:255",
// surah by number, a whole juz, "لآخر السورة", number words, and "كرر ٣ مرات".
let juzList: Division[] = []
export const setJuz = (j: Division[]) => { juzList = j }

// drop a leading article/particle: البقرة, بالبقرة, للناس (ل+الناس), al-mulk
const stripAl = (w: string) => w.replace(/^لل(?=..)/, '').replace(/^(و|ف|ب|ل)?ال(?=..)/, '').replace(/^(al|an|ar|as|at|ad|ash|az)[-\s]?(?=...)/, '')
function lev(a: string, b: string, max: number) { // banded edit distance, > max → max+1
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]) }
    if (best > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}
const tol = (n: number) => (n >= 7 ? 2 : n >= 4 ? 1 : 0)
const near = (w: string, name: string) => w === name || (tol(name.length) > 0 && lev(w, name, tol(name.length)) <= tol(name.length))

// cardinal / ordinal number words → digits (applied to the folded text before anything else)
const UNITS: [string[], number][] = [
  [['واحد', 'واحده', 'الاول', 'الاولي', 'الحادي', 'اول'], 1], [['اتنين', 'اثنين', 'اثنان', 'تنين', 'الثاني', 'التاني', 'الثانيه', 'التانيه'], 2],
  [['تلاته', 'ثلاثه', 'تلات', 'ثلاث', 'الثالث', 'التالت', 'الثالثه', 'التالته'], 3], [['اربعه', 'اربع', 'الرابع', 'الرابعه'], 4], [['خمسه', 'خمس', 'الخامس', 'الخامسه'], 5],
  [['سته', 'ست', 'السادس', 'السادسه'], 6], [['سبعه', 'سبع', 'السابع', 'السابعه'], 7], [['تمانيه', 'ثمانيه', 'تمن', 'ثمان', 'الثامن', 'التامن', 'الثامنه'], 8],
  [['تسعه', 'تسع', 'التاسع', 'التاسعه'], 9],
]
const unitOf = new Map<string, number>(UNITS.flatMap(([ws, n]) => ws.map(w => [w, n] as [string, number])))
const TENS: Record<string, number> = {
  عشره: 10, عشر: 10, العاشر: 10, العاشره: 10,
  حداشر: 11, اتناشر: 12, تلتاشر: 13, تلاتاشر: 13, اربعتاشر: 14, خمستاشر: 15, ستاشر: 16, سبعتاشر: 17, تمنتاشر: 18, تسعتاشر: 19,
}
for (const [stems, n] of [[['عشر'], 20], [['تلات', 'ثلاث'], 30], [['اربع'], 40], [['خمس'], 50], [['ست'], 60], [['سبع'], 70], [['تمان', 'ثمان'], 80], [['تسع'], 90]] as [string[], number][])
  for (const s of stems) for (const end of ['ين', 'ون']) TENS[s + end] = TENS[`ال${s}${end}`] = n
const HUNDREDS: Record<string, number> = { ميه: 100, مايه: 100, الميه: 100, المايه: 100, ميتين: 200, مايتين: 200, ميتان: 200, مايتان: 200, الميتين: 200, المايتين: 200, تلتميه: 300, تلتمايه: 300, ثلاثميه: 300, ثلاثمايه: 300 }
const isNumber = (x: string) => !!(unitOf.get(x) || TENS[x] || HUNDREDS[x])
function numberWords(t: string) {
  const w = t.replace(/(^|\s)و\s+(\S+)/g, (all, sp, x) => (isNumber(x) ? `${sp}و${x}` : all)).split(/\s+/), out: string[] = []
  const bare = (x = '') => x.replace(/^و(?=..)/, '')
  // the number that begins at word i, and how many words it takes: مائة وخمسة وعشرون, خمسة عشر, الثلاثين
  const at = (i: number): [number, number] => {
    const h = HUNDREDS[w[i]] ?? 0, k = h ? 1 : 0
    const x = h ? bare(w[i + k]) : w[i] ?? '', u = x === 'اول' ? 0 : unitOf.get(x) ?? 0, nx = w[i + k + 1] ?? '' // "اول" stays a word ("أول ١٠ آيات")
    if (u && /^عشره?$/.test(nx)) return [h + 10 + u, k + 2]
    if (u && nx.startsWith('و') && TENS[nx.slice(1)] >= 20) return [h + u + TENS[nx.slice(1)], k + 2]
    if (u) return [h + u, k + 1]
    if (TENS[x]) return [h + TENS[x], k + 1]
    return [h, k]
  }
  for (let i = 0; i < w.length; i++) {
    let [n, len] = at(i), to = ''
    if (!n && /^ل../.test(w[i])) { // "من واحد لعشرة"
      const said = w[i]
      w[i] = said.slice(1).replace(/^ل(?=.)/, 'ال')
      ;[n, len] = at(i)
      if (n) to = 'لحد '
      else w[i] = said
    }
    if (!n) { out.push(w[i]); continue }
    out.push(to + n)
    i += len - 1
  }
  return out.join(' ')
}

const END = -1 // "آخر"
// words that are never surah names (they'd otherwise fuzzy-match one: الى ≈ الأعلى)
const STOP = new Set(['الي', 'الا', 'حتي', 'لحد', 'لغايه', 'لغايت', 'من', 'في', 'ايه', 'الايه', 'ايات', 'الايات', 'سوره', 'شغل', 'شغلي', 'تشغلي', 'شغلها', 'بصوت', 'صوت', 'الشيخ', 'للشيخ', 'كرر', 'لي', 'عن', 'علي', 'مع',
  'بعد', 'قبل', 'لايه', 'للايه', 'اسمع', 'اسمعني', 'عاوز', 'عايز', 'اريد', 'ممكن', 'كمان', 'تاني', 'هات', 'play', 'من', 'to', 'from', 'ayah', 'ayat', 'verse', 'verses', 'by', 'recite', 'the', 'and', 'و', 'كل', 'القارئ', 'قارئ', 'ل', 'لـ', 'الجزء', 'جزء'])
// passages with their own names
const PASSAGES: [RegExp, VRef, VRef][] = [
  [/ايه ال?كرسي/, { s: 2, a: 255 }, { s: 2, a: 255 }],
  [/(خواتيم|خواتم|اواخر|خاتمه|اخر ايتين( من)?)( سوره)? ال?بقره/, { s: 2, a: 285 }, { s: 2, a: 286 }],
  [/ال?معوذتين|ال?معوذتان/, { s: 113, a: 1 }, { s: 114, a: 6 }],
  [/ال?معوذات/, { s: 112, a: 1 }, { s: 114, a: 6 }],
]

export type Parsed = { from: VRef; to: VRef; reciter?: string; repeat?: number; loop?: boolean } | { error: string }
export function parseCommand(text: string): Parsed {
  if (!surahs.length) return { error: 'جارٍ تحميل أسماء السور، يرجى المحاولة بعد قليل' }
  let t = ' ' + numberWords(foldName(text).replace(/[،,.؟?!()«»"'']/g, ' ').replace(/\s+/g, ' ').trim()) + ' '
  t = t.replace(/ (ال)?سور[ةهت]? /g, ' سوره ').replace(/ surah? | sura | soorah? /g, ' سوره ').replace(/ رقم | no\.? | number /g, ' ')
  t = t.replace(/(\d+)\s*[:：]\s*(\d+)/g, ' سوره $1 $2 ') // 2:255
  t = t.replace(/(\d+)\s*[-–]\s*(\d+)/g, ' $1 لحد $2 ') // 1-5
  t = t.replace(/([^\d\s])(\d)/g, '$1 $2').replace(/(\d)([^\d\s])/g, '$1 $2') // "لايه٥" → "لايه ٥"

  let repeat: number | undefined, loop: boolean | undefined
  t = t.replace(/\s[x×]\s*(\d+)(?=\s)/, (_, n) => { repeat = Math.min(20, Math.max(1, +n)); return ' ' }) // x3, before "3 x": in "255 x3" the verse is 255
  t = t.replace(/(?:كرر\S*\s+)?(?:كل\s+ايه\s+)?(\d+)\s+(?:مرات|مره|times?|x|×)(?=\s)/, (_, n) => { repeat = Math.min(20, Math.max(1, +n)); return ' ' })
  t = t.replace(/(?:كرر\S*\s+)?(?:كل\s+ايه\s+)?مرتين/, () => { repeat = 2; return ' ' })
  if (/علي طول|بدون توقف|كرر المدي|اعاده المدي|loop|repeat all|على طول/.test(t)) loop = true

  // "أول ١٠ آيات" / "آخر ١٠ آيات" of a surah
  let firstN = 0, lastN = 0
  if (!/ (الي|الا|حتي|لحد|لغايه|لغايت|to) | (ل|لل)(اخر|ايه)| من (اول|اخر) /.test(t)) t = t.replace(/(\s(?:اول|اخر))\s+(ايه|ايتين)(?=\s)/, (_, w, v) => `${w} ${v === 'ايه' ? 1 : 2} ايات`) // "أول آية من …"
  t = t.replace(/(?:^|\s)(اول|اخر|اواخر|first|last)\s+(\d+)\s+(?:ايات|ايه|اية|verses|ayat|ayahs)?/, (_, w, n) => { if (/اول|first/.test(w)) firstN = +n; else lastN = +n; return ' ' })

  // reciter: alias or full name as a substring (longest wins), else a fuzzy single word that isn't a surah name
  let reciter: string | undefined, best = 0
  const recAliases = (r: Reciter) => [...r.alias, r.name.replace(/\s*\(.*\)/, ''), ...(LATIN[r.id] ?? [])].map(foldName)
  for (const r of RECITERS) for (const f of recAliases(r)) if (f.length > best && t.includes(f)) { best = f.length; reciter = r.id }
  if (reciter) for (const f of recAliases(RECITERS.find(x => x.id === reciter)!).sort((x, y) => y.length - x.length)) t = t.split(f).join(' ')
  // named passages
  for (const [re, from, to] of PASSAGES) if (re.test(t)) return finish({ from, to })
  const names = surahs.map(x => ({ id: x.id, n: stripAl(foldName(x.name).replace(/^ال\s*/, '')).trim(), en: stripAl(foldName(x.nameSimple).replace(/['’]/g, '')).replace(/[-\s]/g, '') }))
  const isSurahWord = (w: string) => names.some(n => n.n === stripAl(w)) || w in SURAH_ALIAS
  let words = t.split(/\s+/).filter(Boolean)
  if (!reciter) {
    outer: for (let i = 0; i < words.length; i++) {
      if (STOP.has(words[i]) || isSurahWord(words[i]) || /^\d+$/.test(words[i])) continue
      for (const r of RECITERS) for (const f0 of recAliases(r)) {
        const f = stripAl(f0), w = stripAl(words[i])
        if (!f.includes(' ') && f.length >= 5 && near(w, f)) { reciter = r.id; words.splice(i, 1); break outer }
      }
    }
  }

  // tokens: surah / juz mentions and numbers, in order
  type Tok = { k: 'surah'; s: number } | { k: 'num'; n: number } | { k: 'from' }
  const toks: Tok[] = []
  let juz = 0
  for (let i = 0; i < words.length; i++) {
    const w = words[i], afterSurah = words[i - 1] === 'سوره'
    if (/^\d+$/.test(w)) { toks.push(afterSurah && +w >= 1 && +w <= 114 ? { k: 'surah', s: +w } : { k: 'num', n: +w }); continue }
    if (/^(ل|لل|ال|و)?(اخر|اخرها|نهايه|نهايت|النهايه|end)$/.test(w)) { toks.push({ k: 'num', n: END }); continue }
    if (w === 'من' || w === 'from') { toks.push({ k: 'from' }); continue }
    if (w === 'اول' && words[i - 1] === 'من') { toks.push({ k: 'num', n: 1 }); continue } // "من أول آية لآخر آية"
    if (/^(ال)?جزء$|^juz$|^para$/.test(w)) { // juz by number or name
      const nx = words[i + 1] ?? '', two = `${words[i + 1]} ${words[i + 2]}`
      const n = /^\d+$/.test(nx) ? +nx : JUZ_NAMES[two] ?? JUZ_NAMES[nx] ?? JUZ_NAMES[stripAl(nx)]
      if (n >= 1 && n <= 30) { juz = n; i += JUZ_NAMES[two] ? 2 : 1; continue }
    }
    // multi-word aliases first (longest), then names
    let ali = 0, len = 0
    for (let L = 5; L >= 1 && !ali; L--) { const k = words.slice(i, i + L).join(' '); if (SURAH_ALIAS[k] && (L > 1 || w.length > 1 || afterSurah)) { ali = SURAH_ALIAS[k]; len = L } }
    if (ali) { toks.push({ k: 'surah', s: ali }); i += len - 1; continue }
    if (STOP.has(w)) continue
    const one = stripAl(w), pair = words[i + 1] ? stripAl(`${w} ${words[i + 1]}`.replace(/^ال\s/, '')) : ''
    const latin = /^[a-z-]+$/.test(w), en = one.replace(/-/g, '')
    let hit: { id: number; len: number } | null = null
    for (const { id, n, en: e } of names) {
      const ok = latin ? en.length >= 3 && near(en, e)
        : n.includes(' ') ? pair === n || (pair && near(pair, n))
        : n.length <= 3 ? one === n && (afterSurah || n.length >= 2)
        : near(one, n)
      if (ok) {
        const exact = latin ? en === e : n === one || n === pair
        if (!hit || exact) hit = { id, len: n.includes(' ') && !latin ? 2 : 1 }
        if (exact) break
      }
    }
    if (!hit && (one === 'عمران' || one === 'العمران')) hit = { id: 3, len: 1 }
    if (hit) { toks.push({ k: 'surah', s: hit.id }); i += hit.len - 1 }
  }

  const ments = toks.map((x, i) => ({ x, i })).filter(o => o.x.k === 'surah') as { x: { s: number }; i: number }[]
  if (!ments.length && juz) {
    const d = juzList[juz - 1]
    if (!d) return { error: 'جارٍ تحميل الأجزاء، يرجى المحاولة مجددًا' }
    return finish({ from: d.first, to: d.last })
  }
  if (!ments.length && reciter) return finish({ from: st.cur ? { ...st.cur, a: Math.max(1, st.cur.a) } /* 0: the basmala before the surah */ : st.from, to: st.to }) // just a voice: keep the current range
  if (!ments.length) return { error: 'لم يُعثر على اسم سورة. أمثلة: «الدوسري البقرة من ١ إلى ٥» · «٢:٢٥٥» · «جزء عم بصوت المنشاوي» · «آخر ١٠ آيات من الكهف» · «الملك كرر ٣ مرات»' }

  const numsAfter = (i: number, until: number) => toks.slice(i + 1, until).filter(x => x.k === 'num').map(x => (x as { n: number }).n)
  const fix = (s: number, a: number) => (a === END ? count(s) : a)
  const m1 = ments[0], m2 = ments.length > 1 ? ments[ments.length - 1] : undefined // several names: first → last
  if (firstN || lastN) {
    const s0 = m1.x.s, c = count(s0), n = Math.min(c, firstN || lastN)
    return finish(firstN ? { from: { s: s0, a: 1 }, to: { s: s0, a: n } } : { from: { s: s0, a: c - n + 1 }, to: { s: s0, a: c } })
  }
  if (m2) {
    return finish({ from: { s: m1.x.s, a: numsAfter(m1.i, m2.i).find(n => n !== END) ?? 1 }, to: { s: m2.x.s, a: fix(m2.x.s, numsAfter(m2.i, toks.length)[0] ?? END) } })
  }
  const s0 = m1.x.s
  const ns = [...numsAfter(-1, m1.i), ...numsAfter(m1.i, toks.length)] // numbers before or after the name
  const saidFrom = toks.some(x => x.k === 'from')
  return finish({ from: { s: s0, a: fix(s0, ns[0] ?? 1) }, to: { s: s0, a: fix(s0, ns[1] ?? (ns.length && !saidFrom ? ns[0] : END)) } })

  function finish({ from, to }: { from: VRef; to: VRef }): Parsed {
    const bad = [from, to].find(v => v.a < 1 || v.a > count(v.s))
    if (bad) return { error: `سورة ${surahs[bad.s - 1]?.name} عدد آياتها ${ar(count(bad.s))} فقط` }
    if (cmp(from, to) > 0) [from, to] = [to, from]
    return { from, to, reciter, repeat, loop }
  }
}

// Latin spellings people type for the reciters
const LATIN: Record<string, string[]> = {
  'Alafasy_128kbps': ['alafasy', 'afasy', 'mishary', 'mishari'], 'Yasser_Ad-Dussary_128kbps': ['dosari', 'dossary', 'dussary', 'yasser'], 'Husary_128kbps': ['husary', 'hussary', 'husari'],
  'Minshawy_Murattal_128kbps': ['minshawi', 'minshawy'], 'Abdul_Basit_Murattal_192kbps': ['abdulbasit', 'abdul basit', 'basit'], 'Abdurrahmaan_As-Sudais_192kbps': ['sudais'],
  'Saood_ash-Shuraym_128kbps': ['shuraim', 'shuraym'], 'Maher_AlMuaiqly_64kbps': ['maher', 'muaiqly', 'muaiqli'], 'Ghamadi_40kbps': ['ghamdi', 'ghamadi'], 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net': ['ajamy', 'ajmi'],
  'Abu_Bakr_Ash-Shaatree_128kbps': ['shatri', 'shaatree'], 'Hudhaify_128kbps': ['hudhaify', 'hudaifi'], 'Nasser_Alqatami_128kbps': ['qatami'], 'Fares_Abbad_64kbps': ['abbad'],
  'Muhammad_Ayyoub_128kbps': ['ayyoub', 'ayoub', 'ayyub'], [ISMAIL]: ['mustafa ismail', 'ismail'],
}
