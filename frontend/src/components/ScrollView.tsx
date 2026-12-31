import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Division, Scope, Surah, VerseRef } from '../api'
import { surahAtPage, toArabicDigits } from '../api'
import { usePages } from '../usePages'
import MushafPage from './MushafPage'
import { useAfter } from '../pinch'
import { useSetting } from '../settings'
import { usePageFont } from '../qcf'
import { holdAwake } from '../wakelock'

export type Jump = { page: number; smooth: boolean; n: number; surah?: number; frac?: number; verse?: VerseRef }
// Reading position: page + how far down that page (0..1) the top of the view is.
export type Pos = { page: number; frac: number }

type Props = {
  padTop?: number // content scrolls under an overlaid header of this height
  padBottom?: number
  pageW: number
  pageH: number
  air?: number
  surahs: Surah[]
  jump: Jump
  scope: Scope
  zoom: number
  farZoom: number // the size of the pages out of sight: theirs waits while two fingers size the text
  juz: Division[]
  posRef: React.MutableRefObject<Pos | null>
  hl?: VerseRef | null
  auto?: string // the feature is on: where its button sits above the bottom
  onVisible: (page: number) => void
  pinched?: boolean // the size was last changed by two fingers
}

// The page moving by itself, for reading without a hand on it (feature: autoscroll). A finger still moves it as it likes.
const SPEEDS = [12, 20, 30, 44, 62, 85] // px a second, at the size of a phone's page
const SPEED = 'scroll.speed'
function AutoScroll({ box, bottom, onStart }: { box: React.RefObject<HTMLDivElement | null>; bottom: string; onStart: () => void }) {
  const [on, setOn] = useState(false)
  const [speed, setSpeed] = useState(() => { try { const n = Number(localStorage.getItem(SPEED) ?? 2); return SPEEDS[n] ? n : 2 } catch { return 2 } })
  const pick = (n: number) => { setSpeed(n); try { localStorage.setItem(SPEED, String(n)) } catch { /* blocked */ } }
  useEffect(() => {
    const c = box.current
    if (!on || !c) return
    holdAwake(true)
    c.dataset.auto = '1'
    let y = c.scrollTop, before = 0, f = 0, touch = false
    const down = () => { touch = true }, up = () => { touch = false }
    const go = (now: number) => {
      if (Math.abs(c.scrollTop - y) > 2) y = c.scrollTop // moved by hand, or a page above took its height
      if (before && !touch) { y += SPEEDS[speed] * Math.max(1, c.clientWidth / 600) * Math.min(0.1, (now - before) / 1000); c.scrollTop = y }
      before = now
      if (c.scrollTop + c.clientHeight >= c.scrollHeight - 1) setOn(false)
      else f = requestAnimationFrame(go)
    }
    f = requestAnimationFrame(go)
    c.addEventListener('touchstart', down, { passive: true })
    c.addEventListener('touchend', up)
    c.addEventListener('touchcancel', up)
    return () => { cancelAnimationFrame(f); holdAwake(false); delete c.dataset.auto; c.removeEventListener('touchstart', down); c.removeEventListener('touchend', up); c.removeEventListener('touchcancel', up) }
  }, [on, speed, box])
  const btn = 'grid size-10 place-items-center rounded-full transition hover:bg-accent-soft disabled:opacity-30'
  const icon = (d: string, fill = 'none') => <svg viewBox="0 0 24 24" className="size-5" fill={fill} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
  return (
    <div className={`absolute right-3 z-20 flex items-center rounded-full border border-line bg-bg-2/95 text-muted shadow-lg transition-opacity ${on ? 'opacity-60 hover:opacity-100 focus-within:opacity-100' : ''}`} style={{ bottom }}>
      <button onClick={() => { onStart(); setOn(o => !o) }} aria-pressed={on} aria-label={on ? 'إيقاف التمرير التلقائي' : 'التمرير التلقائي'} title={on ? 'إيقاف التمرير التلقائي' : 'التمرير التلقائي'} className={`${btn} text-accent`}>{on ? icon('M8 6v12M16 6v12') : icon('M12 4v15M6 13l6 6 6-6')}</button>
      {on && <>
        <button onClick={() => pick(speed + 1)} disabled={speed === SPEEDS.length - 1} aria-label="أسرع" title="أسرع" className={btn}>{icon('M12 6v12M6 12h12')}</button>
        <button onClick={() => pick(speed - 1)} disabled={!speed} aria-label="أبطأ" title="أبطأ" className={btn}>{icon('M6 12h12')}</button>
      </>}
    </div>
  )
}

// After the last page of the mushaf come the first ones again, in places of their own past it: a screen of them, for a wide
// one too. Once the page is still there, the view is put back at the first ones' own places, where it looks the same.
const MORE = 2

// Single pages stacked vertically. Pages mount only near the viewport; when text is
// enlarged they grow with their content, so heights are measured rather than assumed.
export default function ScrollView({ padTop = 0, padBottom = 0, pageW, pageH, air, surahs, jump, scope, zoom, farZoom: far, juz, posRef, hl, auto, onVisible, pinched }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const slots = useRef(new Map<number, HTMLDivElement>())
  const heights = useRef(new Map<number, number>())
  const current = useRef(jump.page)
  const [near, setNear] = useState<Set<number>>(() => new Set([jump.page])) // the page itself first, those around it once it is on the screen
  const [cur, setCur] = useState(jump.page)
  const farZoom = useAfter(far) // a new size: the pages on the screen first, the others after them
  const reflow = farZoom > 1.01, mid = zoom === farZoom ? 0 : cur // which pages come first: asked only while a size is on its way
  const est = reflow ? pageH * farZoom * farZoom * 0.9 : pageH

  // near, cur and slots go by place: past `end` a place is that of the page `real` gives
  const end = scope.end, places = end + MORE
  const real = (n: number) => (n > end ? scope.start + n - end - 1 : n)
  const nums = useMemo(() => Array.from({ length: places - scope.start + 1 }, (_, i) => scope.start + i), [scope.start, places])
  const data = usePages([...new Set([...near].sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur) || a - b).map(real))])

  useEffect(() => {
    const root = ref.current
    let first = true
    const io = new IntersectionObserver(entries => {
      const add = () => setNear(prev => {
        const next = new Set(prev)
        for (const e of entries) {
          const p = Number((e.target as HTMLElement).dataset.page)
          if (e.isIntersecting) next.add(p)
          else { heights.current.set(p, (e.target as HTMLElement).offsetHeight); next.delete(p) }
        }
        return next
      })
      if (first) startTransition(add) // a little at a time, as the view opens
      else add()
      first = false
    }, { root, rootMargin: '1500px 0px' })
    const center = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const p = Number((e.target as HTMLElement).dataset.page)
        setCur(p)
        if (p !== current.current) { current.current = p; onVisible(real(p)) }
      }
    }, { root, rootMargin: '-50% 0px -50% 0px' })
    slots.current.forEach(el => { io.observe(el); center.observe(el) })
    return () => { io.disconnect(); center.disconnect() }
  }, [scope.start, scope.end]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- custom scroll rail ----
  // scroll position and visible fraction live in a ref and move the thumb directly: scrolling never re-renders
  // the reader (a React render per scroll event made the pages stutter on phones)
  const m = useRef({ ratio: 0, view: 0.1 }).current
  const thumbRef = useRef<HTMLDivElement>(null)
  const thumbPctOf = () => Math.max(5, m.view * 100)
  // the rail ends with the last page: those after it are the first again
  const height = (c: HTMLElement) => c.scrollHeight - ((slots.current.get(places)?.offsetTop ?? 0) + (slots.current.get(places)?.offsetHeight ?? 0) - (slots.current.get(end + 1)?.offsetTop ?? 0))
  const paintThumb = () => {
    const t = thumbRef.current
    if (!t) return
    const pct = thumbPctOf()
    t.style.height = `${pct}%`
    t.style.top = `${m.ratio * (100 - pct)}%`
  }
  const [active, setActive] = useState(false)
  const [dragging, setDragging] = useState(false)
  const railRef = useRef<HTMLDivElement>(null)
  const idle = useRef(0)
  const measure = () => {
    const c = ref.current
    if (!c) return
    const h = height(c), max = h - c.clientHeight
    m.ratio = max > 0 ? Math.min(1, c.scrollTop / max) : 0
    m.view = Math.min(1, c.clientHeight / h)
    paintThumb()
  }
  // Back to the first pages' own places: once nothing moves the view (or at once, for what is about to move it), and only
  // when the last page is out of sight, as nothing stands above the first
  const touching = useRef(false)
  const still = useRef(0)
  const home = (now = false) => {
    const c = ref.current, at = current.current
    const from = slots.current.get(end + 1), to = slots.current.get(scope.start)
    if (!c || !from || !to || at <= end) return
    if (!now && (touching.current || grab.current != null || hold.current || pending.current || from.offsetTop > c.scrollTop + padTop + 12)) return
    const first = real(at)
    current.current = first
    settled.current = null
    const draw = () => { setCur(first); setNear(prev => new Set([...prev, first, first + 1, first + 2])) }
    if (now) draw()
    else flushSync(draw) // drawn there before the view comes, in the same frame
    c.scrollTop += to.offsetTop - from.offsetTop
    measure()
    trackPos()
  }
  const homeSoon = () => { clearTimeout(still.current); if (current.current > end) still.current = window.setTimeout(home, 160) }
  useEffect(() => () => clearTimeout(still.current), [])
  const onTouch = (e: React.TouchEvent) => { touching.current = e.touches.length > 0; if (!touching.current) homeSoon() }
  const frame = useRef(0)
  const onScroll = () => {
    homeSoon()
    if (ref.current?.dataset.auto && !touching.current) home() // moving by itself it is never still
    if (!frame.current) frame.current = requestAnimationFrame(() => {
      frame.current = 0
      measure()
      if (!pending.current) trackPos()
    })
    if (!activeRef.current && !ref.current?.dataset.auto) { activeRef.current = true; setActive(true) } // moving by itself, the page is being read: no strip over it
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(() => { activeRef.current = false; setActive(false) }, 1500)
  }
  const activeRef = useRef(false)
  useLayoutEffect(paintThumb) // after any render, put the thumb back where the ref says
  // The rail: grabbing the thumb drags through the mushaf fast; a tap on the rest of the rail only steps one
  // page towards it (held down, it keeps stepping), so a stray touch never throws the reader far away.
  const grab = useRef<number | null>(null) // where on the thumb it was grabbed (px from its top)
  const thumbBox = () => {
    const r = railRef.current!.getBoundingClientRect()
    const h = (r.height * thumbPctOf()) / 100
    const top = r.top + m.ratio * (r.height - h)
    return { r, h, top }
  }
  const seek = (clientY: number) => {
    const { r, h } = thumbBox()
    const k = Math.min(1, Math.max(0, (clientY - r.top - (grab.current ?? h / 2)) / (r.height - h)))
    const c = ref.current!
    c.scrollTop = k * (height(c) - c.clientHeight)
  }
  // page whose slot holds the top of the view
  const pageAtTop = () => {
    const c = ref.current!
    const y = c.scrollTop + padTop + 40 // a little into the view, past the gap between pages
    for (let p = Math.max(scope.start, current.current - 3); p <= Math.min(places, current.current + 3); p++) {
      const el = slots.current.get(p)
      if (el && y >= el.offsetTop && y < el.offsetTop + el.offsetHeight) return { p, el }
    }
    return { p: current.current, el: slots.current.get(current.current) }
  }
  const stepTo = useRef<number | null>(null) // page the last step is heading to, while the rail is held
  const step = (dir: 1 | -1) => {
    const c = ref.current!
    const at = pageAtTop()
    let p: number
    if (stepTo.current != null) p = stepTo.current + dir
    // going back: first to the top of the page being read, unless already there
    else if (dir < 0 && at.el && c.scrollTop + padTop - (at.el.offsetTop + 14) > 24) p = at.p
    else p = at.p + dir
    p = Math.min(places, Math.max(scope.start, p))
    const el = slots.current.get(p)
    if (!el) return
    stepTo.current = p
    setNear(prev => (prev.has(p) ? prev : new Set([...prev, p - 1, p, p + 1])))
    c.scrollTo({ top: el.offsetTop + 14 - padTop - 4, behavior: 'smooth' })
  }
  const hold = useRef(0)
  const release = () => {
    window.clearTimeout(hold.current)
    grab.current = null
    setDragging(false)
    window.setTimeout(() => { if (!hold.current) stepTo.current = null }, 0)
    hold.current = 0
    homeSoon()
  }
  // On a phone the rail lies over the ends of the lines: a verse number under the finger gets the tap, not the rail.
  const onMark = useRef<{ mark: HTMLElement; x: number; y: number } | null>(null)
  const markAt = (x: number, y: number) => [...ref.current!.querySelectorAll<HTMLElement>('[data-mark]')].find(m => {
    const r = m.getBoundingClientRect(), pad = 5
    return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad
  })
  const railMove = (e: React.PointerEvent) => {
    const t = onMark.current
    if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) <= 8) return
    onMark.current = null // a drag, not a tap
    if (dragging) seek(e.clientY)
  }
  const railClick = (e: React.MouseEvent) => {
    const t = onMark.current
    onMark.current = null
    if (!t) return
    e.stopPropagation()
    t.mark.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: t.x, clientY: t.y }))
  }
  const railDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const mark = markAt(e.clientX, e.clientY)
    onMark.current = mark ? { mark, x: e.clientX, y: e.clientY } : null
    const { h, top } = thumbBox()
    const slop = e.pointerType === 'mouse' ? 4 : 14
    if (e.clientY >= top - slop && e.clientY <= top + h + slop) {
      letGo()
      grab.current = Math.min(h, Math.max(0, e.clientY - top))
      setDragging(true)
      return
    }
    if (mark) return
    stepTo.current = null
    const y = e.clientY
    const dir: 1 | -1 = y < top ? -1 : 1
    letGo()
    step(dir)
    setActive(true)
    // keep stepping while held, until the thumb reaches the finger
    const again = (delay: number) => {
      hold.current = window.setTimeout(() => {
        const b = thumbBox()
        if ((dir < 0 && y >= b.top) || (dir > 0 && y <= b.top + b.h)) return
        step(dir)
        again(450)
      }, delay)
    }
    again(550)
  }

  // Where the view should land; resolved once the target page has rendered.
  type Target = { page: number; smooth: boolean; surah?: number; frac?: number; verse?: VerseRef; rough?: boolean }
  const pending = useRef<Target | null>(null)
  // where the view landed: the pages above it take their real height once their fonts come, late on a slow connection. It
  // stays with its page meanwhile, until the reader moves (letGo)
  const settled = useRef<{ page: number; by: number; until: number; to: Target } | null>(null)
  const resolve = () => {
    const t = pending.current
    const c = ref.current
    if (!c) return
    const kept = settled.current
    if (!t) {
      const el = kept && performance.now() < kept.until ? slots.current.get(kept.page) : undefined
      if (el && Math.abs(el.offsetTop + kept!.by - c.scrollTop) > 1) c.scrollTop = el.offsetTop + kept!.by
      return
    }
    const el = slots.current.get(t.page)
    if (!el) return
    if (!near.has(t.page)) setNear(prev => new Set([...prev, t.page - 1, t.page, t.page + 1]))
    const precise = t.surah != null || t.frac != null || t.verse != null
    // the page is there before its font, and its verses only after it
    const drawn = data[real(t.page)] && el.querySelector(t.verse || t.surah != null ? '[data-v]' : '.mushaf-page')
    if (precise && !drawn) {
      if (!t.rough) { c.scrollTo({ top: el.offsetTop - 4 - padTop }); t.rough = true }
      return
    }
    let top = el.offsetTop - 4 - padTop
    if (t.verse) {
      const w = el.querySelector(`[data-v="${t.verse.s}:${t.verse.a}"]`)
      if (w) top = c.scrollTop + w.getBoundingClientRect().top - c.getBoundingClientRect().top - (c.clientHeight - padTop - padBottom) * 0.3 - padTop
    } else if (t.surah != null) {
      const h = el.querySelector(`[data-surah-head="${t.surah}"]`)
      if (h) top = c.scrollTop + h.getBoundingClientRect().top - c.getBoundingClientRect().top - 24 - padTop
    } else if (t.frac != null) top = el.offsetTop + t.frac * el.offsetHeight - padTop - 5
    pending.current = null
    current.current = t.page
    setCur(t.page)
    c.scrollTo({ top, behavior: t.smooth && !t.rough ? 'smooth' : 'auto' })
    settled.current = t.smooth && !t.rough ? null : { page: t.page, by: top - el.offsetTop, until: performance.now() + 20_000, to: t }
    measure()
  }
  const mushaf = useSetting(s => s.mushaf)
  usePageFont(mushaf, jump.page) // renders again when the font is there
  // the reader moved while the page was loading: stay where they went
  const letGo = () => { settled.current = null; if (pending.current?.rough) pending.current = null }
  useEffect(() => { // and by the keys
    const key = (e: KeyboardEvent) => {
      settled.current = null
      const c = ref.current
      if (e.key !== 'End' || !c || e.defaultPrevented || (e.target as Element).closest?.('input, textarea, [role="dialog"], [role="listbox"]')) return
      e.preventDefault() // the last page, not the first ones after it
      c.scrollTop = height(c) - c.clientHeight
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { resolve() }) // retry after every render until the page is ready
  const again = useRef(resolve)
  useLayoutEffect(() => { again.current = resolve })
  useEffect(() => { // a page takes its height with its font, without a render here
    const o = new ResizeObserver(() => again.current())
    o.observe(ref.current!.firstElementChild!)
    return () => o.disconnect()
  }, [])

  useLayoutEffect(() => {
    // from the last page on to the first: the one that stands under it
    const on = jump.smooth && jump.page === scope.start && current.current === end
    if (!on) home(true)
    pending.current = { page: on ? end + 1 : jump.page, smooth: jump.smooth, surah: jump.surah, frac: jump.frac, verse: jump.verse }
    resolve()
  }, [jump.n]) // eslint-disable-line react-hooks/exhaustive-deps

  // keep the reading position when text size or width changes
  const lastPos = useRef<Pos | null>(null)
  const drawnAt = useRef(zoom)
  useEffect(() => {
    heights.current.clear()
    const p = lastPos.current
    const kept = settled.current, c = ref.current
    const sized = drawnAt.current !== zoom
    drawnAt.current = zoom
    if (pinched && sized && c) { // the place was kept under the fingers: it only has to stay while the pages above take their height
      const el = slots.current.get(current.current)
      if (el && !c.closest('[data-sizing]')) settled.current = { page: current.current, by: c.scrollTop - el.offsetTop, until: performance.now() + 5_000, to: { page: current.current, smooth: false, frac: (c.scrollTop + padTop + 5 - el.offsetTop) / el.offsetHeight } }
      return
    }
    if (kept && performance.now() < kept.until) { pending.current = { ...kept.to, smooth: false, rough: false }; requestAnimationFrame(resolve) } // just opened: still to the same place
    else if (p) { pending.current = { page: p.page, smooth: false, frac: p.frac }; requestAnimationFrame(resolve) }
  }, [zoom, pageW, mushaf]) // eslint-disable-line react-hooks/exhaustive-deps

  const trackPos = () => {
    const c = ref.current
    if (!c) return
    const y = c.scrollTop + padTop + 5 // past the gap a page is given above it when gone to
    for (const p of [current.current - 1, current.current, current.current + 1]) {
      const el = slots.current.get(p)
      if (el && y >= el.offsetTop && y < el.offsetTop + el.offsetHeight) {
        lastPos.current = { page: real(p), frac: (y - el.offsetTop) / el.offsetHeight }
        posRef.current = lastPos.current
        return
      }
    }
  }
  useEffect(() => () => { posRef.current = null }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const s = surahAtPage(surahs, real(cur))
  const j = [...juz].reverse().find(d => d.startPage <= real(cur))
  const show = active || dragging

  // Show the floating surah pill only when entering a new surah (or while dragging the scrollbar), not on every scroll
  const [surahFlash, setSurahFlash] = useState(false)
  const prevSurah = useRef<number | undefined>(s?.id)
  const flashTimer = useRef(0)
  useEffect(() => {
    const id = s?.id
    if (id && prevSurah.current !== undefined && id !== prevSurah.current) {
      setSurahFlash(true)
      window.clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setSurahFlash(false), 1800)
    }
    prevSurah.current = id
  }, [s?.id])
  useEffect(() => () => window.clearTimeout(flashTimer.current), [])
  const showLabel = dragging || surahFlash

  // the pages only change when the set near the view, their data or the layout does, not on scroll
  const pageList = useMemo(() => nums.map(n => {
            const isNear = near.has(n), z = Math.abs(n - mid) < 2 ? zoom : farZoom
            return (
              <div key={n} data-page={n}
                ref={el => { if (el) slots.current.set(n, el); else slots.current.delete(n) }}
                className="flex justify-center py-1.5"
                style={{ minHeight: isNear ? undefined : (heights.current.get(n) ?? est + 12) }}>
                {isNear && (
                  <MushafPage page={data[real(n)]} surahs={surahs} width={pageW} height={pageH} air={air}
                    scope={scope} zoom={z} autoHeight={z > 1.01} hl={hl} />
                )}
              </div>
            )
          }), [nums, scope, near, data, surahs, pageW, pageH, air, zoom, farZoom, mid, hl, est]) // eslint-disable-line react-hooks/exhaustive-deps -- real: with scope

  return (
    <div className="absolute inset-0">
      <div ref={ref} onScroll={onScroll} onWheel={letGo} onTouchMove={letGo} onPointerDown={letGo} onTouchStart={onTouch} onTouchEnd={onTouch} onTouchCancel={onTouch} className="page-scroll no-native-scroll absolute inset-0 overflow-y-auto overflow-x-hidden">
        <div style={{ paddingTop: padTop + 12, paddingBottom: padBottom + 12 }}>
          <div className="page-strip mx-auto" style={{ width: pageW }}>{pageList}</div>
        </div>
      </div>

      {auto && <AutoScroll box={ref} bottom={auto} onStart={letGo} />}

      {/* custom scrollbar: slim rail with a gold capsule, in the margin beside the lines on a phone; its surah/juz/page label is hidden on phones, upright
          (narrow) or sideways (short) */}
      <div ref={railRef}
        style={{ top: padTop + 16, bottom: padBottom + 16 }}
        className={`rail absolute left-0 z-20 w-6 cursor-pointer select-none sm:left-4 ${show ? 'active' : ''}`}
        onPointerDown={railDown}
        onPointerMove={railMove}
        onClick={railClick}
        onPointerUp={release}
        onPointerCancel={release}>
        <div className="rail-track absolute inset-y-0 left-[7.5px] -translate-x-1/2 sm:left-1/2 rounded-full" />
        <div ref={thumbRef} className={`rail-thumb absolute left-[7.5px] -translate-x-1/2 sm:left-1/2 rounded-full ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}>
          <div className={`rail-label pointer-events-none absolute max-md:hidden [@media(max-height:519px)]:hidden top-1/2 left-full ml-3 -translate-y-1/2 ${showLabel ? 'opacity-100' : '-translate-x-1 opacity-0'}`}>
            <div className="flex items-center gap-3 whitespace-nowrap rounded-xl border border-accent/35 bg-bg-2 py-1.5 pr-3 pl-4 shadow-xl">
              <span className="font-quran text-lg leading-none text-ink" style={{ transform: 'translateY(-0.22em)' }}>{s ? `سورة ${s.name}` : ''}</span>
              <span className="h-5 w-px bg-accent/30" />
              <span className="flex flex-col text-[10px] leading-tight text-muted">
                <span>{j ? `الجزء ${toArabicDigits(j.number)}` : ''}</span>
                <span>صفحة {toArabicDigits(real(cur))}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
