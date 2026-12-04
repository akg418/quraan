import { useSyncExternalStore } from 'react'

// Screen rotation lock. The Android app (1.9+) exposes QuraanScreen and keeps the choice itself, so it holds
// from launch; an installed web app (home-screen PWA) can lock through the Screen Orientation API.

export type Rotation = 'auto' | 'portrait' | 'landscape'

type Bridge = { get(): string; set(m: string): void }
const bridge = (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen
type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> }
const so = screen.orientation as Lockable | undefined
const standalone = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches

export const rotationSupported = !!bridge || (standalone && typeof so?.lock === 'function')

const KEY = 'rotation'
const valid = (v: unknown): v is Rotation => v === 'auto' || v === 'portrait' || v === 'landscape'
function read(): Rotation {
  try {
    const v = bridge ? bridge.get() : localStorage.getItem(KEY)
    return valid(v) ? v : 'auto'
  } catch { return 'auto' }
}

function apply(m: Rotation) {
  if (bridge) { try { bridge.set(m) } catch { /* old bridge */ } return }
  if (!so?.lock) return
  if (m === 'auto') so.unlock?.()
  else so.lock(m).catch(() => {})
}

let cur: Rotation = read()
if (!bridge && rotationSupported && cur !== 'auto') apply(cur) // the app applies its own choice on launch
const subs = new Set<() => void>()

export const useRotation = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => cur)
export function setRotation(m: Rotation) {
  cur = m
  try { localStorage.setItem(KEY, m) } catch { /* blocked */ }
  apply(m)
  subs.forEach(f => f())
}

export const ROTATIONS: [Rotation, string, string][] = [
  ['auto', 'تلقائي', 'M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4'],
  ['portrait', 'رأسي', 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1z'],
  ['landscape', 'أفقي', 'M3 8a1 1 0 011-1h16a1 1 0 011 1v8a1 1 0 01-1 1H4a1 1 0 01-1-1z'],
]
