// The phone's status bar and navigation bar take this colour: the browser through <meta name="theme-color">,
// the Android app through its QuraanScreen bridge (app 1.20+; older apps keep their dark bars).
type Bridge = { setBars?: (color: string) => void; setImmersive?: (on: boolean, hidden: boolean) => string }
const bridge = (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen

export function setSystemBars(color: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  try { bridge?.setBars?.(color) } catch { /* old app */ }
}

// Reading on a phone in the Android app: the page takes the whole screen and the status and navigation bars hide and
// show with the reader's own bars. The app answers with the system bars' heights, kept as --sys-top / --sys-bottom so
// the reader's top bar sits below the status bar and its bottom bar above the navigation bar. Elsewhere (the browser,
// older apps, Android before 11) both stay 0 and nothing changes.
// max: the most room the page can give each of them without a bar of ours standing on a line of the text. Where a
// system bar needs more, both stay hidden while our bars show (a swipe from the edge still brings them).
const SLACK = 6 // px our bars may reach into a system bar, whose icons stand in its middle
let bars = { top: 0, bottom: 0 }
export const hasSystemBars = () => bars.top > 0 || bars.bottom > 0

// Their heights change when the screen turns, or when the phone changes the kind of its bars, and sometimes a moment
// after the page got its new size: `ask` is called to ask for them again. Apps after 1.25 say so themselves
// ('system-bars'); older ones are asked once the turn is over.
export function onSystemBars(ask: () => void) {
  if (!bridge?.setImmersive) return () => {}
  let t = 0
  const later = () => { clearTimeout(t); t = window.setTimeout(ask, 400) }
  addEventListener('system-bars', ask)
  addEventListener('resize', later)
  return () => { clearTimeout(t); removeEventListener('system-bars', ask); removeEventListener('resize', later) }
}

export function setImmersive(on: boolean, hidden: boolean, max = { top: Infinity, bottom: Infinity }) {
  let top = 0, bottom = 0
  try {
    // the heights are known from the first call, which the reader makes with its bars hidden
    const tight = bars.top > max.top + SLACK || bars.bottom > max.bottom + SLACK
    const r = (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen?.setImmersive?.(on, hidden || (on && tight))
    if (r) [top, bottom] = r.split(',').map(n => parseInt(n, 10) || 0)
  } catch { /* old app */ }
  if (on) bars = { top, bottom }
  top = Math.min(top, max.top)
  bottom = Math.min(bottom, max.bottom)
  const st = document.documentElement.style
  if (bridge?.setImmersive) { if (st.getPropertyValue('--gest') !== '0px') st.setProperty('--gest', '0px') }
  // only a change: writing them makes the browser work out the style of the whole page again
  if (st.getPropertyValue('--sys-top') !== `${top}px`) st.setProperty('--sys-top', `${top}px`)
  if (st.getPropertyValue('--sys-bottom') !== `${bottom}px`) st.setProperty('--sys-bottom', `${bottom}px`)
}
