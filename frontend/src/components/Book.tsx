import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Scope, Surah, VerseRef } from '../api'
import { TOTAL_PAGES } from '../api'
import { drawNow } from '../prepare'
import { usePages } from '../usePages'
import MushafPage, { CoverPage } from './MushafPage'

type Props = {
  page: number
  spread: boolean
  pageW: number
  pageH: number
  air?: number
  surahs: Surah[]
  scope: Scope
  zoom: number
  hl?: VerseRef | null
  marks?: number[] // bookmarked pages: a ribbon lies in the gutter of a marked spread
  onPageChange: (page: number) => void
}

type Slide = { dir: 1 | -1; to: number; progress: number; drag: boolean; cancel?: boolean }
type Drag = { x: number; y: number; started: boolean; dir: 1 | -1; lastX: number; lastT: number; v: number }

const GAP = 20

// Spread k shows pages 2k+1 (right) and 2k+2 (left), like a printed mushaf.
const unitOf = (p: number, spread: boolean) => (spread ? Math.floor((p - 1) / 2) : p - 1)
const pagesOf = (u: number, spread: boolean) => (spread ? [2 * u + 1, 2 * u + 2] : [u + 1])

export default function Book({ page, spread, pageW, pageH, air, surahs, scope, zoom, hl, marks = [], onPageChange }: Props) {
  const unit = unitOf(page, spread)
  const minUnit = unitOf(scope.start, spread)
  const maxUnit = unitOf(scope.end, spread)
  const [shown, setShownState] = useState(unit)
  const shownRef = useRef(unit)
  const [slide, setSlideState] = useState<Slide | null>(null)
  const slideRef = useRef<Slide | null>(null)
  const drag = useRef<Drag | null>(null)
  const raf = useRef(0)
  const lastSpread = useRef(spread)
  const [grabbing, setGrabbing] = useState(false)

  const totalW = spread ? pageW * 2 : pageW
  const stride = totalW + GAP

  // The slide's progress moves the two pages straight in the DOM, once per frame, without a React render;
  // state only changes when a slide starts, changes target or ends. The neighbouring units stay mounted but
  // hidden, so a turn starts with its page already built and fitted.
  const els = useRef(new Map<number, HTMLDivElement>())
  const paint = () => {
    const s = slideRef.current
    const p = s?.progress ?? 0, d = s?.dir ?? 1
    for (const [u, el] of els.current) {
      const on = u === shownRef.current || u === s?.to
      if (on && el.style.visibility) drawNow(el)
      el.style.visibility = on ? '' : 'hidden'
      el.style.transform = !s || !on ? '' : u === s.to ? `translate3d(${d * (p - 1) * stride}px, 0, 0)` : `translate3d(${d * p * stride}px, 0, 0)`
    }
  }
  const setSlide = (s: Slide | null) => {
    const prev = slideRef.current
    slideRef.current = s
    if (!s || !prev || prev.to !== s.to || prev.dir !== s.dir) setSlideState(s)
    paint()
  }
  useLayoutEffect(paint)
  const setShown = (u: number) => { shownRef.current = u; setShownState(u) }

  // Ending a slide commits right away (not on React's next task): otherwise the arriving page is painted
  // for a frame or more at its start position, off-screen, and the reader sees a blank flash.
  const end = (to?: number) => {
    slideRef.current = null
    flushSync(() => { if (to !== undefined) setShown(to); setSlideState(null) })
    paint()
  }
  const finish = () => {
    const s = slideRef.current
    if (!s) return
    end(s.to)
    if (s.drag) onPageChange(pagesOf(s.to, spread)[0])
  }

  const animate = (target: number, done: () => void) => {
    cancelAnimationFrame(raf.current)
    const from = slideRef.current?.progress ?? 0
    const dur = Math.max(150, Math.abs(target - from) * 280)
    let t0 = performance.now()
    const tick = (now: number) => {
      const cur = slideRef.current
      if (!cur) return
      // a far jump mounts its page first: hold still until it's there rather than slide into a blank
      if (!els.current.has(cur.to)) { t0 = now; raf.current = requestAnimationFrame(tick); return }
      const k = Math.min(1, Math.max(0, (now - t0) / dur)) // a frame time can predate t0: never step backwards
      const e = 1 - Math.pow(1 - k, 3)
      setSlide({ ...cur, progress: from + (target - from) * e })
      if (k < 1) raf.current = requestAnimationFrame(tick)
      else done()
    }
    raf.current = requestAnimationFrame(tick)
  }

  // external navigation (keys, buttons, scrubber, index) → horizontal slide
  useEffect(() => {
    if (lastSpread.current !== spread) {
      lastSpread.current = spread
      cancelAnimationFrame(raf.current)
      setSlide(null)
      setShown(unit)
      return
    }
    if (drag.current?.started) return
    const cur = slideRef.current
    if (cur && !cur.cancel && cur.to === unit) return
    const base = cur && !cur.cancel ? cur.to : shownRef.current
    if (cur) { cancelAnimationFrame(raf.current); setShown(base); setSlide(null) }
    if (unit === base) return
    setSlide({ dir: unit > base ? 1 : -1, to: unit, progress: 0, drag: false })
    animate(1, finish)
  }, [unit, spread]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  // ---- drag to slide ----
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || slideRef.current) return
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
      flushSync(() => { setGrabbing(true); setSlide({ dir, to, progress: 0, drag: true }) })
    }
    const p = Math.min(1, Math.max(0, (dx * d.dir) / stride))
    const dt = e.timeStamp - d.lastT
    if (dt > 0) d.v = ((e.clientX - d.lastX) * d.dir) / dt
    d.lastX = e.clientX
    d.lastT = e.timeStamp
    const cur = slideRef.current
    if (cur) setSlide({ ...cur, progress: p })
  }
  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    setGrabbing(false)
    if (!d?.started) return
    const cur = slideRef.current
    if (!cur) return
    if (cur.progress > 0.25 || d.v > 0.4) animate(1, finish)
    else { setSlide({ ...cur, cancel: true }); animate(0, () => end()) }
  }

  // ---- render ----
  const oldP = pagesOf(shown, spread)
  const newP = slide ? pagesOf(slide.to, spread) : oldP
  const ribbonOn = !slide && oldP.some(p => marks.includes(p))
  const pre = spread ? [newP[0] - 2, newP[0] - 1, newP[1] + 1, newP[1] + 2] : [newP[0] - 1, newP[0] + 1, newP[0] + 2]
  const data = usePages([...oldP, ...newP, ...pre], oldP.length)
  const near = useDeferredValue(shown) // neighbours mount after the turn, at low priority
  const units = [...new Set([near - 1, near + 1, shown, ...(slide ? [slide.to] : [])])].filter(u => u >= minUnit && u <= maxUnit)

  const P = (n: number, side: 'single' | 'right' | 'left') =>
    n < scope.start || n > scope.end ? (
      <CoverPage width={pageW} height={pageH} side={side} title={scope.title} subtitle={scope.subtitle} end={n > scope.end} />
    ) : n >= 1 && n <= TOTAL_PAGES ? (
      <MushafPage page={data[n]} surahs={surahs} side={side} width={pageW} height={pageH} air={air} scope={scope} zoom={zoom} hl={hl} />
    ) : (
      <div className="mushaf-page rounded-[18px] opacity-30" style={{ width: pageW, height: pageH }} />
    )

  const renderUnit = (pages: number[]) =>
    spread ? (
      <div className="relative flex" style={{ width: totalW, height: pageH }}>
        <div className="absolute inset-y-0 right-0">{P(pages[0], 'right')}</div>
        <div className="absolute inset-y-0 left-0">{P(pages[1], 'left')}</div>
        <div className="pointer-events-none absolute inset-y-[2%] left-1/2 z-20 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-black/30 to-transparent" />
      </div>
    ) : (
      P(pages[0], 'single')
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

  return (
    <div className={`book relative ${slide || grabbing ? 'turning' : ''}`} style={{ width: totalW, height: pageH, ...grab }} {...handlers}>
      <div className={`absolute inset-0 ${slide ? 'overflow-hidden rounded-[18px]' : ''}`}>
        {/* keyed by page unit: the page being read stays the same element when a slide starts and ends,
            so it is never rebuilt (and re-measured) mid-swipe */}
        {units.map(u => (
          <div key={u} ref={el => { if (el) els.current.set(u, el); else els.current.delete(u) }}
            aria-hidden={u !== shown || undefined}
            className={`absolute inset-0 ${slide ? 'will-change-transform' : ''}`}>
            {renderUnit(pagesOf(u, spread))}
          </div>
        ))}
      </div>
      {zones}
      <Ribbon on={ribbonOn} height={pageH} style={spread ? { left: '50%', marginLeft: -9 } : { right: 34 }} />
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
