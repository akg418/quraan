import { useCallback, useLayoutEffect, useRef } from 'react'
import { leaves } from '../leaves'

// The card of a verse: a pill, with an arrow at the verse it speaks of. It is one drawn shape that springs to its place,
// so the menu of a verse turns into the bar that colours it (a card that closes as another opens hands it its place).
export type Box = { x: number; y: number; w: number; h: number; arrow?: number /* px from its left */; up?: boolean /* the arrow is under it */ }
type Geo = Record<'x' | 'y' | 'w' | 'h' | 'k' | 's', number> // k: how far the arrow is out, s: scale
export const ARROW = 12
export const EDGE = 57 // the arrow stays this far from the card's ends, clear of their curve

const SPRING: Record<keyof Geo, [number, number]> = { x: [300, 25], y: [300, 25], w: [340, 27], h: [340, 27], k: [500, 34], s: [430, 24] }
const KEYS = Object.keys(SPRING) as (keyof Geo)[]
const fine = (i: keyof Geo) => i === 's' || i === 'k'
let last: { S: Geo; V: Geo; of: object } | null = null // the card that has just closed, for the one opening in the same moment
const followed = new WeakSet<object>() // those another took over from: they don't leave a copy fading behind

function outline(w: number, h: number, k: number, at: number, up: boolean) {
  const R = Math.min(h / 2, 34), p = ARROW * k, x = Math.max(R + 23, Math.min(w - R - 23, at))
  const tip = (y: number, d: number, o: number) => k < 0.02 ? '' : `L${x - 23 * o} ${y}C${x - 10 * o} ${y} ${x - 7 * o} ${y + d * p} ${x} ${y + d * p}S${x + 10 * o} ${y} ${x + 23 * o} ${y}`
  const arc = (ex: number, ey: number) => `A${R} ${R} 0 0 1 ${ex} ${ey}`
  return `M${R} 0${up ? '' : tip(0, -1, 1)}L${w - R} 0${arc(w, R)}L${w} ${h - R}${arc(w - R, h)}${up ? tip(h, 1, -1) : ''}L${R} ${h}${arc(0, h - R)}L0 ${R}${arc(R, 0)}Z`
}

export default function VerseCard({ box, className = '', children, ...rest }: { box: Box } & React.HTMLAttributes<HTMLDivElement>) {
  const el = useRef<HTMLDivElement | null>(null)
  const path = useRef<SVGPathElement>(null)
  const move = useRef({ S: null as Geo | null, V: { x: 0, y: 0, w: 0, h: 0, k: 0, s: 0 } as Geo, G: null as Geo | null, at: 0, up: false, raf: 0, t: 0 })
  const { x, y, w, h, arrow, up = false } = box

  useLayoutEffect(() => {
    const m = move.current
    const draw = () => {
      const S = m.S!, e = el.current
      if (!e) return
      const W = Math.max(60, S.w), H = Math.max(30, S.h)
      e.style.width = `${W}px`
      e.style.height = `${H}px`
      e.style.translate = `${S.x}px ${S.y}px`
      e.style.scale = `${Math.max(0.02, S.s)}`
      e.style.transformOrigin = `${S.k > 0.3 ? m.at : W / 2}px ${m.up ? H + ARROW : -ARROW}px`
      path.current?.setAttribute('d', outline(W, H, Math.max(0, S.k), m.at, m.up))
    }
    const step = (t: number) => {
      const S = m.S!, V = m.V, G = m.G!, dt = (m.t ? Math.max(0, Math.min(0.032, (t - m.t) / 1000)) : 0.016) / 4
      m.t = t
      for (let n = 0; n < 4; n++) for (const i of KEYS) { V[i] += ((G[i] - S[i]) * SPRING[i][0] - V[i] * SPRING[i][1]) * dt; S[i] += V[i] * dt }
      const busy = KEYS.some(i => Math.abs(G[i] - S[i]) > (fine(i) ? 0.004 : 0.2) || Math.abs(V[i]) > (fine(i) ? 0.05 : 4))
      if (!busy) { m.S = { ...G }; m.V = { x: 0, y: 0, w: 0, h: 0, k: 0, s: 0 } }
      draw()
      m.raf = busy ? requestAnimationFrame(step) : 0
    }
    m.G = { x, y, w, h, k: arrow === undefined ? 0 : 1, s: 1 }
    if (arrow !== undefined) { m.at = arrow; m.up = up }
    if (!m.S) {
      if (last) { m.S = last.S; m.V = last.V; followed.add(last.of); last = null } else m.S = { ...m.G, s: 0.12 }
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) m.S = { ...m.G }
    draw()
    if (!m.raf) { m.t = 0; m.raf = requestAnimationFrame(step) }
  }, [x, y, w, h, arrow, up])
  useLayoutEffect(() => {
    const m = move.current
    return () => {
      cancelAnimationFrame(m.raf)
      m.raf = 0
      if (!m.S) return
      last = { S: { ...m.S }, V: { ...m.V }, of: m }
      queueMicrotask(() => { last = null })
    }
  }, [])
  const hold = useCallback((e: HTMLDivElement | null) => {
    el.current = e
    return leaves(e, () => followed.has(move.current))
  }, [])

  return (
    <div ref={hold} className={`verse-card fixed top-0 left-0 text-ink ${className}`} {...rest}>
      <svg className="absolute inset-0 size-full overflow-visible" aria-hidden="true"><path ref={path} /></svg>
      {children}
    </div>
  )
}

// the click that a lifted finger sends after its choice was already taken, so it doesn't press what has just opened there
export function eatClick() {
  const eat = (e: MouseEvent) => { e.preventDefault(); e.stopImmediatePropagation(); done() }
  const done = () => { removeEventListener('click', eat, true); clearTimeout(t) }
  const t = setTimeout(done, 300)
  addEventListener('click', eat, true)
}
