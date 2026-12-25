const OUT = 230 // ms, a little over --go-out in index.css

// Goes on a panel as its ref: whatever closes it, a still copy of it slides or fades away the way it came. The panel
// itself is gone at once, so nothing waits for the animation and the page under it answers straight away.
// stay: asked once it is gone; true when something else took its place and there is nothing to show leaving.
export function leaves(el: HTMLElement | null, stay?: () => boolean) {
  if (!el) return
  return () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const copy = el.cloneNode(true) as HTMLElement
    const scrolled = [el, ...el.querySelectorAll<HTMLElement>('*')].map((e, i) => [i, e.scrollTop] as const).filter(x => x[1])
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
