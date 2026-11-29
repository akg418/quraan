import { useEffect, useRef, useState } from 'react'
import type { Scope, Surah, VerseRef } from '../api'
import { TOTAL_PAGES } from '../api'
import { usePages } from '../usePages'
import MushafPage, { CoverPage } from './MushafPage'

type Props = {
  page: number
  spread: boolean
  pageW: number
  pageH: number
  surahs: Surah[]
  scope: Scope
  zoom: number
  hl?: VerseRef | null
  marks?: number[] // bookmarked pages: a ribbon lies in the gutter of a marked spread
  onPageChange: (page: number) => void
}

type Turn = { dir: 1 | -1; to: number; angle: number; drag: boolean; cancel?: boolean }
type Drag = { x: number; y: number; started: boolean; dir: 1 | -1; lastX: number; lastT: number; v: number }

// Spread k shows pages 2k+1 (right) and 2k+2 (left), like a printed mushaf.
const unitOf = (p: number, spread: boolean) => (spread ? Math.floor((p - 1) / 2) : p - 1)
const pagesOf = (u: number, spread: boolean) => (spread ? [2 * u + 1, 2 * u + 2] : [u + 1])
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)

export default function Book({ page, spread, pageW, pageH, surahs, scope, zoom, hl, marks = [], onPageChange }: Props) {
  const unit = unitOf(page, spread)
  const minUnit = unitOf(scope.start, spread)
  const maxUnit = unitOf(scope.end, spread)
  const [shown, setShownState] = useState(unit)
  const shownRef = useRef(unit)
  const [turn, setTurnState] = useState<Turn | null>(null)
  const turnRef = useRef<Turn | null>(null)
  const drag = useRef<Drag | null>(null)
  const raf = useRef(0)
  const lastSpread = useRef(spread)
  const [grabbing, setGrabbing] = useState(false)

  const setTurn = (t: Turn | null) => { turnRef.current = t; setTurnState(t) }
  const setShown = (u: number) => { shownRef.current = u; setShownState(u) }

  const finish = () => {
    const t = turnRef.current
    if (!t) return
    setShown(t.to)
    setTurn(null)
    if (t.drag) onPageChange(pagesOf(t.to, spread)[0])
  }

  const animate = (target: number, done: () => void) => {
    cancelAnimationFrame(raf.current)
    const from = turnRef.current?.angle ?? 0
    const dur = Math.max(160, (Math.abs(target - from) / 180) * 720)
    const t0 = performance.now()
    const tick = (now: number) => {
      const cur = turnRef.current
      if (!cur) return
      const k = Math.min(1, (now - t0) / dur)
      const e = from === 0 && target === 180 ? easeInOut(k) : 1 - Math.pow(1 - k, 3)
      setTurn({ ...cur, angle: from + (target - from) * e })
      if (k < 1) raf.current = requestAnimationFrame(tick)
      else done()
    }
    raf.current = requestAnimationFrame(tick)
  }

  // external navigation (keys, buttons, scrubber, index) → animated turn
  useEffect(() => {
    if (lastSpread.current !== spread) {
      lastSpread.current = spread
      cancelAnimationFrame(raf.current)
      setTurn(null)
      setShown(unit)
      return
    }
    if (drag.current?.started) return
    const cur = turnRef.current
    if (cur && !cur.cancel && cur.to === unit) return
    const base = cur && !cur.cancel ? cur.to : shownRef.current
    if (cur) { cancelAnimationFrame(raf.current); setShown(base); setTurn(null) }
    if (unit === base) return
    setTurn({ dir: unit > base ? 1 : -1, to: unit, angle: 0, drag: false })
    animate(180, finish)
  }, [unit, spread]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  // ---- drag to turn ----
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || turnRef.current) return
    // mouse: only the page edges/bottom grab (so text stays selectable); touch: anywhere
    if (e.pointerType === 'mouse') {
      if (!(e.target as HTMLElement).closest('[data-grab]')) return
      e.preventDefault() // don't start a text selection while grabbing the page
      document.getSelection()?.removeAllRanges()
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    drag.current = { x: e.clientX, y: e.clientY, started: false, dir: 1, lastX: e.clientX, lastT: e.timeStamp, v: 0 }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.started) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) {
        if (Math.abs(dy) > 14) drag.current = null
        return
      }
      const dir: 1 | -1 = dx > 0 ? 1 : -1 // RTL: pull right → next page
      const to = shownRef.current + dir
      if (to < minUnit || to > maxUnit) { drag.current = null; return }
      d.started = true
      d.dir = dir
      document.getSelection()?.removeAllRanges()
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
      }
      setGrabbing(true)
      setTurn({ dir, to, angle: 0, drag: true })
    }
    const span = spread ? pageW * 1.7 : pageW * 1.2
    const p = Math.min(1, Math.max(0, (dx * d.dir) / span))
    const dt = e.timeStamp - d.lastT
    if (dt > 0) d.v = ((e.clientX - d.lastX) * d.dir) / dt
    d.lastX = e.clientX
    d.lastT = e.timeStamp
    const cur = turnRef.current
    if (cur) setTurn({ ...cur, angle: p * 180 })
  }
  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    setGrabbing(false)
    if (!d?.started) return
    const cur = turnRef.current
    if (!cur) return
    if (cur.angle > 65 || d.v > 0.45) animate(180, finish)
    else { setTurn({ ...cur, cancel: true }); animate(0, () => setTurn(null)) }
  }

  // ---- render ----
  const oldP = pagesOf(shown, spread)
  const newP = turn ? pagesOf(turn.to, spread) : oldP
  const ribbonOn = !turn && oldP.some(p => marks.includes(p))
  const pre = spread ? [newP[0] - 2, newP[0] - 1, newP[1] + 1, newP[1] + 2] : [newP[0] - 1, newP[0] + 1, newP[0] + 2]
  const data = usePages([...oldP, ...newP, ...pre])

  const P = (n: number, side: 'single' | 'right' | 'left') =>
    n < scope.start || n > scope.end ? (
      <CoverPage width={pageW} height={pageH} side={side} title={scope.title} subtitle={scope.subtitle} end={n > scope.end} />
    ) : n >= 1 && n <= TOTAL_PAGES ? (
      <MushafPage page={data[n]} surahs={surahs} side={side} width={pageW} height={pageH} scope={scope} zoom={zoom} hl={hl} flat />
    ) : (
      <div className="mushaf-page rounded-[18px] opacity-30" style={{ width: pageW, height: pageH }} />
    )

  const a = turn?.angle ?? 0
  const lift = Math.sin((a * Math.PI) / 180)
  const shade = (dirToSpine: 'left' | 'right', k: number) => (
    <div className="pointer-events-none absolute inset-0 z-10 rounded-[18px]"
      style={{ background: `linear-gradient(to ${dirToSpine === 'right' ? 'left' : 'right'}, rgba(0,0,0,${0.5 * k}), rgba(0,0,0,${0.12 * k}) 45%, transparent 75%)` }} />
  )
  const corner = (pos: 'bl' | 'br') => (
    <div className={`page-corner page-corner-${pos}`} aria-hidden />
  )
  const zones = (
    <>
      <div data-grab className="grab-zone absolute inset-y-0 left-0 z-30" style={{ width: Math.max(18, pageW * 0.06) }} />
      <div data-grab className="grab-zone absolute inset-y-0 right-0 z-30" style={{ width: Math.max(18, pageW * 0.06) }} />
      <div data-grab className="grab-zone absolute inset-x-0 bottom-0 z-30" style={{ height: Math.max(22, pageH * 0.055) }} />
    </>
  )

  const handlers = {
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp,
  }
  const grab = { touchAction: 'pan-y' as const, cursor: grabbing ? 'grabbing' : undefined }

  if (!spread) {
    const [o] = oldP
    const [n] = newP
    return (
      <div className={`book relative ${turn || grabbing ? 'turning' : ''}`} style={{ width: pageW, height: pageH, ...grab }} {...handlers}>
        {!turn && <><div className="absolute inset-0">{P(o, 'single')}</div>{shown < maxUnit && corner('bl')}{shown > minUnit && corner('br')}</>}
        {zones}
        <Ribbon on={ribbonOn} height={pageH} style={{ right: 34 }} />
        {turn?.dir === 1 && (
          <>
            <div className="absolute inset-0">{P(n, 'single')}{shade('right', 1 - a / 180)}</div>
            <SoftSheet angle={a} lead={1} origin="right" width={pageW} height={pageH} style={{ zIndex: 10, opacity: a > 110 ? 1 - (a - 110) / 70 : 1 }}
              front={P(o, 'single')} shadeFront={shade('right', lift)} back={<div className="mushaf-page h-full rounded-[18px]" />} />
          </>
        )}
        {turn?.dir === -1 && (
          <>
            <div className="absolute inset-0">{P(o, 'single')}{shade('right', a / 180)}</div>
            <SoftSheet angle={180 - a} lead={-1} origin="right" width={pageW} height={pageH} style={{ zIndex: 10, opacity: a < 70 ? a / 70 : 1 }}
              front={P(n, 'single')} shadeFront={shade('right', lift)} back={<div className="mushaf-page h-full rounded-[18px]" />} />
          </>
        )}
      </div>
    )
  }

  const [r, l] = newP
  const [or, ol] = oldP
  return (
    <div className={`book relative flex ${turn || grabbing ? 'turning' : ''}`} style={{ width: pageW * 2, height: pageH, ...grab }} {...handlers}>
      {/* base: destination spread (RTL → right page first) */}
      <div className="absolute inset-y-0 right-0">{P(r, 'right')}</div>
      <div className="absolute inset-y-0 left-0">{P(l, 'left')}{turn?.dir === 1 && shade('right', 1 - a / 180)}</div>
      {turn?.dir === -1 && <div className="pointer-events-none absolute inset-y-0 right-0 z-[2]" style={{ width: pageW }}>{shade('left', 1 - a / 180)}</div>}

      {!turn && <>{shown < maxUnit && corner('bl')}{shown > minUnit && corner('br')}</>}
      {zones}
      <Ribbon on={ribbonOn} height={pageH} style={{ left: '50%', marginLeft: -9 }} />

      {turn?.dir === 1 && (
        <>
          <div className="absolute inset-y-0 right-0 z-[1]">{P(or, 'right')}</div>
          <div className="absolute inset-y-0 left-0 z-10" style={{ width: pageW, transformStyle: 'preserve-3d' }}>
            <SoftSheet angle={a} lead={1} origin="right" width={pageW} height={pageH}
              front={P(ol, 'left')} shadeFront={shade('right', lift)} back={P(r, 'right')} shadeBack={shade('left', lift)} />
          </div>
        </>
      )}
      {turn?.dir === -1 && (
        <>
          <div className="absolute inset-y-0 left-0 z-[1]">{P(ol, 'left')}</div>
          <div className="absolute inset-y-0 right-0 z-10" style={{ width: pageW, transformStyle: 'preserve-3d' }}>
            <SoftSheet angle={a} lead={1} origin="left" width={pageW} height={pageH}
              front={P(or, 'right')} shadeFront={shade('left', lift)} back={P(l, 'left')} shadeBack={shade('right', lift)} />
          </div>
        </>
      )}
      <div className="pointer-events-none absolute inset-y-[2%] left-1/2 z-20 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-black/30 to-transparent" />
    </div>
  )
}

// Silk bookmark ribbon: unrolls down from the top edge when a mark is added, rolls back up when removed.
function Ribbon({ on, height, style }: { on: boolean; height: number; style: React.CSSProperties }) {
  return (
    <div aria-hidden className={`ribbon pointer-events-none absolute z-20 ${on ? 'on' : ''}`} style={{ top: -14, height: height + 58, ...style }}>
      <div className="ribbon-cloth" />
    </div>
  )
}

// A turning leaf that bends like paper: N vertical strips, each hinged on the previous one, so the
// free edge leads the spine while the page is lifted (the bend fades out flat at 0° and 180°).
function SoftSheet({ angle, lead, origin, width, height, front, back, shadeFront, shadeBack, style }: {
  angle: number; lead: 1 | -1; origin: 'right' | 'left'; width: number; height: number
  front: React.ReactNode; back: React.ReactNode; shadeFront?: React.ReactNode; shadeBack?: React.ReactNode; style?: React.CSSProperties
}) {
  const N = 6, w = width / N
  const bend = 64 * Math.sin((angle * Math.PI) / 180) * lead
  const abs = Array.from({ length: N }, (_, k) => Math.min(180, Math.max(0, angle + bend * (k / (N - 1) - 0.5))))
  const sign = origin === 'right' ? 1 : -1
  let node: React.ReactNode = null
  for (let k = N - 1; k >= 0; k--) {
    const local = abs[k] - (k ? abs[k - 1] : 0)
    // slice k counted from the spine; the front page's spine is on `origin`, the back page's on the other side
    const fromOrigin = k * w, fromFar = width - (k + 1) * w
    const frontLeft = origin === 'right' ? -fromFar : -fromOrigin
    const backLeft = origin === 'right' ? -fromOrigin : -fromFar
    const light = Math.cos((abs[k] * Math.PI) / 180) // facing the viewer → 1
    node = (
      <div className="sheet absolute top-0" style={{ width: w + 0.75, height, [origin]: k ? '100%' : 0, marginInline: k ? -0.75 : 0,
        transformOrigin: `${origin} center`, transform: `rotateY(${sign * local}deg)` }}>
        <div className="sheet-face overflow-hidden">
          <div className="absolute top-0" style={{ width, height, left: frontLeft }}>{front}{shadeFront}</div>
          <div className="pointer-events-none absolute inset-0" style={{ background: `rgba(0,0,0,${(0.28 * (1 - Math.max(0, light))).toFixed(3)})` }} />
        </div>
        <div className="sheet-face sheet-back overflow-hidden">
          <div className="absolute top-0" style={{ width, height, left: backLeft }}>{back}{shadeBack}</div>
          <div className="pointer-events-none absolute inset-0" style={{ background: `rgba(0,0,0,${(0.28 * (1 - Math.max(0, -light))).toFixed(3)})` }} />
        </div>
        {node}
      </div>
    )
  }
  return <div className="pointer-events-none absolute inset-y-0" style={{ width, [origin]: 0, transformStyle: 'preserve-3d', ...style }}>{node}</div>
}
