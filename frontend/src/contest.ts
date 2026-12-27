import type { Expected } from './voice/track'
import type { Seg } from './recitePool'
import { whenStored } from './stored'

// The recitation contest's side of the server (backend/app/contest.go): the name one goes by while here, and the rooms.
export type Rules = { mode: 'turns' | 'together'; secs: number; rounds: number; ahead: number; opening: boolean; segs: Seg[] }
export type Ask = { g: number; to: number } // the verse shown, and the last to recite after it
export type Slip = { s: number; a: number; p: number }
export type Result = 'right' | 'skip' | 'time'
export type Answer = { by: number; n: number; r: Result; ms: number; pts: number; slips?: Slip[] }
export type Player = { name: string; ready: boolean; gone: boolean; pts: number; right: number; skip: number; time: number; slips: number; ms: number }
export type Room = {
  id: string; v: number; now: number; phase: 'lobby' | 'play' | 'done'; locked: boolean; max: number; rules: Rules
  host: number; me: number; players: Player[]
  n?: number; start?: number; ask?: Ask; next?: Ask // play
  by?: number; of?: number; last?: { answer: Answer; ask: Ask } // by turns
  answers?: Answer[]; asks?: Ask[] // done
}
export type Listed = { id: string; host: string; n: number; max: number; locked: boolean; rules: Rules }

export class Refused extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }

export type Me = { name: string; token: string }
const ME = 'contest.me', NAME = 'contest.name'
const stored = (s: Storage, k: string) => { try { return s.getItem(k) } catch { return null } }
// one person in every tab of the browser. (sessionStorage: where it was kept before)
export function loadMe(): Me | null { try { const m = JSON.parse(stored(localStorage, ME) ?? stored(sessionStorage, ME) ?? 'null'); return m?.name && m.token ? m : null } catch { return null } }
export function keepMe(m: Me | null) {
  try { sessionStorage.removeItem(ME); if (m) { localStorage.setItem(ME, JSON.stringify(m)); localStorage.setItem(NAME, m.name) } else localStorage.removeItem(ME) } catch { /* blocked */ }
}
export const onMe = (f: () => void) => whenStored([ME], f) // another tab took a name, or let it go

// What the tabs know of each other, by locks: the browser lets go of a closed tab's by itself. Where there are none each
// tab goes by itself.
const HERE = 'contest.here', MIC = 'contest.mic'
const locks = () => navigator.locks as LockManager | undefined
const holders = async (name: string) => new Set((await locks()?.query())?.held?.filter(l => l.name === name).map(l => l.clientId)).size
let others = false // asked for ahead: a page that is closing has no time to
const look = () => holders(HERE).then(n => { others = n > 1 }, () => {})
// this tab is in the contest, until what it gives back is called
export function standHere() {
  let leave = () => {}
  const out = new AbortController()
  locks()?.request(HERE, { mode: 'shared', signal: out.signal }, () => new Promise<void>(done => { leave = done; look() })).catch(() => {})
  const t = setInterval(look, 2000)
  return () => { clearInterval(t); out.abort(); leave() }
}
// The microphone is open in one tab at a time: opened in another, `lost` closes it here
export function holdMic(lost: () => void) {
  let free = () => {}, over = false
  locks()?.request(MIC, { steal: true }, () => new Promise<void>(done => { if (over) done(); else free = done })).catch(() => { if (!over) lost() })
  return () => { over = true; free() }
}
export const micElsewhere = () => holders(MIC).then(n => n > 0, () => false) // asked where it is closed
export const lastName = () => stored(localStorage, NAME) ?? ''

export async function call<T = Room>(method: 'GET' | 'POST', path: string, me: Me | null, body?: unknown): Promise<T> {
  let r: Response
  const stop = new AbortController(), slow = setTimeout(() => stop.abort(), 12000)
  try {
    r = await fetch(`/api/contest/${path}`, {
      method, signal: stop.signal, cache: 'no-store',
      headers: { ...(me ? { Authorization: `Bearer ${me.token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch { throw new Refused(0, 'المسابقة تحتاج إلى الإنترنت. تأكّد من اتصالك.') } finally { clearTimeout(slow) }
  const j = await r.json().catch(() => null)
  if (!r.ok || !j) throw new Refused(r.status || 503, j?.error ?? 'تعذّر الاتصال بالخادم، أعد المحاولة')
  return j
}
// The page is closing or was left: name and place are let go in a quarter of a minute unless it comes back. Sent even as it closes.
// Not while another tab is still in the contest: it is the same person.
export function goodbye(me: Me, room: string | null) {
  if (others) return
  const send = (path: string, body: string) => { fetch(`/api/contest/${path}`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${me.token}`, 'Content-Type': 'application/json' }, body }).catch(() => {}) }
  if (room) send(`rooms/${room}/leave`, '{"soon":true}')
  send('bye?soon', '{}')
}

export const slipsOf = (ws: Expected[]): Slip[] => ws.slice(0, 30).map(({ s, a, p }) => ({ s, a, p }))

// Best first. Equal points: the same place; right answers, slips and time only say who is listed first
export function ranking(players: Player[]): { i: number; place: number }[] {
  const by = (a: Player, b: Player) => b.pts - a.pts || b.right - a.right || a.slips - b.slips || a.ms - b.ms
  const order = players.map((_, i) => i).sort((a, b) => by(players[a], players[b]))
  let place = 0
  return order.map((i, k) => { if (!k || players[order[k - 1]].pts !== players[i].pts) place = k + 1; return { i, place } })
}
