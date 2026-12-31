import { useState } from 'react'
import type { Surah } from '../api'
import { TOTAL_PAGES, surahAtPage, toArabicDigits as ar } from '../api'
import { endKhatma, markPortion, portion, startKhatma, unmarkPortion, useKhatma } from '../khatma'
import { Pills } from './Sheet'

const DAYS = [7, 10, 15, 30, 60, 90]
// what the two plans share (ReviewCard.tsx)
export const PLAN_BOX = 'mb-5 rounded-2xl border border-line bg-bg-2/70 p-4'
export const PLAN_LINE = 'min-h-11 rounded-xl border border-line px-5 text-sm transition hover:border-accent hover:text-accent'
export const PlanBar = ({ part }: { part: number }) => <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${part * 100}%` }} /></div>
export const PLAN_MAIN = 'min-h-11 rounded-xl bg-accent px-5 text-sm font-medium text-bg transition hover:opacity-90'
export const PLAN_QUIET = 'min-h-11 rounded-xl px-3 text-sm text-muted transition hover:text-ink'

// The khatma plan, on the home page (feature: khatma).
export default function KhatmaCard({ surahs, onOpen }: { surahs: Surah[]; onOpen: (kind: 'surah', id: number, page: number) => void }) {
  const p = useKhatma()
  const [days, setDays] = useState(30)
  const [sure, setSure] = useState(false)
  if (!p) return (
    <section aria-label="خطة الختمة" className={PLAN_BOX}>
      <h2 className="font-medium">خطة ختمة</h2>
      <p className="mt-1 text-sm text-muted">اختر المدة بالأيام، ويُقسَم المصحف على وردٍ يومي.</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Pills name="عدد الأيام" value={days} onChange={setDays} items={DAYS.map(d => [d, ar(d)])} />
        <button onClick={() => startKhatma(days)} className={PLAN_MAIN}>ابدأ</button>
      </div>
    </section>
  )
  const over = p.done >= TOTAL_PAGES
  const t = portion(p)
  const name = (n: number) => surahAtPage(surahs, n)?.name ?? ''
  const s = surahAtPage(surahs, t.from)
  return (
    <section aria-label="خطة الختمة" className={PLAN_BOX}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{over ? 'تمّت الختمة، تقبّل الله منك' : t.doneToday ? 'أتممت ورد اليوم' : 'ورد اليوم'}</h2>
        <span className="shrink-0 text-xs text-muted">{ar(p.done)} من {ar(TOTAL_PAGES)} صفحة</span>
      </div>
      <PlanBar part={p.done / TOTAL_PAGES} />
      {!over && <p className="mt-3 text-sm text-muted">
        {t.doneToday ? 'التالي: ' : ''}{t.from === t.to ? `صفحة ${ar(t.from)}` : `من صفحة ${ar(t.from)} إلى ${ar(t.to)}`} · <span className="font-quran text-base">{name(t.from) === name(t.to) ? name(t.from) : `${name(t.from)} – ${name(t.to)}`}</span>
      </p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {over ? <button onClick={endKhatma} className={PLAN_MAIN}>ختمة جديدة</button> : <>
          {!t.doneToday && <button onClick={markPortion} className={PLAN_MAIN}>أتممت ورد اليوم</button>}
          {s && <button onClick={() => onOpen('surah', s.id, t.from)} className={PLAN_LINE}>{t.doneToday ? 'اقرأ التالي' : 'اقرأ'}</button>}
        </>}
        {t.doneToday && <button onClick={unmarkPortion} className={PLAN_QUIET}>تراجع</button>}
        {!over && (sure
          ? <span className="mr-auto flex items-center text-sm">إلغاء الخطة؟<button onClick={() => { setSure(false); endKhatma() }} className={`${PLAN_QUIET} text-[#e0626f]!`}>نعم</button><button onClick={() => setSure(false)} className={PLAN_QUIET}>لا</button></span>
          : <button onClick={() => setSure(true)} className={`${PLAN_QUIET} mr-auto`}>إلغاء الخطة</button>)}
      </div>
    </section>
  )
}
