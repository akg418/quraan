import { useEffect, useRef, useState } from 'react'
import { versesWord } from '../api'
import { useBack } from '../back'
import { hapticConfirm } from '../haptics'
import type { Highlight } from '../marks'
import { colorVerses, restoreColors, useMarks } from '../marks'
import { MARKER, getPick, stopPick, usePick } from '../pick'
import { ColorChoices } from './Marks'
import { CloseIcon, SvgIcon } from './Icons'

const btn = 'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs whitespace-nowrap transition hover:bg-accent-soft disabled:opacity-40'

// The bar under the page while verses are being picked (pick.ts): how many, and the colour that ends it.
// On a phone it is one short row, so the page's last lines can still be picked; the colours open over it.
export default function PickBar({ bottom, slim, onHeight }: { bottom: string; slim: boolean; onHeight: (px: number) => void }) {
  const { on, sel } = usePick()
  const { hl } = useMarks()
  const [colors, setColors] = useState(false)
  const [done, setDone] = useState<{ text: string; before: Record<string, Highlight | undefined> } | null>(null)
  const bar = useRef<HTMLDivElement>(null)
  useBack(on, stopPick)
  useEffect(() => stopPick, []) // the reader was left
  useEffect(() => { setColors(false); if (on) setDone(null) }, [on])
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(null), 6000); return () => clearTimeout(t) }, [done])
  useEffect(() => {
    const el = bar.current
    if (!on || !el) return
    const o = new ResizeObserver(() => onHeight(el.offsetHeight))
    o.observe(el)
    return () => { o.disconnect(); onHeight(0) }
  }, [on, onHeight])

  const place = { bottom: `calc(${bottom} + var(--sys-bottom, 0px))` }
  if (!on) return done && (
    <div role="status" style={place} className="fade-in fixed left-[calc(50%+(var(--dock)-var(--dock-r))/2)] z-40 flex w-max -translate-x-1/2 items-center gap-1 rounded-full border border-accent/45 bg-bg-2 py-1 pr-4 pl-1.5 text-sm shadow-2xl">
      {done.text}
      <button onClick={() => { restoreColors(done.before); setDone(null) }} className="rounded-full px-3 py-1.5 font-medium text-accent hover:bg-accent-soft">تراجع</button>
    </div>
  )

  const n = sel.size
  const of = new Set([...sel.keys()].map(k => hl[k]?.color))
  const coloured = [...sel.keys()].some(k => hl[k])
  const paint = (color: string | null) => {
    const vs = [...getPick().sel.values()]
    if (!vs.length) return
    const before = colorVerses(vs, color)
    hapticConfirm()
    setDone({ text: color ? `تم تلوين ${n === 2 ? 'آيتين' : versesWord(n)}` : 'أُزيل اللون', before })
    stopPick()
  }
  const choices = (
    <div className={`flex items-center gap-2 ${n ? '' : 'pointer-events-none opacity-40'}`} inert={!n}>
      <ColorChoices value={of.size === 1 ? [...of][0] : undefined} onPick={paint} size="size-7" />
      {coloured && <button onClick={() => paint(null)} className={`${btn} text-muted hover:text-ink`}>إزالة اللون</button>}
    </div>
  )
  return (
    <div ref={bar} role="toolbar" aria-label="تحديد الآيات" style={place}
      className="pick-bar glass fade-in fixed left-[calc(50%+(var(--dock)-var(--dock-r))/2)] z-40 w-max max-w-[calc(100vw-16px)] -translate-x-1/2 rounded-2xl px-1.5 py-1">
      {slim && colors && <div className="mb-1 border-b border-line px-1.5 pt-1.5 pb-2">{choices}</div>}
      <div className="flex items-center justify-center gap-1">
        <span role="status" className="min-w-17 px-1.5 text-center text-xs font-medium whitespace-nowrap text-accent">{n ? versesWord(n) : 'المس آية'}</span>
        <span className="mx-1 h-5 w-px shrink-0 bg-line" />
        {slim
          ? <button className={`${btn} bg-accent/12 font-medium text-accent`} disabled={!n} aria-expanded={colors} onClick={() => setColors(c => !c)}><SvgIcon d={MARKER} className="size-4" />تلوين</button>
          : choices}
        <button onClick={stopPick} aria-label="إلغاء التحديد" title="إلغاء التحديد (Esc)" className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink"><CloseIcon /></button>
      </div>
    </div>
  )
}
