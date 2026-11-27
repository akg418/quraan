import { useEffect, useMemo, useRef, useState } from 'react'
import type { Division, Surah } from '../api'
import { normalizeArabic, toArabicDigits } from '../api'
import { useNotes } from '../notes'
import { FawasilList, HighlightList } from './Marks'
import { useMarks } from '../marks'

export type NavTab = 'surah' | 'juz' | 'notes' | 'fawasil' | 'hl'
type Tab = NavTab
export const openNavigator = (tab: NavTab) => dispatchEvent(new CustomEvent('open-navigator', { detail: tab }))

// Side panel opened from inside the reader: jump to any surah / juz, or back to a note.
export default function Navigator({ tab: initial = 'surah', surahs, juz, current, onClose, onSurah, onJuz, onVerse }: {
  tab?: NavTab
  surahs: Surah[]
  juz: Division[]
  current: { surah?: number; juz?: number }
  onClose: () => void
  onSurah: (id: number) => void
  onJuz: (n: number) => void
  onVerse: (s: number, a: number, page: number) => void
}) {
  const [tab, setTab] = useState<Tab>(initial)
  useEffect(() => setTab(initial), [initial])
  const marks = useMarks()
  const [q, setQ] = useState('')
  const notes = useNotes()
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    if (matchMedia('(hover: hover)').matches) input.current?.focus({ preventScroll: true })
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  // bring the current surah / juz into view when a tab opens
  useEffect(() => {
    if (q) return
    requestAnimationFrame(() => list.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'center' }))
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  const nq = normalizeArabic(q.trim())
  const num = Number(q.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))))
  const shownSurahs = useMemo(() => !nq ? surahs : surahs.filter(s =>
    normalizeArabic(s.name).includes(nq) || s.nameSimple.toLowerCase().includes(q.trim().toLowerCase()) || (num > 0 && s.id === num)), [nq, num, q, surahs])
  const shownNotes = !nq ? notes : notes.filter(n => normalizeArabic(n.text).includes(nq) || normalizeArabic(surahs[n.s - 1]?.name ?? '').includes(nq))

  const tabBtn = (t: Tab, label: string, count?: number) => (
    <button onClick={() => setTab(t)} className={`flex-1 rounded-lg px-0.5 py-1.5 text-[13px] whitespace-nowrap transition ${tab === t ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
      {label}{count ? <span className="mr-1 text-[11px] tabular-nums opacity-70">({toArabicDigits(count)})</span> : null}
    </button>
  )
  const row = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-accent-soft'

  return (
    <div className="fixed inset-0 z-[55]" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside role="dialog" aria-label="انتقال سريع"
        className="nav-panel absolute inset-y-0 right-0 flex w-[min(380px,92vw)] flex-col border-l border-line bg-bg-2/97 shadow-2xl backdrop-blur">
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="text-sm font-medium">انتقال سريع</h2>
          <button onClick={onClose} aria-label="إغلاق" className="grid size-8 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="px-4 pt-3">
          <div className="flex rounded-xl border border-line bg-bg p-0.5">
            {tabBtn('surah', 'السور')}{tabBtn('juz', 'الأجزاء')}{tabBtn('fawasil', 'الفواصل')}{tabBtn('hl', 'التمييز')}{tabBtn('notes', 'الملاحظات')}
          </div>
          {(tab === 'surah' || tab === 'notes') && (
            <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'surah' ? 'ابحث باسم السورة أو رقمها' : 'ابحث في الملاحظات'}
              className="mt-3 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none placeholder:text-muted/70 focus:border-accent" />
          )}
        </div>

        <div ref={list} className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
          {tab === 'surah' && shownSurahs.map(s => (
            <button key={s.id} className={`${row} ${s.id === current.surah ? 'bg-accent-soft/70' : ''}`} data-current={s.id === current.surah || undefined}
              onClick={() => onSurah(s.id)}>
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg border text-xs tabular-nums ${s.id === current.surah ? 'border-accent text-accent' : 'border-line text-muted'}`}>{toArabicDigits(s.id)}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-quran text-lg leading-tight">{s.name}</span>
                <span className="block text-[11px] text-muted">{s.revelation === 'makkah' ? 'مكية' : 'مدنية'} · {toArabicDigits(s.versesCount)} آية</span>
              </span>
              <span className="text-[11px] text-muted tabular-nums">ص {toArabicDigits(s.startPage)}</span>
            </button>
          ))}
          {tab === 'surah' && shownSurahs.length === 0 && <p className="p-6 text-center text-sm text-muted">لا توجد سورة بهذا الاسم</p>}

          {tab === 'juz' && (
            <div className="grid grid-cols-3 gap-2 p-2">
              {juz.map(d => (
                <button key={d.number} data-current={d.number === current.juz || undefined} onClick={() => onJuz(d.number)}
                  className={`rounded-xl border px-2 py-3 text-center transition hover:border-accent/60 hover:bg-accent-soft ${d.number === current.juz ? 'border-accent bg-accent-soft text-accent' : 'border-line'}`}>
                  <span className="block text-[11px] text-muted">الجزء</span>
                  <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
                  <span className="block text-[10px] text-muted">ص {toArabicDigits(d.startPage)}</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'fawasil' && <FawasilList surahs={surahs} fawasil={marks.fawasil} onGo={f => onVerse(f.s, f.a, f.page)} />}
          {tab === 'hl' && <HighlightList surahs={surahs} onGo={onVerse} />}

          {tab === 'notes' && (shownNotes.length ? shownNotes.map(n => (
            <button key={`${n.s}:${n.a}`} className={`${row} items-start`} onClick={() => onVerse(n.s, n.a, n.page)}>
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-accent/40 text-accent">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted"><span className="font-quran text-base text-ink">سورة {surahs[n.s - 1]?.name}</span> – آية {toArabicDigits(n.a)} · ص {toArabicDigits(n.page)}</span>
                <span className="mt-0.5 line-clamp-2 block text-sm leading-relaxed" dir="auto">{n.text}</span>
              </span>
            </button>
          )) : (
            <div className="p-6 text-center text-sm leading-relaxed text-muted">
              {notes.length ? 'لا توجد ملاحظات مطابقة' : <>لا توجد ملاحظات بعد.<br />اضغط على <b className="text-accent">رقم أي آية</b> أو كليك يمين على أي كلمة (ضغطة مطوّلة على الموبايل) لإضافة ملاحظة.</>}
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
