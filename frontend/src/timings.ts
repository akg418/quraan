import { audioBridge } from './offline'

// When each word of a verse is recited, from quran.com, for the reciters it has timed (the others get the
// whole verse highlighted). The numbers are its v4 recitation ids.
const RECITATION: Record<string, number> = {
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
export const hasWordSync = (reciterId: string) => reciterId in RECITATION
export const WORD_SYNC_COUNT = Object.keys(RECITATION).length

export type WordSeg = [pos: number, startMs: number, endMs: number]
type Timings = Map<number, WordSeg[]> // verse → its words
const cache = new Map<string, Timings>() // "recitation/surah"
const pending = new Set<string>()

export const wordTimings = (reciter: string, s: number, a: number) => cache.get(`${RECITATION[reciter]}/${s}`)?.get(a)

// In the Android app the timings are also kept on the phone, so downloaded audio lights its words without internet.
const STORE = 'word-timings'
const storeKey = (k: string) => `/word-timings/${k}`
const keep = () => !!audioBridge && 'caches' in window
async function stored(k: string): Promise<Timings | null> {
  if (!keep()) return null
  const r = await (await caches.open(STORE)).match(storeKey(k))
  return r ? new Map(await r.json() as [number, WordSeg[]][]) : null
}
const store = async (k: string, t: Timings) => { if (keep()) await (await caches.open(STORE)).put(storeKey(k), new Response(JSON.stringify([...t]))) }

// a whole surah in one request
async function download(k: string): Promise<Timings> {
  const [id, s] = k.split('/')
  const r = await fetch(`https://api.quran.com/api/v4/recitations/${id}/by_chapter/${s}?fields=segments&per_page=300`)
  if (!r.ok) throw new Error(String(r.status))
  const d = await r.json()
  const verses: Timings = new Map()
  for (const f of Array.isArray(d?.audio_files) ? d.audio_files : []) {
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
  if (!verses.size) throw new Error('no timings')
  return verses
}

// Get a surah's timings ready: the copy on the phone at once, and quran.com's when it answers.
export function loadTimings(reciter: string, s: number) {
  if (!hasWordSync(reciter)) return
  const k = `${RECITATION[reciter]}/${s}`
  if (cache.has(k) || pending.has(k)) return
  pending.add(k)
  stored(k).then(t => { if (t && !cache.has(k)) cache.set(k, t) }).catch(() => {})
  download(k).then(t => { cache.set(k, t); return store(k, t) }).catch(() => {}).finally(() => pending.delete(k))
}

// Keep the timings of these surahs on the phone, next to their downloaded audio. Those already kept are skipped,
// so calling it again finishes what a lost connection cut short.
let saving: Promise<void> = Promise.resolve()
export function saveTimings(reciter: string, surahs: Iterable<number>) {
  if (!hasWordSync(reciter) || !keep()) return saving
  const keys = [...new Set(surahs)].map(s => `${RECITATION[reciter]}/${s}`)
  return saving = saving.then(async () => {
    const c = await caches.open(STORE)
    for (const k of keys) try { if (!await c.match(storeKey(k))) await store(k, await download(k)) } catch { /* the surahs after it still have theirs */ }
  }).catch(() => {})
}
