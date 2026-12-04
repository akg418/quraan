import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Division, Scope, Surah, VerseRef } from '../api'
import { surahAtPage, toArabicDigits } from '../api'
import { usePages } from '../usePages'
import MushafPage from './MushafPage'
import { useSettings } from '../settings'

export type Jump = { page: number; smooth: boolean; n: number; surah?: number; frac?: number; verse?: VerseRef }
// Reading position: page + how far down that page (0..1) the top of the view is.
export type Pos = { page: number; frac: number }

type Props = {
  padTop?: number // content scrolls under an overlaid header of this height
  padBottom?: number
  pageW: number
  pageH: number
  surahs: Surah[]
  jump: Jump
  scope: Scope
  zoom: number
  juz: Division[]
  posRef: React.MutableRefObject<Pos | null>
  hl?: VerseRef | null
  onVisible: (page: number) => void
}

// Single pages stacked vertically. Pages mount only near the viewport; when text is
// enlarged they grow with their content, so heights are measured rather than assumed.
export default function ScrollView({ padTop = 0, padBottom = 0, pageW, pageH, surahs, jump, scope, zoom, juz, posRef, hl, onVisible }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const slots = useRef(new Map<number, HTMLDivElement>())
  const heights = useRef(new Map<number, number>())
  const current = useRef(jump.page)
  const [near, setNear] = useState<Set<number>>(() => new Set([jump.page - 1, jump.page, jump.page + 1]))
  const [cur, setCur] = useState(jump.page)
  const reflow = zoom > 1.01
  const est = reflow ? pageH * zoom * zoom * 0.9 : pageH

  const nums: number[] = []
  for (let n = scope.start; n <= scope.end; n++) nums.push(n)
  const data = usePages([...near].sort((a, b) => a - b))

  useEffect(() => {
    const root = ref.current
    const io = new IntersectionObserver(entries => {
      setNear(prev => {
        const next = new Set(prev)
        for (const e of entries) {
          const p = Number((e.target as HTMLElement).dataset.page)
          if (e.isIntersecting) next.add(p)
          else { heights.current.set(p, (e.target as HTMLElement).offsetHeight); next.delete(p) }
        }
        return next
      })
    }, { root, rootMargin: '1500px 0px' })
    const center = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const p = Number((e.target as HTMLElement).dataset.page)
        setCur(p)
        if (p !== current.current) { current.current = p; onVisible(p) }
      }
    }, { root, rootMargin: '-50% 0px -50% 0px' })
    slots.current.forEach(el => { io.observe(el); center.observe(el) })
    return () => { io.disconnect(); center.disconnect() }
  }, [scope.start, scope.end]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- custom scroll rail ----
  const [m, setM] = useState({ ratio: 0, view: 0.1 }) // scroll position, visible fraction
  const [active, setActive] = useState(false)
  const [dragging, setDragging] = useState(false)
  const railRef = useRef<HTMLDivElement>(null)
  const idle = useRef(0)
  const measure = () => {
    const c = ref.current
    if (!c) return
    const max = c.scrollHeight - c.clientHeight
    setM({ ratio: max > 0 ? c.scrollTop / max : 0, view: Math.min(1, c.clientHeight / c.scrollHeight) })
  }
  const onScroll = () => {
    measure()
    if (!pending.current) trackPos()
    setActive(true)
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(() => setActive(false), 1100)
  }
  const thumbPct = Math.max(5, m.view * 100)
  // The rail: grabbing the thumb drags through the mushaf fast; a tap on the rest of the rail only steps one
  // page towards it (held down, it keeps stepping), so a stray touch never throws the reader far away.
  const grab = useRef<number | null>(null) // where on the thumb it was grabbed (px from its top)
  const thumbBox = () => {
    const r = railRef.current!.getBoundingClientRect()
    const h = (r.height * thumbPct) / 100
    const top = r.top + m.ratio * (r.height - h)
    return { r, h, top }
  }
  const seek = (clientY: number) => {
    const { r, h } = thumbBox()
    const k = Math.min(1, Math.max(0, (clientY - r.top - (grab.current ?? h / 2)) / (r.height - h)))
    const c = ref.current!
    c.scrollTop = k * (c.scrollHeight - c.clientHeight)
  }
  // page whose slot holds the top of the view
  const pageAtTop = () => {
    const c = ref.current!
    const y = c.scrollTop + padTop + 40 // a little into the view, past the gap between pages
    for (let p = Math.max(scope.start, current.current - 3); p <= Math.min(scope.end, current.current + 3); p++) {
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
    p = Math.min(scope.end, Math.max(scope.start, p))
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
  }
  const railDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const { h, top } = thumbBox()
    const slop = e.pointerType === 'mouse' ? 4 : 14
    if (e.clientY >= top - slop && e.clientY <= top + h + slop) {
      grab.current = Math.min(h, Math.max(0, e.clientY - top))
      setDragging(true)
      return
    }
    stepTo.current = null
    const y = e.clientY
    const dir: 1 | -1 = y < top ? -1 : 1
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
  const resolve = () => {
    const t = pending.current
    const c = ref.current
    if (!t || !c) return
    const el = slots.current.get(t.page)
    if (!el) return
    if (!near.has(t.page)) setNear(prev => new Set([...prev, t.page - 1, t.page, t.page + 1]))
    const precise = t.surah != null || t.frac != null || t.verse != null
    if (precise && !(data[t.page] && el.querySelector('.mushaf-page'))) {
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
    } else if (t.frac != null) top = el.offsetTop + t.frac * el.offsetHeight - padTop
    pending.current = null
    current.current = t.page
    setCur(t.page)
    c.scrollTo({ top, behavior: t.smooth && !t.rough ? 'smooth' : 'auto' })
    measure()
  }
  useLayoutEffect(() => { resolve() }) // retry after every render until the page is ready

  useLayoutEffect(() => {
    pending.current = { page: jump.page, smooth: jump.smooth, surah: jump.surah, frac: jump.frac, verse: jump.verse }
    resolve()
  }, [jump.n]) // eslint-disable-line react-hooks/exhaustive-deps

  // keep the reading position when text size or width changes
  const lastPos = useRef<Pos | null>(null)
  const mushaf = useSettings().mushaf
  useEffect(() => {
    heights.current.clear()
    const p = lastPos.current
    if (p) { pending.current = { page: p.page, smooth: false, frac: p.frac }; requestAnimationFrame(resolve) }
  }, [zoom, pageW, mushaf]) // eslint-disable-line react-hooks/exhaustive-deps

  const trackPos = () => {
    const c = ref.current
    if (!c) return
    const y = c.scrollTop + padTop + 1
    for (const p of [current.current - 1, current.current, current.current + 1]) {
      const el = slots.current.get(p)
      if (el && y >= el.offsetTop && y < el.offsetTop + el.offsetHeight) {
        lastPos.current = { page: p, frac: (y - el.offsetTop) / el.offsetHeight }
        posRef.current = lastPos.current
        return
      }
    }
  }
  useEffect(() => () => { posRef.current = null }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const s = surahAtPage(surahs, cur)
  const j = [...juz].reverse().find(d => d.startPage <= cur)
  const show = active || dragging

  return (
    <div className="absolute inset-0">
      <div ref={ref} onScroll={onScroll} className="no-native-scroll absolute inset-0 overflow-y-auto overflow-x-hidden">
        <div style={{ paddingTop: padTop + 12, paddingBottom: padBottom + 12 }}>
          {nums.map(n => {
            const isNear = near.has(n)
            return (
              <div key={n} data-page={n}
                ref={el => { if (el) slots.current.set(n, el); else slots.current.delete(n) }}
                className="flex justify-center py-[14px]"
                style={{ minHeight: isNear ? undefined : (heights.current.get(n) ?? est + 28) }}>
                {isNear && (
                  <MushafPage page={data[n]} surahs={surahs} side="single" width={pageW} height={pageH}
                    scope={scope} zoom={zoom} autoHeight={reflow} hl={hl} />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* custom scrollbar: slim rail with a gold capsule */}
      <div ref={railRef}
        style={{ top: padTop + 16, bottom: padBottom + 16 }}
        className={`rail absolute left-2 z-20 w-6 cursor-pointer select-none sm:left-4 ${show ? 'active' : ''}`}
        onPointerDown={railDown}
        onPointerMove={e => dragging && seek(e.clientY)}
        onPointerUp={release}
        onPointerCancel={release}>
        <div className="rail-track absolute inset-y-0 left-1/2 -translate-x-1/2 rounded-full" />
        <div className={`rail-thumb absolute left-1/2 -translate-x-1/2 rounded-full ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{ height: `${thumbPct}%`, top: `${m.ratio * (100 - thumbPct)}%` }}>
          <div className={`rail-label pointer-events-none absolute max-md:hidden top-1/2 left-full ml-3 -translate-y-1/2 ${show ? 'opacity-100' : '-translate-x-1 opacity-0'}`}>
            <div className="flex items-center gap-3 whitespace-nowrap rounded-xl border border-accent/35 bg-bg-2/95 py-1.5 pr-3 pl-4 shadow-xl backdrop-blur">
              <span className="font-quran text-lg leading-none text-ink">{s ? `سورة ${s.name}` : ''}</span>
              <span className="h-5 w-px bg-accent/30" />
              <span className="flex flex-col text-[10px] leading-tight text-muted">
                <span>{j ? `الجزء ${toArabicDigits(j.number)}` : ''}</span>
                <span>صفحة {toArabicDigits(cur)}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
