import { useMemo, useState } from 'react'
import type { Division, ScopeKind, Surah } from '../api'
import { TOTAL_PAGES, normalizeArabic, surahAtPage, toArabicDigits } from '../api'
import Recite from './Recite'
import Credit from './Credit'

type Props = {
  surahs: Surah[]
  juz: Division[]
  hizb: Division[]
  bookmarks: { page: number; frac?: number; kind: ScopeKind; id: number }[]
  last: { kind: ScopeKind; id: number; page: number; frac?: number } | null
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onOpen: (kind: ScopeKind, id: number, page?: number, frac?: number) => void
  onRemoveBookmark: (page: number) => void
  onSearch: (q: string) => void
  onSimilar: () => void
  onHifz: () => void
  onOpenVerse: (s: number, a: number, p: number) => void
}

type Tab = 'surah' | 'juz' | 'hizb' | 'marks'

const Star = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <span className={`relative grid shrink-0 place-items-center font-semibold text-accent ${className}`}>
    <svg viewBox="0 0 40 40" className="absolute inset-0" fill="none" stroke="currentColor" strokeWidth="1.3" opacity=".75">
      <rect x="9" y="9" width="22" height="22" rx="2" /><rect x="9" y="9" width="22" height="22" rx="2" transform="rotate(45 20 20)" />
    </svg>
    <span className="relative">{children}</span>
  </span>
)

const card = 'group flex items-center gap-3 rounded-2xl border border-line bg-bg-2/70 p-3.5 text-right transition hover:-translate-y-0.5 hover:border-accent/60 hover:bg-accent-soft'
const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
const toLatin = (s: string) => s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))

export default function Home({ surahs, juz, hizb, bookmarks, last, theme, onToggleTheme, onOpen, onRemoveBookmark, onSearch, onSimilar, onHifz, onOpenVerse }: Props) {
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<Tab>('surah')
  const name = (id: number) => surahs.find(s => s.id === id)?.name ?? ''

  const SurahCard = ({ s }: { s: Surah }) => (
    <button onClick={() => onOpen('surah', s.id)} className={card}>
      <Star className="size-11 text-sm">{toArabicDigits(s.id)}</Star>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="font-quran text-2xl leading-snug">{s.name}</span>
          <span className="truncate text-[11px] text-muted" dir="ltr">{s.nameSimple}</span>
        </span>
        <span className="mt-0.5 flex justify-between text-xs text-muted">
          <span>{s.revelation === 'makkah' ? 'مكية' : 'مدنية'} – {toArabicDigits(s.versesCount)} آية</span>
          <span>ص {toArabicDigits(s.startPage)}</span>
        </span>
      </span>
    </button>
  )

  const DivCard = ({ d, kind }: { d: Division; kind: 'juz' | 'hizb' }) => (
    <button onClick={() => onOpen(kind, d.number)} className={card}>
      <Star className="size-11 text-sm">{toArabicDigits(d.number)}</Star>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="font-medium">{kind === 'juz' ? 'الجزء' : 'الحزب'} {toArabicDigits(d.number)}</span>
          {kind === 'hizb' && <span className="text-[11px] text-muted">الجزء {toArabicDigits(Math.ceil(d.number / 2))}</span>}
        </span>
        <span className="mt-1 flex justify-between text-xs text-muted">
          <span>من <span className="font-quran text-sm text-ink/80">{name(d.first.s)}</span> {toArabicDigits(d.first.a)}</span>
          <span>ص {toArabicDigits(d.startPage)}–{toArabicDigits(d.endPage)}</span>
        </span>
      </span>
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
  const empty = results && !results.s.length && !results.j.length && !results.h.length && !results.page

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="mb-8">
      <h3 className="mb-3 text-sm font-medium text-muted">{title}</h3>
      {children}
    </section>
  )

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-8">
        <div className="flex h-16 items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Star className="size-8 text-sm">ق</Star>
            <span className="font-semibold">المصحف</span>
          </div>
          <button onClick={onToggleTheme} aria-label="تبديل الوضع"
            className="grid size-10 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d={theme === 'dark'
                ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z'
                : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} />
            </svg>
          </button>
        </div>

        <section className="pt-8 pb-8 text-center sm:pt-14">
          <h1 className="font-quran text-5xl leading-[1.6] text-ink sm:text-7xl">القرآن الكريم</h1>
          <p className="mt-4 text-sm text-muted sm:text-base">مصحف المدينة، ١١٤ سورة، ٣٠ جزءًا، ٦٠ حزبًا</p>

          <div className="relative mx-auto mt-8 max-w-xl">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 right-4 z-10 size-5 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              value={q} onChange={e => setQ(e.target.value)} autoFocus
              placeholder="ابحث: الكهف، جزء ٣٠، حزب ١٠، صفحة ٥٠"
              className="w-full rounded-2xl border border-line bg-bg-2/80 py-4 pr-12 pl-4 text-base shadow-lg shadow-black/10 outline-none backdrop-blur transition placeholder:text-muted focus:border-accent"
            />
            {q && (
              <button onClick={() => setQ('')} className="absolute top-1/2 left-3 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink" aria-label="مسح">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            )}
          </div>

          <div className="mx-auto mt-3 flex max-w-xl flex-wrap justify-center gap-2">
            <button onClick={() => onSearch(q)} className="group flex items-center gap-2 rounded-full border border-line bg-bg-2/60 px-4 py-2 text-sm text-muted transition hover:border-accent/60 hover:text-ink">
              <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h10M4 18h7" /><circle cx="17" cy="16" r="3" /><path d="M21 20l-1.8-1.8" /></svg>
              {q ? <>ابحث عن «<span className="text-ink">{q}</span>» داخل نص القرآن</> : 'البحث المتقدم في نص القرآن وعدّ الكلمات والحروف'}
            </button>
            {!q && (
              <button onClick={onSimilar} className="group flex items-center gap-2 rounded-full border border-line bg-bg-2/60 px-4 py-2 text-sm text-muted transition hover:border-accent/60 hover:text-ink">
                <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h10M4 12h16M4 17h10" /><path d="M18 5l2 2-2 2" /></svg>
                المتشابهات
              </button>
            )}
            {!q && (
              <button onClick={onHifz} className="group flex items-center gap-2 rounded-full border border-line bg-bg-2/60 px-4 py-2 text-sm text-muted transition hover:border-accent/60 hover:text-ink">
                <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4" /></svg>
                مراجعة الحفظ
              </button>
            )}
          </div>

          {last && lastLabel && !q && (
            <button onClick={() => onOpen(last.kind, last.id, last.page, last.frac)}
              className="group mx-auto mt-5 flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent-soft px-5 py-3 text-right transition hover:border-accent">
              <svg viewBox="0 0 24 24" className="size-5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
              <span>
                <span className="block text-xs text-muted">تابع القراءة</span>
                <span className="block text-sm"><span className="font-quran text-lg">{lastLabel}</span> – صفحة {toArabicDigits(last.page)}</span>
              </span>
              <svg viewBox="0 0 24 24" className="size-4 text-muted transition group-hover:-translate-x-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
          )}
        </section>

        {results ? (
          empty ? <p className="py-16 text-center text-muted">لا توجد نتائج</p> : (
            <>
              {results.s.length > 0 && <Section title="السور"><div className={grid}>{results.s.map(s => <SurahCard key={s.id} s={s} />)}</div></Section>}
              {results.j.length > 0 && <Section title="الأجزاء"><div className={grid}>{results.j.map(d => <DivCard key={d.number} d={d} kind="juz" />)}</div></Section>}
              {results.h.length > 0 && <Section title="الأحزاب"><div className={grid}>{results.h.map(d => <DivCard key={d.number} d={d} kind="hizb" />)}</div></Section>}
              {results.page && (() => {
                const s = surahAtPage(surahs, results.page!)
                return s && (
                  <Section title="الصفحات">
                    <div className={grid}>
                      <button onClick={() => onOpen('surah', s.id, results.page!)} className={card}>
                        <Star className="size-11 text-sm">ص</Star>
                        <span><span className="block font-medium">صفحة {toArabicDigits(results.page!)}</span>
                          <span className="block text-xs text-muted">سورة <span className="font-quran text-sm">{s.name}</span></span></span>
                      </button>
                    </div>
                  </Section>
                )
              })()}
            </>
          )
        ) : (
          <>
            <Recite surahs={surahs} onOpenVerse={onOpenVerse} />
            <div className="mb-5 flex items-center justify-between">
              <div className="inline-grid grid-cols-4 rounded-xl bg-bg-2 p-1 text-sm">
                {([['surah', 'السور'], ['juz', 'الأجزاء'], ['hizb', 'الأحزاب'], ['marks', 'العلامات']] as const).map(([k, label]) => (
                  <button key={k} onClick={() => setTab(k)}
                    className={`rounded-lg px-3 py-1.5 transition sm:px-5 ${tab === k ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:text-ink'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {tab === 'surah' && <div className={grid}>{surahs.map(s => <SurahCard key={s.id} s={s} />)}</div>}
            {tab === 'juz' && <div className={grid}>{juz.map(d => <DivCard key={d.number} d={d} kind="juz" />)}</div>}
            {tab === 'hizb' && <div className={grid}>{hizb.map(d => <DivCard key={d.number} d={d} kind="hizb" />)}</div>}
            {tab === 'marks' && (bookmarks.length === 0
              ? <p className="py-16 text-center text-sm text-muted">لا توجد علامات بعد. أثناء القراءة اضغط أيقونة العلامة لحفظ الصفحة.</p>
              : <div className={grid}>{bookmarks.map(({ page: p, frac }) => {
                  const s = surahAtPage(surahs, p)
                  return s && (
                    <div key={p} className={card}>
                      <button onClick={() => onOpen('surah', s.id, p, frac)} className="flex flex-1 items-center gap-3 text-right">
                        <Star className="size-11 text-xs">{toArabicDigits(p)}</Star>
                        <span><span className="block font-quran text-xl">سورة {s.name}</span><span className="block text-xs text-muted">صفحة {toArabicDigits(p)}</span></span>
                      </button>
                      <button onClick={() => onRemoveBookmark(p)} className="grid size-8 place-items-center rounded-full text-muted hover:text-ink" aria-label="حذف">
                        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                      </button>
                    </div>
                  )
                })}</div>)}
          </>
        )}
        <Credit />
      </div>
    </div>
  )
}
