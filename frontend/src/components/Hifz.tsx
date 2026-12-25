import { useCallback, useEffect, useRef, useState } from 'react'
import type { Division, Surah } from '../api'
import { markPage, openLayout, pageOf, surahAtPage, toArabicDigits, versesWord } from '../api'
import { useFeatures } from '../features'
import type { Card } from '../hifz'
import { clearMark, daysWord, forgetPage, lateWord, marksWord, today, useHifz } from '../hifz'
import Credit from './Credit'
import Select from './Select'
import TopNav from './TopNav'
import { CloseIcon, SvgIcon } from './Icons'
import { askConfirm } from './ConfirmDialog'

type QuizVerse = { s: number; a: number; p: number; words: string[] }
type QuizData = { verse: QuizVerse; next: QuizVerse; pool: number }
type QuizMode = 'mine' | 'juz' | 'surah' | 'all'

const card = 'rounded-2xl border border-line bg-bg-2/70'
const GRADE: Record<number, string> = { 0: 'نسيت', 3: 'صعب', 4: 'جيد', 5: 'ممتاز' }

// strength of a page from its review interval → cell shade on the map
const shade = (c?: Card) => !c ? 'bg-line/40' : c.interval >= 30 ? 'bg-accent' : c.interval >= 10 ? 'bg-accent/75' : c.interval >= 4 ? 'bg-accent/50' : c.grade < 3 ? 'bg-[#e0626f]/70' : 'bg-accent/25'

// Memorization review: what is due today, a map of all 604 pages, logged mistakes, and a random quiz.
export default function Hifz({ surahs, juz, theme, onToggleTheme, onOpenPage, onOpenVerse }: {
  surahs: Surah[]
  juz: Division[]
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onHome: () => void
  onOpenPage: (page: number, test: boolean) => void
  onOpenVerse: (s: number, a: number, p: number) => void
}) {
  const h = useHifz()
  const feat = useFeatures()
  const t = today()
  const cards = Object.values(h.cards)
  const due = cards.filter(c => c.due <= t).sort((a, b) => a.due - b.due || a.page - b.page)
  const upcoming = cards.filter(c => c.due > t).sort((a, b) => a.due - b.due).slice(0, 6)
  const marks = Object.entries(h.marks).map(([k, m]) => [k, { ...m, page: markPage(m) }] as const).sort(([, x], [, y]) => x.page - y.page || x.s - y.s || x.a - y.a || x.p - y.p)
  const marksByPage = new Map<number, number>()
  marks.forEach(([, m]) => marksByPage.set(m.page, (marksByPage.get(m.page) ?? 0) + 1))
  const sname = (page: number) => surahAtPage(surahs, page)?.name ?? ''

  // Random revision quiz (/api/quiz)
  const [qMode, setQMode] = useState<QuizMode>(() => (cards.length > 0 ? 'mine' : 'juz'))
  const [qJuz, setQJuz] = useState(30)
  const [qSurah, setQSurah] = useState(78)
  const [quiz, setQuiz] = useState<QuizData | null>(null)
  const [qLoading, setQLoading] = useState(false)
  const [qErr, setQErr] = useState('')
  const [revealed, setRevealed] = useState(false)
  const qCtl = useRef<AbortController | null>(null)
  const myPages = cards.map(c => c.page).sort((a, b) => a - b).join(',')
  const effectiveMode: QuizMode = qMode === 'mine' && !myPages ? 'juz' : qMode

  const loadQuiz = useCallback((mode: QuizMode, juzNum: number, surahNum: number, pagesCsv: string) => {
    qCtl.current?.abort()
    const ctl = new AbortController()
    qCtl.current = ctl
    setQLoading(true)
    setQErr('')
    setRevealed(false)
    const params = new URLSearchParams()
    if (mode === 'mine' && pagesCsv) { params.set('pages', pagesCsv); params.set('m', openLayout()) }
    else if (mode === 'juz') params.set('scope', `juz:${juzNum}`)
    else if (mode === 'surah') params.set('scope', `surah:${surahNum}`)
    fetch(`/api/quiz?${params.toString()}`, { signal: ctl.signal })
      .then(async r => {
        const d = await r.json()
        if (!r.ok) throw new Error(d.error || 'تعذّر تحميل السؤال')
        return d as QuizData
      })
      .then(d => { setQuiz(d); setQLoading(false) })
      .catch(e => {
        if (e.name === 'AbortError') return
        setQErr('تعذّر تحميل آية عشوائية، حاول مجددًا.')
        setQLoading(false)
      })
  }, [])

  useEffect(() => () => qCtl.current?.abort(), [])

  const juzOpts = juz.map(d => ({ value: d.number, text: `الجزء ${d.number} ${toArabicDigits(d.number)}`, label: <span>الجزء {toArabicDigits(d.number)}</span> }))
  const surahOpts = surahs.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: toArabicDigits(s.id) }))

  const tile = (label: string, value: number, sub?: string) => (
    <div className={`${card} px-4 py-3`}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{toArabicDigits(value)}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
    </div>
  )

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />

        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tile('صفحات تراجعها', cards.length)}
          {tile('مستحقة اليوم', due.length)}
          {tile('أخطاء مسجّلة', marks.filter(([, m]) => m.kind === 'mistake').length)}
          {tile('مواضع تردد', marks.filter(([, m]) => m.kind === 'stuck').length)}
        </div>

        {/* due today */}
        <section className={`${card} mb-4`}>
          <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="font-medium">مراجعة اليوم</h2>
            {upcoming.length > 0 && <span className="text-[11px] text-muted">القادم: {upcoming.map(c => `ص ${toArabicDigits(c.page)} ${daysWord(c.due - t)}`).join(' · ')}</span>}
          </header>
          {due.length ? (
            <div className="divide-y divide-line">
              {due.map(c => (
                <div key={c.page} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <span className="grid size-10 place-items-center rounded-xl border border-accent/40 text-sm tabular-nums text-accent">{toArabicDigits(c.page)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-quran text-lg leading-[1.7]">سورة {sname(c.page)}</span>
                    <span className="block text-[11px] text-muted">
                      آخر تقييم: {GRADE[c.grade]} · {c.due < t ? lateWord(t - c.due) : 'مستحقة اليوم'}
                      {marksByPage.get(c.page) ? ` · ${marksWord(marksByPage.get(c.page)!)}` : ''}
                    </span>
                  </span>
                  <button onClick={() => onOpenPage(c.page, true)} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90">سمّع</button>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-5 text-sm leading-relaxed text-muted">
              {cards.length ? 'لا توجد مراجعات مستحقة اليوم. بارك الله فيك!' : <>لم تبدأ بعد. افتح أي صفحة في المصحف، واختر <b className="text-accent">إخفاء الآيات للتسميع</b> من القائمة، ثم قيّم الصفحة ليظهر موعد مراجعتها هنا.</>}
            </p>
          )}
        </section>

        {/* random revision quiz */}
        <section className={`${card} mb-4`}>
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2">
              <SvgIcon d="M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4" className="size-4 text-accent" />
              <h2 className="font-medium">اختبار مراجعة عشوائي</h2>
              {quiz && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] tabular-nums text-accent">{versesWord(quiz.pool)}</span>}
            </div>
            <button onClick={() => loadQuiz(effectiveMode, qJuz, qSurah, myPages)} disabled={qLoading}
              className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-medium text-bg transition hover:opacity-90 disabled:opacity-50">
              {qLoading ? 'جارٍ الاختيار…' : quiz ? 'آية أخرى' : 'ابدأ الاختبار'}
            </button>
          </header>

          <div className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full flex-wrap rounded-xl border border-line bg-bg p-0.5 text-xs">
                {myPages && (
                  <button onClick={() => { setQMode('mine'); if (quiz) loadQuiz('mine', qJuz, qSurah, myPages) }}
                    className={`rounded-lg px-2.5 py-1.5 font-medium transition ${effectiveMode === 'mine' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                    صفحاتي ({toArabicDigits(cards.length)})
                  </button>
                )}
                <button onClick={() => { setQMode('juz'); if (quiz) loadQuiz('juz', qJuz, qSurah, myPages) }}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition ${effectiveMode === 'juz' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  جزء
                </button>
                <button onClick={() => { setQMode('surah'); if (quiz) loadQuiz('surah', qJuz, qSurah, myPages) }}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition ${effectiveMode === 'surah' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  سورة
                </button>
                <button onClick={() => { setQMode('all'); if (quiz) loadQuiz('all', qJuz, qSurah, myPages) }}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition ${effectiveMode === 'all' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  المصحف كاملًا
                </button>
              </div>
              {effectiveMode === 'juz' && (
                <Select className="w-36" value={qJuz} onChange={v => { setQJuz(v); if (quiz) loadQuiz('juz', v, qSurah, myPages) }} options={juzOpts} />
              )}
              {effectiveMode === 'surah' && (
                <Select className="w-44" wide value={qSurah} onChange={v => { setQSurah(v); if (quiz) loadQuiz('surah', qJuz, v, myPages) }} options={surahOpts} />
              )}
            </div>

            {qErr && <p className="mt-4 text-sm text-[#e0626f]">{qErr}</p>}

            {!quiz && !qErr && !qLoading && (
              <p className="mt-3 text-sm leading-relaxed text-muted">
                اختر النطاق واضغط <b className="text-accent">ابدأ الاختبار</b> لتظهر لك آية عشوائية وتسمّع الآية التي تليها ثم تتحقق من إجابتك.
              </p>
            )}

            {quiz && (
              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-line bg-bg/60 p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span>
                      <span className="font-quran text-base text-ink">سورة {surahs[quiz.verse.s - 1]?.name}</span> – آية {toArabicDigits(quiz.verse.a)} · ص {toArabicDigits(pageOf(quiz.verse))}
                    </span>
                    <button onClick={() => onOpenVerse(quiz.verse.s, quiz.verse.a, pageOf(quiz.verse))} className="text-accent hover:underline">
                      افتح في المصحف
                    </button>
                  </div>
                  <p className="font-quran text-xl leading-[2.4] sm:text-2xl">
                    {quiz.verse.words.join(' ')} <span className="text-accent/80">﴿{toArabicDigits(quiz.verse.a)}﴾</span>
                  </p>
                </div>

                {revealed ? (
                  <div className="rounded-xl border border-accent/40 bg-accent-soft/40 p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span className="font-medium text-accent">الآية التالية (آية {toArabicDigits(quiz.next.a)})</span>
                      <button onClick={() => onOpenVerse(quiz.next.s, quiz.next.a, pageOf(quiz.next))} className="text-accent hover:underline">
                        ص {toArabicDigits(pageOf(quiz.next))}
                      </button>
                    </div>
                    <p className="font-quran text-xl leading-[2.4] sm:text-2xl">
                      {quiz.next.words.join(' ')} <span className="text-accent/80">﴿{toArabicDigits(quiz.next.a)}﴾</span>
                    </p>
                  </div>
                ) : (
                  <button onClick={() => setRevealed(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-accent/50 bg-accent-soft/20 px-4 py-3 text-sm font-medium text-accent transition hover:bg-accent-soft/50">
                    <SvgIcon d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z" className="size-4" />
                    <span>اكشف الآية التالية</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* page map */}
        <section className={`${card} mb-4`}>
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
            <h2 className="font-medium">خريطة المصحف</h2>
            <span className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span className="flex items-center gap-1"><i className="size-3 rounded-sm bg-line/40" />لم تبدأ</span>
              <span className="flex items-center gap-1"><i className="size-3 rounded-sm bg-[#e0626f]/70" />ضعيفة</span>
              <span className="flex items-center gap-1"><i className="size-3 rounded-sm bg-accent/25" />جديدة</span>
              <span className="flex items-center gap-1"><i className="size-3 rounded-sm bg-accent/75" />ثابتة</span>
              <span className="flex items-center gap-1"><i className="size-3 rounded-sm bg-accent" />متقنة</span>
              <span className="flex items-center gap-1"><i className="size-3 rounded-sm ring-2 ring-ink/70" />مستحقة</span>
            </span>
          </header>
          <div className="space-y-1 overflow-x-auto p-4">
            {juz.map(d => (
              <div key={d.number} className="flex items-center gap-2">
                <span className="w-7 shrink-0 text-left text-[10px] tabular-nums text-muted">{toArabicDigits(d.number)}</span>
                <div className="flex gap-[3px]">
                  {Array.from({ length: (d.number < juz.length ? juz[d.number].startPage - 1 : 604) - d.startPage + 1 }, (_, i) => d.startPage + i).map(p => { // rows partition the 604 pages
                    const c = h.cards[p]
                    const m = marksByPage.get(p) ?? 0
                    return (
                      <button key={p} onClick={() => onOpenPage(p, true)}
                        title={`ص ${toArabicDigits(p)} · ${sname(p)}${c ? ` · المراجعة ${daysWord(c.due - t)}` : ''}${m ? ` · ${marksWord(m)}` : ''}`}
                        className={`relative size-[18px] shrink-0 rounded-[4px] transition hover:scale-125 sm:size-5 ${shade(c)} ${c && c.due <= t ? 'ring-2 ring-ink/70' : ''}`}>
                        {m > 0 && <span className="absolute -top-0.5 -left-0.5 size-1.5 rounded-full bg-[#e0626f]" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* mistakes */}
        <section className={card}>
          <header className="border-b border-line px-5 py-3.5 font-medium">أخطائي ومواضع التردد</header>
          {marks.length ? (
            <div className="divide-y divide-line">
              {marks.map(([k, m]) => (
                <div key={k} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                  <span className={`font-quran text-xl ${m.kind === 'mistake' ? 'text-[#e0626f]' : 'text-[#e3a948]'}`}>{m.t}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${m.kind === 'mistake' ? 'bg-[#e0626f]/15 text-[#e0626f]' : 'bg-[#e3a948]/15 text-[#e3a948]'}`}>{m.kind === 'mistake' ? 'خطأ' : 'تردد'}</span>
                  <button onClick={() => onOpenVerse(m.s, m.a, m.page)} className="text-xs text-muted hover:text-accent">سورة {surahs[m.s - 1]?.name} – آية {toArabicDigits(m.a)} · ص {toArabicDigits(m.page)}</button>
                  <span className="mr-auto flex items-center gap-3 text-xs">
                    {feat.similar && <a href={`#/similar?v=${m.s}:${m.a}`} className="text-muted hover:text-accent" title="قد يكون الخطأ بسبب آية مشابهة">متشابهات الآية</a>}
                    <button onClick={() => onOpenPage(m.page, true)} className="text-accent hover:underline">تسميع الصفحة</button>
                    <button onClick={() => clearMark(k)} className="grid size-6 place-items-center rounded-full text-muted hover:text-ink" title="إزالة العلامة" aria-label="إزالة العلامة"><CloseIcon /></button>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-5 text-sm text-muted">لا توجد علامات مسجّلة. أثناء التسميع، اضغط على الكلمة التي أخطأت فيها مرة لتحديدها كـ<span className="text-[#e0626f]">خطأ</span>، ومرتين لتحديدها كـ<span className="text-[#e3a948]">تردد</span>.</p>
          )}
        </section>

        {cards.length > 0 && (
          <p className="mt-4 text-center text-[11px] text-muted">
            التقدّم محفوظ في هذا المتصفح فقط. لتصفير صفحة: افتحها من الخريطة، أو
            <button className="mx-1 text-accent hover:underline" onClick={async () => { if (await askConfirm('مسح جدول المراجعة', 'سيُمسح جدول المراجعة لجميع الصفحات. لا يمكن التراجع عن ذلك. إذا كنت متأكدًا فاضغط «امسح».', 'امسح')) cards.forEach(c => forgetPage(c.page)) }}>مسح الجدول بالكامل</button>.
          </p>
        )}
        <Credit />
      </div>
    </div>
  )
}
