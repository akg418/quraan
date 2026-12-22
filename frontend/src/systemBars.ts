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
// older apps, Android before 11) both stay 0 and nothing changes. Returns the bottom one.
export function setImmersive(on: boolean, hidden: boolean): number {
  let top = 0, bottom = 0
  try {
    const r = (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen?.setImmersive?.(on, hidden)
    if (r) [top, bottom] = r.split(',').map(n => parseInt(n, 10) || 0)
  } catch { /* old app */ }
  const st = document.documentElement.style
  st.setProperty('--sys-top', `${top}px`)
  st.setProperty('--sys-bottom', `${bottom}px`)
  return bottom
}
