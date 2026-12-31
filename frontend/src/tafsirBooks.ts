import { fetchSurahs } from './api'

// The books that are not on quran.com. Each comes from the place whose texts were found under their own verses (all 6,236 of
// each book were compared with the mushaf's words and with the verses around them, 2026-12-28). The places where a source is
// wrong are named here:
// - الجلالين: 29:18 has the text of 29:17, 11:59 that of 11:48, and 55:41 is cut short. Those three come from another copy
// - أيسر التفاسير: 57:26-28 are missing (another copy), and 2:82 is explained with 79-81, not with the verses after it
// - أيسر التفاسير and التحرير explain verses together: tafsirParts.json has the first verse of each group (by surah), and
//   `before`: the verses of التحرير whose first words are explained at the end of the group before, which is shown first
// المختصر and الإعراب الميسّر come with the site and the app, a file for each surah (scripts/fetch-books.mjs).
// What is read of the others is kept on the device, and the Android app's «تنزيل الكل» keeps whole surahs (offline.ts).
export const IRAB = 316 // الإعراب الميسّر: a tab of the tafsir panel
const MUKHTASAR = 2003, JALALAYN = 272, AYSAR = 201, TAHRIR = 184
export const ONLINE = new Set([MUKHTASAR, JALALAYN, AYSAR, TAHRIR, IRAB])
export const BUNDLED = new Set([MUKHTASAR, IRAB])
export type TafsirText = { html: string; verses: string[] }

const REPO = 'spa5k/tafsir_api/6b46e1a603c1c3dda6684a17279a196b6f79d374/tafsir' // one version for good: the groups are those of this one
const FOLDER: Record<number, string> = { [AYSAR]: 'abu-bakr-jabir-al-jazairi', [TAHRIR]: 'ar-tafseer-tahrir-al-tanwir' }
const elsewhere = (book: number, s: number, a: number) => // the other copy, for the places named above
  book === JALALAYN ? ['11:59', '29:18', '55:41'].includes(`${s}:${a}`) : book === AYSAR && s === 57 && a >= 26 && a <= 28

const getJson = (u: string) => fetch(u).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
const fromRepo = (path: string) => getJson(`https://rawcdn.githack.com/${REPO}/${path}.json`).catch(() => getJson(`https://raw.githubusercontent.com/${REPO}/${path}.json`))
// every answer says which verse it is: another verse's text is never shown
const own = (text: unknown, s: unknown, a: unknown, s0: number, a0: number) => {
  if (Number(s) !== s0 || Number(a) !== a0 || typeof text !== 'string') throw new Error('another verse')
  return text
}

async function askVerse(book: number, s: number, a: number): Promise<string> {
  if (elsewhere(book, s, a)) {
    const { data } = await getJson(`https://api.quranpedia.net/v2/ayahs/${s}:${a}?tafsirs=${book}`)
    return own(data?.tafsirs?.[0]?.text, data?.surah, data?.ayah, s, a)
  }
  if (book === JALALAYN) {
    const { data } = await getJson(`https://api.alquran.cloud/v1/ayah/${s}:${a}/ar.jalalayn`)
    return own(data?.text, data?.surah?.number, data?.numberInSurah, s, a)
  }
  const d = await fromRepo(`${FOLDER[book]}/${s}/${a}`)
  return own(d.text, d.surah, d.ayah, s, a)
}

// ---- kept on the device ----
type Texts = Record<number, string> // verse → its text; of a group, only its first verse
const STORE = 'tafsir-books'
const keyOf = (book: number, s: number, a?: number) => `/kept-tafsir/${book}/${s}${a ? `/${a}` : ''}`
const store = async () => { try { return typeof caches === 'undefined' ? null : await caches.open(STORE) } catch { return null } } // blocked, or not a secure page
const keep = async (key: string, value: unknown) => {
  const c = await store()
  if (!c) throw new Error('no store')
  await c.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }))
}
const kept = async <T,>(key: string): Promise<T | null> => { try { return await (await (await store())?.match(key))?.json() ?? null } catch { return null } }

const surahs = new Map<string, Promise<Texts | null>>() // whole surahs, the last few read
function keptSurah(book: number, s: number) {
  const k = keyOf(book, s)
  let p = surahs.get(k)
  if (!p) {
    p = kept<Texts>(k)
    if (surahs.size > 3) surahs.delete(surahs.keys().next().value!)
    surahs.set(k, p)
    p.then(d => { if (!d) surahs.delete(k) })
  }
  return p
}
// quran.com's: a verse read once is on the device from then on (an empty answer is asked for again)
export async function once<T extends { text: string }>(book: number, s: number, a: number, ask: () => Promise<T>): Promise<T> {
  const had = await kept<T>(keyOf(book, s, a))
  if (had) return had
  const d = await ask()
  if (d.text) keep(keyOf(book, s, a), d).catch(() => {})
  return d
}
// a surah of a book that comes with the site; the browser keeps the file
const packed = new Map<string, Promise<Texts>>()
function packedSurah(book: number, s: number) {
  const k = `${book}/${s}`
  let p = packed.get(k)
  if (!p) {
    p = getJson(`/books/${k}.json`)
    if (packed.size > 5) packed.delete(packed.keys().next().value!)
    packed.set(k, p)
    p.catch(() => packed.delete(k))
  }
  return p
}
async function verseText(book: number, s: number, a: number): Promise<string> {
  if (BUNDLED.has(book)) {
    const text = (await packedSurah(book, s).catch(async e => { // what an older app downloaded
      const had = await keptSurah(book, s)
      if (!had) throw e
      return had
    }))[a]
    if (typeof text !== 'string') throw new Error('no verse')
    return text
  }
  const text = (await keptSurah(book, s))?.[a] ?? await kept<string>(keyOf(book, s, a))
  if (text != null) return text
  const t = await askVerse(book, s, a)
  keep(keyOf(book, s, a), t).catch(() => {})
  return t
}

// the first verse of the group a verse is explained in, by surah; null: the book explains each verse by itself
const startsOf = async (book: number, s: number) => {
  if (book !== AYSAR && book !== TAHRIR) return null
  const parts = (await import('./tafsirParts.json')).default
  return { starts: (book === AYSAR ? parts.jazairi : parts.tahrir)[s - 1], before: book === TAHRIR ? parts.before : [] }
}

export async function fetchOnline(book: number, s: number, a: number): Promise<TafsirText> {
  const g = elsewhere(book, s, a) ? null : await startsOf(book, s)
  if (!g) return { html: paragraphs(await verseText(book, s, a)), verses: [`${s}:${a}`] }
  const i = g.starts.findLastIndex(x => x <= a), from = g.starts[i]
  const to = (g.starts[i + 1] ?? (await fetchSurahs())[s - 1].versesCount + 1) - 1
  const early = a === from && g.before.includes(`${s}:${a}`)
  const [text, lead] = await Promise.all([verseText(book, s, from), early ? verseText(book, s, g.starts[i - 1]) : ''])
  return {
    html: (lead ? `<p><strong>أول الآية مشروح مع ما قبلها:</strong></p>${paragraphs(lead)}<p><strong>بقية الآية:</strong></p>` : '') + paragraphs(text),
    verses: Array.from({ length: to - from + 1 }, (_, n) => `${s}:${from + n}`),
  }
}

// a whole surah of a book, kept for reading without internet; returns its size
export async function downloadSurah(book: number, s: number): Promise<number> {
  if (BUNDLED.has(book)) {
    const all = await packedSurah(book, s)
    await keep(keyOf(book, s), all)
    return new Blob([JSON.stringify(all)]).size
  }
  const count = (await fetchSurahs())[s - 1].versesCount, out: Texts = {}
  type Row = { a: unknown; s: unknown; text: unknown }
  const rows: Row[] = book === JALALAYN
      ? await getJson(`https://api.alquran.cloud/v1/surah/${s}/ar.jalalayn`).then(({ data }) => data.ayahs.map((x: Record<string, unknown>) => ({ a: x.numberInSurah, s: data.number, text: x.text })))
      : await fromRepo(`${FOLDER[book]}/${s}`).then(d => (Array.isArray(d) ? d : d.ayahs).map((x: Record<string, unknown>) => ({ a: x.ayah, s: x.surah, text: x.text })))
  const byVerse = new Map(rows.map(r => [Number(r.a), r]))
  const starts = (await startsOf(book, s))?.starts
  for (let a = 1; a <= count; a++) {
    if (elsewhere(book, s, a)) { out[a] = await askVerse(book, s, a); continue }
    if (starts && !starts.includes(a)) continue // its text is that of its group
    const r = byVerse.get(a)
    out[a] = own(r?.text, r?.s, r?.a, s, a)
  }
  await keep(keyOf(book, s), out)
  return new Blob([JSON.stringify(out)]).size
}
export async function keptSurahs(): Promise<Set<string>> {
  try { return new Set((await (await store())?.keys() ?? []).map(r => new URL(r.url).pathname).filter(p => /^\/kept-tafsir\/\d+\/\d+$/.test(p)).map(p => p.slice('/kept-tafsir/'.length))) } catch { return new Set() }
}

// plain text → paragraphs, the verse's own words in the mushaf's colour, without the numbers of the printed book's pages
function paragraphs(text: string) {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return text.replace(/صفحة [٠-٩]+[ \t]*$/gm, '').split(/\n+/).map(t => t.trim()).filter(Boolean).map(t =>
    /^(شرح الكلمات|شرح الجمل|معنى الآي\S+|المعنى|هداية الآي\S+|من هداية الآي\S+)\s*:?$/.test(t) ? `<p><strong>${esc(t)}</strong></p>`
      : `<p>${esc(t).replace(/﴿[^﴾]*﴾|«[^»]*»|\{[^}]*\}/g, q => `<span class="tafsir-q">${q}</span>`)}</p>`).join('')
}
