// Drawing a printed page's words is slow (each page has a font of its own, so nothing of it is drawn yet): about a
// tenth of a second on a computer and more on a phone, a freeze if it happens in one frame. So the lines of a page
// that is off screen wait (.q-wait: the browser skips what's inside) and are drawn here one at a time, whenever the
// browser has nothing else to do. A line that comes near the screen before its turn is drawn at once.

const queue: HTMLElement[] = []
let running = false

const idle = (f: () => void) => {
  if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 500 })
  else setTimeout(f, 50)
}

function draw(line: HTMLElement) {
  line.classList.remove('q-wait')
  near?.unobserve(line)
}

// scrollMargin: about a line before it is scrolled into view (older browsers: as it comes into view).
// The book keeps the pages beside the open one in the same place, hidden: those still wait (see drawNow).
const near = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  // all read first, then all changed: reading a style after a change lays the page out again for every line
  entries.filter(e => e.isIntersecting && getComputedStyle(e.target).visibility !== 'hidden').forEach(e => draw(e.target as HTMLElement))
}, { scrollMargin: '60px 0px' } as IntersectionObserverInit)

function step() {
  let line = queue.shift()
  while (line && !(line.isConnected && line.classList.contains('q-wait'))) { near?.unobserve(line); line = queue.shift() }
  if (!line) { running = false; return }
  draw(line)
  void line.offsetWidth // lay it out now, alone
  requestAnimationFrame(() => idle(step)) // at most one a frame: idle turns asked for in a row all run together
}

// box: the page's lines; page: which one, as a box drawn for another page starts over (a new size or theme doesn't)
export function prepare(box: HTMLElement, page: string) {
  if (!near || box.dataset.drawn === page) return
  box.dataset.drawn = page
  const lines = [...box.querySelectorAll<HTMLElement>('.q-line')]
  for (const l of lines) { l.classList.add('q-wait'); near.observe(l) }
  queue.push(...lines)
  if (!running) { running = true; idle(step) }
}

// a hidden page about to be shown
export const drawNow = (el: HTMLElement) => el.querySelectorAll<HTMLElement>('.q-wait').forEach(draw)
