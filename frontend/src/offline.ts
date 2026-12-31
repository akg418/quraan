import { useEffect, useState } from 'react'
import { TOTAL_PAGES, fetchSurahs } from './api'
import { APP_BUILD } from './app'
import { WORD_FIX, fixFile } from './audio'
import { TAFASIR } from './meanings'
import { url as fontUrl } from './qcf'
import ismailTimes from './ismailTimes.json?url'
import { MUSHAFS } from './settings'
import { BUNDLED, ONLINE, downloadSurah, keptSurahs } from './tafsirBooks'

// The Android app's "download everything" (MainActivity.Offline): every page font of the printed mushafs and
// every tafsir of quran.com except al-Muyassar (bundled in the app), kept on the phone for reading without internet.
// The other tafsirs are fetched and kept from here (books), surah by surah.
// The 1441 print, al-Mukhtasar and the i'rab are the site's own files, and in the app itself from build 37 on. Build 36
// keeps the print's fonts when it is asked to; the two books are kept from here in every build before 37.
type Bridge = { check(job: string): string; start(job: string): void; stop(): void; status(): string }
const bridge = (window as unknown as { QuraanOffline?: Bridge }).QuraanOffline
export const CAN_DOWNLOAD = !!bridge

export type OfflineStatus = { running: boolean; done: number; total: number; bytes: number; error: string }

export const PACKED = (APP_BUILD ?? 0) > 36 // the 1441 print and the two books are in this build of the app
const BOOKS = [...ONLINE].filter(b => !PACKED || !BUNDLED.has(b))

let job: Promise<string> | null = null
const getJob = () => job ??= fetchSurahs().then(surahs => JSON.stringify({
  fonts: MUSHAFS.filter(m => m.id !== 'm1441' || (!PACKED && (APP_BUILD ?? 0) > 35)).flatMap(m => Array.from({ length: TOTAL_PAGES }, (_, i) => fontUrl(m.id, i + 1))),
  tafsirs: TAFASIR.filter(t => t.id !== 16 && !ONLINE.has(t.id)).map(t => String(t.id)),
  ayahs: surahs.map(s => s.versesCount),
}))

const parse = (s: string): OfflineStatus => JSON.parse(s)

const books: OfflineStatus & { stop: boolean } = { running: false, done: 0, total: BOOKS.length * 114, bytes: 0, error: '', stop: false }
async function getBooks() {
  if (books.running) { books.stop = false; return } // stopped and begun again at once
  Object.assign(books, { running: true, stop: false, error: '', bytes: 0 })
  navigator.storage?.persist?.().catch(() => {}) // so that the phone does not drop them when it is short of room
  const have = await keptSurahs()
  const left = BOOKS.flatMap(b => Array.from({ length: 114 }, (_, i) => [b, i + 1])).filter(([b, s]) => !have.has(`${b}/${s}`))
  books.done = books.total - left.length
  let failed = 0
  const worker = async () => {
    for (let x = left.shift(); x && !books.stop; x = left.shift()) {
      for (let tries = 1; ; tries++) {
        try { books.bytes += await downloadSurah(x[0], x[1]); books.done++; break } catch {
          if (!navigator.onLine) { books.stop = true; books.error = 'offline'; break }
          if (tries === 3 || books.stop) { failed++; break }
          await new Promise(r => setTimeout(r, 1500 * tries))
        }
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  if (failed && !books.stop) books.error = `failed:${failed}`
  books.running = false
}
const both = (a: OfflineStatus): OfflineStatus => ({ running: a.running || books.running, done: a.done + books.done, total: a.total + books.total, bytes: a.bytes + books.bytes, error: a.error || books.error })

export function useOfflineDownload() {
  const [st, setSt] = useState<OfflineStatus | null>(null)
  useEffect(() => {
    if (!bridge) return
    let live = true
    Promise.all([getJob(), keptSurahs()]).then(([j, have]) => {
      if (!books.running) books.done = [...have].filter(k => BOOKS.includes(+k.split('/')[0])).length
      if (live) setSt(both(parse(bridge.check(j))))
    }).catch(() => {})
    const t = setInterval(() => { if (live) setSt(s => (s?.running ? both(parse(bridge.status())) : s)) }, 700)
    return () => { live = false; clearInterval(t) }
  }, [])
  const start = async () => {
    if (!bridge) return
    bridge.start(await getJob())
    void getBooks()
    setSt(both(parse(bridge.status())))
  }
  const stop = () => { bridge?.stop(); books.stop = true }
  return { st, start, stop }
}

// ---------- recitation audio (MainActivity.AudioFiles) ----------
type AudioBridge = {
  enqueue(job: string): void; cancel(key: string): void; clear(key: string): void; jobs(): string
  have(folder: string): string; usage(): string
}
export const audioBridge = (window as unknown as { QuraanAudio?: AudioBridge }).QuraanAudio
export type AudioJob = { key: string; title: string; state: 'queued' | 'running' | 'done' | 'error'; done: number; total: number; bytes: number; error: string }
export type Usage = { folders: Record<string, [number, number]>; free: number }

export const WBW = 'wbw' // folder of the word-by-word files
const WBW_BASE = 'https://audio.qurancdn.com/wbw/'
// Mustafa Ismail's whole murattal is one file a surah (002.mp3): a verse is a part of it. The folder he had before lacked
// surahs 3 to 45; what was downloaded of it is counted with his files on the downloads page.
export const ISMAIL = 'Mustafa_Ismail_Murattal_128kbps', OLD_ISMAIL = 'Mustafa_Ismail_48kbps'
export const reciterBase = (id: string) => (id === ISMAIL ? 'https://cdn.mp3quran.net/audio/mustafa-ismail/r1/' : `https://everyayah.com/data/${id}/`)
// Verses that are cut short in a reciter's folder at everyayah.com, and whole in another copy of the same recording there
const CUT: Record<string, { folder: string; files: string[] }> = {
  'Ahmed_ibn_Ali_al-Ajamy_128kbps_ketaballah.net': { folder: 'ahmed_ibn_ali_al_ajamy_128kbps', files: ['050009.mp3', '050010.mp3'] },
}
export const folderOfFile = (id: string, file: string) => (CUT[id]?.files.includes(file) ? CUT[id].folder : id)
export const reciterFolders = (id: string) => (id === ISMAIL ? [id, OLD_ISMAIL] : CUT[id] ? [id, CUT[id].folder] : [id])

// scripts/fetch-surah-times.mjs: each file's size, the length of the tag before its sound, when the basmala before
// verse 1 ends (0: none), and when its verses begin and end (ms, two numbers a verse)
type Times = { size: number[]; head: number[]; basmala: number[]; times: number[][] }
let ismail: Promise<Times> | null = null
const loadIsmail = () => ismail ??= fetch(ismailTimes).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() }).catch(e => { ismail = null; throw e })
const FRAME = 1152 / 44100, FRAME_BYTES = FRAME * 16000 // of a 128 kbps mp3
// Where a verse is in its surah's file: the bytes to ask for, and its seconds within them. A little of the quiet on each
// side comes too, never more than half of it, so nothing of the next verse is heard; and a few frames before all that,
// which the first one needs to be unpacked. Where two verses are given with hardly any quiet between them (392 places) the
// time may be a little off, inside the voice: `tight` says so of each end, and half a second more comes to find the quiet in.
export async function versePart(v: V) {
  const d = await loadIsmail(), t = d.times[v.s - 1], i = (v.a - 1) * 2, head = d.head[v.s - 1], size = d.size[v.s - 1]
  const quiet = (gap: number) => Math.max(0, Math.min(400, gap / 2))
  const prev = i ? t[i - 1] : d.basmala[v.s - 1] // the end of what is recited before it
  const before = t[i] - prev, after = i + 2 < t.length ? t[i + 2] - t[i + 1] : 800
  const tight = [prev > 0 && before < 300, after < 300]
  const a = (t[i] - quiet(before)) / 1000, b = (t[i + 1] + quiet(after)) / 1000
  const first = Math.max(0, Math.floor((a - (tight[0] ? 0.5 : 0)) / FRAME) - 4)
  return {
    // a few bytes early: one that begins just after a frame's first byte loses the whole frame, and its times are off
    from: head + Math.max(0, Math.round(first * FRAME_BYTES) - 4), to: Math.min(size, head + Math.ceil(((b + (tight[1] ? 0.5 : 0)) / FRAME + 3) * FRAME_BYTES)) - 1,
    start: a - first * FRAME, end: b - first * FRAME, tight,
  }
}

let wc: Promise<number[][]> | null = null
export const wordCounts = () => wc ??= fetch('/api/wordcounts').then(r => { if (!r.ok) throw new Error(); return r.json() }).catch(e => { wc = null; throw e })

const pad = (n: number) => String(n).padStart(3, '0')
export type V = { s: number; a: number }
// every verse from first to last, in order
export function versesBetween(first: V, last: V, counts: number[]): V[] {
  const out: V[] = []
  for (let s = first.s; s <= last.s; s++)
    for (let a = s === first.s ? first.a : 1; a <= (s === last.s ? last.a : counts[s - 1]); a++) out.push({ s, a })
  return out
}
// words in WORD_FIX play from a verse recording instead (their quran.com file is wrong or missing): that recording is
// what is downloaded for them, as "folder/file"
export const wordFiles = (vs: V[], words: number[][]) =>
  [...new Set(vs.flatMap(v => Array.from({ length: words[v.s - 1]?.[v.a - 1] ?? 0 }, (_, i) => {
    const fix = WORD_FIX[`${v.s}:${v.a}:${i + 1}`]
    return fix ? fixFile(fix[0]).join('/') : `${pad(v.s)}_${pad(v.a)}_${pad(i + 1)}.mp3`
  })))]
const WORD_BASE: Record<string, string> = { [WBW]: WBW_BASE }
for (const [path] of Object.values(WORD_FIX)) WORD_BASE[fixFile(path)[0]] = `https://verses.quran.com/${path.slice(0, path.lastIndexOf('/') + 1)}`
export const WORD_FOLDERS = Object.keys(WORD_BASE)
// the folder whose files these go with: the words', or the reciter's
export const mainFolder = (f: string) => (WORD_FOLDERS.includes(f) ? WBW : Object.keys(CUT).find(id => CUT[id].folder === f) ?? (f === OLD_ISMAIL ? ISMAIL : f))
export const wordBase = (folder: string) => WORD_BASE[folder]
export const verseFiles = (id: string, vs: V[]) => id === ISMAIL ? [...new Set(vs.map(v => v.s))].map(s => `${pad(s)}.mp3`) : vs.map(v => {
  const f = `${pad(v.s)}${pad(v.a)}.mp3`, folder = folderOfFile(id, f)
  return folder === id ? f : `${folder}/${f}`
})
// the file of the basmala the player recites before each surah: it comes with any download
export const basmalaFile = (id: string) => (id === ISMAIL ? '001.mp3' : '001001.mp3')

// rough sizes for showing before a download: word files average ~58 KB; a recited word lasts ~1 s
// (longer for mujawwad and the teaching recording), at the reciter's bitrate
export const WORD_FILE_BYTES = 58_000
export function recitedBytes(reciter: string, words: number) {
  const kbps = Number(/(\d+)kbps/.exec(reciter)?.[1] ?? 128)
  const sec = reciter === ISMAIL ? 1.34 : /Mujawwad/i.test(reciter) ? 1.9 : /Muallim/i.test(reciter) ? 1.6 : 1
  return words * sec * kbps * 125
}

export const formatBytes = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} جيجا` : b >= 1e6 ? `${Math.max(1, Math.round(b / 1e6))} ميجا` : `${Math.max(1, Math.round(b / 1e3))} ك.ب`
