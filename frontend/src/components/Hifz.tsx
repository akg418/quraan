import type { Division, Surah } from '../api'
import { surahAtPage, toArabicDigits } from '../api'
import type { Card } from '../hifz'
import { clearMark, daysWord, forgetPage, today, useHifz } from '../hifz'
import Credit from './Credit'

const card = 'rounded-2xl border border-line bg-bg-2/70'
const GRADE: Record<number, string> = { 0: 'نسيت', 3: 'صعب', 4: 'جيد', 5: 'ممتاز' }

// strength of a page from its review interval → cell shade on the map
const shade = (c?: Card) => !c ? 'bg-line/40' : c.interval >= 30 ? 'bg-accent' : c.interval >= 10 ? 'bg-accent/75' : c.interval >= 4 ? 'bg-accent/50' : c.grade < 3 ? 'bg-[#e0626f]/70' : 'bg-accent/25'

// Memorization review: what is due today, a map of all 604 pages, logged mistakes, and a random quiz.
export default function Hifz({ surahs, juz, theme, onToggleTheme, onHome, onOpenPage, onOpenVerse }: {
  surahs: Surah[]
  juz: Division[]
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onHome: () => void
  onOpenPage: (page: number, test: boolean) => void
  onOpenVerse: (s: number, a: number, p: number) => void
}) {
  const h = useHifz()
  const t = today()
  const cards = Object.values(h.cards)
  const due = cards.filter(c => c.due <= t).sort((a, b) => a.due - b.due || a.page - b.page)
  const upcoming = cards.filter(c => c.due > t).sort((a, b) => a.due - b.due).slice(0, 6)
  const marks = Object.entries(h.marks).sort(([, x], [, y]) => x.page - y.page || x.s - y.s || x.a - y.a || x.p - y.p)
  const marksByPage = new Map<number, number>()
  marks.forEach(([, m]) => marksByPage.set(m.page, (marksByPage.get(m.page) ?? 0) + 1))
  const sname = (page: number) => surahAtPage(surahs, page)?.name ?? ''

  const tile = (label: string, value: number, sub?: string) => (
    <div className={`${card} px-4 py-3`}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{toArabicDigits(value)}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
    </div>
  )

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-16">
        <div className="flex h-16 items-center justify-between">
          <button onClick={onHome} className="flex items-center gap-1 rounded-full px-3 py-2 text-sm text-muted transition hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
            الفهرس
          </button>
          <h1 className="font-medium">مراجعة الحفظ</h1>
          <button onClick={onToggleTheme} aria-label="تبديل الوضع" className="grid size-10 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d={theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} />
            </svg>
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tile('صفحات بتراجعها', cards.length)}
          {tile('مستحقة النهارده', due.length)}
          {tile('أخطاء متسجلة', marks.filter(([, m]) => m.kind === 'mistake').length)}
          {tile('مواضع تردد', marks.filter(([, m]) => m.kind === 'stuck').length)}
        </div>

        {/* due today */}
        <section className={`${card} mb-4`}>
          <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="font-medium">مراجعة النهارده</h2>
            {upcoming.length > 0 && <span className="text-[11px] text-muted">الجاي: {upcoming.map(c => `ص ${toArabicDigits(c.page)} ${daysWord(c.due - t)}`).join(' · ')}</span>}
          </header>
          {due.length ? (
            <div className="divide-y divide-line">
              {due.map(c => (
                <div key={c.page} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <span className="grid size-10 place-items-center rounded-xl border border-accent/40 text-sm tabular-nums text-accent">{toArabicDigits(c.page)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-quran text-lg leading-tight">سورة {sname(c.page)}</span>
                    <span className="block text-[11px] text-muted">
                      آخر تقييم: {GRADE[c.grade]} · {c.due < t ? `متأخرة ${toArabicDigits(t - c.due)} يوم` : 'مستحقة النهارده'}
                      {marksByPage.get(c.page) ? ` · ${toArabicDigits(marksByPage.get(c.page)!)} علامة` : ''}
                    </span>
                  </span>
                  <button onClick={() => onOpenPage(c.page, true)} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90">سمّع</button>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-5 text-sm leading-relaxed text-muted">
              {cards.length ? 'مفيش مراجعة مستحقة النهارده. ما شاء الله!' : <>لسه ما بدأتش. افتح أي صفحة في المصحف، ودوس على زرار <b className="text-accent">اختبار الحفظ</b> فوق، وسمّع الصفحة، وقيّمها. هنا هيظهرلك إمتى تراجعها تاني.</>}
            </p>
          )}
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
                        title={`ص ${p} · ${sname(p)}${c ? ` · المراجعة ${daysWord(c.due - t)}` : ''}${m ? ` · ${m} علامة` : ''}`}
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
                    <a href={`#/similar?s=${m.s}`} className="text-muted hover:text-accent" title="ممكن يكون الخطأ من آية شبيهة">متشابهات السورة</a>
                    <button onClick={() => onOpenPage(m.page, true)} className="text-accent hover:underline">سمّع الصفحة</button>
                    <button onClick={() => clearMark(k)} className="text-muted hover:text-ink" title="شيل العلامة">✕</button>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-5 text-sm text-muted">مفيش علامات. وانت بتسمّع، دوس على الكلمة اللي غلطت فيها مرة تتعلّم <span className="text-[#e0626f]">خطأ</span>، ومرتين تتعلّم <span className="text-[#e3a948]">تردد</span>.</p>
          )}
        </section>

        {cards.length > 0 && (
          <p className="mt-4 text-center text-[11px] text-muted">
            التقدّم محفوظ في المتصفح ده بس. لتصفير صفحة: افتحها من الخريطة، أو
            <button className="mx-1 text-accent hover:underline" onClick={() => { if (confirm('تمسح جدول المراجعة لكل الصفحات؟')) cards.forEach(c => forgetPage(c.page)) }}>امسح الجدول كله</button>.
          </p>
        )}
        <Credit />
      </div>
    </div>
  )
}
