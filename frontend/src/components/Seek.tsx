import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import type { VRef } from '../player'
import { getPlayer, playFrom, skip, usePlayer, verseProgress } from '../player'

// The verse's place in what was chosen to be heard: from 0, of how many
function usePlace(surahs: Surah[]) {
  const p = usePlayer()
  const count = (s: number) => surahs[s - 1]?.versesCount ?? 1
  const place = (v: VRef) => {
    let n = Math.max(1, v.a) - (v.s === p.from.s ? p.from.a : 1)
    for (let s = p.from.s; s < v.s; s++) n += count(s) - (s === p.from.s ? p.from.a - 1 : 0)
    return n
  }
  const total = Math.max(1, place(p.to) + 1)
  return { p, count, total, at: p.cur ? Math.min(total - 1, Math.max(0, place(p.cur))) : 0 }
}

// The same as a ring around the small bar's play button, to be seen and not touched: it fills clockwise.
export function Ring({ surahs }: { surahs: Surah[] }) {
  const { p, total, at } = usePlace(surahs)
  const arc = useRef<SVGCircleElement>(null)
  const basmala = p.cur?.a === 0
  useEffect(() => {
    const draw = (part: number) => { if (arc.current) arc.current.style.strokeDashoffset = `${100 - ((at + part) / total) * 100}` }
    if (!p.playing) { if (!getPlayer().cur) draw(0); return }
    const step = () => draw(basmala ? 0 : verseProgress() ?? 0)
    step()
    const t = setInterval(step, 250)
    return () => clearInterval(t)
  }, [at, total, p.playing, basmala])
  return (
    <svg viewBox="0 0 42 42" className="pointer-events-none absolute inset-0 -rotate-90" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="21" cy="21" r="19.5" opacity=".2" />
      <circle ref={arc} cx="21" cy="21" r="19.5" pathLength="100" strokeDasharray="100 100" style={{ strokeDashoffset: 100 }} />
    </svg>
  )
}

// How far the recitation is in what was chosen to be heard, from the right to the left like the mushaf. The knob is
// dragged, or the line tapped, to move elsewhere: always to the start of a verse, never into the middle of one.
export default function Seek({ surahs, className = '', ends }: { surahs: Surah[]; className?: string; ends?: boolean }) {
  const { p, count, total, at } = usePlace(surahs)
  const line = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<number | null>(null) // where the finger has it, 0..1
  const verseAt = (f: number): VRef => {
    let n = Math.min(total - 1, Math.floor(f * total)), { s, a } = p.from
    while (n > count(s) - a) { n -= count(s) - a + 1; s++; a = 1 }
    return { s, a: a + n }
  }

  // drawn directly, without a render each time it moves; paused, it stays where it was
  const basmala = p.cur?.a === 0
  useEffect(() => {
    const draw = (part: number) => line.current?.style.setProperty('--at', `${((at + part) / total) * 100}%`)
    if (held !== null) { line.current?.style.setProperty('--at', `${held * 100}%`); return }
    if (!p.playing) { if (!getPlayer().cur) draw(0); return }
    const step = () => draw(basmala ? 0 : verseProgress() ?? 0)
    step()
    const t = setInterval(step, 100)
    return () => clearInterval(t)
  }, [at, total, p.playing, held, basmala])

  const spot = (x: number) => { const r = line.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (r.right - x) / r.width)) }
  const to = held === null ? null : verseAt(held)
  const say = (v: VRef) => `${p.from.s === p.to.s ? '' : `${surahs[v.s - 1]?.name ?? ''} `}آية ${toArabicDigits(Math.max(1, v.a))}`
  const bar = (
    <div role="slider" tabIndex={0} aria-label="موضع التلاوة" aria-valuemin={1} aria-valuemax={total} aria-valuenow={at + 1} aria-valuetext={say(p.cur ?? p.from)}
      className={`seek ${held !== null ? 'is-held' : ''} ${ends ? '' : className}`}
      onKeyDown={e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); skip(e.key === 'ArrowLeft' ? 1 : -1) }}
      onPointerDown={e => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setHeld(spot(e.clientX)) }}
      onPointerMove={e => { if (held !== null) setHeld(spot(e.clientX)) }}
      onPointerUp={e => { if (held === null) return; e.stopPropagation(); setHeld(null); playFrom(verseAt(spot(e.clientX))) }}
      onPointerCancel={() => setHeld(null)}
      onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <div ref={line} className="seek-line"><i /><b />{to && <span className="seek-tip">{say(to)}</span>}</div>
    </div>
  )
  return ends ? <div className={className}>{bar}<div className="seek-ends" aria-hidden><span>{say(to ?? p.cur ?? p.from)}</span><span>{say(p.to)}</span></div></div> : bar
}
