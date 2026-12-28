import surahsData from '../../backend/app/data/surahs.json'
import divisionsData from '../../backend/app/data/divisions.json'
import movedV1 from '../../backend/app/data/moved-v1.json'
import movedV2 from '../../backend/app/data/moved-v2.json'
import { getSettings } from './settings'
import { foldName, surahNamed } from './surahNames'

export type Word = { t: string; g?: string; e: number; s: number; a: number; p?: number; c?: number } // g: glyph in the printed mushaf's page font; c: goes on from the word on the line before (same p)
export type Line =
  | { type: 'text'; words: Word[] }
  | { type: 'surah'; surah: number }
  | { type: 'bismillah'; surah: number }
  | { type: 'empty' }
export type PageData = { number: number; juz: number; hizb: number; rub: number; lines: Line[] }
export type Surah = {
  id: number; name: string; nameSimple: string; revelation: string
  versesCount: number; bismillahPre: boolean; startPage: number; endPage: number
}
export type VerseRef = { s: number; a: number }
export type Division = {
  number: number; first: VerseRef; last: VerseRef; startPage: number; endPage: number; versesCount: number
}
export type ScopeKind = 'surah' | 'juz' | 'hizb'
// What the reader is limited to: one surah, juz or hizb.
export type Scope = { kind: ScopeKind; id: number; title: string; subtitle: string; start: number; end: number; first: VerseRef; last: VerseRef }

export const cmpVerse = (x: VerseRef, y: VerseRef) => (x.s - y.s) || (x.a - y.a)
export const inRange = (v: VerseRef, sc: { first: VerseRef; last: VerseRef }) =>
  cmpVerse(v, sc.first) >= 0 && cmpVerse(v, sc.last) <= 0

export function makeScope(kind: ScopeKind, id: number, surahs: Surah[], juz: Division[], hizb: Division[]): Scope | null {
  if (kind === 'surah') {
    const s = surahs.find(x => x.id === id)
    return s ? { kind, id, title: `سورة ${s.name}`, subtitle: `${s.revelation === 'makkah' ? 'مكية' : 'مدنية'} – ${versesWord(s.versesCount)}`, start: s.startPage, end: s.endPage, first: { s: id, a: 1 }, last: { s: id, a: s.versesCount } } : null
  }
  const d = (kind === 'juz' ? juz : hizb).find(x => x.number === id)
  if (!d) return null
  const fs = surahs.find(x => x.id === d.first.s)
  return { kind, id, title: `${kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(id)}`, subtitle: `من سورة ${fs?.name ?? ''} آية ${toArabicDigits(d.first.a)}`, start: d.startPage, end: d.endPage, first: d.first, last: d.last }
}

export const surahAtPage = (surahs: Surah[], page: number) => [...surahs].reverse().find(s => s.startPage <= page)

export const TOTAL_PAGES = 604

const cache = new Map<string, Promise<PageData>>()
const got = new Map<string, PageData>() // pages already arrived, for drawing them in the same frame
export type Layout = 'v1' | 'v2' | 'v4'
export const cachedPage = (n: number, layout: Layout = 'v1') => got.get(`${layout}:${n}`)

// each print has its own line breaks; Amiri takes the 1405 one's, and the tajweed print has those of the 1441 one
export const layoutOf = (m: string): Layout => (m === 'm1441' ? 'v4' : m === 'v2' || m === 'v4' ? m : 'v1')
// the print whose pages hold the same verses: the tajweed one breaks its lines elsewhere, but not its pages
export const versesOf = (m: string) => (layoutOf(m) === 'v1' ? 'v1' : 'v2')
export function fetchPage(n: number, layout: Layout = 'v1'): Promise<PageData> {
  const k = `${layout}:${n}`
  let p = cache.get(k)
  if (!p) {
    // ?v: bump when page data changes, so day-cached copies from older builds are skipped. index.html asks for the
    // open page at this same address before the app has come: change both
    p = fetch(`/api/pages/${n}?v=7${layout === 'v1' ? '' : `&m=${layout}`}`).then(r => {
      if (!r.ok) throw new Error('page ' + n)
      return r.json()
    }).then((d: PageData) => { got.set(k, d); return d })
    p.catch(() => cache.delete(k))
    cache.set(k, p)
  }
  return p
}

// The API gives a verse's page in the 1405 print; the 1422 one has a few verses on the page beside it.
// Every page that is shown, opened or compared goes through here.
export const openLayout = () => layoutOf(getSettings().mushaf)
const openVerses = () => versesOf(getSettings().mushaf)
export const pageOf = (v: { s: number; a: number; p: number }): number =>
  (openVerses() === 'v2' ? (movedV2 as Record<string, number>)[`${v.s}:${v.a}`] : undefined) ?? v.p
// The same for a verse kept with the page it was on in the print open then (marks, notes, memorization slips): that page
// is right in every print, but for the verses that moved
export const markPage = (v: { s: number; a: number; page: number }): number =>
  ((openVerses() === 'v2' ? movedV2 : movedV1) as Record<string, number>)[`${v.s}:${v.a}`] ?? v.page

// the page each verse is on in the open mushaf; asked for once
const versePages = new Map<string, Promise<number>>()
export function versePage(v: VerseRef): Promise<number> {
  const k = `${v.s}:${v.a}`
  let p = versePages.get(k)
  if (!p) {
    p = fetch(`/api/verse?s=${v.s}&a=${v.a}`).then(r => r.json()).then(d => { if (!d?.verse) throw new Error('no verse'); return d.verse.p as number })
    p.catch(() => versePages.delete(k))
    versePages.set(k, p)
  }
  return p.then(p => pageOf({ ...v, p }))
}

// The surah, juz and hizb lists ship in the bundle (the API's own data files), so they show at once
export const SURAHS = surahsData as Surah[]
export const JUZ = divisionsData.juz as Division[]
export const HIZB = divisionsData.hizb as Division[]
export const fetchSurahs = (): Promise<Surah[]> => Promise.resolve(SURAHS)
export const fetchJuz = (): Promise<Division[]> => Promise.resolve(JUZ)
export const fetchHizb = (): Promise<Division[]> => Promise.resolve(HIZB)

// A pause mark stands after a space of its own word («نَوْمٌ ۚ»): it is never left to begin the next line alone
export const tied = (text: string) => text.replace(/ (?=[\u06D6-\u06DC\u06E9])/g, '\u00a0').replace(/\u06DE /g, '\u06DE\u00a0')

export const toArabicDigits = (n: number | string) =>
  String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[+d])

// the noun a number is followed by: ٣ آيات، ١١ آية، ١٠٠ آية، ١٠٣ آيات
export const countNoun = (n: number, one: string, few: string) => (n % 100 >= 3 && n % 100 <= 10 ? few : one)
// آية واحدة، آيتان، ٧ آيات، ١١ آية
export const versesWord = (n: number) => (n === 1 ? 'آية واحدة' : n === 2 ? 'آيتان' : `${toArabicDigits(n)} ${countNoun(n, 'آية', 'آيات')}`)
export const timesWord = (n: number) => (n === 1 ? 'مرة واحدة' : n === 2 ? 'مرتان' : `${toArabicDigits(n)} ${countNoun(n, 'مرة', 'مرات')}`)

export const normalizeArabic = (s: string) =>
  s.replace(/[ً-ٰٟۖ-ۭ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك').trim()

// ---------- search engine ----------
export type Variant = { w: string; n: number }
export type TermStat = { term: string; kind: string; neg: boolean; total: number; verses: number; inResults: number; variants: Variant[] | null; senses?: Variant[] }
export type Seg = { w: number; from: number; to: number }
export type Hit = { s: number; a: number; p: number; words: string[]; hl: number[] | null; segs: Seg[] | null; n: number }
export type SearchResult = {
  query: string; terms: TermStat[]; verses: number; occurrences: number; surahs: number
  dist: number[]; distOcc: number[]; hits: Hit[] | null; didYouMean?: Variant[]; tookUs: number
}
export type CountResult = {
  query: string; needle: string; method: string; total: number; verses: number; surahs: number
  dist: number[]; hits: { s: number; a: number; p: number; n: number; words: string[] }[] | null; tookUs: number
}
export type Stats = {
  verses: number; words: number; uniqueWords: number; letters: number
  letterFreq: { l: string; n: number }[]; topWords: Variant[]; longestWords: Variant[] | null; longestLen: number; topRoots: Variant[] | null; roots: number
  longestVerse: { s: number; a: number; p: number; w: number }; tookUs: number
}

// The query itself can't be answered: asking again would say the same. Its message is empty where there is nothing to say
// (only signs or digits were typed).
export class BadQuery extends Error {}
const REFUSED: Record<string, string> = { 'empty query': '', 'query needs at least one term that is not excluded': 'اكتب كلمة واحدة على الأقل من غير علامة الاستبعاد (-).' }
async function getJSON<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal }).catch(e => { throw e instanceof TypeError ? new Error('تعذّر الاتصال. تأكّد من اتصالك بالإنترنت.') : e })
  const j = await r.json().catch(e => { if (e.name === 'AbortError') throw e; return undefined }) // an error page is not JSON
  if (r.status === 400) throw new BadQuery(REFUSED[j?.error] ?? 'تعذّر فهم هذا البحث.')
  if (!r.ok || j === undefined) throw new Error('تعذّر التحميل، حاول مجددًا.')
  return j
}
const qs = (o: Record<string, string | number | boolean | undefined>) =>
  Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== false)
    .map(([k, v]) => `${k}=${encodeURIComponent(v === true ? '1' : String(v))}`).join('&')

export const searchText = (p: { q: string; mode?: 'text' | 'words'; scope?: string; exact?: boolean; whole?: boolean; near?: number; ex?: string; offset?: number; limit?: number }, signal?: AbortSignal) =>
  getJSON<SearchResult>(`/api/search?${qs(p)}`, signal)
export const countText = (p: { q: string; script: string; fold: boolean; scope?: string; sort?: string; offset?: number; limit?: number }, signal?: AbortSignal) =>
  getJSON<CountResult>(`/api/count?${qs({ ...p, fold: p.fold ? '1' : '0' })}`, signal)
export const fetchStats = (scope: string, signal?: AbortSignal) => getJSON<Stats>(`/api/stats?${qs({ scope, top: 40 })}`, signal)
export const suggest = (q: string, signal?: AbortSignal, kind?: 'root') => getJSON<Variant[] | null>(`/api/suggest?${qs({ q, kind })}`, signal)

export const formatTook = (us: number) => (us < 1000 ? `${toArabicDigits(us)} ميكروثانية` : `${toArabicDigits((us / 1000).toFixed(1))} مللي ثانية`)

// "2:48" · "البقرة 48" · "سورة البقرة الآية 48" · "الآية 48 من البقرة" → a verse, of a range its first; anything else is
// searched as verse text
export function parseRef(q: string, surahs: Surah[]): { s: number; a: number } | null {
  const t = foldName(q).replace(/([^\d\s:،,./–-])(\d)/g, '$1 $2').trim()
  const last = t.match(/^(?:(?:ال)?سوره\s+)?(.+?)\s*(?:[:،,./–-]|\s)\s*(?:(?:ال)?ايه\s*(?:رقم\s*)?)?(\d+)(?:\s*(?:[–-]|الي|حتي)\s*\d+)?$/)
  const first = last ? null : t.match(/^(?:ال)?ايه\s*(?:رقم\s*)?(\d+)\s+(?:(?:من|في)\s+)?(?:(?:ال)?سوره\s+)?(\D+)$/)
  const name = last?.[1] ?? first?.[2]
  if (!name) return null
  const a = Number(last?.[2] ?? first?.[1]), su = /^\d+$/.test(name) ? surahs[Number(name) - 1] : surahNamed(name, surahs)
  return su && a >= 1 && a <= su.versesCount ? { s: su.id, a } : null
}
