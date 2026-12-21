import { useSyncExternalStore } from 'react'
import type { Division, Surah } from './api'
import { isNetError, showOffline } from './notice'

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
  { id: 'Mustafa_Ismail_48kbps', name: 'مصطفى إسماعيل', alias: ['مصطفى إسماعيل', 'مصطفى اسماعيل', 'إسماعيل', 'اسماعيل'] },
  { id: 'Nasser_Alqatami_128kbps', name: 'ناصر القطامي', alias: ['القطامي', 'قطامي'] },
  { id: 'Fares_Abbad_64kbps', name: 'فارس عباد', alias: ['عباد', 'فارس'] },
  { id: 'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net', name: 'أحمد العجمي', alias: ['العجمي', 'عجمي'] },
  { id: 'Mohammad_al_Tablaway_128kbps', name: 'محمد الطبلاوي', alias: ['الطبلاوي', 'طبلاوي'] },
  { id: 'Hani_Rifai_192kbps', name: 'هاني الرفاعي', alias: ['الرفاعي', 'رفاعي'] },
]

export type VRef = { s: number; a: number }
type State = {
  open: boolean // control bar visible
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
  loopAll: boolean // start over at the end
  error: string
}

const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } }
const persist = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* blocked */ } }

let st: State = {
  open: false, reciter: load('player.reciter', RECITERS[0].id), from: { s: 1, a: 1 }, to: { s: 1, a: 7 },
  cur: null, seek: 0, follow: true, curWord: null, wordSync: load('player.wordSync', false), playing: false, loading: false, repeat: load('player.repeat', 1), loopAll: false, error: '',
}
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const usePlayer = () => useSyncExternalStore(subscribe, () => st)
// For a mushaf page: the recited verse and word only while that verse is on the page (`on`). The word clock
// moves several times a second, and every other page on screen would otherwise be drawn again with it.
const OFF: Pick<State, 'cur' | 'curWord'> = { cur: null, curWord: null }
export const usePlayerOn = (on: (v: VRef) => boolean): Pick<State, 'cur' | 'curWord'> =>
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
const url = (v: VRef, r = st.reciter) => `https://everyayah.com/data/${r}/${file(v)}`
// Our own copy (Cloudflare R2) of one reciter, used when everyayah.com doesn't answer.
const MIRROR = (import.meta.env.VITE_AUDIO_MIRROR as string | undefined)?.replace(/\/$/, '')
const MIRRORED = 'Yasser_Ad-Dussary_128kbps'
let primaryDownUntil = 0 // after a failure, go straight to the mirror for a while
const withBasmala = (v: VRef): VRef => (v.a === 1 && v.s !== 1 && v.s !== 9 ? { s: v.s, a: 0 } : v)

const ar = (n: number) => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[+d])

// Quran.com v4 recitation IDs for word-level timing segments (best-effort; falls back to whole-verse highlight)
const QURAN_RECITER: Record<string, number> = {
  'Abdul_Basit_Mujawwad_128kbps': 1,
  'Abdul_Basit_Murattal_192kbps': 2,
  'Abdurrahmaan_As-Sudais_192kbps': 3,
  'Abu_Bakr_Ash-Shaatree_128kbps': 4,
  'Hani_Rifai_192kbps': 5,
  'Husary_128kbps': 6,
  'Alafasy_128kbps': 7,
  'Minshawy_Mujawwad_192kbps': 8,
  'Minshawy_Murattal_128kbps': 9,
  'Saood_ash-Shuraym_128kbps': 10,
  'Mohammad_al_Tablaway_128kbps': 11,
  'Husary_Muallim_128kbps': 12,
}
export const hasWordSync = (reciterId: string) => reciterId in QURAN_RECITER
export const WORD_SYNC_COUNT = Object.keys(QURAN_RECITER).length

type WordSeg = [pos: number, startMs: number, endMs: number]
const segCache = new Map<string, Map<number, WordSeg[]>>() // "reciter:surah" → verse → its words
const segPending = new Set<string>()

// the word timings of the verse's whole surah, in one request
function prefetchSegments(reciter: string, v: VRef) {
  if (!st.wordSync || v.a <= 0) return
  const qid = QURAN_RECITER[reciter]
  if (!qid) return
  const k = `${qid}:${v.s}`
  if (segCache.has(k) || segPending.has(k)) return
  segPending.add(k)
  fetch(`https://api.quran.com/api/v4/recitations/${qid}/by_chapter/${v.s}?fields=segments&per_page=300`)
    .then(r => (r.ok ? r.json() : null))
    .then(d => {
      if (!Array.isArray(d?.audio_files)) return
      const verses = new Map<number, WordSeg[]>()
      for (const f of d.audio_files) {
        const parsed: WordSeg[] = []
        for (const s of Array.isArray(f.segments) ? f.segments : []) {
          if (Array.isArray(s) && s.length >= 3) {
            // quran.com counts a verse's words from 0 (as audio.ts's WORD_FIX already reads them); the page from 1.
            // Read as 1-based, every word lit while the one after it was recited, and the last word never lit.
            const pos = Number(s[0]) + 1
            const startMs = Number(s[s.length - 2])
            const endMs = Number(s[s.length - 1])
            if (pos > 0 && Number.isFinite(startMs) && Number.isFinite(endMs)) parsed.push([pos, startMs, endMs])
          }
        }
        if (parsed.length) verses.set(Number(String(f.verse_key).split(':')[1]), parsed)
      }
      if (verses.size) segCache.set(k, verses)
    })
    .catch(() => {})
    .finally(() => segPending.delete(k))
}

function wordAtMs(reciter: string, v: VRef, ms: number): number | null {
  if (!st.wordSync || v.a <= 0) return null
  const qid = QURAN_RECITER[reciter]
  if (!qid) return null
  const segs = segCache.get(`${qid}:${v.s}`)?.get(v.a)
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
// verse is scheduled on the audio clock to start a few ms before the current one ends, with short
// fades, so there is no gap or click between files.
const OVERLAP = 0.04 // seconds the next verse starts before the current ends
const FADE = 0.03
type Clip = { buf: AudioBuffer; off: number; dur: number }
type Item = { v: VRef; rep: number; start: number; end: number; off: number; src: AudioBufferSourceNode }

let ctx: AudioContext | null = null
const ac = () => (ctx ??= new AudioContext())
const clips = new Map<string, Promise<Clip>>()
let items: Item[] = []
let gen = 0 // bumps on every restart/stop; stale async work checks it and bails
let pending = false // the following verse is being fetched/scheduled
let ticker = 0

function trim(buf: AudioBuffer): Clip {
  const d = buf.getChannelData(0), sr = buf.sampleRate, thr = 0.004
  let i = 0, j = d.length - 1
  while (i < d.length && Math.abs(d[i]) < thr) i++
  while (j > i && Math.abs(d[j]) < thr) j--
  const off = Math.max(0, i / sr - 0.02)
  const end = Math.min(buf.duration, j / sr + 0.12) // keep a breath of the natural pause
  return { buf, off, dur: Math.max(0.05, end - off) }
}
// fetch that gives up if the server hasn't started answering within `ms`
async function fetchSoon(u: string, ms: number) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(u, { signal: ctl.signal })
    clearTimeout(t)
    if (!r.ok) throw new Error(String(r.status))
    return await r.arrayBuffer()
  } finally { clearTimeout(t) }
}
const otherVoice = new Set<string>() // files the mirror answered with its own reciter: said when they play
async function fetchVerse(v: VRef): Promise<ArrayBuffer> {
  if (!MIRROR || Date.now() > primaryDownUntil) {
    try { return await fetchSoon(url(v), 6000) } catch (e) { if (!MIRROR) throw e; primaryDownUntil = Date.now() + 5 * 60_000 }
  }
  const b = await fetchSoon(`${MIRROR}/${MIRRORED}/${file(v)}`, 15000)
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
  prefetchSegments(st.reciter, v)
}
function clip(v: VRef): Promise<Clip> {
  const u = url(v)
  let c = clips.get(u)
  if (!c) {
    c = bytes(v).then(b => { early.delete(u); return ac().decodeAudioData(b) }).then(trim)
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
async function schedule(v: VRef, rep: number, when: number, g: number) {
  prefetchSegments(st.reciter, v)
  const c = await clip(v)
  if (g !== gen) return
  if (otherVoice.has(url(v)) && !st.error) set({ error: 'الخادم لا يستجيب حاليًا، المتاح الآن صوت الدوسري فقط' })
  const x = ac(), t = Math.max(when, x.currentTime + 0.01)
  const src = x.createBufferSource(), gain = x.createGain()
  src.buffer = c.buf
  src.connect(gain).connect(x.destination)
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(1, t + FADE)
  gain.gain.setValueAtTime(1, t + c.dur - FADE)
  gain.gain.linearRampToValueAtTime(0, t + c.dur)
  src.start(t, c.off, c.dur)
  items.push({ v, rep, start: t, end: t + c.dur, off: c.off, src })
  const f = following(v, rep)
  if (f) {
    prefetchSegments(st.reciter, f.v)
    clip(f.v).then(() => { if (g === gen) fetchAhead(f) }).catch(() => {}) // decode the next one while this plays
  }
}
function tick() {
  if (!ctx) return
  const now = ctx.currentTime, g = gen
  items = items.filter(it => it.end > now - 1)
  const curIt = [...items].reverse().find(it => it.start <= now + 0.005)
  if (curIt) {
    const ms = (curIt.off + Math.max(0, now - curIt.start)) * 1000
    const nextWord = wordAtMs(st.reciter, curIt.v, ms)
    const verseChanged = !st.cur || cmp(curIt.v, st.cur) !== 0
    if (verseChanged || nextWord !== st.curWord) {
      set({ ...(verseChanged ? { cur: curIt.v } : {}), curWord: nextWord })
    }
  }
  const last = items.at(-1)
  if (st.playing && last && !pending && last.start <= now) { // the last scheduled clip is playing → queue its follower
    const f = following(last.v, last.rep)
    if (f) { pending = true; schedule(f.v, f.rep, last.end - OVERLAP, g).catch(() => g === gen && set({ error: 'تعذّر تحميل الآية التالية' })).finally(() => { if (g === gen) pending = false }) }
    else if (now >= last.end) { set({ playing: false, loading: false, curWord: null }); clearInterval(ticker) }
  }
  const waiting = st.playing && (!last || now >= last.end)
  if (waiting !== st.loading) set({ loading: waiting })
}
function halt() {
  gen++
  pending = false
  items.forEach(it => { try { it.src.stop() } catch { /* not started */ } })
  items = []
}
function start(v: VRef) {
  halt()
  warmed = ''
  const g = gen
  set({ cur: v, seek: st.seek + 1, follow: true, curWord: null, playing: true, loading: true, error: '' })
  const x = ac()
  x.resume()
  clearInterval(ticker)
  ticker = window.setInterval(tick, 40)
  pending = true
  schedule(withBasmala(v), 0, x.currentTime + 0.05, g)
    .catch(e => {
      if (g !== gen) return
      const net = isNetError(e)
      set({ playing: false, loading: false, error: net ? 'لا يوجد اتصال بالإنترنت' : 'هذا الملف غير متاح لهذا القارئ' })
      if (net) showOffline('recite')
    })
    .finally(() => { if (g === gen) pending = false })
}

// ---- controls ----
export const openPlayer = (open = true) => set({ open })
export function setRange(from: VRef, to: VRef) {
  if (cmp(from, to) > 0) [from, to] = [to, from]
  set({ from, to })
}
export function setReciter(id: string) {
  persist('player.reciter', id)
  set({ reciter: id })
  if (st.cur && st.playing) start(st.cur) // restart the verse in the new voice
}
export const setRepeat = (n: number) => { persist('player.repeat', n); set({ repeat: n }) }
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
export function toggle() {
  if (st.playing) { ctx?.suspend(); set({ playing: false, loading: false }) }
  else if (st.cur && items.length && ctx) { ctx.resume(); set({ playing: true, seek: st.seek + 1, follow: true }) } // resume exactly where it paused
  else play()
}
// on: bring the verse being recited back on screen and keep up with it
export const setFollow = (on: boolean) => { if (on) set({ follow: true, seek: st.seek + 1 }); else if (st.follow) set({ follow: false }) }
// the verse about to be recited and the seconds left until it starts (null: nothing follows)
export function upcoming(): { v: VRef; left: number } | null {
  const now = ctx?.currentTime ?? 0
  const it = [...items].reverse().find(x => x.start <= now)
  const f = st.playing && it ? following(it.v, it.rep) : null
  return f && it ? { v: f.v, left: it.end - OVERLAP - now } : null
}
// how far into the verse the recitation is, 0..1 (null: nothing is sounding)
export function verseProgress(): number | null {
  const now = ctx?.currentTime ?? 0
  const it = [...items].reverse().find(x => x.start <= now)
  return st.playing && it && now < it.end ? (now - it.start) / (it.end - it.start) : null
}
export function stop() { halt(); clearInterval(ticker); set({ playing: false, loading: false, cur: null, curWord: null }) }
export function skip(dir: 1 | -1) {
  const base = st.cur ?? st.from
  const n = dir > 0 ? nextRef(base) : prevRef(base)
  if (n) { if (cmp(n, st.from) < 0) set({ from: n }); if (cmp(n, st.to) > 0) set({ to: n }); start(n) }
}
// continue a recitation that was paused for a tapped word
export const resumeRecitation = () => { if (!st.playing && st.cur && items.length && ctx) { ctx.resume(); set({ playing: true }) } }
export const pauseRecitation = () => { if (st.playing) { ctx?.suspend(); set({ playing: false, loading: false }) } }

// ---- spoken-style command: "شغل الدوسري سورة البقرة من آية ١ لآية ٥" ----
// Tolerant: any word order, Arabic or Latin digits, typos in surah/reciter names, "2:255",
// surah by number, a whole juz, "لآخر السورة", number words, and "كرر ٣ مرات".
let juzList: Division[] = []
export const setJuz = (j: Division[]) => { juzList = j }

const fold = (t: string) => t.toLowerCase().replace(/[ً-ْٰـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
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
const TENS: Record<string, number> = { عشره: 10, عشر: 10, العاشر: 10, العاشره: 10, عشرين: 20, العشرين: 20, تلاتين: 30, ثلاثين: 30, الثلاثين: 30, التلاتين: 30 }
function numberWords(t: string) {
  const w = t.split(/\s+/), out: string[] = []
  for (let i = 0; i < w.length; i++) {
    const u = w[i] === 'اول' ? 0 : unitOf.get(w[i]), nx = w[i + 1], nx2 = w[i + 2] // "اول" stays a word ("أول ١٠ آيات")
    if (u && nx && /^(عشر|عشره|عشرة)$/.test(nx)) { out.push(String(10 + u)); i++; continue } // الحادي عشر → 11
    if (u && nx === 'و' && nx2 && TENS[nx2] >= 20) { out.push(String(TENS[nx2] + u)); i += 2; continue } // الحادي و العشرين
    if (u && nx && /^و/.test(nx) && TENS[nx.slice(1)] >= 20) { out.push(String(TENS[nx.slice(1)] + u)); i++; continue } // خمسه وعشرين
    if (u) { out.push(String(u)); continue }
    if (TENS[w[i]]) { out.push(String(TENS[w[i]])); continue }
    out.push(w[i])
  }
  return out.join(' ')
}

const END = -1 // "آخر"
// words that are never surah names (they'd otherwise fuzzy-match one: الى ≈ الأعلى)
const STOP = new Set(['الي', 'الا', 'حتي', 'لحد', 'لغايه', 'لغايت', 'من', 'في', 'ايه', 'الايه', 'ايات', 'الايات', 'سوره', 'شغل', 'شغلي', 'تشغلي', 'شغلها', 'بصوت', 'صوت', 'الشيخ', 'للشيخ', 'كرر', 'لي', 'عن', 'علي', 'مع',
  'بعد', 'قبل', 'لايه', 'للايه', 'اسمع', 'اسمعني', 'عاوز', 'عايز', 'اريد', 'ممكن', 'كمان', 'تاني', 'هات', 'play', 'من', 'to', 'from', 'ayah', 'ayat', 'verse', 'verses', 'by', 'recite', 'the', 'and', 'و', 'كل', 'القارئ', 'قارئ', 'ل', 'لـ', 'الجزء', 'جزء'])
// surah names in common use besides the mushaf heading (folded; multi-word allowed)
const SURAH_ALIAS: Record<string, number> = {
  'ن': 68, 'تبارك': 67, 'عم': 78, 'الحمد': 1, 'ام الكتاب': 1, 'السبع المثاني': 1, 'الدهر': 76, 'هل اتي': 76, 'المومن': 40, 'حم السجده': 41, 'السجده': 32, 'بني اسرائيل': 17, 'سبحان': 17,
  'براءه': 9, 'براه': 9, 'ياسين': 36, 'سبح': 87, 'سبح اسم ربك': 87, 'الانشراح': 94, 'انشراح': 94, 'الم نشرح': 94, 'اقرا': 96, 'اقرا باسم ربك': 96, 'تبت': 111, 'تبت يدا': 111, 'اللهب': 111, 'ابي لهب': 111,
  'قل هو الله احد': 112, 'التوحيد': 112, 'قل اعوذ برب الفلق': 113, 'قل اعوذ برب الناس': 114, 'قل يا ايها الكافرون': 109, 'الم تر كيف': 105, 'لايلاف': 106, 'لايلاف قريش': 106, 'ارايت': 107,
  'الملائكه': 35, 'المضاجع': 32, 'الاخلاص': 112, 'النعم': 16, 'الواقعه': 56, 'الحجر': 15,
}
const ALIAS: Record<string, number> = Object.fromEntries(Object.entries(SURAH_ALIAS).map(([k, v]) => [fold(k), v]))
// passages with their own names
const PASSAGES: [RegExp, VRef, VRef][] = [
  [/ايه ال?كرسي/, { s: 2, a: 255 }, { s: 2, a: 255 }],
  [/(خواتيم|خواتم|اواخر|خاتمه|اخر ايتين( من)?)( سوره)? ال?بقره/, { s: 2, a: 285 }, { s: 2, a: 286 }],
  [/ال?معوذتين|ال?معوذتان/, { s: 113, a: 1 }, { s: 114, a: 6 }],
  [/ال?معوذات/, { s: 112, a: 1 }, { s: 114, a: 6 }],
]
const JUZ_NAMES: Record<string, number> = { 'عم': 30, 'تبارك': 29, 'قد سمع': 28, 'الذاريات': 27, 'الاحقاف': 26, 'الم': 1 }

export type Parsed = { from: VRef; to: VRef; reciter?: string; repeat?: number; loop?: boolean } | { error: string }
export function parseCommand(text: string): Parsed {
  if (!surahs.length) return { error: 'جارٍ تحميل أسماء السور، يرجى المحاولة بعد قليل' }
  let t = ' ' + numberWords(fold(text).replace(/[،,.؟?!()«»"'']/g, ' ').replace(/\s+/g, ' ').trim()) + ' '
  t = t.replace(/ (ال)?سور[ةهت]? /g, ' سوره ').replace(/ surah? | sura | soorah? /g, ' سوره ').replace(/ رقم | no\.? | number /g, ' ')
  t = t.replace(/(\d+)\s*[:：]\s*(\d+)/g, ' سوره $1 $2 ') // 2:255
  t = t.replace(/(\d+)\s*[-–]\s*(\d+)/g, ' $1 لحد $2 ') // 1-5
  t = t.replace(/([^\d\s])(\d)/g, '$1 $2').replace(/(\d)([^\d\s])/g, '$1 $2') // "لايه٥" → "لايه ٥"

  let repeat: number | undefined, loop: boolean | undefined
  t = t.replace(/(?:كرر\S*\s+)?(?:كل\s+ايه\s+)?(\d+)\s+(?:مرات|مره|times?|x)(?=\s)/, (_, n) => { repeat = Math.min(20, Math.max(1, +n)); return ' ' })
  t = t.replace(/\s[x×]\s*(\d+)(?=\s)/, (_, n) => { repeat = Math.min(20, Math.max(1, +n)); return ' ' }) // x3
  t = t.replace(/(?:كرر\S*\s+)?(?:كل\s+ايه\s+)?مرتين/, () => { repeat = 2; return ' ' })
  if (/علي طول|بدون توقف|كرر المدي|اعاده المدي|loop|repeat all|على طول/.test(t)) loop = true

  // "أول ١٠ آيات" / "آخر ١٠ آيات" of a surah
  let firstN = 0, lastN = 0
  t = t.replace(/(?:^|\s)(اول|اخر|اواخر|first|last)\s+(\d+)\s+(?:ايات|ايه|اية|verses|ayat|ayahs)?/, (_, w, n) => { if (/اول|first/.test(w)) firstN = +n; else lastN = +n; return ' ' })

  // reciter: alias or full name as a substring (longest wins), else a fuzzy single word that isn't a surah name
  let reciter: string | undefined, best = 0
  const recAliases = (r: Reciter) => [...r.alias, r.name.replace(/\s*\(.*\)/, ''), ...(LATIN[r.id] ?? [])].map(fold)
  for (const r of RECITERS) for (const f of recAliases(r)) if (f.length > best && t.includes(f)) { best = f.length; reciter = r.id }
  if (reciter) for (const f of recAliases(RECITERS.find(x => x.id === reciter)!).sort((x, y) => y.length - x.length)) t = t.split(f).join(' ')
  // named passages
  for (const [re, from, to] of PASSAGES) if (re.test(t)) return finish({ from, to })
  const names = surahs.map(x => ({ id: x.id, n: stripAl(fold(x.name).replace(/^ال\s*/, '')).trim(), en: stripAl(fold(x.nameSimple).replace(/['’]/g, '')).replace(/[-\s]/g, '') }))
  const isSurahWord = (w: string) => names.some(n => n.n === stripAl(w)) || w in ALIAS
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
    if (/^(ال)?جزء$|^juz$|^para$/.test(w)) { // juz by number or name
      const nx = words[i + 1] ?? '', two = `${words[i + 1]} ${words[i + 2]}`
      const n = /^\d+$/.test(nx) ? +nx : JUZ_NAMES[two] ?? JUZ_NAMES[nx] ?? JUZ_NAMES[stripAl(nx)]
      if (n >= 1 && n <= 30) { juz = n; i += JUZ_NAMES[two] ? 2 : 1; continue }
    }
    // multi-word aliases first (longest), then names
    let ali = 0, len = 0
    for (let L = 5; L >= 1 && !ali; L--) { const k = words.slice(i, i + L).join(' '); if (ALIAS[k] && (L > 1 || w.length > 1 || afterSurah)) { ali = ALIAS[k]; len = L } }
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
  if (!ments.length && reciter) return finish({ from: st.cur ?? st.from, to: st.to }) // just a voice: keep the current range
  if (!ments.length) return { error: 'لم يُعثر على اسم سورة. أمثلة: «الدوسري البقرة من ١ إلى ٥» · «٢:٢٥٥» · «جزء عم بصوت المنشاوي» · «آخر ١٠ آيات من الكهف» · «الملك كرر ٣ مرات»' }

  const numsAfter = (i: number, until: number) => toks.slice(i + 1, until).filter(x => x.k === 'num').map(x => (x as { n: number }).n)
  const fix = (s: number, a: number) => (a === END ? count(s) : a)
  const m1 = ments[0], m2 = ments.length > 1 ? ments[ments.length - 1] : undefined // several names: first → last
  if (firstN || lastN) {
    const s0 = m1.x.s, c = count(s0), n = Math.min(c, firstN || lastN)
    return finish(firstN ? { from: { s: s0, a: 1 }, to: { s: s0, a: n } } : { from: { s: s0, a: c - n + 1 }, to: { s: s0, a: c } })
  }
  if (m2) {
    return finish({ from: { s: m1.x.s, a: fix(m1.x.s, numsAfter(m1.i, m2.i)[0] ?? 1) }, to: { s: m2.x.s, a: fix(m2.x.s, numsAfter(m2.i, toks.length)[0] ?? END) } })
  }
  const s0 = m1.x.s
  const ns = [...numsAfter(-1, m1.i), ...numsAfter(m1.i, toks.length)] // numbers before or after the name
  const saidFrom = toks.some(x => x.k === 'from')
  return finish({ from: { s: s0, a: fix(s0, ns[0] ?? 1) }, to: { s: s0, a: fix(s0, ns[1] ?? (ns.length && !saidFrom ? ns[0] : END)) } })

  function finish({ from, to }: { from: VRef; to: VRef }): Parsed {
    const bad = [from, to].find(v => v.a < 1 || v.a > count(v.s))
    if (bad) return { error: `سورة ${surahs[bad.s - 1]?.name} فيها ${ar(count(bad.s))} آية بس` }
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
  'Muhammad_Ayyoub_128kbps': ['ayyoub', 'ayoub', 'ayyub'], 'Mustafa_Ismail_48kbps': ['mustafa ismail', 'ismail'],
}
