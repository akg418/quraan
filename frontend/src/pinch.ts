import { startTransition, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ZOOM_MAX, ZOOM_MIN } from './components/DisplaySettings'

// Two fingers on the page make its text larger or smaller. The lines are laid out again at every step, instead of the
// page being enlarged as a picture whose lines run out of the screen. While the fingers move the letters keep their size
// and the text is scaled in a box made narrower by as much (--grow, .flow in index.css): the lines break as they will at
// the new size, for a few ms a step. A new font size at every step took over 100 ms: the browser measures every letter of
// the page's font again. The real size is given once, when the fingers lift.
// Phones and tablets only: a laptop keeps its own, a touch screen's too (its first pointer is the mouse).
export const canPinch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
const SLACK = 8 // px the fingers move before it counts: two fingers put down don't change the size

// the size said on the screen (ZoomNote.tsx) while the fingers move. n: goes up with every step, also one that changes
// nothing, at the smallest and the largest size
let live = { zoom: 0, n: 0 }
const heard = new Set<() => void>()
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f) } }
export const usePinched = () => useSyncExternalStore(listen, () => live)

// A value a render later than the one on the screen: the pages out of sight take a new size after the open one is drawn,
// as laying a page out at a new size is slow. (useDeferredValue gives the new one at once in a render already deferred.)
export function useAfter<T>(v: T): T {
  const [late, setLate] = useState(v)
  useEffect(() => { startTransition(() => setLate(v)) }, [v])
  return late
}

const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
const view = (box: HTMLElement) => box.querySelector<HTMLElement>('.book [data-unit]:not([aria-hidden]), .page-scroll')
// the pages on the screen: only they are laid out at every step, the rest take the size when the fingers lift
const pages = (box: HTMLElement) => {
  const v = view(box)
  if (!v?.matches('.page-scroll')) return v ? [v] : []
  return [...v.querySelectorAll<HTMLElement>('[data-page]:has(> *)')].filter(p => { const r = p.getBoundingClientRect(); return r.bottom > -100 && r.top < innerHeight + 100 })
}
const flows = (z: number) => z > 1.01 // over it the lines of the print give way to flowing text (MushafPage.tsx)

// zoom: the size asked for; shown: the size the pages are drawn at (it comes a moment later). setZoom's on: the
// fingers are still down, and the open page must change at once. onPinch: sizing began.
export function usePinch(ref: React.RefObject<HTMLElement | null>, on: boolean, zoom: number, shown: number, setZoom: (z: number, on: boolean) => void, onPinch: () => void) {
  const now = useRef({ zoom, setZoom, onPinch })
  useEffect(() => { now.current = { zoom, setZoom, onPinch } })
  // z: the size under the fingers; the word between them and its height on the screen, where it stays as the text grows
  const held = useRef<{ z: number; word: string; y: number; done: boolean } | null>(null)

  const sized = useRef(new Set<HTMLElement>())

  const draw = useRef((el: HTMLElement) => {
    const h = held.current
    if (!h) return
    el.dataset.sizing = ''
    for (const p of pages(el)) p.querySelectorAll<HTMLElement>('.flow').forEach(f => sized.current.add(f))
    for (const flow of sized.current) { // those that left the screen too: their height counts in the place
      const grow = h.z / Number(flow.dataset.zoom)
      flow.style.setProperty('--grow', `${grow}`)
      flow.style.setProperty('--head', `${1 / Math.sqrt(grow)}`)
      flow.style.marginBottom = `${flow.offsetHeight * (grow - 1)}px` // the height it is seen at
    }
    const w = h.word ? view(el)?.querySelector<HTMLElement>(h.word) : null, box = w?.closest('.scroll-inner, .page-scroll')
    if (!w || !box) return
    const by = w.getBoundingClientRect().top - h.y
    if (Math.abs(by) >= 1) box.scrollTop += by
  })
  const free = useRef((el: HTMLElement) => {
    held.current = null
    delete el.dataset.sizing
    for (const f of sized.current) { f.style.removeProperty('--grow'); f.style.removeProperty('--head'); f.style.marginBottom = '' }
    sized.current.clear()
  })

  useEffect(() => {
    const el = ref.current
    if (!el || !on) return
    const clear = free.current
    let from: { dist: number; zoom: number; moved: boolean } | null = null
    let frame = 0
    let targets: EventTarget[] = []
    const hold = (y: number, z: number) => {
      let best: HTMLElement | undefined, far = Infinity
      for (const w of view(el)?.querySelectorAll<HTMLElement>('.q-word[data-p]') ?? []) {
        const r = w.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - y)
        if (d < far) { far = d; best = w }
      }
      held.current = { z, word: best ? `[data-v="${best.dataset.v}"][data-p="${best.dataset.p}"]` : '', y: best?.getBoundingClientRect().top ?? 0, done: false }
    }
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return
      if (e.cancelable) e.preventDefault()
      const z = held.current?.z ?? now.current.zoom
      from = { dist: spread(e.touches), zoom: z, moved: false }
      hold((e.touches[0].clientY + e.touches[1].clientY) / 2, z)
      // heard on what the fingers are on: when the lines are laid out anew it leaves the page, and from then on its
      // events don't reach the page
      drop()
      targets = [...new Set([...e.touches].map(t => t.target))]
      for (const t of targets) {
        t.addEventListener('touchmove', move as EventListener, { passive: false })
        t.addEventListener('touchend', end as EventListener)
        t.addEventListener('touchcancel', end as EventListener)
      }
    }
    const drop = () => {
      for (const t of targets) {
        t.removeEventListener('touchmove', move as EventListener); t.removeEventListener('touchend', end as EventListener); t.removeEventListener('touchcancel', end as EventListener)
      }
      targets = []
    }
    const move = (e: TouchEvent) => {
      const h = held.current
      if (!from || !h) return
      if (e.cancelable) e.preventDefault() // also for the finger that is left: it doesn't turn the page
      if (e.touches.length !== 2) return
      const d = spread(e.touches)
      if (!from.moved) {
        if (Math.abs(d - from.dist) < SLACK) return
        from.moved = true
        from.dist = d
        now.current.onPinch()
      }
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(from.zoom * (d / from.dist) * 100) / 100))
      h.z = z < 1.03 ? 1 : z // so close to the print's own size, its own lines
      frame ||= requestAnimationFrame(step)
    }
    const step = () => {
      frame = 0
      const h = held.current
      if (!h) return
      if (flows(h.z) !== flows(now.current.zoom)) now.current.setZoom(h.z, true) // the pages change shape: React's work
      draw.current(el)
      live = { zoom: h.z, n: live.n + 1 }
      heard.forEach(f => f())
    }
    const end = (e: TouchEvent) => {
      if (!from || e.touches.length) return
      if (frame) { cancelAnimationFrame(frame); step() }
      from = null
      // the views listen for the end of a touch too: told, if what was touched is no longer in them
      if (targets.some(t => !(t as Node).isConnected)) el.querySelector('.book-pages, .page-scroll')?.dispatchEvent(new TouchEvent('touchend', { bubbles: true }))
      drop()
      const h = held.current
      if (!h) return
      h.done = true
      now.current.setZoom(h.z, false)
      if (h.z === now.current.zoom) settle.current()
    }
    el.addEventListener('touchstart', start, { passive: false })
    el.addEventListener('touchmove', move, { passive: false })
    return () => {
      cancelAnimationFrame(frame)
      drop()
      clear(el)
      el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move)
    }
  }, [ref, on])

  // the pages were drawn anew: they keep the size under the fingers, and once that is their own the scaling goes
  const settle = useRef(() => {})
  useLayoutEffect(() => {
    settle.current = () => {
      const h = held.current, el = ref.current
      if (!h || !el) return
      draw.current(el)
      if (h.done && h.z === shown) free.current(el)
    }
    settle.current()
  }, [ref, shown])
}
