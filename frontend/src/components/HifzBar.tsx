import { useEffect, useRef, useState } from 'react'
import Select from './Select'
import { Folded, useFold } from './Fold'
import { useBack } from '../back'
import type { Place } from './Fold'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import type { Grade, Unit } from '../hifz'
import { daysWord, getHifz, gradePages, hideAll, reveal, setFrom, setTest, setUnit, toggleHint, useHifz } from '../hifz'

// DOM helpers: the hidden words currently on screen, in reading order (right page before left).
const keyOf = (el: HTMLElement) => `${el.dataset.v}:${el.dataset.p}`
const onScreen = (el: Element) => { if (el.closest('.book [aria-hidden]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight }
const hiddenOnScreen = () => [...document.querySelectorAll<HTMLElement>('.q-word.q-hidden[data-p]')].filter(onScreen)

function revealWord() {
  const el = hiddenOnScreen()[0]
  if (el) reveal([keyOf(el)])
}
function revealLine() {
  const el = hiddenOnScreen()[0]
  if (!el) return
  const line = el.closest('.q-line')
  const words = line ? [...line.querySelectorAll<HTMLElement>('.q-word[data-p]')] : hiddenOnScreen().slice(0, 8) // enlarged text has no fixed lines
  reveal(words.map(keyOf))
}
function revealAyah() {
  const el = hiddenOnScreen()[0]
  if (!el) return
  const page = el.closest('.mushaf-page') ?? document
  reveal([...page.querySelectorAll<HTMLElement>(`.q-word[data-v="${el.dataset.v}"][data-p]`)].map(keyOf))
}
function revealPage() {
  const el = hiddenOnScreen()[0]
  const page = el?.closest('.mushaf-page')
  if (page) reveal([...page.querySelectorAll<HTMLElement>('.q-word[data-p]')].map(keyOf))
}

// Uncover the next word, line or page, per the chosen unit (button and Space).
export function revealNext() {
  const u = getHifz().unit
  if (u === 'line') revealLine()
  else if (u === 'ayah') revealAyah()
  else revealWord()
}
const UNITS: [Unit, string][] = [['word', 'كلمة'], ['line', 'سطر'], ['ayah', 'آية']]

// verses on the given pages, in order, read from the rendered page DOM
const versesOn = (pages: number[]) => {
  const seen = new Set<string>()
  for (const p of pages) document.querySelectorAll<HTMLElement>(`.mushaf-page[data-pg="${p}"] .q-word[data-v]`).forEach(e => seen.add(e.dataset.v!))
  return [...seen]
}

const GRADES: [Grade, string, string][] = [[0, 'نسيت', 'text-[#e0626f]'], [3, 'صعب', 'text-[#e3a948]'], [4, 'جيد', 'text-ink'], [5, 'ممتاز', 'text-accent']]

// Floating toolbar while testing memorization in the reader.
export default function HifzBar({ pages, bottom, folds, onFold, barsHidden, surahs }: { pages: number[]; bottom: number; folds: Place; onFold: (folded: boolean) => void; barsHidden: boolean; surahs: Surah[] }) {
  const h = useHifz()
  const [msg, setMsg] = useState('')
  useBack(true, () => setTest(false)) // back ends the test, and the page stays
  const fold = useFold(!msg, barsHidden, onFold)
  // the page is all uncovered: the bar opens to grade it
  const next = () => { revealNext(); setTimeout(() => { if (!hiddenOnScreen().length) fold.open() }, 60) }
  const btn = 'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition hover:bg-accent-soft disabled:opacity-40 max-sm:px-2'
  const [verses, setVerses] = useState<string[]>([])
  const pk = pages.join(',')
  useEffect(() => { // pages render after navigation, on a slow connection long after; read their verses once painted
    let t = 0
    const look = () => { if (pages.every(p => versesOn([p]).length)) setVerses(versesOn(pages)); else t = window.setTimeout(look, 300) }
    t = window.setTimeout(look, 300)
    return () => clearTimeout(t)
  }, [pk]) // eslint-disable-line react-hooks/exhaustive-deps
  const fromVal = h.from ? `${h.from.s}:${h.from.a}` : ''
  const multi = new Set(verses.map(v => v.split(':')[0])).size > 1 // two surahs on screen → name them
  const fromOpts = [{ value: '', label: 'أول الصفحة', hint: undefined as string | undefined }, ...verses.slice(1).map(v => {
    const [s, a] = v.split(':').map(Number)
    return { value: v, label: `آية ${toArabicDigits(a)}`, hint: multi ? surahs[s - 1]?.name : undefined }
  })]
  if (fromVal && !fromOpts.some(o => o.value === fromVal)) fromOpts.push({ value: fromVal, label: `آية ${toArabicDigits(h.from!.a)}`, hint: surahs[h.from!.s - 1]?.name })
  const label = pages.length > 1 ? `الصفحتين ${toArabicDigits(pages[0])}–${toArabicDigits(pages[pages.length - 1])}` : `الصفحة ${toArabicDigits(pages[0] ?? 0)}`

  const quiet = useRef(0)
  const grade = (q: Grade) => {
    const days = gradePages(pages, q)
    setMsg(`${label}: المراجعة القادمة ${daysWord(days)}`)
    hideAll()
    clearTimeout(quiet.current) // two grades close together: the second message has its own five seconds
    quiet.current = window.setTimeout(() => setMsg(''), 5000)
  }

  if (fold.folded) return (
    <Folded place={folds} name="اختبار الحفظ" onTap={next} onOpen={fold.open}>{press => (
      <button {...press} className="grid size-10 place-items-center rounded-full bg-accent text-bg" title="اكشف التالي" aria-label={`اكشف ${UNITS.find(u => u[0] === h.unit)?.[1]}، اضغط مطولًا لفتح اختبار الحفظ`}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 12c1.5-3 5-7 10-7s8.5 4 10 7c-1.5 3-5 7-10 7s-8.5-4-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z" /></svg>
      </button>
    )}</Folded>
  )
  return (
    <div ref={fold.bar} className="fixed left-[calc(50%+(var(--dock)-var(--dock-r))/2)] z-40 w-max max-w-[calc(100vw-16px)] -translate-x-1/2" style={{ bottom: `calc(${bottom}px + var(--sys-bottom, 0px))` }}>
      <div className="glass fade-in relative rounded-2xl px-1.5 py-1">
        <div className="flex flex-wrap items-center justify-center gap-0.5">
          <span className={`ml-1 flex cursor-help items-center gap-1.5 px-1.5 ${msg ? 'max-sm:w-full max-sm:justify-center max-sm:pt-1' : 'max-sm:hidden'} text-xs font-medium text-accent`} title="اختر الآية التي تبدأ منها، ووحدة الكشف (كلمة أو سطر أو آية)، ومفتاح المسافة أو «كشف» يُظهر التالي. اضغط على كلمة مخفية لكشفها، وعلى كلمة ظاهرة لتعليمها خطأً، ثم ترددًا، ثم لإزالة العلامة.">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1" /></svg>
            <span className={msg ? '' : 'max-sm:hidden'}>{msg || 'اختبار الحفظ'}</span>
          </span>
          <Select up className="w-28 max-sm:w-[7.75rem]" value={fromVal} title="ابدأ التسميع من آية محددة (تبقى الآيات السابقة ظاهرة)"
            onChange={v => { if (!v) setFrom(null); else { const [s, a] = v.split(':').map(Number); setFrom({ s, a }) } }} options={fromOpts.map(o => ({ ...o, label: <span className="text-xs">من: {o.label}</span>, hint: o.hint && <span className="font-quran text-sm">{o.hint}</span> }))} />
          <div className="flex rounded-lg border border-line p-0.5" role="radiogroup" aria-label="وحدة الكشف" title="مقدار ما يُكشف في كل ضغطة">
            {UNITS.map(([u, l]) => (
              <button key={u} role="radio" aria-checked={h.unit === u} onClick={() => setUnit(u)}
                className={`rounded-md px-2 py-1 text-xs transition ${h.unit === u ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{l}</button>
            ))}
          </div>
          <button className={`${btn} font-medium text-accent`} onClick={revealNext} title="مسافة (Space)">اكشف <kbd className="text-[10px] text-muted max-sm:hidden">␣</kbd></button>
          <button className={btn} onClick={revealPage} title="كشف الصفحة كاملة">الصفحة</button>
          <button className={btn} onClick={hideAll} disabled={!h.revealed.size}>إخفاء<span className="max-sm:hidden"> الكل</span></button>
          <button className={`${btn} ${h.hint ? 'bg-accent-soft text-accent' : ''}`} onClick={toggleHint} title="أظهر الكلمات المخفية باهتة">تلميح</button>
          <span className="mx-1 h-5 w-px bg-line max-sm:hidden" />
          <span className="px-1 text-[11px] text-muted max-sm:hidden" title={`قيّم ${label}`}>قيّم:</span>
          {GRADES.map(([q, l, c]) => (
            <button key={q} className={`${btn} border border-line ${c}`} onClick={() => grade(q)}>{l}</button>
          ))}
          <button className={`${btn} text-muted max-sm:absolute max-sm:-top-3 max-sm:-left-1 max-sm:size-7 max-sm:justify-center max-sm:rounded-full max-sm:border max-sm:border-line max-sm:bg-bg-2 max-sm:p-0`} onClick={() => setTest(false)} aria-label="إنهاء الاختبار" title="إنهاء الاختبار">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
      </div>
    </div>
  )
}
