import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { fetchPage, markPage, openLayout, versesWord } from '../api'
import { useBack } from '../back'
import { hapticConfirm, hapticTick } from '../haptics'
import type { Highlight } from '../marks'
import { colorVerses, restoreColors, useMarks } from '../marks'
import type { Picked } from '../pick'
import { dragPick, getPick, stopPick, tryColor, usePick, versesOf } from '../pick'
import { ColorChoices } from './Marks'
import VerseCard from './VerseCard'
import type { Box } from './VerseCard'
import { SvgIcon } from './Icons'

const HIGH = 56
const round = 'grid h-11 w-8 shrink-0 place-items-center rounded-full transition active:scale-90'

// the picked verses, each with the page it is on
async function withPages(from: Picked, to: Picked) {
  const on = new Map<string, number>()
  let last = markPage(from)
  await Promise.allSettled(Array.from({ length: Math.max(0, markPage(to) - last) + 1 }, (_, i) => fetchPage(last + i, openLayout()).then(p => {
    for (const l of p.lines) if (l.type === 'text') for (const w of l.words) on.set(`${w.s}:${w.a}`, p.number)
  })))
  return versesOf(from, to).map(v => ({ ...v, page: (last = on.get(`${v.s}:${v.a}`) ?? last) }))
}

const WORDS = '.mushaf-page :is(.q-word[data-v], [data-mark])'
const shown = (e: Element) => !e.closest('.book [aria-hidden]')
// the verse of the word nearest to a point; its line comes before how far along it the word is
function verseAt(x: number, y: number): Picked | null {
  let best: HTMLElement | null = null, least = Infinity
  for (const e of document.querySelectorAll<HTMLElement>(WORDS)) {
    const r = e.getBoundingClientRect()
    const d = Math.max(r.top - y, 0, y - r.bottom) * 6 + Math.max(r.left - x, 0, x - r.right)
    if (d < least && r.width && shown(e)) { least = d; best = e }
  }
  const [s, a] = (best?.dataset.v ?? best?.dataset.mark ?? '').split(':').map(Number)
  const page = Number(best?.closest<HTMLElement>('[data-pg]')?.dataset.pg)
  return s && a && page ? { s, a, page } : null
}

// One end of the picked verses, drawn at their first or last word, to be dragged to another verse
function Handle({ end }: { end: 'from' | 'to' }) {
  const v = usePick()[end]
  const el = useRef<HTMLDivElement>(null)
  const grip = useRef<{ x: number; y: number } | null>(null) // from the finger to the word it stands on
  const word = useRef<DOMRect | null>(null)
  const key = v ? `${v.s}:${v.a}` : ''
  // follows its word through scrolling, turned pages and other text sizes
  useLayoutEffect(() => {
    let raf = 0
    const put = () => {
      raf = requestAnimationFrame(put)
      const of = document.querySelector('.book.turning') ? [] : [...document.querySelectorAll<HTMLElement>(`.mushaf-page :is([data-v="${key}"], [data-mark="${key}"])`)].filter(shown)
      const at = of[end === 'from' ? 0 : of.length - 1]
      const r = at?.getBoundingClientRect(), room = at?.closest('.scroll-inner')?.getBoundingClientRect() // large text scrolls inside its page
      const e = el.current!
      const on = !!r?.width && r.bottom > (room?.top ?? 0) && r.top < (room?.bottom ?? innerHeight) && r.right > 0 && r.left < innerWidth
      word.current = on ? r : null
      e.style.visibility = on ? '' : 'hidden'
      if (!on) return
      e.style.height = `${r.height + 20}px`
      e.style.translate = `${(end === 'from' ? r.right + 2 : r.left - 2) - 22}px ${r.top - 10}px`
    }
    put()
    return () => cancelAnimationFrame(raf)
  }, [key, end])
  const drop = () => { grip.current = null }
  return (
    <div ref={el} data-end={end} aria-hidden="true" className="pick-end fixed top-0 left-0 z-[29] w-11 cursor-grab touch-none"
      onPointerDown={e => {
        const r = word.current
        if (!r || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        grip.current = { x: (end === 'from' ? r.right - 4 : r.left + 4) - e.clientX, y: (r.top + r.bottom) / 2 - e.clientY }
      }}
      onPointerMove={e => {
        const g = grip.current, t = g && verseAt(e.clientX + g.x, e.clientY + g.y)
        if (t && dragPick(end, t)) hapticTick()
      }}
      onPointerUp={drop} onPointerCancel={drop} />
  )
}

// The bar under the page while verses are being picked (pick.ts): how many, the colour tried on them, and ✓ that puts it.
export default function PickBar({ bottom, onHeight }: { bottom: string; onHeight: (px: number) => void }) {
  const { on, sel, color: tried } = usePick()
  const { hl } = useMarks()
  const [done, setDone] = useState<{ text: string; color: string | null; before: Record<string, Highlight | undefined> } | null>(null)
  const spot = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<Box | null>(null)
  useBack(on, stopPick)
  useEffect(() => stopPick, []) // the reader was left
  useEffect(() => { if (on) setDone(null) }, [on])
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(null), 6000); return () => clearTimeout(t) }, [done])
  useEffect(() => { onHeight(on ? HIGH : 0) }, [on, onHeight])
  // the card is placed in px: from an empty element that stands where the bar's foot goes
  const open = on ? 404 : done ? 224 : 0
  const measure = () => {
    const r = spot.current?.getBoundingClientRect()
    if (!r) { if (box) setBox(null); return }
    const w = Math.min(open, document.documentElement.clientWidth - 16), b = { x: r.left - w / 2, y: r.bottom - HIGH, w, h: HIGH }
    if (!box || b.x !== box.x || b.y !== box.y || b.w !== box.w) setBox(b)
  }
  useLayoutEffect(measure)
  useEffect(() => { if (!open) return; const on = () => setBox(null); addEventListener('resize', on); return () => removeEventListener('resize', on) }, [open])
  if (!open) return null

  const picked = [...sel]
  const of = new Set(picked.map(k => hl[k]?.color))
  const color = tried ?? (of.size === 1 ? [...of][0] : undefined)
  const paint = async (color: string | null) => {
    const { from, to } = getPick()
    if (!from || !to) return
    const vs = await withPages(from, to)
    if (!getPick().on) return // left meanwhile
    const before = colorVerses(vs, color), n = vs.length
    hapticConfirm()
    // both at once: the card turns from one into the other
    flushSync(() => { setDone({ text: color ? `تم تلوين ${n === 1 ? 'الآية' : n === 2 ? 'آيتين' : versesWord(n)}` : 'أُزيل اللون', color, before }); stopPick() })
  }
  return (
    <>
      <div ref={spot} className="pointer-events-none fixed left-[calc(50%+(var(--dock)-var(--dock-r))/2)] size-0" style={{ bottom: `calc(${bottom} + var(--sys-bottom, 0px))` }} />
      {on && <><Handle end="from" /><Handle end="to" /></>}
      {box && (
        <VerseCard box={box} className="pick-bar z-40" {...(on ? { role: 'toolbar', 'aria-label': 'تحديد الآيات' } : { role: 'status' })}>
          {on ? (
            <div key="pick" className="card-view flex items-center gap-1 px-2.5">
              <span role="status" className="min-w-11 shrink-0 text-center text-[13px] font-medium whitespace-nowrap">{picked.length === 1 ? 'آية' : versesWord(picked.length)}</span>
              <div className="scroll-none -mx-0.5 min-w-0 flex-1 overflow-x-auto">
                <ColorChoices row value={color} onPick={c => { tryColor(c); hapticTick() }} size="" />
              </div>
              {picked.some(k => hl[k]) && <button onClick={() => paint(null)} aria-label="إزالة اللون" title="إزالة اللون" className={round}><SvgIcon d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" className="card-icon size-5" strokeWidth={1.8} /></button>}
              <button onClick={() => color && paint(color)} disabled={!color} aria-label="تم: تلوين الآيات المحددة" title={color ? 'تم' : 'اختر لونًا أولًا'} className={`${round} disabled:opacity-35`}><SvgIcon d="M5 13l4 4L19 7" className="card-icon size-5" strokeWidth={1.8} /></button>
              <button onClick={stopPick} aria-label="إلغاء التحديد" title="إلغاء التحديد (Esc)" className={round}><SvgIcon d="M6 6l12 12M18 6L6 18" className="card-icon size-5" strokeWidth={1.8} /></button>
            </div>
          ) : done && (
            <div key="done" className="card-view card-done flex items-center px-3 text-sm font-medium" style={{ '--glow': done.color ?? 'transparent' } as React.CSSProperties}>
              <span className="flex-1 text-center whitespace-nowrap">{done.text}</span>
              <button onClick={() => { restoreColors(done.before); setDone(null) }} className="shrink-0 rounded-full px-3 py-2 underline underline-offset-4">تراجع</button>
            </div>
          )}
        </VerseCard>
      )}
    </>
  )
}
