import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Surah } from '../api'
import { toArabicDigits as ar } from '../api'
import { endKhatma, khatma, khatmaParts, startKhatma } from '../khatma'
import type { Row } from '../plan'
import { PLAN_BOX, PLAN_MAIN, PlanCard, PlanTable, type Words } from './PlanCard'
import PlanPaper from './PlanPaper'
import { Pills, Sheet } from './Sheet'

const DAYS = [7, 10, 15, 30, 60, 90]
const WORDS: Words = { name: 'خطة الختمة', day: 'ورد اليوم', did: 'أتممت ورد اليوم', read: 'اقرأ', readNext: 'اقرأ التالي', over: 'تمّت الختمة، تقبّل الله منك', again: 'ختمة جديدة', ended: 'انتهت أيام الختمة', table: 'جدول الختمة' }

// The khatma plan, on the home page (feature: khatma).
export default function KhatmaCard({ surahs, onOpen }: { surahs: Surah[]; onOpen: (kind: 'surah', id: number, page: number) => void }) {
  const p = khatma.use()
  const [days, setDays] = useState(30)
  const [sheet, setSheet] = useState<'table' | 'paper' | null>(null)
  const parts = (r: Row) => khatmaParts(r, surahs)
  const shut = () => setSheet(null)
  return (
    <>
      {p ? <PlanCard p={p} store={khatma} words={WORDS} parts={parts} onOpen={onOpen} onTable={() => setSheet('table')} onPaper={() => setSheet('paper')} onAgain={endKhatma} /> : (
        <section aria-label={WORDS.name} className={PLAN_BOX}>
          <h2 className="font-medium">خطة ختمة</h2>
          <p className="mt-1 text-sm text-muted">اختر المدة بالأيام، ويُقسَم المصحف على وردٍ يومي.</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Pills name="عدد الأيام" value={days} onChange={setDays} items={DAYS.map(d => [d, ar(d)])} />
            <button onClick={() => startKhatma(days)} className={PLAN_MAIN}>ابدأ</button>
          </div>
        </section>
      )}
      {sheet === 'table' && createPortal(<Sheet name={WORDS.table} onClose={shut}>{close => <PlanTable store={khatma} words={WORDS} parts={parts} close={close} onCancel={() => { close(); endKhatma() }} />}</Sheet>, document.body)}
      {sheet === 'paper' && p && <PlanPaper rows={p.rows} title="ختمة القرآن" name="ورقة الختمة" file="khatma" parts={parts} onClose={shut} />}
    </>
  )
}
