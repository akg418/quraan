import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Division, Surah } from '../api'
import { toArabicDigits as ar } from '../api'
import { dayNo, today } from '../khatma'
import { MAX_DAYS, againReview, doneOf, doneToday, endReview, markReview, pagesOf, pagesWord, partsOf, rowsOf, startReview, unmarkReview, useReview, type Choice, type Plan } from '../review'
import { CheckIcon } from './Icons'
import { PLAN_BOX, PLAN_LINE, PLAN_MAIN, PLAN_QUIET, PlanBar } from './KhatmaCard'
import { Card, Line, Main, Pills, Sheet, Stepper, Tabs } from './Sheet'

const DAYS = [5, 7, 10, 15, 30]
const dayName = new Intl.DateTimeFormat('ar-EG-u-ca-gregory-nu-arab', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const pagesRun = (from: number, to: number) => (from === to ? `ص ${ar(from)}` : `ص ${ar(from)} – ${ar(to)}`)
let last: Choice = { juz: [], surahs: [], days: 7 } // what was chosen, for coming back to it

// The plan for reviewing what is memorized, on the home page under the khatma's (feature: review).
export default function ReviewCard({ surahs, juz, onOpen }: { surahs: Surah[]; juz: Division[]; onOpen: (kind: 'surah', id: number, page: number) => void }) {
  const p = useReview()
  const [sheet, setSheet] = useState<'pick' | 'table' | null>(null)
  return (
    <>
      {p ? <Running p={p} surahs={surahs} juz={juz} onOpen={onOpen} onTable={() => setSheet('table')} /> : <None onPick={() => setSheet('pick')} />}
      {sheet && createPortal(<ReviewSheet surahs={surahs} juz={juz} first={sheet} onClose={() => setSheet(null)} />, document.body)}
    </>
  )
}

function None({ onPick }: { onPick: () => void }) {
  return (
    <section aria-label="خطة المراجعة" className={PLAN_BOX}>
      <h2 className="font-medium">خطة المراجعة</h2>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">اختر ما تحفظه من أجزاء وسور، والمدة، ويُقسَم على جدول يومي.</p>
        <button onClick={onPick} className={`${PLAN_MAIN} mr-auto`}>اختر</button>
      </div>
    </section>
  )
}

function Running({ p, surahs, juz, onOpen, onTable }: { p: Plan; surahs: Surah[]; juz: Division[]; onOpen: (kind: 'surah', id: number, page: number) => void; onTable: () => void }) {
  const done = doneOf(p), over = done >= p.pages.length, marked = doneToday(p)
  const next = rowsOf(p).find(r => !r.done)
  const parts = next ? partsOf(p, next.pages, surahs, juz) : []
  return (
    <section aria-label="خطة المراجعة" className={PLAN_BOX}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{over ? 'تمّت المراجعة، ثبّت الله حفظك' : marked ? 'أتممت مراجعة اليوم' : 'مراجعة اليوم'}</h2>
        <span className="shrink-0 text-xs text-muted">{ar(done)} من {ar(p.pages.length)} صفحة</span>
      </div>
      <PlanBar part={done / p.pages.length} />
      {parts.length > 0 && <div className="mt-3 space-y-1 text-sm text-muted">{parts.map((x, i) => <p key={x.from}>{marked && !i ? 'التالي: ' : ''}{pagesRun(x.from, x.to)} · <span className="font-quran text-base">{x.names}</span></p>)}</div>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {over ? <button onClick={againReview} className={PLAN_MAIN}>جولة جديدة</button> : <>
          {!marked && <button onClick={markReview} className={`${PLAN_MAIN} px-4!`}>أتممت مراجعة اليوم</button>}
          {parts[0] && <button onClick={() => onOpen('surah', parts[0].surah, parts[0].from)} className={`${PLAN_LINE} px-4!`}>{marked ? 'راجع التالي' : 'راجع'}</button>}
        </>}
        <button onClick={onTable} className={`${PLAN_LINE} px-4!`}>الجدول</button>
        {marked && <button onClick={unmarkReview} className={PLAN_QUIET}>تراجع</button>}
      </div>
    </section>
  )
}

// What to review and in how many days; then the table made of it
function ReviewSheet({ surahs, juz, first, onClose }: { surahs: Surah[]; juz: Division[]; first: 'pick' | 'table'; onClose: () => void }) {
  const [view, setView] = useState(first)
  const [sure, setSure] = useState(false)
  const p = useReview()
  return (
    <Sheet name="خطة المراجعة" onClose={onClose}>{close => (
      view === 'table' && p
        ? <>
          <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
            <h2 className="font-medium">{sure ? 'إلغاء الخطة؟' : 'جدول المراجعة'}</h2>
            {sure
              ? <span className="flex"><button onClick={() => { last = { juz: p.juz, surahs: p.surahs, days: p.days }; setSure(false); setView('pick'); endReview() }} className={`${PLAN_QUIET} text-[#e0626f]!`}>نعم</button><button onClick={() => setSure(false)} className={PLAN_QUIET}>لا</button></span>
              : <button onClick={() => setSure(true)} className={PLAN_QUIET}>إلغاء الخطة</button>}
          </div>
          <Table surahs={surahs} juz={juz} />
          <Main onClick={close}>تم</Main>
        </>
        : <Pick surahs={surahs} juz={juz} onDone={() => setView('table')} />
    )}</Sheet>
  )
}

function Pick({ surahs, juz, onDone }: { surahs: Surah[]; juz: Division[]; onDone: () => void }) {
  const [c, setC] = useState(last)
  const [tab, setTab] = useState<'juz' | 'surah'>('juz')
  const change = (to: Partial<Choice>) => { last = { ...c, ...to }; setC(last) }
  const flip = (list: number[], n: number) => (list.includes(n) ? list.filter(x => x !== n) : [...list, n].sort((a, b) => a - b))
  const pages = pagesOf(c, surahs, juz), n = pages.length
  // a surah all of it in the chosen juz is there already
  const at = (s: number, a: number) => s * 1000 + a
  const chosen = juz.filter(j => c.juz.includes(j.number))
  const within = (s: Surah) => { // over juz side by side too
    let a = at(s.id, 1)
    for (const j of chosen) if (at(j.first.s, j.first.a) <= a && a <= at(j.last.s, j.last.a)) { if (at(j.last.s, j.last.a) >= at(s.id, s.versesCount)) return true; a = j.last.a < (surahs[j.last.s - 1]?.versesCount ?? 0) ? at(j.last.s, j.last.a + 1) : at(j.last.s + 1, 1) }
    return false
  }
  const cell = (on: boolean) => `min-h-11 rounded-xl border transition disabled:opacity-60 ${on ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-line hover:border-accent/50'}`
  const daily = Math.ceil(n / c.days)
  return (
    <>
      <h2 className="mb-1 font-medium">خطة المراجعة</h2>
      <p className="mb-3 text-muted">اختر أجزاء كاملة، أو سورًا، أو من الاثنين معًا.</p>
      <Tabs name="ما تراجعه" value={tab} onChange={setTab} tabs={[['juz', `الأجزاء${c.juz.length ? ` (${ar(c.juz.length)})` : ''}`], ['surah', `السور${c.surahs.length ? ` (${ar(c.surahs.length)})` : ''}`]]} />
      <div className="scroll-thin mb-4 h-[min(32vh,17.5rem)] overflow-y-auto overscroll-contain" key={tab}>
        {tab === 'juz'
          ? <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="الأجزاء">{juz.map(j => <button key={j.number} aria-pressed={c.juz.includes(j.number)} aria-label={`الجزء ${ar(j.number)}`} onClick={() => change({ juz: flip(c.juz, j.number) })} className={cell(c.juz.includes(j.number))}>{ar(j.number)}</button>)}</div>
          : <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="السور">{surahs.map(s => { const all = within(s), on = all || c.surahs.includes(s.id); return <button key={s.id} disabled={all} title={all ? 'ضمن الأجزاء التي اخترتها' : undefined} aria-pressed={on} onClick={() => change({ surahs: flip(c.surahs, s.id) })} className={`${cell(on)} truncate px-1.5 pb-1.5 font-quran text-base leading-none`}>{s.name}</button> })}</div>}
      </div>
      <Card>
        <Line title="المدة بالأيام"><Stepper name="عدد الأيام" value={c.days} max={MAX_DAYS} onChange={days => change({ days })} /></Line>
        <div className="flex justify-center px-2 py-1.5"><Pills name="مدد مقترحة" value={c.days} onChange={days => change({ days })} items={DAYS.map(d => [d, ar(d)])} /></div>
      </Card>
      <p aria-live="polite" className="mb-3 text-center text-muted">{!n ? 'لم تختر شيئًا بعد' : n < c.days ? `${pagesWord(n)}: صفحة كل يوم، وتنتهي قبل المدة` : `${pagesWord(n)}، ${n % c.days ? 'حتى ' : ''}${pagesWord(daily)} في اليوم`}</p>
      <div className="flex gap-2">
        <Main disabled={!n} onClick={() => { startReview(c, pages); onDone() }}>أنشئ الجدول</Main>
        {n > 0 && <button onClick={() => change({ juz: [], surahs: [] })} className={PLAN_QUIET}>مسح</button>}
      </div>
    </>
  )
}

function Table({ surahs, juz }: { surahs: Surah[]; juz: Division[] }) {
  const p = useReview()
  if (!p) return null
  const now = today()
  return (
    <>
      <p className="mb-3 text-muted">{pagesWord(p.pages.length)}. وما فاتك يُوزَّع على الأيام الباقية.</p>
      <ol className="sheet-card mb-4 overflow-hidden rounded-2xl">
        {rowsOf(p).map((r, i) => (
          <li key={i} aria-current={r.day === now ? 'date' : undefined} className={`flex items-center gap-3 px-4 py-2.5 ${r.done ? 'text-muted' : ''}`}>
            <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[13px] tabular-nums ${r.done ? 'bg-accent text-bg' : r.day === now ? 'bg-accent-soft text-accent ring-1 ring-accent' : 'bg-ink/[0.06]'}`}>{r.done ? <><CheckIcon /><span className="sr-only">تمّ</span></> : ar(i + 1)}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted">{r.day === now ? 'اليوم، ' : ''}{dayName.format(dayNo(r.day) * 86400000)}</span>
              {partsOf(p, r.pages, surahs, juz).map(x => <span key={x.from} className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-quran text-base">{x.names}</span><span className="shrink-0 text-[13px]">{pagesRun(x.from, x.to)}</span></span>)}
            </span>
          </li>
        ))}
      </ol>
    </>
  )
}
