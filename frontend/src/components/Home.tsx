import { memo, startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AllMarks } from './Marks'
import type { Division, ScopeKind, SearchResult, Surah } from '../api'
import { TOTAL_PAGES, normalizeArabic, parseRef, searchText, surahAtPage, toArabicDigits } from '../api'
import { JUZ_NAMES, surahNamed } from '../surahNames'
import Failed from './Failed'
import Verse from './VerseHit'
import Credit from './Credit'
import KhatmaCard from './KhatmaCard'
import ReviewCard from './ReviewCard'
import { khatmaWaiting, khatmaWanted } from '../khatma'
import { useFeatures } from '../features'
import { Tabs } from './Sheet'
import { siteBox } from './Site'
import { useFilling } from '../useFilling'

type PageMark = { page: number; frac?: number; kind: ScopeKind; id: number }
type Props = {
  surahs: Surah[]
  juz: Division[]
  hizb: Division[]
  bookmarks: PageMark[]
  last: { kind: ScopeKind; id: number; page: number; frac?: number } | null
  onOpen: (kind: ScopeKind, id: number, page?: number, frac?: number) => void
  onOpenMark: (m: PageMark) => void // reading from a page mark
  onRemoveBookmark: (page: number) => void
  onSearch: (q: string) => void
  onOpenVerse: (s: number, a: number, p: number) => void
  showMarks: boolean // the bookmarks tab (feature: bookmark)
  canSearch: boolean // the "search inside the Quran text" link (feature: search)
}

type Tab = 'surah' | 'juz' | 'hizb' | 'marks'

// the number at the start of a card: a plain figure, like the sidebar's juz and hizb cards
const Num = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <span className={`grid min-w-9 shrink-0 place-items-center text-xl tabular-nums text-accent ${className}`}>{children}</span>
)
const card = 'group flex items-center gap-3 rounded-2xl border border-line bg-bg-2/70 p-3.5 text-right transition hover:-translate-y-0.5 hover:border-accent/60 hover:bg-accent-soft'
const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
// surah, juz and hizb cards in the sidebar's design: small and centred, the label and where it starts above and below,
// a thin frame between neighbours; two surahs or three juz/hizb a row on a phone, more on wider screens
const tile = 'rounded-xl border border-frame bg-bg-2/50 px-2 py-2.5 text-center transition hover:border-accent/60 hover:bg-accent-soft'
const surahGrid = 'grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
const divGrid = 'grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8'
const toLatin = (s: string) => s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))

type Open = (kind: ScopeKind, id: number, page?: number, frac?: number) => void
const DivCard = memo(({ d, kind, from, onOpen }: { d: Division; kind: 'juz' | 'hizb'; from: string; onOpen: Open }) => (
    <button onClick={() => onOpen(kind, d.number)} className={tile}>
      <span className="block text-[11px] text-muted">{kind === 'juz' ? 'الجزء' : 'الحزب'}</span>
      <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
      <span className="block text-[10px] text-muted">{kind === 'hizb' && <>ج {toArabicDigits(Math.ceil(d.number / 2))} · </>}ص {toArabicDigits(d.startPage)}</span>
      <span className="block truncate text-[10px] text-muted">من سورة {from}</span>
    </button>
))

const SurahCard = memo(({ s: x, onOpen, late }: { s: Surah; onOpen: Open; late?: boolean }) => (
    <button data-late={late || undefined} onClick={() => onOpen('surah', x.id)} className={tile}>
      <span className="block text-[11px] text-muted"><span className="tabular-nums">{toArabicDigits(x.id)}</span> · {x.revelation === 'makkah' ? 'مكية' : 'مدنية'}</span>
      <span className="block truncate text-lg leading-normal">سورة {x.name}</span>
      <span className="block text-[10px] text-muted">آياتها {toArabicDigits(x.versesCount)} · ص {toArabicDigits(x.startPage)}</span>
    </button>
))

let left: { tab: Tab; top: number } = { tab: 'surah', top: 0 } // how the index was left, for coming back to it

// the surahs on the screen as the index opens, where it was left: the rows of surahGrid are 88 px apart, under about 300 px of heading
function onOpening() {
  const cols = innerWidth < 640 ? 2 : innerWidth < 1024 ? 3 : innerWidth < 1280 ? 4 : 6
  const top = khatmaWaiting() ? 0 : left.top
  const from = Math.max(0, Math.floor((top - 400) / 88)) * cols
  return { from, to: from + (Math.ceil(innerHeight / 88) + 6) * cols }
}

export default function Home({ surahs, juz, hizb, bookmarks, last, onOpen, onOpenMark, onRemoveBookmark, onSearch, onOpenVerse, showMarks, canSearch }: Props) {
  const [q, setQ] = useState('')
  const { khatma, review } = useFeatures()
  // the same box also searches the Quran text: surahs/juz/pages on top, matching verses under them
  const [verses, setVerses] = useState<{ q: string; res: SearchResult | null }>({ q: '', res: null }) // null: the search failed
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setVerses({ q: '', res: null }); setAttempt(n => n + 1) }
  const textQ = canSearch ? q.trim() : ''
  // a letter alone is searched too; beside a number it is short for a page, as in «ص ٥٠»
  const wantsText = /[\u0621-\u064A]{2}|^[\u0621-\u064A]$/.test(textQ) && !/^(ال)?(سور|جز|حزب|صفح)\S*\s*[\d٠-٩]*$/.test(textQ)
  useEffect(() => {
    if (!wantsText) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      searchText({ q: textQ, limit: 10 }, ctl.signal)
        .then(res => setVerses({ q: textQ, res }))
        .catch(() => { if (!ctl.signal.aborted) setVerses({ q: textQ, res: null }) })
    }, 250)
    return () => { clearTimeout(t); ctl.abort() }
  }, [textQ, wantsText, attempt])
  const hits = wantsText && verses.q === textQ ? verses.res : null
  const versesPending = wantsText && verses.q !== textQ
  const versesFailed = wantsText && !versesPending && !hits
  // "البقرة 255" · "2:255": the verse itself, first
  const at = parseRef(q, surahs)
  const atKey = at ? `${at.s}:${at.a}` : ''
  const [verse, setVerse] = useState<{ key: string; words: string[]; p: number } | null>(null)
  const [lost, setLost] = useState('') // the verse that could not be fetched
  useEffect(() => {
    if (!atKey) return
    const ctl = new AbortController()
    const [s, a] = atKey.split(':')
    setLost('')
    fetch(`/api/verse?s=${s}&a=${a}`, { signal: ctl.signal }).then(r => r.json())
      .then(d => setVerse({ key: atKey, words: d.verse.words, p: d.verse.p })).catch(() => { if (!ctl.signal.aborted) setLost(atKey) }) // offline: the surah and page stay listed
    return () => ctl.abort()
  }, [atKey, attempt])
  const verseLost = !!at && lost === atKey
  const [tab, setTab] = useState<Tab>(left.tab === 'marks' && !showMarks ? 'surah' : left.tab)
  const [side, setSide] = useState(0) // where the section comes in from: 1 the right, -1 the left, 0 the page has just opened
  const tabs: [Tab, string][] = [['surah', 'السور'], ['juz', 'الأجزاء'], ['hizb', 'الأحزاب']]
  if (showMarks) tabs.push(['marks', 'العلامات'])
  const [rest, setRest] = useState(false) // the sections not shown; the surahs are all there within a few frames, so that no row comes in late
  const box = useRef<HTMLDivElement>(null)
  const [first] = useState(onOpening)
  const filling = useFilling(box)
  useLayoutEffect(() => {
    const el = siteBox(box.current)
    if (!el) return
    if (khatmaWanted()) left.top = 0
    if (left.top) el.scrollTop = left.top // at its top already (Site.tsx); asking for it all the same has the page laid out within the press
    const on = () => { left.top = el.scrollTop }
    el.addEventListener('scroll', on, { passive: true })
    return () => el.removeEventListener('scroll', on)
  }, [])
  useEffect(() => { left.tab = tab }, [tab])
  useEffect(() => { const t = setTimeout(() => startTransition(() => setRest(true)), 450); return () => clearTimeout(t) }, []) // once it has come in
  const name = (id: number) => surahs.find(s => s.id === id)?.name ?? ''

  const results = useMemo(() => {
    const raw = toLatin(q.trim())
    if (!raw) return null
    const num = raw.match(/\d+/) ? parseInt(raw.match(/\d+/)![0], 10) : null
    const text = normalizeArabic(raw.replace(/\d+/g, ' ')).trim()
    const hint = /جز|اجزاء/.test(text) ? 'juz' : /حزب|احزاب/.test(text) ? 'hizb' : /صفح/.test(text) || (text === 'ص' && num !== null) ? 'page' : /سور/.test(text) ? 'surah' : null
    const nameQ = text.replace(/^(ال)?سور(ه|ة)?\s*/, '').replace(/\s+(ال)?ايه$/, '').trim() // "سورة البقرة الآية ٢٥٥"
    const known = nameQ && surahNamed(nameQ, surahs)?.id // «ياسين», «تبارك»
    const latin = raw.toLowerCase().replace(/[^a-z]/g, '')

    let s: Surah[] = []
    if (!hint || hint === 'surah') {
      s = surahs.filter(x =>
        (num !== null && x.id === num) ||
        (nameQ && normalizeArabic(x.name).includes(nameQ)) || x.id === known ||
        (latin.length > 1 && x.nameSimple.toLowerCase().replace(/[^a-z]/g, '').includes(latin)))
    }
    const pick = (list: Division[], k: string) =>
      hint === k ? (num !== null ? list.filter(d => d.number === num) : list) : !hint && num !== null ? list.filter(d => d.number === num) : []
    const juzNamed = hint === 'juz' && num === null ? JUZ_NAMES[text.replace(/^(ال)?جزء?\s*/, '')] : undefined // «جزء عم»
    const j = juzNamed ? juz.filter(d => d.number === juzNamed) : pick(juz, 'juz')
    const h = pick(hizb, 'hizb')
    const page = num !== null && num >= 1 && num <= TOTAL_PAGES && (!hint || hint === 'page') ? num : null
    return { s, j, h, page }
  }, [q, surahs, juz, hizb])

  const lastLabel = last && (last.kind === 'surah' ? `سورة ${name(last.id)}` : `${last.kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(last.id)}`)
  const empty = results && !results.s.length && !results.j.length && !results.h.length && !results.page && !at && !versesPending && !versesFailed && !hits?.verses
  const meant = hits && !hits.verses ? hits.didYouMean ?? [] : []

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="mb-8">
      <h3 className="mb-3 text-sm font-medium text-muted">{title}</h3>
      {children}
    </section>
  )

  return (
    <div ref={box}>

        {/* the index opens straight onto the surahs: a filter box and "continue reading", then the list */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-stretch">
          <div className="relative min-w-0 flex-1">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 right-4 z-10 size-5 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              value={q} onChange={e => setQ(e.target.value)}
              placeholder={canSearch ? "ابحث عن سورة أو آية أو جزء أو صفحة…" : "ابحث عن سورة أو جزء أو صفحة…"}
              className="h-full w-full rounded-2xl border border-line bg-bg-2/80 py-3.5 pr-12 pl-10 text-base outline-none transition placeholder:text-muted focus:border-accent"
            />
            {q && (
              <button onClick={() => setQ('')} className="absolute top-1/2 left-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink" aria-label="مسح">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            )}
          </div>
          {last && lastLabel && !q && (
            <button onClick={() => onOpen(last.kind, last.id, last.page, last.frac)}
              className="group flex shrink-0 items-center gap-3 rounded-2xl border border-accent/30 bg-accent-soft px-4 py-2.5 text-right transition hover:border-accent">
              <svg viewBox="0 0 24 24" className="size-5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-muted">تابع القراءة</span>
                <span className="block text-sm"><span className="font-quran text-base">{lastLabel}</span> – صفحة {toArabicDigits(last.page)}</span>
              </span>
              <svg viewBox="0 0 24 24" className="size-4 text-muted transition group-hover:-translate-x-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
          )}
        </div>

        {results ? (
          empty ? (
            <div className="py-16 text-center text-muted">
              لا توجد نتائج{meant.length > 0 && '. هل تقصد:'}
              {meant.length > 0 && (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {meant.map(v => <button key={v.w} onClick={() => setQ(v.w)} className="rounded-full border border-line bg-bg-2/70 px-3 py-1 text-xs transition hover:border-accent/60 hover:bg-accent-soft"><span className="font-quran text-base text-ink">{v.w}</span> {toArabicDigits(v.n)}</button>)}
                </div>
              )}
            </div>
          ) : (
            <>
              {at && verse?.key === atKey && <Section title="الآية"><div className="mx-auto max-w-3xl"><Verse words={verse.words} s={at.s} a={at.a} p={verse.p} surahs={surahs} onOpen={onOpenVerse} /></div></Section>}
              {verseLost && <Failed text="تعذّر تحميل الآية. تأكّد من اتصالك بالإنترنت." retry={retry} />}
              {results.s.length > 0 && <Section title="السور"><div className={surahGrid}>{results.s.map(x => <SurahCard key={x.id} s={x} onOpen={onOpen} />)}</div></Section>}
              {results.j.length > 0 && <Section title="الأجزاء"><div className={divGrid}>{results.j.map(d => <DivCard key={d.number} d={d} kind="juz" from={name(d.first.s)} onOpen={onOpen} />)}</div></Section>}
              {results.h.length > 0 && <Section title="الأحزاب"><div className={divGrid}>{results.h.map(d => <DivCard key={d.number} d={d} kind="hizb" from={name(d.first.s)} onOpen={onOpen} />)}</div></Section>}
              {results.page && (() => {
                const s = surahAtPage(surahs, results.page!)
                return s && (
                  <Section title="الصفحات">
                    <div className={grid}>
                      <button onClick={() => onOpen('surah', s.id, results.page!)} className={card}>
                        <Num>ص</Num>
                        <span><span className="block font-medium">صفحة {toArabicDigits(results.page!)}</span>
                          <span className="block text-xs text-muted">سورة <span className="font-quran text-sm">{s.name}</span></span></span>
                      </button>
                    </div>
                  </Section>
                )
              })()}
              {versesFailed && !verseLost && <Failed text="تعذّر البحث في نص القرآن. تأكّد من اتصالك بالإنترنت." retry={retry} />}
              {(versesPending || (hits && hits.verses > 0)) && (
                <Section title={hits ? `الآيات (${toArabicDigits(hits.verses)})` : 'الآيات'}>
                  {versesPending && !hits ? <p className="py-6 text-center text-sm text-muted">جارٍ البحث في نص القرآن…</p> : hits && (
                    <div className="mx-auto max-w-3xl space-y-3">
                      {hits.hits?.map(h => <Verse key={`${h.s}:${h.a}`} {...h} surahs={surahs} onOpen={onOpenVerse} />)}
                      {hits.verses > (hits.hits?.length ?? 0) && (
                        <button onClick={() => onSearch(q)} className="w-full rounded-2xl border border-dashed border-line py-3 text-sm text-muted transition hover:border-accent hover:text-accent">
                          عرض كل النتائج ({toArabicDigits(hits.verses)} آية) في صفحة البحث
                        </button>
                      )}
                    </div>
                  )}
                </Section>
              )}
            </>
          )
        ) : (
          <>
            {khatma && <KhatmaCard surahs={surahs} onOpen={onOpen} />}
            {review && <ReviewCard surahs={surahs} juz={juz} onOpen={onOpen} />}
            <div className="sm:max-w-md"><div className="mb-5 rounded-2xl bg-bg-2 [&>div]:mb-0">
              <Tabs name="أقسام الفهرس" value={tab} tabs={tabs} onChange={k => { setSide(tabs.findIndex(x => x[0] === k) > tabs.findIndex(x => x[0] === tab) ? -1 : 1); setTab(k) }} />
            </div></div>
            {/* a section once drawn stays, so going back to it is at once; it comes in from its tab's side */}
            <div style={{ '--side': side } as React.CSSProperties} className="overflow-x-clip">
            <div hidden={tab !== 'surah'} className={`tab-pane ${side ? 'has-side' : ''}`}><div className={surahGrid}>{surahs.map((x, i) => <SurahCard key={x.id} s={x} onOpen={onOpen} late={filling && (i < first.from || i >= first.to)} />)}</div></div>
            {(rest || tab === 'juz') && <div hidden={tab !== 'juz'} className="tab-pane has-side"><div className={divGrid}>{juz.map(d => <DivCard key={d.number} d={d} kind="juz" from={name(d.first.s)} onOpen={onOpen} />)}</div></div>}
            {(rest || tab === 'hizb') && <div hidden={tab !== 'hizb'} className="tab-pane has-side"><div className={divGrid}>{hizb.map(d => <DivCard key={d.number} d={d} kind="hizb" from={name(d.first.s)} onOpen={onOpen} />)}</div></div>}
            {tab === 'marks' && showMarks && (
              <div className="tab-pane has-side grid items-start gap-5 lg:grid-cols-2">
                <section aria-label="علامات الصفحات" className="rounded-3xl bg-bg-2/60 p-3 sm:p-4">
                  <h2 className="px-2 pb-3 font-medium">علامات الصفحات</h2>
                  {bookmarks.length === 0
                    ? <p className="px-3 py-6 text-center text-sm leading-relaxed text-muted">لا توجد علامات صفحات بعد. أثناء القراءة اضغط زر العلامة أعلى الصفحة لحفظ الصفحة.</p>
                    : <div className="space-y-2">{bookmarks.map(b => {
                        const s = surahAtPage(surahs, b.page)
                        return s && (
                          <div key={b.page} className={card}>
                            <button onClick={() => onOpenMark(b)} className="flex flex-1 items-center gap-3 text-right">
                              <Num className="text-base">{toArabicDigits(b.page)}</Num>
                              <span><span className="block font-quran text-xl leading-[1.9]">سورة {s.name}</span><span className="block text-xs text-muted">صفحة {toArabicDigits(b.page)}</span></span>
                            </button>
                            <button onClick={() => onRemoveBookmark(b.page)} className="grid size-8 place-items-center rounded-full text-muted hover:text-ink" aria-label="حذف">
                              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                            </button>
                          </div>
                        )
                      })}</div>}
                </section>
                <section aria-label="علامات الآيات" className="rounded-3xl bg-bg-2/60 p-3 sm:p-4">
                  <h2 className="px-2 font-medium">علامات الآيات</h2>
                  <AllMarks surahs={surahs} onGo={onOpenVerse} />
                </section>
              </div>
            )}
            </div>
          </>
        )}
        <Credit />
    </div>
  )
}
