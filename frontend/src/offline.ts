import { useEffect, useState } from 'react'
import { TOTAL_PAGES, fetchSurahs } from './api'
import { WORD_FIX, fixFile } from './audio'
import { TAFASIR } from './meanings'
import { SURAH_FONT_URL, url as fontUrl } from './qcf'
import { MUSHAFS } from './settings'

// The Android app's "download everything" (MainActivity.Offline): every page font of the printed mushafs and
// every tafsir except al-Muyassar (bundled in the app), kept on the phone for reading without internet.
type Bridge = { check(job: string): string; start(job: string): void; stop(): void; status(): string }
const bridge = (window as unknown as { QuraanOffline?: Bridge }).QuraanOffline
export const CAN_DOWNLOAD = !!bridge

export type OfflineStatus = { running: boolean; done: number; total: number; bytes: number; error: string }

let job: Promise<string> | null = null
const getJob = () => job ??= fetchSurahs().then(surahs => JSON.stringify({
  fonts: [SURAH_FONT_URL, ...MUSHAFS.filter(m => m.id !== 'default').flatMap(m => Array.from({ length: TOTAL_PAGES }, (_, i) => fontUrl(m.id, i + 1)))],
  tafsirs: TAFASIR.filter(t => t.id !== 16).map(t => String(t.id)),
  ayahs: surahs.map(s => s.versesCount),
}))

const parse = (s: string): OfflineStatus => JSON.parse(s)

export function useOfflineDownload() {
  const [st, setSt] = useState<OfflineStatus | null>(null)
  useEffect(() => {
    if (!bridge) return
    let live = true
    getJob().then(j => live && setSt(parse(bridge.check(j)))).catch(() => {})
    const t = setInterval(() => { if (live) setSt(s => (s?.running ? parse(bridge.status()) : s)) }, 700)
    return () => { live = false; clearInterval(t) }
  }, [])
  const start = async () => {
    if (!bridge) return
    bridge.start(await getJob())
    setSt(parse(bridge.status()))
  }
  const stop = () => { bridge?.stop(); }
  return { st, start, stop }
}

// ---------- recitation audio (MainActivity.AudioFiles) ----------
type AudioBridge = {
  enqueue(job: string): void; cancel(key: string): void; clear(key: string): void; jobs(): string
  have(folder: string): string; usage(): string; remove(folder: string, files: string): void
}
export const audioBridge = (window as unknown as { QuraanAudio?: AudioBridge }).QuraanAudio
export type AudioJob = { key: string; title: string; state: 'queued' | 'running' | 'done' | 'error'; done: number; total: number; bytes: number; error: string }
export type Usage = { folders: Record<string, [number, number]>; free: number }

export const WBW = 'wbw' // folder of the word-by-word files
const WBW_BASE = 'https://audio.qurancdn.com/wbw/'
export const reciterBase = (id: string) => `https://everyayah.com/data/${id}/`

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
export const wordBase = (folder: string) => WORD_BASE[folder]
// 001001 is also the basmala the player recites before each surah
export const verseFiles = (vs: V[]) => ['001001.mp3', ...vs.filter(v => v.s !== 1 || v.a !== 1).map(v => `${pad(v.s)}${pad(v.a)}.mp3`)]

// rough sizes for showing before a download: word files average ~58 KB; a recited word lasts ~1 s
// (longer for mujawwad and the teaching recording), at the reciter's bitrate
export const WORD_FILE_BYTES = 58_000
export function recitedBytes(reciter: string, words: number) {
  const kbps = Number(/(\d+)kbps/.exec(reciter)?.[1] ?? 128)
  const sec = /Mujawwad/i.test(reciter) ? 1.9 : /Muallim/i.test(reciter) ? 1.6 : 1
  return words * sec * kbps * 125
}

export const formatBytes = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toFixed(1)} جيجا` : b >= 1e6 ? `${Math.max(1, Math.round(b / 1e6))} ميجا` : `${Math.max(1, Math.round(b / 1e3))} ك.ب`
