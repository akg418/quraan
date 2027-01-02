import { useEffect } from 'react'

// The opening is a loading screen: it is in the page from the first moment (index.html, drawn there by vite.config.ts) and
// goes when the mushaf under it is ready and the name is written to its end, at its own pace. Once per session; once there is a
// mushaf to go to, a tap ends it and a line says so, not before. Reduced motion does without it.
const HOLD = 500 // ms the name stays once written
const WAITED = 150 // and when it was written before the mushaf was ready
const FADE = 350
const PATIENCE = 10_000 // ms: whatever is under it by then is shown
const STUCK = 12_000 // and the name is not waited for longer than this, if its pen stands still for good
const KEY = 'intro-seen'

const inView = (el: Element) => {
  const r = el.getBoundingClientRect()
  return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
}
// what the reader will see is drawn: the lines of the open page (prepare.ts), or the page opened instead of the mushaf.
// A notice that it can't be had is something to see too
function ready() {
  const root = document.getElementById('root')
  if (!root?.firstElementChild) return false
  const loading = root.querySelector('[data-page-loading]')
  if (loading) return !!loading.querySelector('[role="status"]')
  if (root.querySelector('[data-site]') || location.hash.startsWith('#/admin')) return true
  const pages = [...root.querySelectorAll('.mushaf-page')].filter(inView)
  if (pages.some(p => p.querySelector('[role="status"]'))) return true
  return pages.length > 0 && !pages.some(p => [...p.querySelectorAll('.q-wait, .q-held, .animate-pulse')].some(inView))
}

function hint(el: HTMLElement) {
  const line = document.createElement('span')
  // on a wide screen the corner is far from the name, where no one looks: there it stands under it, and larger
  line.className = 'fade-in absolute right-4 top-[max(1rem,var(--sys-top,0px),env(safe-area-inset-top))] rounded-full border border-(--opening-ink)/16 bg-(--opening-ink)/6 px-3.5 py-1.5 text-xs text-(--opening-ink) md:inset-x-0 md:top-auto md:bottom-[max(2rem,9vh)] md:mx-auto md:w-fit md:px-6 md:py-2.5 md:text-base'
  line.textContent = 'اضغط في أي مكان للتخطي'
  el.append(line)
}

let begun = false
type Opening = HTMLElement & { pen?: { left: () => number; stop: () => void } | null } // pen: what writes the name (src/intro/start.js), where its pace can be known
function finish(el: Opening) {
  try { sessionStorage.setItem(KEY, '1') } catch { /* storage blocked: it shows again next time */ }
  const end = performance.now() + PATIENCE
  let leaving = false
  const leave = () => {
    if (leaving) return
    leaving = true
    el.style.pointerEvents = 'none'
    el.animate({ opacity: [1, 0] }, { duration: FADE, easing: 'ease-in', fill: 'forwards' }).onfinish = () => {
      el.pen?.stop()
      el.remove()
      document.documentElement.classList.remove('intro')
    }
  }
  const look = () => {
    if (leaving) return
    if (!ready() && performance.now() < end) { setTimeout(look, 60); return }
    if (!el.pen) { leave(); return } // an old browser: how much is left can't be known
    el.addEventListener('pointerdown', leave)
    if (!el.pen.left()) { setTimeout(leave, WAITED); return } // written already, it goes at once and the line would only flash
    hint(el)
    // what is left is asked of the pen until it is done, not counted once: the phone may hold it back on the way
    const stuck = performance.now() + STUCK
    const written = () => {
      if (el.pen?.left() && performance.now() < stuck) setTimeout(written, 60)
      else setTimeout(leave, HOLD)
    }
    written()
  }
  look()
}

export default function Intro() {
  useEffect(() => {
    // the screen was given the page's colour before the app was there (index.html): from now on the app has it
    document.documentElement.classList.remove('opening')
    if (begun) return
    begun = true
    const el = document.getElementById('intro') as Opening | null
    if (el && document.documentElement.classList.contains('intro')) finish(el)
    else el?.remove()
  }, [])
  return null
}
