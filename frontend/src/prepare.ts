// Drawing a printed page's words is slow (each page has a font of its own, so nothing of it is drawn yet): about a
// tenth of a second on a computer and more on a phone, a freeze if it happens in one frame. So the lines of a page
// that is off screen wait (.q-wait: the browser skips what's inside) and are drawn here one at a time, whenever the
// browser has nothing else to do. A line that comes near the screen before its turn is drawn at once.

// touch screens: the browser moves the pages by itself (Book), so the lines needn't wait for it to have nothing to do
const touch = matchMedia('(any-pointer: coarse)').matches

let queue: HTMLElement[] = []
let running = false
const away = new WeakSet<Element>() // lines that have been off screen

const idle = (f: () => void) => {
  if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 500 })
  else setTimeout(f, 50)
}

function draw(line: HTMLElement) {
  line.classList.remove('q-wait')
  near?.unobserve(line)
}

// scrollMargin: about a line before it is scrolled into view (older browsers: as it comes into view).
// The book's next page lies just past the side of the open one: it still waits.
const near = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  const lines = entries.filter(e => e.isIntersecting).map(e => e.target as HTMLElement)
  for (const e of entries) if (!e.isIntersecting) away.add(e.target)
  // a page sliding in brings all of its lines at once, and may have come to rest before this is heard. (A page opened in
  // its place was never away: it is drawn whole.)
  if (touch && document.querySelector('.book') && (document.querySelector('.book.turning') || lines.some(l => away.has(l)))) first(lines)
  else lines.forEach(draw)
}, { scrollMargin: '60px 0px' } as IntersectionObserverInit)

function step() {
  let line = queue.shift()
  while (line && !(line.isConnected && line.classList.contains('q-wait'))) { near?.unobserve(line); line = queue.shift() }
  if (!line) { running = false; return }
  draw(line)
  void line.offsetWidth // lay it out now, alone
  requestAnimationFrame(() => (touch ? step() : idle(step))) // at most one a frame: idle turns asked for in a row all run together
}

function first(lines: HTMLElement[]) {
  if (!lines.length) return
  const s = new Set(lines)
  queue = [...lines, ...queue.filter(l => !s.has(l))]
  if (!running) { running = true; requestAnimationFrame(step) }
}

// box: the page's lines; page: which one, as a box drawn for another page starts over (a new size or theme doesn't)
export function prepare(box: HTMLElement, page: string) {
  if (box.dataset.drawn === page) return
  box.dataset.drawn = page // lets go of the lines held since the page was put in ([data-hold] in index.css)
  if (!near) return
  const lines = [...box.querySelectorAll<HTMLElement>('.q-line')]
  for (const l of lines) { l.classList.add('q-wait'); near.observe(l) }
  queue.push(...lines)
  if (!running) { running = true; idle(step) }
}

// a page that may be turned to: its lines come before the others', still one a frame
export const drawSoon = (el: HTMLElement) => first([...el.querySelectorAll<HTMLElement>('.q-wait')])

// a page about to be turned to
export const drawNow = (el: HTMLElement) => el.querySelectorAll<HTMLElement>('.q-wait').forEach(draw)
