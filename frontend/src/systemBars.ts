// The phone's status bar and navigation bar take this colour: the browser through <meta name="theme-color">,
// the Android app through its QuraanScreen bridge (app 1.20+; older apps keep their dark bars).
type Bridge = { setBars?: (color: string) => void }
const bridge = (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen

export function setSystemBars(color: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  try { bridge?.setBars?.(color) } catch { /* old app */ }
}
