import { startTransition, useEffect, useState } from 'react'

// The first opening of a screen takes the browser about twice as long as those after it: its letters are shaped at sizes
// not used before, and its code runs for the first time. So once the reader is still, each of `screens` is drawn once,
// unseen, and taken away. Gives the number of the one to draw now, or -1. Once in the life of the app.
const STILL = 1500 // ms with no touch, key or scroll before one is drawn
const STAY = 250 // ms it stays: its long lists are filled by then
const signs = ['pointerdown', 'pointermove', 'touchmove', 'keydown', 'wheel', 'scroll', 'hashchange'] as const
let next = 0

export function useRehearsal(on: boolean, screens: number) {
  const [now, setNow] = useState(-1)
  useEffect(() => {
    if (!on || next >= screens) return
    let timer = 0
    const wait = () => { clearTimeout(timer); timer = window.setTimeout(draw, STILL) }
    const draw = () => {
      if (document.hidden || document.documentElement.classList.contains('intro')) return wait()
      const n = next++
      startTransition(() => setNow(n))
      timer = window.setTimeout(() => { startTransition(() => setNow(-1)); if (next < screens) wait(); else stop() }, STAY)
    }
    // a touch while one is there takes it away
    const moved = () => { if (next < screens) wait(); setNow(-1) }
    const stop = () => { clearTimeout(timer); for (const s of signs) removeEventListener(s, moved, true) }
    for (const s of signs) addEventListener(s, moved, { capture: true, passive: true })
    wait()
    return () => { stop(); setNow(-1) }
  }, [on, screens])
  return on ? now : -1
}
