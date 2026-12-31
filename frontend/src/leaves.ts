const OUT = 230 // ms, a little over --go-out in index.css

// How far each list has been scrolled, noted as it is. Asked of the panel as it goes, it had the browser lay out the whole
// screen in the middle of the change, and once more after it.
const scrolledTo = new WeakMap<Element, number>()
const note = (e: Event) => { const t = e.target; if (t instanceof Element) scrolledTo.set(t, t.scrollTop) }

// Goes on a panel as its ref: whatever closes it, a still copy of it slides or fades away the way it came. The panel
// itself is gone at once, so nothing waits for the animation and the page under it answers straight away.
// stay: asked once it is gone; true when something else took its place and there is nothing to show leaving.
export function leaves(el: HTMLElement | null, stay?: () => boolean) {
  if (!el) return
  el.addEventListener('scroll', note, { capture: true, passive: true })
  return () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || el.closest('[data-unseen]')) return
    const copy = el.cloneNode(true) as HTMLElement
    const scrolled = [el, ...el.querySelectorAll<HTMLElement>('*')].map((e, i) => [i, scrolledTo.get(e) ?? 0] as const).filter(x => x[1])
    // what is scrolled out of sight is not laid out again in the copy: only its height is kept
    const from = [...el.querySelectorAll<HTMLElement>('.scroll-thin')], to = [...copy.querySelectorAll<HTMLElement>('.scroll-thin')]
    from.forEach((box, n) => {
      const r = box.getBoundingClientRect(), a = [...box.querySelectorAll<HTMLElement>('p, .poem, section, details')], b = to[n].querySelectorAll<HTMLElement>('p, .poem, section, details')
      const rects = a.map(x => x.getBoundingClientRect())
      rects.forEach((q, i) => { if (q.bottom < r.top || q.top > r.bottom) b[i].style.cssText += `;content-visibility:hidden;box-sizing:border-box;height:${q.height}px` })
    })
    queueMicrotask(() => {
      if (el.isConnected || stay?.()) return // only its ref changed, or its place was taken
      // to the rest of the app it is not a dialog any more
      for (const e of [copy, ...copy.querySelectorAll<HTMLElement>('[role], [id], [name]')]) for (const a of ['role', 'id', 'name']) e.removeAttribute(a)
      copy.classList.remove('verse-menu')
      copy.classList.add('going')
      copy.inert = true
      copy.setAttribute('aria-hidden', 'true')
      document.body.append(copy)
      const all = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
      for (const [i, y] of scrolled) all[i].scrollTop = y
      setTimeout(() => copy.remove(), OUT)
    })
  }
}
