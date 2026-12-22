import type { PointerEvent } from 'react'

// A press on a line of the menu: a soft light opens from under the finger until it fills the line, then fades. Goes on
// the list as onPointerDown; the lines are its .nav-row. Colours in index.css (.nav-glow).
export function glow(e: PointerEvent) {
  const row = (e.target as Element).closest<HTMLElement>('.nav-row')
  if (!row || e.button !== 0) return
  const r = row.getBoundingClientRect()
  const x = e.clientX - r.left, y = e.clientY - r.top
  const box = document.createElement('i')
  box.className = 'nav-glow'
  const light = document.createElement('i')
  const size = 2.4 * Math.max(x, r.width - x)
  light.style.cssText = `left:${x}px;top:${y}px;width:${size}px;height:${size}px`
  box.append(light)
  row.append(box)
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!calm) {
    light.animate([{ transform: 'translate(-50%, -50%) scale(.12)' }, { transform: 'translate(-50%, -50%) scale(1)' }], { duration: 700, easing: 'cubic-bezier(.17, .67, .3, 1)', fill: 'both' })
    box.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)', offset: 0.4 }, { transform: 'none' }], { duration: 400 })
  }
  const fade = box.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], { duration: calm ? 350 : 850, fill: 'both' })
  const end = () => { box.remove(); removeEventListener('pointercancel', scrolled) }
  const scrolled = () => { fade.updatePlaybackRate(4) } // the finger was scrolling the list, not pressing
  addEventListener('pointercancel', scrolled)
  fade.onfinish = fade.oncancel = end
}
