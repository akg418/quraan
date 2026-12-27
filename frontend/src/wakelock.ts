import { useEffect, useSyncExternalStore } from 'react'

// Keep screen awake while reading. Uses the Android app's QuraanScreen.setKeepOn bridge when available
// (FLAG_KEEP_SCREEN_ON), falling back to the browser's Screen Wake Lock API on the web and older APKs.

type Bridge = { setKeepOn?: (on: boolean) => void }
const bridge = (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen
const hasBridge = typeof bridge?.setKeepOn === 'function'
const hasWeb = typeof navigator !== 'undefined' && 'wakeLock' in navigator

export const keepAwakeSupported = hasBridge || hasWeb

const KEY = 'keepAwake'
function read(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

let cur = read()
const subs = new Set<() => void>()

export const useKeepAwake = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => cur)

export function setKeepAwake(on: boolean) {
  cur = on
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* blocked */ }
  subs.forEach(f => f())
}

// The page moving by itself: nobody touches the screen, so it is kept on whatever the setting says.
let held = false
export function holdAwake(on: boolean) { held = on; subs.forEach(f => f()) }
const useOn = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => cur || held)

// Holds the wake lock only while `active` is true (in the reader) and the user enabled the toggle.
export function useWakeLock(active: boolean) {
  const on = useOn()
  useEffect(() => {
    if (!active || !on) return
    if (hasBridge) {
      try { bridge!.setKeepOn!(true) } catch { /* ignore */ }
      return () => { try { bridge!.setKeepOn!(false) } catch { /* ignore */ } }
    }
    if (!hasWeb) return
    let live = true
    let sentinel: WakeLockSentinel | null = null
    const acquire = () => {
      if (!live || document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then(s => {
        if (!live) { s.release().catch(() => {}); return }
        sentinel = s
      }).catch(() => {})
    }
    const onVis = () => { if (document.visibilityState === 'visible') acquire() }
    acquire()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', onVis)
      sentinel?.release().catch(() => {})
      sentinel = null
    }
  }, [active, on])
}
