import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Scope, Surah, VerseRef } from '../api'
import { TOTAL_PAGES } from '../api'
import { drawNow, drawSoon } from '../prepare'
import { useSetting } from '../settings'
import { usePages } from '../usePages'
import MushafPage, { CoverPage } from './MushafPage'
import { useAfter } from '../pinch'

type Props = {
  page: number
  spread: boolean
  pageW: number
  pageH: number
  air?: number
  surahs: Surah[]
  scope: Scope
  zoom: number
  farZoom: number // the size of the pages beside the open one: theirs waits while two fingers size it
  hl?: VerseRef | null
  marks?: number[] // bookmarked pages: a ribbon lies in the gutter of a marked spread
  onPageChange: (page: number) => void
}

const GAP = 1 // the pages touch: only a thin line lies between them

// Touch: the browser itself scrolls the pages and settles on one, off the main thread, so a turn stays smooth and
// follows the finger's speed even while a page is being built. Mouse: the edges are dragged and the keys turn, by script.
const touch = matchMedia('(any-pointer: coarse)').matches
const hasScrollEnd = 'onscrollend' in document

// Spread k shows pages 2k+1 (right) and 2k+2 (left), like a printed mushaf.
const unitOf = (p: number, spread: boolean) => (spread ? Math.floor((p - 1) / 2) : p - 1)
const pagesOf = (u: number, spread: boolean) => (spread ? [2 * u + 1, 2 * u + 2] : [u + 1])
const beside = (t: { to: number; from: number }) => (t.to > t.from ? t.to - 1 : t.to + 1)

export default function Book({ page, spread, pageW, pageH, air, surahs, scope, zoom, farZoom, hl, marks = [], onPageChange }: Props) {
  const unit = unitOf(page, spread)
  const minUnit = unitOf(scope.start, spread)
  const maxUnit = unitOf(scope.end, spread)
  // After the last page comes the first again: it stands in the strip past the last one, where a turn finds it, and once the
  // pages are still the strip is put back at its start (home). One page, one element: only its place changes.
  const last = scope.start === 1 && scope.end === TOTAL_PAGES ? maxUnit + 1 : maxUnit
  const real = (u: number) => (u > maxUnit ? minUnit : u)
  const [shown, setShown] = useState(unit)
  const shownRef = useRef(unit)
  const [ahead, setAhead] = useState<1 | -1>(1) // the way the reader is going
  // a turn asked for from outside (keys, buttons, index, recitation). far: the open page is laid beside the one
  // it goes to, so a jump of a hundred pages is one turn too
  const [trip, setTrip] = useState<{ to: number; from: number; far: boolean } | null>(null)
  const tripRef = useRef(trip)
  // where the browser may settle: the open page and the ones beside it. A hard swipe can get past the next page before
  // the browser picks a place to stop, and with a stop further on it would skip a page.
  const [stops, setStops] = useState({ lo: unit - 1, hi: unit + 1 })
  const held = useRef(false) // a finger came down during that turn
  const root = useRef<HTMLDivElement>(null)
  const pagesBox = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; left: number; lastX: number; lastT: number; v: number } | null>(null)
  const coloured = useSetting(s => s.mushaf) === 'v4'
  const strip = useRef<HTMLDivElement>(null) // all the pages, side by side
  const slide = useRef<{ at: () => number; stop: () => void } | null>(null) // a turn by script, under way: where the pages are seen
  const quiet = useRef(0)
  const touching = useRef(false) // a finger is down, or has just lifted
  const lifted = useRef(0)
  const seen = useRef(unit) // the last place the pages were seen at
  const homing = useRef(false) // the first page goes back to its own place with what is drawn next

  const totalW = spread ? pageW * 2 : pageW
  const stride = totalW + GAP

  // every page has its place in one long strip; the next page lies to the left
  const xOf = (u: number) => (last - u) * stride
  const nearest = () => Math.min(last, Math.max(minUnit, last - Math.round(pagesBox.current!.scrollLeft / stride)))
  const place = () => last - pagesBox.current!.scrollLeft / stride // between two pages: a fraction
  const placeStops = (at = place()) => {
    // almost there counts as there
    const lo = Math.floor(at + 0.2) - 1, hi = Math.ceil(at - 0.2) + 1
    setStops(o => (o.lo === lo && o.hi === hi ? o : { lo, hi }))
  }
  const show = (u: number) => {
    if (u !== shownRef.current) setAhead(u > shownRef.current ? 1 : -1)
    shownRef.current = u
    setShown(u)
  }
  const travel = (t: typeof trip) => { tripRef.current = t; held.current = touching.current; setTrip(t) }
  // the reader turned to this page
  const open = (u: number) => {
    show(u)
    if (real(u) !== unit) onPageChange(pagesOf(real(u), spread)[0])
  }
  const putHome = () => {
    homing.current = true
    seen.current = shownRef.current = minUnit
    setShown(minUnit)
    setStops({ lo: minUnit - 1, hi: minUnit + 1 })
  }
  // not under a finger, nor before the pages are in place
  const home = () => {
    if (last > maxUnit && shownRef.current === last && !tripRef.current && !touching.current && !drag.current && !slide.current && Math.abs(pagesBox.current!.scrollLeft - xOf(last)) < 1) putHome()
  }

  const halt = () => {
    clearTimeout(quiet.current)
    const el = pagesBox.current, a = slide.current
    slide.current = null
    if (!el) { a?.stop(); return }
    if (a) { // stopped on the way: the pages stay where they are seen
      const seenAt = a.at()
      a.stop()
      el.style.scrollSnapType = 'none'
      el.scrollLeft = seenAt
    }
    el.style.scrollSnapType = ''
  }
  const done = () => {
    slide.current = null
    pagesBox.current!.style.scrollSnapType = ''
    if (!tripRef.current) open(nearest()) // let go of by the mouse
    rest()
  }
  // the tajweed print's coloured letters are slow to paint: a whole new page of them at once held the slide back, and
  // step by step only what comes in is painted
  const step = (x: number, v: number) => {
    const el = pagesBox.current!, way = x - el.scrollLeft, tau = Math.min(95, Math.max(55, v > 0 ? Math.abs(way) / v : 70)), t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const left = way * Math.exp(-Math.max(0, now - t0) / tau)
      if (Math.abs(left) < 0.5) { el.scrollLeft = x; done(); return }
      el.scrollLeft = x - left
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    slide.current = { at: () => el.scrollLeft, stop: () => cancelAnimationFrame(raf) }
  }
  // by script: starts at the speed the page was let go with (px a ms) and slows down all the way. The pages are put in
  // their new place at once and slid there from the old one by the browser itself (off the main thread): moved step by step
  // from here they were painted again at every step, and on a computer saving power a turn stood still several times
  const glide = (x: number, v = 0) => {
    halt()
    const el = pagesBox.current!
    const from = el.scrollLeft
    el.style.scrollSnapType = 'none' // or it would snap back to the page it leaves
    if (coloured) { step(x, v); return }
    el.scrollLeft = x
    const way = el.scrollLeft - from, far = Math.abs(way)
    if (far < 1) { done(); return }
    const tau = Math.min(95, Math.max(55, v > 0 ? far / v : 70)), steps = 32
    const last = Math.log(far * 2) // in taus: half a pixel is left
    const a = strip.current!.animate(Array.from({ length: steps + 1 }, (_, i) => ({ transform: `translateX(${i === steps ? 0 : way * Math.exp(-last * i / steps)}px)` })), last * tau)
    const s = slide.current = { at: () => el.scrollLeft - new DOMMatrix(getComputedStyle(strip.current!).transform).m41, stop: () => a.cancel() }
    a.onfinish = () => { if (slide.current === s) done() }
  }

  // the pages stopped moving
  const rest = () => {
    if (drag.current || slide.current) return // by script the scroll ends before the slide does
    root.current?.classList.remove('turning')
    const t = tripRef.current, el = pagesBox.current
    if (!el) return
    if (!touching.current) placeStops() // not the end of an earlier turn, heard of while the next one is under way
    if (!t) { home(); return }
    const x = el.scrollLeft
    if (Math.abs(x - xOf(t.to)) < 1) { show(t.to); travel(null); home(); return }
    // short of it: the reader took hold of the page and left it here, or it hasn't set off yet
    const taken = held.current
    clearTimeout(quiet.current)
    quiet.current = window.setTimeout(() => {
      if (tripRef.current !== t || el.scrollLeft !== x) return
      if (taken) { travel(null); open(nearest()) }
      else el.scrollTo({ left: xOf(t.to), behavior: 'instant' })
    }, taken ? 150 : 800)
  }

  const onScroll = () => {
    root.current?.classList.add('turning')
    seen.current = place()
    if (!hasScrollEnd) { clearTimeout(quiet.current); quiet.current = window.setTimeout(rest, 120) }
    const t = tripRef.current
    // moved by script, on the thread React works on: nothing is built until the pages are in place
    if (t?.far || drag.current || slide.current) return
    const u = nearest()
    if (u === shownRef.current) return
    if (t) show(u) // passing by on the way
    else open(u)
  }

  // opened, resized, or the scope changed: straight to the page
  useLayoutEffect(() => {
    halt()
    drag.current = null
    travel(null)
    show(unit)
    seen.current = unit
    placeStops(unit)
    pagesBox.current!.scrollTo({ left: xOf(unit), behavior: 'instant' })
  }, [stride, minUnit, maxUnit, spread]) // eslint-disable-line react-hooks/exhaustive-deps

  // before the turns below, which start from where the pages are
  useLayoutEffect(() => {
    if (!homing.current) return
    homing.current = false
    pagesBox.current!.scrollTo({ left: xOf(minUnit), behavior: 'instant' })
  })

  useLayoutEffect(() => {
    let at = tripRef.current?.to ?? shownRef.current
    if (unit === real(at) || drag.current) return
    if (at === maxUnit && unit === minUnit && last > maxUnit) { show(at); travel({ to: last, from: at, far: false }); return }
    const far = Math.abs(unit - real(at)) > 1 || !!tripRef.current?.far
    if (at !== real(at)) { halt(); at = real(at); putHome() } // it goes on from the first page
    else show(at) // keys pressed quickly: the page passed on the way is there too
    travel({ to: unit, from: at, far })
  }, [unit]) // eslint-disable-line react-hooks/exhaustive-deps

  // the page it goes to is in place now
  useLayoutEffect(() => {
    const el = pagesBox.current
    if (!trip || !el) return
    halt()
    if (trip.far) el.scrollTo({ left: xOf(beside(trip)), behavior: 'instant' })
    const to = el.querySelector<HTMLElement>(`[data-unit="${trip.to}"]`)
    if (to) (trip.far ? drawNow : drawSoon)(to) // a whole page drawn as the key is pressed holds the turn up
    if (touch) el.scrollTo({ left: xOf(trip.to), behavior: 'smooth' })
    else glide(xOf(trip.to))
  }, [trip]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { halt(); clearTimeout(lifted.current) }, [])

  // A finger coming down while a page still settles goes on from there. On a busy phone it is heard of late, with the
  // page already moved by it, so the place is the one seen before (unless a whole turn went by unseen).
  const onTouchStart = () => {
    clearTimeout(lifted.current)
    touching.current = true
    const now = place()
    placeStops(Math.abs(now - seen.current) < 0.6 ? seen.current : Math.round(now))
  }
  // after it lifts the page is left to slow down first: a stop added while it is fast would draw it on
  const onTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length) return
    clearTimeout(lifted.current)
    lifted.current = window.setTimeout(() => { touching.current = false; if (pagesBox.current) { placeStops(); home() } }, 150)
  }

  // ---- mouse: drag the edges ---- (the rest of the page stays selectable)
  const onPointerDown = (e: React.PointerEvent) => {
    // a finger is down: the pages beside this one come first
    if (e.pointerType !== 'mouse') {
      held.current = true
      for (const u of [shown - ahead, shown + ahead]) {
        const el = pagesBox.current!.querySelector<HTMLElement>(`[data-unit="${u}"]`)
        if (el) drawSoon(el)
      }
      return
    }
    if (e.button !== 0) return
    if (!(e.target as HTMLElement).closest('[data-grab]')) {
      // selecting text past the edge would scroll on to the next page
      const el = pagesBox.current!
      el.style.overflowX = 'hidden'
      for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { el.style.overflowX = '' }, { once: true })
      return
    }
    e.preventDefault() // don't start a text selection while grabbing the page
    document.getSelection()?.removeAllRanges()
    e.currentTarget.setPointerCapture(e.pointerId)
    halt()
    if (tripRef.current) { show(tripRef.current.to); travel(null) }
    const el = pagesBox.current!
    el.style.scrollSnapType = 'none'
    drag.current = { x: e.clientX, left: el.scrollLeft, lastX: e.clientX, lastT: e.timeStamp, v: 0 }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    // no further than the pages beside the open one
    pagesBox.current!.scrollLeft = d.left - Math.min(stride, Math.max(-stride, e.clientX - d.x))
    const dt = e.timeStamp - d.lastT
    if (dt > 0) d.v = d.v * 0.4 + ((e.clientX - d.lastX) / dt) * 0.6
    d.lastX = e.clientX
    d.lastT = e.timeStamp
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    const v = e.timeStamp - d.lastT > 80 ? 0 : d.v, dx = e.clientX - d.x
    const start = last - Math.round(d.left / stride)
    const turn = Math.abs(dx) > stride * 0.25 || (Math.abs(v) > 0.4 && v * dx > 0) ? Math.sign(dx) : 0
    glide(xOf(Math.min(last, Math.max(minUnit, start + turn))), Math.abs(v))
  }

  // ---- render ----
  const oldP = pagesOf(real(shown), spread)
  const newP = trip ? pagesOf(real(trip.to), spread) : oldP
  const pre = spread ? [newP[0] - 2, newP[0] - 1, newP[1] + 1, newP[1] + 2, newP[0] + 4 * ahead, newP[1] + 4 * ahead] : [newP[0] - 1, newP[0] + 1, newP[0] + 2 * ahead, newP[0] - 2 * ahead]
  if (last > maxUnit && shown >= maxUnit - 1) pre.push(...pagesOf(minUnit, spread)) // the first page is near too
  const data = usePages([...oldP, ...newP, ...pre], oldP.length)
  // By script a turn shares the main thread with React, so the pages beside the open one wait until it is over. The
  // browser's own scrolling doesn't, and there a quick reader would run past pages that are put off.
  const settled = useDeferredValue(shown)
  const near = touch ? shown : settled
  // a new size: the open page first, then the two beside it, then the rest. A page takes long to lay out at a new size
  const besideZoom = useAfter(farZoom), outerZoom = useAfter(besideZoom)
  // a far turn draws the page it leaves in the place just before the one it goes to
  const placeOf = (u: number) => (trip?.far && u === trip.from ? beside(trip) : u)
  // two pages each way (open as a spread: the way the reader is going), so quick swipes don't run past what is built. The outer ones aren't needed yet, so they are built
  // in pieces between frames (settled); if the reader gets there first, at once
  const spare = [shown, trip?.to, trip?.from].includes(minUnit) ? last : minUnit // of the first page's two places, the one it leaves empty
  const units = [...new Set([near - 1, near, near + 1, ...(spread ? [settled + 2 * ahead] : [settled - 2, settled + 2]), shown, ...(trip ? [trip.to] : [])])]
    .filter(u => u >= minUnit && u <= last && !(trip?.far && u !== trip.from && u === beside(trip)))
    .filter((u, _, all) => last === maxUnit || u !== spare || !all.includes(spare === last ? minUnit : last))
    .sort((a, b) => a - b) // always in one order: a page whose place among them changes is taken out and laid out again

  const places = [...new Set([stops.lo, stops.lo + 1, stops.hi - 1, stops.hi, unit, shown, ...(trip ? [trip.to, beside(trip)] : [])])]
    .filter(u => u >= minUnit && u <= last)

  // on the first page (and the last, where nothing comes after it) a swipe towards nothing would be taken by the browser as
  // its own "back": not allowed to start
  const swipes = shown === last ? 'pan-right pan-y pinch-zoom' : shown === minUnit ? 'pan-left pan-y pinch-zoom' : undefined

  const P = (n: number) =>
    n < scope.start || n > scope.end ? (
      <CoverPage width={pageW} height={pageH} title={scope.title} subtitle={scope.subtitle} end={n > scope.end} />
    ) : n >= 1 && n <= TOTAL_PAGES ? (
      <MushafPage page={data[n]} surahs={surahs} width={pageW} height={pageH} air={air} scope={scope} zoom={oldP.includes(n) ? zoom : n >= oldP[0] - oldP.length && n < oldP[0] + 2 * oldP.length ? besideZoom : outerZoom} hl={hl} />
    ) : (
      <div className="mushaf-page rounded-[18px] opacity-30" style={{ width: pageW, height: pageH }} />
    )

  const renderUnit = (pages: number[]) =>
    spread ? (
      <div className="relative flex" style={{ width: totalW, height: pageH }}>
        <div className="absolute inset-y-0 right-0">{P(pages[0])}</div>
        <div className="absolute inset-y-0 left-0">{P(pages[1])}</div>
        <div className="pointer-events-none absolute inset-y-[2%] left-1/2 z-20 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-black/30 to-transparent" />
      </div>
    ) : (
      P(pages[0])
    )

  return (
    <div ref={root} className={`book relative rounded-[18px] ${touch ? 'by-touch' : ''}`} style={{ width: totalW, height: pageH }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <div ref={pagesBox} dir="ltr" onScroll={onScroll} onScrollEnd={rest}
        className={`book-pages no-native-scroll absolute inset-0 overflow-y-hidden ${touch ? 'overflow-x-auto' : 'overflow-x-hidden rounded-[18px]'} ${spread ? 'spread' : ''}`}
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
        style={{ touchAction: swipes }}>
        <div ref={strip} className={`relative ${touch || coloured ? '' : 'will-change-transform'}`} style={{ width: (last - minUnit) * stride + totalW, height: pageH }}>
          {places.map(u => <i key={u} className="page-stop" style={{ left: xOf(u) }} />)}
          {/* keyed by page unit: a page stays the same element from before its turn until after it */}
          {units.map(u => (
            <div key={real(u)} data-unit={u} dir="rtl" aria-hidden={u !== shown || undefined}
              className="absolute top-0" style={{ left: xOf(placeOf(u)), width: totalW, height: pageH }}>
              {renderUnit(pagesOf(real(u), spread))}
              {/* one page at a time: the line the open book has down its middle, fading out at both ends */}
              <div className={`absolute ${spread ? 'inset-y-0 bg-line' : 'inset-y-[2%] bg-gradient-to-b from-transparent via-ink/30 to-transparent'}`} style={{ left: -GAP, width: GAP }} />
              <div data-grab className="grab-zone absolute inset-y-0 left-0 z-30" style={{ width: Math.max(18, pageW * 0.06) }} />
              <div data-grab className="grab-zone absolute inset-y-0 right-0 z-30" style={{ width: Math.max(18, pageW * 0.06) }} />
              <div data-grab className="grab-zone absolute inset-x-0 bottom-0 z-30" style={{ height: Math.max(22, pageH * 0.055) }} />
            </div>
          ))}
        </div>
      </div>
      <Ribbon on={oldP.some(p => marks.includes(p))} height={pageH} style={spread ? { left: '50%', marginLeft: -9 } : { right: 3, width: 10 }} /> {/* one page: in its side margin, clear of the words */}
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
