import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Division, Surah } from '../api'
import { toArabicDigits as ar } from '../api'
import { pagesIn, pagesWord, type Row } from '../plan'
import { MAX_DAYS, againReview, endReview, pagesOf, partsOf, review, startReview, type Choice } from '../review'
import { PLAN_BOX, PLAN_MAIN, PLAN_QUIET, PlanCard, PlanTable, type Words } from './PlanCard'
import PlanPaper from './PlanPaper'
import { Card, Line, Main, Pills, Sheet, Stepper, Tabs } from './Sheet'

const DAYS = [5, 7, 10, 15, 30]
const WORDS: Words = { name: 'خطة المراجعة', day: 'مراجعة اليوم', did: 'أتممت مراجعة اليوم', read: 'راجع', readNext: 'راجع التالي', over: 'تمّت المراجعة، ثبّت الله حفظك', again: 'جولة جديدة', ended: 'انتهت أيام المراجعة', table: 'جدول المراجعة' }
let last: Choice = { juz: [], surahs: [], days: 7 } // what was chosen, for coming back to it

// The plan for reviewing what is memorized, on the home page under the khatma's (feature: review).
export default function ReviewCard({ surahs, juz, onOpen }: { surahs: Surah[]; juz: Division[]; onOpen: (kind: 'surah', id: number, page: number) => void }) {
  const p = review.use()
  const [sheet, setSheet] = useState<'pick' | 'table' | 'paper' | null>(null)
  const parts = (r: Row) => { const c = review.get(); return c ? partsOf(c, pagesIn(r), surahs, juz) : [] }
  const shut = () => setSheet(null)
  return (
    <>
      {p ? <PlanCard p={p} store={review} words={WORDS} parts={parts} onOpen={onOpen} onTable={() => setSheet('table')} onPaper={() => setSheet('paper')} onAgain={againReview} /> : (
        <section aria-label={WORDS.name} className={PLAN_BOX}>
          <h2 className="font-medium">خطة المراجعة</h2>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">اختر ما تحفظه من أجزاء وسور، والمدة، ويُقسَم على جدول يومي.</p>
            <button onClick={() => setSheet('pick')} className={`${PLAN_MAIN} mr-auto`}>اختر</button>
          </div>
        </section>
      )}
      {(sheet === 'pick' || sheet === 'table') && createPortal(
        <Sheet name={WORDS.name} onClose={shut}>{close => (sheet === 'table' && p
          ? <PlanTable store={review} words={WORDS} parts={parts} close={close} onCancel={() => { last = { juz: p.juz, surahs: p.surahs, days: p.days }; setSheet('pick'); endReview() }} />
          : <Pick surahs={surahs} juz={juz} onDone={() => setSheet('table')} />)}</Sheet>, document.body)}
      {sheet === 'paper' && p && <PlanPaper rows={p.rows} title="مراجعة الحفظ" name="ورقة المراجعة" file="review" parts={parts} onClose={shut} />}
    </>
  )
}

// What to review and in how many days; then the table made of it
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
