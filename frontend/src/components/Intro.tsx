import { useEffect } from 'react'

// The opening is a loading screen: it is in the page from the first moment (index.html, drawn there by vite.config.ts) and
// goes when the mushaf under it is ready. Once per session; a tap ends it, and reduced motion does without it.
const REST = 0.33 // seconds in which the rest of the name is written, once the mushaf is ready
const HOLD = 150 // ms the finished name stays
const FADE = 350
const PATIENCE = 10_000 // ms: whatever is under it by then is shown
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

let begun = false
function finish(el: HTMLElement) {
  try { sessionStorage.setItem(KEY, '1') } catch { /* storage blocked: it shows again next time */ }
  const end = performance.now() + PATIENCE
  let leaving = false
  const leave = () => {
    if (leaving) return
    leaving = true
    el.style.pointerEvents = 'none'
    el.animate({ opacity: [1, 0] }, { duration: FADE, easing: 'ease-in', fill: 'forwards' }).onfinish = () => {
      el.remove()
      document.documentElement.classList.remove('intro')
    }
  }
  const look = () => {
    if (leaving) return
    if (!ready() && performance.now() < end) { setTimeout(look, 60); return }
    if (!el.getAnimations || !document.getAnimations) { leave(); return } // an old browser: it can't be hurried
    const strokes = el.getAnimations({ subtree: true })
    const left = Math.max(0, ...strokes.map(a => Number(a.effect?.getComputedTiming().endTime ?? 0) - Number(a.currentTime ?? 0))) / 1000
    if (left > REST) for (const a of strokes) a.updatePlaybackRate(left / REST)
    setTimeout(leave, Math.min(left, REST) * 1000 + HOLD)
  }
  el.addEventListener('pointerdown', leave)
  look()
}

export default function Intro() {
  useEffect(() => {
    // the screen was given the page's colour before the app was there (index.html): from now on the app has it
    document.documentElement.classList.remove('opening')
    if (begun) return
    begun = true
    const el = document.getElementById('intro')
    if (el && document.documentElement.classList.contains('intro')) finish(el)
    else el?.remove()
  }, [])
  return null
}
