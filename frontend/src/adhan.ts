import { useSyncExternalStore } from 'react'
import { IN_APP } from './app'
import { getFeatures, onFeatures } from './features'
import { pauseRecitation } from './player'
import { PRAYERS, isFriday, nameAt, getPrayer, onPrayer, placeOf, type Prayer } from './prayer'
import { onSound } from './sound'
import { getEar } from './voice/answer'
import { chime, getVoice } from './voice/voice'

// The call to prayer. The Android app hands the phone a year of times, and the phone calls at each of them, the app open
// or not (PrayerAlarms.java). A browser has nothing of the kind: there the call comes only while the site is open.
type Bridge = {
  schedule: (json: string) => void
  state: () => string // {"notify": may show notices, "exact": to the minute}
  ask: () => void // for what is missing; 'prayer-state' is heard once it is answered
  stop: () => void
}
const bridge = (window as unknown as { QuraanPrayer?: Bridge }).QuraanPrayer
export const CALLS_CLOSED = !!bridge // also when the app is closed
export const OLD_APP = IN_APP && !bridge
const YEAR = 365, LATE = 3 * 60_000

type Call = { p: Prayer; at: number; name: string }
type State = { due: Call | null; playing: boolean; blocked: boolean } // blocked: the browser wants a press before any sound
let st: State = { due: null, playing: false, blocked: false }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => { st = { ...st, ...p }; subs.forEach(f => f()) }
export const useAdhan = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)

let audio: HTMLAudioElement | null = null
export function playAdhan() {
  audio ??= new Audio('/sounds/adhan.mp3')
  audio.onended = () => set({ playing: false })
  audio.onerror = () => set({ playing: false })
  audio.currentTime = 0
  pauseRecitation()
  set({ playing: true, blocked: false })
  audio.play().catch(e => set({ playing: false, blocked: (e as Error).name === 'NotAllowedError' }))
}
export function stopAdhan() {
  audio?.pause()
  if (st.due) bridge?.stop()
  set({ playing: false })
}
// heard from its page to try it, not called: over when the page is left
export const endTrial = () => { if (!st.due) stopAdhan() }
export function closeAdhan() { stopAdhan(); set({ due: null, blocked: false }) }

function ring(c: Call) {
  set({ due: c, blocked: false })
  const reciting = getVoice().status !== 'off' || getEar().status !== 'off' // a microphone is open: it would hear the adhan
  if (bridge) { pauseRecitation(); return } // the phone calls
  if (!reciting) { if (getPrayer().sound === 'adhan') playAdhan(); else { pauseRecitation(); chime(660, 0.2) } }
  try { if (document.hidden && Notification.permission === 'granted') new Notification(`حان وقت صلاة ${c.name}`, { tag: 'adhan', icon: '/icon-192.png' }) } catch { /* Chrome on phones shows none from a page */ }
}
// one tab calls, not each of them
function ringOnce(c: Call) {
  if (!navigator.locks) { ring(c); return }
  navigator.locks.request(`adhan.${c.at}`, { ifAvailable: true }, async l => { if (l) { ring(c); await new Promise(f => setTimeout(f, LATE)) } }).catch(() => {})
}

let timer = 0, turn = 0
async function plan() {
  clearTimeout(timer)
  const my = ++turn, cfg = getPrayer(), at = placeOf(cfg), which = getFeatures().prayer && at ? cfg.adhan : []
  if (!getFeatures().prayer) closeAdhan()
  if (!which.length || !at) { bridge?.schedule('{"calls":[]}'); return }
  let calls: Call[]
  try {
    const { callsAfter } = await import('./prayerTimes')
    if (my !== turn) return
    calls = callsAfter(Date.now(), bridge ? YEAR : 2, at, cfg, which).map(c => ({ ...c, name: nameAt(c.p, c.at, at.tz) }))
  } catch { if (my === turn) timer = window.setTimeout(plan, 60_000); return } // its file has not come
  bridge?.schedule(JSON.stringify({ sound: cfg.sound, calls: calls.map(c => [c.at, c.p === 'dhuhr' && isFriday(c.at, at.tz) ? PRAYERS.length : PRAYERS.indexOf(c.p)]) }))
  const wait = () => {
    const next = calls[0], left = next ? next.at - Date.now() : 0
    if (!next) { plan(); return }
    if (left > 0) { timer = window.setTimeout(wait, Math.min(left, 30_000)); return } // in short steps: a device that slept wakes late
    calls.shift()
    if (left > -LATE) ringOnce(next)
    wait()
  }
  wait()
}
// at the start, and with every change of the choices
export function startAdhan() {
  let last = ''
  onSound(() => { if (st.playing || st.due) stopAdhan() })
  const on = () => { const k = JSON.stringify([getPrayer(), getFeatures().prayer]); if (k !== last) { last = k; plan() } }
  on()
  onPrayer(on)
  onFeatures(on)
}

export type Allowed = { notify: boolean; exact: boolean }
export function allowed(): Allowed {
  try {
    if (bridge) return JSON.parse(bridge.state())
    return { notify: typeof Notification === 'undefined' || Notification.permission !== 'denied', exact: true }
  } catch { return { notify: true, exact: true } }
}
export function askAllowed() {
  if (bridge) { const a = allowed(); if (!a.notify || !a.exact) bridge.ask() }
  else try { if (Notification.permission === 'default') Notification.requestPermission().then(() => dispatchEvent(new Event('prayer-state'))) } catch { /* no notices here */ }
}
