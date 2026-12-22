import { useEffect, useMemo, useState } from 'react'
import { AllMarks } from './Marks'
import type { Division, ScopeKind, SearchResult, Surah } from '../api'
import { TOTAL_PAGES, normalizeArabic, parseRef, searchText, surahAtPage, toArabicDigits } from '../api'
import Verse from './VerseHit'
import Credit from './Credit'
import TopNav from './TopNav'

type PageMark = { page: number; frac?: number; kind: ScopeKind; id: number }
type Props = {
  surahs: Surah[]
  juz: Division[]
  hizb: Division[]
  bookmarks: PageMark[]
  last: { kind: ScopeKind; id: number; page: number; frac?: number } | null
  theme: 'dark' | 'light'
  onToggleTheme: () => void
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

export default function Home({ surahs, juz, hizb, bookmarks, last, theme, onToggleTheme, onOpen, onOpenMark, onRemoveBookmark, onSearch, onOpenVerse, showMarks, canSearch }: Props) {
  const [q, setQ] = useState('')
  // the same box also searches the Quran text: surahs/juz/pages on top, matching verses under them
  const [verses, setVerses] = useState<{ q: string; res: SearchResult | null }>({ q: '', res: null })
  const textQ = canSearch ? q.trim() : ''
  const wantsText = /[\u0621-\u064A]{2}/.test(textQ) && !/^(ال)?(سور|جز|حزب|صفح)\S*\s*[\d٠-٩]*$/.test(textQ)
  useEffect(() => {
    if (!wantsText) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      searchText({ q: textQ, limit: 10 }, ctl.signal)
        .then(res => setVerses({ q: textQ, res }))
        .catch(() => { if (!ctl.signal.aborted) setVerses({ q: textQ, res: null }) })
    }, 250)
    return () => { clearTimeout(t); ctl.abort() }
  }, [textQ, wantsText])
  const hits = wantsText && verses.q === textQ ? verses.res : null
  const versesPending = wantsText && verses.q !== textQ
  // "البقرة 255" · "2:255": the verse itself, first
  const at = parseRef(q, surahs)
  const atKey = at ? `${at.s}:${at.a}` : ''
  const [verse, setVerse] = useState<{ key: string; words: string[]; p: number } | null>(null)
  useEffect(() => {
    if (!atKey) return
    const ctl = new AbortController()
    const [s, a] = atKey.split(':')
    fetch(`/api/verse?s=${s}&a=${a}`, { signal: ctl.signal }).then(r => r.json())
      .then(d => { if (d?.verse) setVerse({ key: atKey, words: d.verse.words, p: d.verse.p }) }).catch(() => {}) // offline: the surah and page stay listed
    return () => ctl.abort()
  }, [atKey])
  const [tab, setTab] = useState<Tab>('surah')
  const name = (id: number) => surahs.find(s => s.id === id)?.name ?? ''

  const DivCard = ({ d, kind }: { d: Division; kind: 'juz' | 'hizb' }) => (
    <button onClick={() => onOpen(kind, d.number)} className={tile}>
      <span className="block text-[11px] text-muted">{kind === 'juz' ? 'الجزء' : 'الحزب'}</span>
      <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
      <span className="block text-[10px] text-muted">{kind === 'hizb' && <>ج {toArabicDigits(Math.ceil(d.number / 2))} · </>}ص {toArabicDigits(d.startPage)}</span>
      <span className="block truncate text-[10px] text-muted">من سورة {name(d.first.s)}</span>
    </button>
  )

  const SurahCard = ({ s: x }: { s: Surah }) => (
    <button onClick={() => onOpen('surah', x.id)} className={tile}>
      <span className="block text-[11px] text-muted"><span className="tabular-nums">{toArabicDigits(x.id)}</span> · {x.revelation === 'makkah' ? 'مكية' : 'مدنية'}</span>
      <span className="block truncate text-lg leading-normal">سورة {x.name}</span>
      <span className="block text-[10px] text-muted">آياتها {toArabicDigits(x.versesCount)} · ص {toArabicDigits(x.startPage)}</span>
    </button>
  )

  const results = useMemo(() => {
    const raw = toLatin(q.trim())
    if (!raw) return null
    const num = raw.match(/\d+/) ? parseInt(raw.match(/\d+/)![0], 10) : null
    const text = normalizeArabic(raw.replace(/\d+/g, ' ')).trim()
    const hint = /جز|اجزاء/.test(text) ? 'juz' : /حزب|احزاب/.test(text) ? 'hizb' : /صفح|^ص$/.test(text) ? 'page' : /سور/.test(text) ? 'surah' : null
    const nameQ = text.replace(/^(ال)?سور(ه|ة)?\s*/, '').trim()
    const latin = raw.toLowerCase().replace(/[^a-z]/g, '')

    let s: Surah[] = []
    if (!hint || hint === 'surah') {
      s = surahs.filter(x =>
        (num !== null && x.id === num) ||
        (nameQ && normalizeArabic(x.name).includes(nameQ)) ||
        (latin.length > 1 && x.nameSimple.toLowerCase().replace(/[^a-z]/g, '').includes(latin)))
    }
    const pick = (list: Division[], k: string) =>
      hint === k ? (num !== null ? list.filter(d => d.number === num) : list) : !hint && num !== null ? list.filter(d => d.number === num) : []
    const j = pick(juz, 'juz')
    const h = pick(hizb, 'hizb')
    const page = num !== null && num >= 1 && num <= TOTAL_PAGES && (!hint || hint === 'page') ? num : null
    return { s, j, h, page }
  }, [q, surahs, juz, hizb])

  const lastLabel = last && (last.kind === 'surah' ? `سورة ${name(last.id)}` : `${last.kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(last.id)}`)
  const empty = results && !results.s.length && !results.j.length && !results.h.length && !results.page && !at && !versesPending && !hits?.verses

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="mb-8">
      <h3 className="mb-3 text-sm font-medium text-muted">{title}</h3>
      {children}
    </section>
  )

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />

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
          empty ? <p className="py-16 text-center text-muted">لا توجد نتائج</p> : (
            <>
              {at && verse?.key === atKey && <Section title="الآية"><div className="mx-auto max-w-3xl"><Verse words={verse.words} s={at.s} a={at.a} p={verse.p} surahs={surahs} onOpen={onOpenVerse} /></div></Section>}
              {results.s.length > 0 && <Section title="السور"><div className={surahGrid}>{results.s.map(x => <SurahCard key={x.id} s={x} />)}</div></Section>}
              {results.j.length > 0 && <Section title="الأجزاء"><div className={divGrid}>{results.j.map(d => <DivCard key={d.number} d={d} kind="juz" />)}</div></Section>}
              {results.h.length > 0 && <Section title="الأحزاب"><div className={divGrid}>{results.h.map(d => <DivCard key={d.number} d={d} kind="hizb" />)}</div></Section>}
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
            <div className="mb-5 flex items-center justify-between">
              <div className={`inline-grid ${showMarks ? 'grid-cols-4' : 'grid-cols-3'} rounded-xl bg-bg-2 p-1 text-sm`}>
                {([['surah', 'السور'], ['juz', 'الأجزاء'], ['hizb', 'الأحزاب'], ['marks', 'العلامات']] as const).filter(([k]) => k !== 'marks' || showMarks).map(([k, label]) => (
                  <button key={k} onClick={() => setTab(k)}
                    className={`rounded-lg px-3 py-1.5 transition sm:px-5 ${tab === k ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:text-ink'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {tab === 'surah' && <div className={surahGrid}>{surahs.map(x => <SurahCard key={x.id} s={x} />)}</div>}
            {tab === 'juz' && <div className={divGrid}>{juz.map(d => <DivCard key={d.number} d={d} kind="juz" />)}</div>}
            {tab === 'hizb' && <div className={divGrid}>{hizb.map(d => <DivCard key={d.number} d={d} kind="hizb" />)}</div>}
            {tab === 'marks' && showMarks && (
              <div className="grid items-start gap-5 lg:grid-cols-2">
                <section aria-label="علامات الصفحات" className="rounded-3xl bg-bg-2/60 p-3 sm:p-4">
                  <h2 className="px-2 pb-3 font-medium">علامات الصفحات</h2>
                  {bookmarks.length === 0
                    ? <p className="px-3 py-6 text-center text-sm leading-relaxed text-muted">لا توجد علامات صفحات بعد. أثناء القراءة اضغط زر العلامة بجانب الفهرس لحفظ الصفحة.</p>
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
          </>
        )}
        <Credit />
      </div>
    </div>
  )
}
