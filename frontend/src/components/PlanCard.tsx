import { useEffect, useRef, useState } from 'react'
import { toArabicDigits as ar } from '../api'
import { afterPaint } from '../afterPaint'
import { hapticTick } from '../haptics'
import { countIn, dayWord, daysWord, missedOf, pagesRun, pagesWord, rearranged, today, type Part, type Row, type Store } from '../plan'
import { CheckIcon } from './Icons'
import { Main } from './Sheet'

// What the cards of the khatma and of the review have in common, on the home page: today's portion, the table of the
// days, and the way to have it on paper (PlanPaper.tsx).
export const PLAN_BOX = 'mb-5 rounded-2xl border border-line bg-bg-2/70 p-4'
export const PLAN_LINE = 'min-h-11 rounded-xl border border-line px-4 text-sm transition hover:border-accent hover:text-accent'
export const PLAN_MAIN = 'min-h-11 rounded-xl bg-accent px-4 text-sm font-medium text-bg transition hover:opacity-90'
export const PLAN_QUIET = 'min-h-11 rounded-xl px-3 text-sm text-muted transition hover:text-ink'

export type Words = { name: string; day: string; did: string; read: string; readNext: string; over: string; again: string; ended: string; table: string }
type AnyPlan = { rows: Row[] }

export function PlanCard<T extends AnyPlan>({ p, store, words, parts, onOpen, onTable, onPaper, onAgain }: { p: T; store: Store<T>; words: Words; parts: (r: Row) => Part[]; onOpen: (kind: 'surah', id: number, page: number) => void; onTable: () => void; onPaper: () => void; onAgain: () => void }) {
  const now = today(), left = p.rows.filter(r => !r.done)
  const mine = p.rows.find(r => r.day === now), missed = missedOf(p.rows).length
  const next = mine && !mine.done ? mine : left.find(r => r.day > now) ?? left[0]
  const total = countIn(p.rows), done = total - countIn(left)
  const shown = next ? parts(next) : []
  const lead = !next || next === mine ? '' : next.day > now ? 'التالي: ' : 'مما فاتك: '
  return (
    <section aria-label={words.name} className={PLAN_BOX}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{!next ? words.over : mine?.done ? words.did : next.day < now ? words.ended : words.day}</h2>
        <span className="shrink-0 text-xs text-muted">{ar(done)} من {ar(total)} صفحة</span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${done / total * 100}%` }} /></div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0 space-y-1 text-sm text-muted">
          {shown.map((x, i) => <p key={x.from}>{i ? '' : lead}{pagesRun(x)} · <span className="font-quran text-base">{x.names}</span></p>)}
          {missed > 0 && next && next.day >= now && <p className="text-xs">فاتك {daysWord(missed)}، وتجد ذلك في الجدول</p>}
        </div>
        <PaperButton rows={p.rows} name={words.name} onClick={onPaper} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {!next ? <button onClick={onAgain} className={PLAN_MAIN}>{words.again}</button> : <>
          {next === mine && <button onClick={() => store.toggle(now)} className={PLAN_MAIN}>{words.did}</button>}
          {shown[0] && <button onClick={() => onOpen('surah', shown[0].surah, shown[0].from)} className={PLAN_LINE}>{next && next.day > now ? words.readNext : words.read}</button>}
        </>}
        <button onClick={onTable} className={PLAN_LINE}>الجدول</button>
        {mine?.done && <button onClick={() => store.toggle(now)} className={PLAN_QUIET}>تراجع</button>}
      </div>
    </section>
  )
}

// A small sheet of paper lying on the card, with the first of its stars coloured as the days are done
const STAR = Array.from({ length: 16 }, (_, i) => { const r = i % 2 ? 0.765 : 1, a = i * Math.PI / 8; return `${(r * Math.sin(a)).toFixed(3)},${(-r * Math.cos(a)).toFixed(3)}` }).join(' ')
function PaperButton({ rows, name, onClick }: { rows: Row[]; name: string; onClick: () => void }) {
  const full = Math.round(rows.filter(r => r.done).length / rows.length * 8)
  return (
    <button onClick={onClick} aria-label={`${name} على ورقة تطبعها`} title="الجدول على ورقة تطبعها" className="group flex shrink-0 flex-col items-center gap-1 rounded-xl px-2 pt-1 pb-0.5 text-[11px] text-muted transition hover:text-accent">
      <svg viewBox="0 0 40 50" className="h-[50px] w-10 -rotate-[7deg] drop-shadow-[0_2px_3px_rgb(0_0_0/.22)] transition-transform duration-300 group-hover:-translate-y-1 group-hover:rotate-0 motion-reduce:transition-none" aria-hidden>
        <path d="M2 1h27l9 9v38a1 1 0 01-1 1H2a1 1 0 01-1-1V2a1 1 0 011-1z" fill="#fffdf8" stroke="#c9b68c" strokeWidth=".7" />
        <path d="M29 1v8a1 1 0 001 1h8z" fill="#efe6d0" stroke="#c9b68c" strokeWidth=".7" strokeLinejoin="round" />
        {Array.from({ length: 8 }, (_, i) => {
          const x = i < 4 ? 33.5 : 16.5, y = 17 + (i % 4) * 8
          return <g key={i}><polygon points={STAR} transform={`translate(${x} ${y}) scale(2.6)`} fill={i < full ? '#9e7528' : 'none'} stroke="#9e7528" strokeWidth=".26" /><path d={`M${x - 5} ${y}h-7.500`} stroke="#8d8371" strokeWidth="1.1" strokeLinecap="round" /></g>
        })}
      </svg>
      على ورقة
    </button>
  )
}

// The days, each to be ticked by itself
export function PlanTable<T extends AnyPlan>({ store, words, parts, onCancel, close }: { store: Store<T>; words: Words; parts: (r: Row) => Part[]; onCancel: () => void; close: () => void }) {
  const p = store.use()
  const [sure, setSure] = useState(false)
  const [before, setBefore] = useState<T | null>(null) // the plan as it was before its missed days were spread, for taking that back
  const list = useRef<HTMLOListElement>(null)
  // opened at today, unless days were missed: what to do with them is said at the top
  useEffect(() => { if (!missedOf(store.get()?.rows ?? []).length) afterPaint(() => { const el = list.current?.querySelector('[aria-current]'); if (el && el !== list.current?.firstElementChild) el.scrollIntoView({ block: 'center' }) }) }, [store])
  if (!p) return null
  const now = today(), missed = missedOf(p.rows)
  const then = missed.length ? rearranged(p.rows).find(r => !r.done) : undefined
  return (
    <>
      <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
        <h2 className="font-medium">{sure ? 'إلغاء الخطة؟' : words.table}</h2>
        {sure
          ? <span className="flex"><button onClick={() => { setSure(false); onCancel() }} className={`${PLAN_QUIET} text-[#e0626f]!`}>نعم</button><button onClick={() => setSure(false)} className={PLAN_QUIET}>لا</button></span>
          : <button onClick={() => setSure(true)} className={PLAN_QUIET}>إلغاء الخطة</button>}
      </div>
      <p className="mb-3 text-muted">{pagesWord(countIn(p.rows))} في {p.rows.length === 2 ? 'يومين' : daysWord(p.rows.length)}. علّم كل يوم تتمّه، بأي ترتيب.</p>
      {then ? (
        <div className="sheet-card mb-3 flex items-center gap-3 rounded-2xl py-2 pr-4 pl-2">
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed">فاتك {daysWord(missed.length)}. علّم ما أتممته، أو وزّع الباقي {p.rows.at(-1)!.day < now ? 'على أيام جديدة' : 'على الأيام الآتية'}: {pagesWord(countIn([then]))} في اليوم.</p>
          <button onClick={() => { setBefore(p); store.rearrange() }} className={`${PLAN_LINE} shrink-0`}>وزّعه</button>
        </div>
      ) : before && (
        <div role="status" className="sheet-card mb-3 flex items-center gap-3 rounded-2xl py-2 pr-4 pl-2">
          <p className="min-w-0 flex-1 text-[13px]">وُزِّع ما فاتك. وإن كنت طبعت الجدول فاطبعه من جديد.</p>
          <button onClick={() => { store.set(before); setBefore(null) }} className={`${PLAN_QUIET} shrink-0`}>تراجع</button>
        </div>
      )}
      <ol ref={list} className="sheet-card mb-4 overflow-hidden rounded-2xl">
        {p.rows.map((r, i) => (
          <li key={r.day} aria-current={r.day === now ? 'date' : undefined}>
            <button role="checkbox" aria-checked={!!r.done} onClick={() => { setBefore(null); hapticTick(); store.toggle(r.day) }} className={`flex w-full items-center gap-3 px-4 py-2.5 text-right transition hover:bg-accent-soft ${r.done ? 'text-muted' : ''}`}>
              <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[13px] tabular-nums transition-colors ${r.done ? 'bg-accent text-bg' : r.day === now ? 'bg-accent-soft text-accent ring-2 ring-accent' : 'text-muted ring-1 ring-ink/25'}`}>{r.done ? <CheckIcon className="size-4" /> : ar(i + 1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted">{r.day === now ? 'اليوم، ' : ''}{dayWord(r.day)}{!r.done && r.day < now ? ' · فاتك' : ''}</span>
                {parts(r).map(x => <span key={x.from} className="flex items-baseline justify-between gap-3"><span className="min-w-0 font-quran text-base">{x.names}</span><span className="shrink-0 text-[13px]">{pagesRun(x)}</span></span>)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <Main onClick={close}>تم</Main>
    </>
  )
}
