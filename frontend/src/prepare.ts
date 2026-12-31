// Drawing a printed page's words is slow (each page has a font of its own, so nothing of it is drawn yet): about a
// tenth of a second on a computer and more on a phone, a freeze if it happens in one frame. So the lines of a page
// that is off screen wait (.q-wait: the browser skips what's inside) and are drawn here one at a time, whenever the
// browser has nothing else to do. A line that comes near the screen before its turn is next, and the pages keep moving
// meanwhile (in the scroll view of a touch screen it is drawn at once).

// touch screens: the browser moves the pages by itself (Book), so the lines of a page being turned to needn't wait for it to have nothing to do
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

// The first page of all is on the screen at once, with nothing drawn before it. Its lines are drawn a few a frame, unseen,
// and show together: the same wait as drawing them in one go, but what else moves on the screen goes on moving.
const SLICE = 10 // ms of drawing in a frame
let opening: HTMLElement[] | null = [] // the lines still to draw; null once that page has shown
const held: HTMLElement[] = []
function open() {
  const end = performance.now() + SLICE
  do {
    const line = opening?.shift()
    if (!line) {
      for (const l of held) l.classList.remove('q-held')
      opening = null
      return
    }
    if (!line.isConnected || !line.classList.contains('q-wait')) continue
    line.classList.add('q-held')
    held.push(line)
    draw(line)
    void line.offsetWidth
  } while (performance.now() < end)
  requestAnimationFrame(open)
}

// scrollMargin: about a line before it is scrolled into view (older browsers: as it comes into view).
// The book's next page lies just past the side of the open one: it still waits.
const near = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  const lines = entries.filter(e => e.isIntersecting).map(e => e.target as HTMLElement)
  for (const e of entries) if (!e.isIntersecting) away.add(e.target)
  // a page sliding in brings all of its lines at once, and may have come to rest before this is heard. (A page opened in
  // its place was never away: it is drawn whole.)
  const book = document.querySelector('.book')
  if ((book?.classList.contains('turning') || lines.some(l => away.has(l))) && (book || !touch)) first(lines)
  else if (opening) {
    if (!lines.length) return
    if (!opening.length && !held.length) requestAnimationFrame(open)
    opening.push(...lines)
  } else lines.forEach(draw)
}, { scrollMargin: '60px 0px' } as IntersectionObserverInit)

// Drawn one after another with no rest between them, the lines out of sight keep a phone busy for some seconds after the
// app opens, and whatever the reader pressed meanwhile came up in jerks. So they stop at a press, until what it opened is
// there; not those of a page being turned to.
const BUSY = 700 // ms
let touched = -BUSY, pause = 0
const soon = new WeakSet<Element>()
for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, () => { touched = performance.now() }, { capture: true, passive: true })

const BIT = 12 // ms of drawing at a time on a computer, so the next page is ready before a quick reader turns to it; one line on a phone.
// A line is begun only if one as long as those before it would still end in time: two long ones together missed a frame
function step() {
  pause = 0
  if (opening && (opening.length || held.length)) { requestAnimationFrame(step); return } // after the page on the screen
  const wait = touched + BUSY - performance.now()
  if (wait > 0 && queue.length && !soon.has(queue[0])) { pause = window.setTimeout(step, wait); return }
  const start = performance.now(), bit = touch ? 0 : BIT
  let at = start, longest = 0
  do {
    let line = queue.shift()
    while (line && !(line.isConnected && line.classList.contains('q-wait'))) { near?.unobserve(line); line = queue.shift() }
    if (!line) { running = false; return }
    draw(line)
    void line.offsetWidth // lay it out now, alone
    const now = performance.now()
    longest = Math.max(longest, now - at)
    at = now
  } while (at - start + longest < bit)
  // at most one go a frame: idle turns asked for in a row all run together
  requestAnimationFrame(() => (touch && queue.length && soon.has(queue[0]) ? step() : idle(step)))
}

function first(lines: HTMLElement[]) {
  if (!lines.length) return
  const s = new Set(lines)
  for (const l of lines) soon.add(l)
  queue = [...lines, ...queue.filter(l => !s.has(l))]
  if (!running || pause) { clearTimeout(pause); pause = 0; running = true; requestAnimationFrame(step) }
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

// The colours of the whole screen are about to change (settings.ts): the lines off screen are left out, so that only the
// page being read is coloured at once. Gives what brings them back after it, a few a frame.
export function restAway() {
  const out: HTMLElement[] = []
  for (const box of document.querySelectorAll<HTMLElement>('.mushaf-page [data-drawn]')) {
    const p = box.getBoundingClientRect()
    if (p.right > 1 && p.left < innerWidth - 1 && p.bottom > -80 && p.top < innerHeight + 80) continue
    out.push(...box.querySelectorAll<HTMLElement>('.q-line:not(.q-wait)'))
  }
  for (const l of out) l.classList.add('q-wait')
  return function back() {
    for (const l of out.splice(0, 4)) l.classList.remove('q-wait')
    if (out.length) requestAnimationFrame(back)
  }
}

// a page that may be turned to: its lines come before the others', still one a frame
export const drawSoon = (el: HTMLElement) => first([...el.querySelectorAll<HTMLElement>('.q-wait')])

// a page about to be turned to
export const drawNow = (el: HTMLElement) => el.querySelectorAll<HTMLElement>('.q-wait').forEach(draw)
