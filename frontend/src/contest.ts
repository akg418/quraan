import type { Expected } from './voice/track'
import type { Seg } from './recitePool'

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
// for this tab only: a second one is another person
export function loadMe(): Me | null { try { const m = JSON.parse(stored(sessionStorage, ME) ?? 'null'); return m?.name && m.token ? m : null } catch { return null } }
export function keepMe(m: Me | null) {
  try { if (m) { sessionStorage.setItem(ME, JSON.stringify(m)); localStorage.setItem(NAME, m.name) } else sessionStorage.removeItem(ME) } catch { /* blocked */ }
}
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
export function goodbye(me: Me, room: string | null) {
  const send = (path: string, body: string) => { fetch(`/api/contest/${path}`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${me.token}`, 'Content-Type': 'application/json' }, body }).catch(() => {}) }
  if (room) send(`rooms/${room}/leave`, '{"soon":true}')
  send('bye?soon', '{}')
}

export const slipsOf = (ws: Expected[]): Slip[] => ws.slice(0, 30).map(({ s, a, p }) => ({ s, a, p }))

// Best first: points, then right answers, then fewer slips, then less time. Equal in all: the same place
export function ranking(players: Player[]): { i: number; place: number }[] {
  const by = (a: Player, b: Player) => b.pts - a.pts || b.right - a.right || a.slips - b.slips || a.ms - b.ms
  const order = players.map((_, i) => i).sort((a, b) => by(players[a], players[b]))
  let place = 0
  return order.map((i, k) => { if (!k || by(players[order[k - 1]], players[i])) place = k + 1; return { i, place } })
}
