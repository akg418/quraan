import { useCallback, useEffect, useRef, useState } from 'react'
import { SURAHS, toArabicDigits as ar } from '../api'
import { Refused, slipsOf, type Ask, type Result, type Room } from '../contest'
import { indexOf } from '../recitePool'
import { dueAfter, getEar, hush, listenFor, useEar, verseWords, type Due } from '../voice/answer'
import type { Expected } from '../voice/track'
import { DueText, EarLine, VerseText, askWord, surahName } from './Answering'
import MicOrb from './MicOrb'

// A contest under way. By turns: one answers, the rest see the question and how long it took. All at once: everyone goes
// through the same questions on their own, without waiting for the network between two.
const card = 'rounded-2xl border border-line bg-bg-2/70'
const ix = indexOf(SURAHS)
export const refName = (g: number) => { const { s, a } = ix.ref(g); return `${surahName(s)} ${ar(a)}` }
export const seconds = (ms: number) => `${ar((ms / 1000).toFixed(1).replace('.', '٫'))} ث`
export const slipsWord = (n: number) => (!n ? 'بلا خطأ' : n === 1 ? 'خطأ واحد' : n === 2 ? 'خطآن' : `${ar(n)} ${n < 11 ? 'أخطاء' : 'خطأ'}`)

type Asked = { ask: Ask; verse: Expected[]; due: Due }
const kept = new Map<string, Promise<Asked>>()
function fetchAsked(ask: Ask, opening: boolean): Promise<Asked> {
  const k = `${ask.g}:${ask.to}:${opening}`
  let p = kept.get(k)
  if (!p) {
    p = Promise.all([verseWords(ask.g), dueAfter(ask.g, ask.to, opening)]).then(([verse, due]) => ({ ask, verse, due }))
    p.catch(() => kept.delete(k))
    kept.set(k, p)
  }
  return p
}
// the question's text, asked for again until it comes
function useAsked(ask: Ask | undefined, opening: boolean): Asked | null {
  const [q, setQ] = useState<Asked | null>(null)
  const g = ask?.g, to = ask?.to
  useEffect(() => {
    if (g === undefined || to === undefined) return
    let on = true, t = 0
    const go = () => { fetchAsked({ g, to }, opening).then(x => { if (on) setQ(x) }).catch(() => { if (on) t = window.setTimeout(go, 1000) }) }
    go()
    return () => { on = false; clearTimeout(t) }
  }, [g, to, opening])
  return q && q.ask.g === g && q.ask.to === to ? q : null
}

export default function ContestPlay({ room, now, act, onLeave }: { room: Room; now: () => number; act: (what: string, body: unknown) => Promise<Room>; onLeave: () => void }) {
  const { rules, me, players } = room, turns = rules.mode === 'turns'
  const ear = useEar()
  // all at once, one is ahead of what the server has been told
  const [mine, setMine] = useState(room.n ?? 0)
  const asks = useRef(new Map<number, Ask>())
  if (room.n !== undefined) { if (room.ask) asks.current.set(room.n, room.ask); if (room.next) asks.current.set(room.n + 1, room.next) }
  const n = turns ? room.n ?? 0 : Math.max(mine, room.n ?? 0)
  const q = useAsked(asks.current.get(n), rules.opening)
  const coming = asks.current.get(n + 1)
  useEffect(() => { if (coming) fetchAsked(coming, rules.opening).catch(() => {}) }, [coming, rules.opening])
  const [prev, setPrev] = useState<{ q: Asked; r: Result; slips: Expected[] } | null>(null)

  const [t, setT] = useState(now)
  useEffect(() => { const i = setInterval(() => setT(now()), 200); return () => clearInterval(i) }, [now])
  const start = room.start ?? 0, limit = rules.secs * 1000
  const begun = t >= start, left = Math.max(0, start + limit - t)
  const my = !turns || room.by === me
  const hears = ear.status !== 'off' && ear.status !== 'loading'

  // Answers go one after another, each until it has arrived: the server takes them in order, and one sent twice once
  const line = useRef<Promise<unknown>>(Promise.resolve()), gone = useRef(false), sent = useRef(-1)
  useEffect(() => { gone.current = false; return () => { gone.current = true; hush() } }, [])
  const shownAt = useRef(0)
  const answer = useCallback((r: Result, slips: Expected[]) => {
    if (sent.current >= n) return
    sent.current = n
    hush()
    const ms = Math.max(0, Math.round(now() - shownAt.current)), body = { n, r, ms, slips: slipsOf(slips) }
    if (!turns) { if (q) setPrev({ q, r, slips }); setMine(n + 1) }
    line.current = line.current.then(async () => {
      for (let k = 0; k < 40 && !gone.current; k++) {
        try { await act('answer', body); return } catch (e) {
          if (e instanceof Refused && e.status >= 400 && e.status < 500 && e.status !== 429) return
          await new Promise(f => setTimeout(f, 700))
        }
      }
    })
  }, [n, q, turns, act, now])

  // my question is up: the clock runs from here, and the microphone listens for its answer
  const live = my && begun && !!q && left > 0 && sent.current < n
  useEffect(() => { if (live) shownAt.current = turns ? start : now() }, [live, n, turns, start, now])
  useEffect(() => {
    if (!live || !hears || !q) return
    listenFor(q.due, slips => answer('right', slips))
  }, [live, hears, q, answer])
  // time is up
  const up = my && begun && left <= 0
  useEffect(() => {
    if (!up || sent.current >= n) return
    const slips = getEar().slips
    if (turns || slips.length) answer('time', slips)
    else hush()
  }, [up, n, turns, answer])

  const last = room.last, lastQ = useAsked(last?.ask, rules.opening)
  const who = players[room.by ?? 0]?.name
  return (
    <>
      <section className={`${card} overflow-hidden`}>
        <div className="flex items-center gap-3 px-5 py-3.5 text-sm">
          <span className="min-w-0 flex-1 truncate">{turns ? (my ? <b className="font-medium text-accent">دورك</b> : <>دور <bdi className="font-medium">{who}</bdi></>) : `السؤال ${ar(n + 1)}`}
            {turns && <span className="text-muted"> · {ar((room.n ?? 0) + 1)} من {ar(room.of ?? 0)}</span>}</span>
          <span className={`text-lg font-medium tabular-nums ${begun && left < 6000 ? 'text-[#e0626f]' : ''}`} role="timer">{begun ? clock(left) : `استعد ${ar(Math.max(1, Math.ceil((start - t) / 1000)))}`}</span>
          <button onClick={onLeave} className="text-muted transition hover:text-[#e0626f]">خروج</button>
        </div>
        <div className="h-1 bg-line/60"><div className="h-full bg-accent transition-[width] duration-200 ease-linear motion-reduce:transition-none" style={{ width: `${begun ? (100 * left) / limit : 100}%` }} /></div>
        <div className="p-5">
          {!begun ? (last && lastQ ? <Last room={room} q={lastQ} /> : <p className="py-8 text-center text-muted">تبدأ الآن…</p>)
            : !q ? <p className="py-8 text-center text-muted">لحظة…</p>
              : (
                <div key={n} className="fade-in">
                  <p className="mb-1 text-xs text-muted">سورة {refName(q.ask.g)} · {askWord(q.due, rules.opening)}</p>
                  <p className="font-quran text-2xl leading-[2.4]"><VerseText words={q.verse} /></p>
                  {my ? <>
                    <div className="mt-3 rounded-xl border border-dashed border-accent/50 p-4 font-quran text-2xl leading-[2.4]"><DueText due={q.due} from={q.verse[0].s} open={false} ear={ear} /></div>
                    <div className="mt-3 flex min-h-11 items-center gap-2">
                      <MicOrb small />
                      <div className="min-w-0 flex-1">{hears ? <EarLine ear={ear} /> : <p className="text-sm text-[#e3a948]" role="status">{ear.status === 'loading' ? 'يُجهَّز الميكروفون…' : 'افتح الميكروفون لتجيب'}</p>}</div>
                      <button disabled={!live} onClick={() => answer('skip', getEar().slips)} className="shrink-0 rounded-xl border border-line px-4 py-2 text-sm transition hover:border-accent/50 hover:text-accent disabled:opacity-40">لا أعرف، {turns ? 'تجاوز' : 'التالية'}</button>
                    </div>
                    {ear.error && <p className="mt-2 text-sm text-[#e3a948]" role="alert">{ear.error}</p>}
                  </> : <p className="mt-3 rounded-xl border border-dashed border-line p-4 text-sm text-muted"><bdi>{who}</bdi> يجيب الآن…</p>}
                </div>
              )}
          {!turns && prev && begun && (
            <div className="mt-4 border-t border-line pt-3 text-sm text-muted">
              <span className={prev.r === 'right' ? 'text-accent' : ''}>{prev.r === 'right' ? `إجابة السؤال السابق صحيحة، ${slipsWord(prev.slips.length)}` : 'إجابة السؤال السابق'}</span>
              <div className="mt-1 max-h-32 overflow-y-auto font-quran text-lg leading-[2.1]"><DueText due={prev.q.due} from={prev.q.verse[0].s} open slips={prev.slips} /></div>
            </div>
          )}
        </div>
      </section>
      <Board room={room} />
    </>
  )
}
const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return s < 60 ? ar(s) : `${ar(Math.floor(s / 60))}:${ar(String(s % 60).padStart(2, '0'))}` }

export function outcome(r: Result, ms: number, slips: number) {
  if (r === 'right') return `أجاب في ${seconds(ms)}، ${slipsWord(slips)}`
  return `${r === 'skip' ? 'قال: لا أعرف' : 'انتهى وقته'}${slips ? `، ${slipsWord(slips)}` : ''}`
}
function Last({ room, q }: { room: Room; q: Asked }) {
  const a = room.last!.answer, slips = q.due.text.filter(w => a.slips?.some(x => x.s === w.s && x.a === w.a && x.p === w.p))
  return (
    <div className="fade-in">
      <p className="text-sm" role="status"><bdi className="font-medium">{room.players[a.by].name}</bdi> {outcome(a.r, a.ms, a.slips?.length ?? 0)}{a.pts > 0 && <b className="mr-2 font-medium text-accent">+{ar(a.pts)}</b>}</p>
      <p className="mt-2 text-xs text-muted">بعد {refName(q.ask.g)}</p>
      <div className="font-quran text-xl leading-[2.2]"><DueText due={q.due} from={q.verse[0].s} open slips={slips} /></div>
    </div>
  )
}

function Board({ room }: { room: Room }) {
  const order = room.players.map((_, i) => i).sort((a, b) => room.players[b].pts - room.players[a].pts || a - b)
  return (
    <section className={card}>
      <ul className="divide-y divide-line/70">{order.map(i => {
        const p = room.players[i]
        return (
          <li key={i} className={`flex items-center gap-3 px-5 py-2.5 text-sm ${p.gone ? 'opacity-50' : ''}`}>
            <bdi className={`min-w-0 flex-1 truncate text-right ${i === room.me ? 'font-medium text-accent' : ''}`}>{p.name}</bdi>
            {p.gone && <span className="text-xs text-muted">خرج</span>}
            <span className="text-xs text-muted">{ar(p.right)} صحيحة</span>
            <b className="min-w-8 text-left font-medium tabular-nums">{ar(p.pts)}</b>
          </li>
        )
      })}</ul>
    </section>
  )
}
