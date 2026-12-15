import { useEffect, useState } from 'react'
import { toArabicDigits, type Surah } from '../api'
import { fetchSurahInfo, type SurahInfo } from '../surahInfo'
import { CloseIcon, SvgIcon } from './Icons'

export default function SurahInfoModal({ surah, onClose }: { surah: Surah; onClose: () => void }) {
  const [info, setInfo] = useState<SurahInfo | null>(null)
  const [activeKey, setActiveKey] = useState<string>('introduction')
  const [err, setErr] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    setInfo(null)
    setErr(false)
    fetchSurahInfo(surah.id)
      .then(d => {
        if (!live) return
        setInfo(d)
        if (d.sections.length && !d.sections.some(s => s.key === 'introduction')) {
          setActiveKey(d.sections[0].key)
        } else {
          setActiveKey('introduction')
        }
      })
      .catch(() => { if (live) setErr(true) })
    return () => { live = false }
  }, [surah.id, attempt])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const pagesLabel = surah.startPage === surah.endPage
    ? `ص ${toArabicDigits(surah.startPage)}`
    : `ص ${toArabicDigits(surah.startPage)} – ${toArabicDigits(surah.endPage)}`
  const currentSection = info?.sections.find(s => s.key === activeKey) ?? info?.sections[0]

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4"
      onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-label={`تعريف سورة ${surah.name}`}
        className="sheet-up relative flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-accent/35 bg-bg-2/98 shadow-2xl backdrop-blur sm:max-h-[82dvh] sm:max-w-xl sm:rounded-3xl sm:border">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line/90 sm:hidden" aria-hidden="true" />

        <header className="flex items-start justify-between gap-3 border-b border-line/70 px-5 pt-4 pb-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <SvgIcon d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" className="size-4 text-accent" />
              <span className="text-xs font-medium text-accent">تعريف ومقاصد السورة</span>
            </div>
            <h2 className="mt-1 font-quran text-2xl leading-snug">سورة {surah.name}</h2>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
              <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5">{surah.revelation === 'makkah' ? 'مكية' : 'مدنية'}</span>
              <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5">{toArabicDigits(surah.versesCount)} آية</span>
              <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5">{pagesLabel}</span>
              <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5">الترتيب {toArabicDigits(surah.id)}</span>
              {info && info.descent > 0 && (
                <span className="rounded-full bg-accent-soft/70 px-2.5 py-0.5 text-accent">النزول {toArabicDigits(info.descent)}</span>
              )}
            </div>
          </div>
          <button onClick={onClose} aria-label="إغلاق"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-ink">
            <CloseIcon className="size-4" />
          </button>
        </header>

        {info && info.sections.length > 1 && (
          <div className="flex flex-wrap gap-1.5 border-b border-line/60 bg-bg/35 px-5 py-2.5">
            {info.sections.map(sec => (
              <button key={sec.key} onClick={() => setActiveKey(sec.key)} aria-pressed={currentSection?.key === sec.key}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${currentSection?.key === sec.key ? 'bg-accent text-bg shadow-sm' : 'bg-ink/[0.05] text-muted hover:bg-accent-soft hover:text-accent'}`}>
                {sec.title}
              </button>
            ))}
          </div>
        )}

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {!info && !err && (
            <p className="py-8 text-center text-sm text-muted">جارٍ تحميل تعريف السورة…</p>
          )}

          {err && (
            <div className="py-6 text-center">
              <p className="text-sm text-muted">تعذّر تحميل تعريف السورة.</p>
              <button onClick={() => setAttempt(n => n + 1)}
                className="mt-3 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-bg transition hover:opacity-90">
                إعادة المحاولة
              </button>
            </div>
          )}

          {info && currentSection && (
            <div className="space-y-4 text-right text-sm leading-[2] text-ink/90" dir="rtl">
              <div
                className="space-y-3 [&_h3]:mt-4 [&_h3]:text-[15px] [&_h3]:font-semibold [&_h3]:text-accent [&_li]:mr-4 [&_li]:list-disc [&_p]:leading-[2] [&_strong]:font-semibold [&_strong]:text-ink"
                dangerouslySetInnerHTML={{ __html: currentSection.html }}
              />
              {info.source && (
                <p className="border-t border-line/60 pt-3 text-xs text-muted">المصدر: {info.source}</p>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
