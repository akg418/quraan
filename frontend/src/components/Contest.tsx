import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { HIZB, JUZ, SURAHS, toArabicDigits as ar, versesWord } from '../api'
import { Refused, call, goodbye, holdMic, keepMe, lastName, loadMe, micElsewhere, onMe, standHere, type Listed, type Me, type Room, type Rules } from '../contest'
import { indexOf, loadCfg, ls, poolOf } from '../recitePool'
import { closeEar, hasModel, useEar } from '../voice/answer'
import { MODEL_MB } from '../voice/voice'
import { HowRow, versesOf } from './Answering'
import { askConfirm } from './ConfirmDialog'
import ContestPlay from './ContestPlay'
import ContestReport from './ContestReport'
import Credit from './Credit'
import { CheckIcon } from './Icons'
import InviteSheet from './InviteSheet'
import MicOrb from './MicOrb'
import { ScopeRows, newSeg, segName } from './ScopeRows'

// The recitation contest (#/contest, a room at #/contest/<id>): a name for as long as one is here, the rooms that are
// waiting, one's own room, and the contest in it. Everyone's speech is judged on their own device.
const card = 'rounded-2xl border border-line bg-bg-2/70'
const main = 'rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40'
const quiet = 'rounded-xl border border-line px-4 py-2.5 text-sm transition hover:border-accent/50 hover:text-accent disabled:opacity-40'
const field = 'w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 outline-none focus:border-accent/60'
const pill = (on: boolean) => `rounded-lg px-3 py-1.5 transition ${on ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`
const roomInHash = () => location.hash.match(/^#\/contest\/([A-Z0-9]{6})\b/i)?.[1].toUpperCase() ?? null
const here = () => location.hash.startsWith('#/contest')
// the password of the room one is in, for coming back to it after a reload
const PASS = 'contest.pass'
const keepPass = (id: string, pw: string) => { try { sessionStorage.setItem(PASS, `${id}:${pw}`) } catch { /* asked for again */ } }
const passOf = (id: string) => { try { const v = sessionStorage.getItem(PASS) ?? ''; return v.startsWith(`${id}:`) ? v.slice(id.length + 1) : '' } catch { return '' } }
const why = (e: unknown) => (e as Error).message

const secsWord = (s: number) => (s < 60 ? `${ar(s)} ثانية` : s === 60 ? 'دقيقة' : s === 120 ? 'دقيقتان' : s % 60 ? `${ar(s)} ثانية` : `${ar(s / 60)} ${s > 600 ? 'دقيقة' : 'دقائق'}`)
const Warn = ({ children }: { children: ReactNode }) => (children ? <p className="rounded-xl border border-[#e3a948]/40 bg-[#e3a948]/10 px-4 py-3 text-sm" role="alert">{children}</p> : null)

export default function Contest() {
  const [me, setMe] = useState<Me | null>(loadMe)
  const [id, setId] = useState(roomInHash)
  const [note, setNote] = useState('')
  useEffect(() => {
    const on = () => { if (here()) setId(roomInHash()) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const enter = useCallback((m: Me | null) => { keepMe(m); setMe(m) }, [])
  const out = useCallback((why = '') => { setNote(why); closeEar(); if (roomInHash()) location.hash = '#/contest' }, [])
  const mine = me?.token
  // the name lapsed and someone else took it (unless another tab has a new one already)
  const lost = useCallback((why: string) => {
    closeEar()
    const m = loadMe()
    if (m && m.token !== mine) { setMe(m); return }
    setNote(why)
    enter(null)
  }, [enter, mine])
  useEffect(() => onMe(() => setMe(was => { const m = loadMe(); return m?.token === was?.token ? was : m })), [])
  useEffect(standHere, [])
  const mic = useEar().status !== 'off'
  useEffect(() => { if (mic) return holdMic(closeEar) }, [mic])

  // leaving the page or closing it lets the name go
  const now = useRef({ me, id })
  useEffect(() => { now.current = { me, id } })
  useEffect(() => {
    const bye = () => { if (now.current.me) goodbye(now.current.me, now.current.id) }
    addEventListener('pagehide', bye)
    return () => { removeEventListener('pagehide', bye); if (!here()) { bye(); closeEar() } }
  }, [])

  const rename = async () => { if (me) call('POST', 'bye', me).catch(() => {}); setNote(''); enter(null) }
  return (
    <div>
        <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold">مسابقة التسميع</h1>
            {!id && <p className="mt-1 text-sm text-muted">سمّع مع غيرك بصوتك، ولكل إجابة صحيحة نقاطها.</p>}
          </div>
          {me && !id && <button onClick={rename} className="text-sm text-muted transition hover:text-accent"><b className="font-medium text-ink">{me.name}</b> · تغيير الاسم</button>}
        </header>
        <div className="space-y-4">
          <Warn>{note}</Warn>
          {!me ? <NameForm invited={!!id} onDone={m => { setNote(''); enter(m) }} />
            : id ? <RoomPage key={`${id}:${me.token}`} id={id} me={me} onOut={out} onLost={lost} />
              : <Rooms me={me} onLost={lost} onNote={setNote} />}
        </div>
        <Credit />
    </div>
  )
}

function NameForm({ invited, onDone }: { invited: boolean; onDone: (m: Me) => void }) {
  const [name, setName] = useState(lastName)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setErr('')
    try { onDone(await call<Me>('POST', 'name', null, { name })) } catch (x) { setErr(why(x)); setBusy(false) }
  }
  return (
    <form onSubmit={go} className={`${card} p-5`}>
      <label className="block font-medium" htmlFor="contest-name">{invited ? 'اختر اسمًا لتدخل الغرفة' : 'اختر اسمك في المسابقة'}</label>
      <p className="mt-1 text-xs text-muted">لا يحمله غيرك ما دمت هنا، فإذا خرجت أمكن لغيرك أن يأخذه.</p>
      <div className="mt-3 flex gap-2">
        <input id="contest-name" autoFocus dir="auto" autoComplete="off" maxLength={20} value={name} onChange={e => { setName(e.target.value); setErr('') }} aria-invalid={!!err} aria-describedby="contest-name-err" className={field} />
        <button disabled={busy || name.trim().length < 2} className={`${main} shrink-0`}>دخول</button>
      </div>
      <p id="contest-name-err" role="alert" className="mt-2 min-h-5 text-sm text-[#e0626f]">{err}</p>
    </form>
  )
}

// ---------- the rooms waiting ----------
const summary = (r: Rules) => `${r.mode === 'turns' ? `بالدور، ${secsWord(r.secs)} لكل دور` : `في وقت واحد، ${secsWord(r.secs)}`} · ${r.ahead === 1 ? (r.opening ? 'أول الآية التالية' : 'الآية التالية كاملة') : r.opening ? `أول كل آية من ${versesOf(r.ahead)}` : `${versesWord(r.ahead)} بعدها`}`
const scopeText = (r: Rules) => r.segs.map(segName).join('، ')

function Rooms({ me, onLost, onNote }: { me: Me; onLost: (why: string) => void; onNote: (why: string) => void }) {
  const [list, setList] = useState<Listed[] | null>(null)
  const [making, setMaking] = useState(false)
  const [err, setErr] = useState('')
  const [code, setCode] = useState('')
  useEffect(() => {
    let t = 0, on = true
    const go = async () => {
      try { const r = await call<{ rooms: Listed[] }>('GET', 'rooms', me); if (on) { setList(r.rooms); setErr('') } } catch (e) {
        if (!on) return
        if (e instanceof Refused && e.status === 401) { onLost(e.message); return }
        setErr(why(e))
      }
      if (on) t = window.setTimeout(go, document.hidden ? 30000 : 6000)
    }
    go()
    return () => { on = false; clearTimeout(t) }
  }, [me, onLost])
  const open = (id: string) => { onNote(''); location.hash = `#/contest/${id}` }
  if (making) return <RoomForm me={me} onMade={open} onCancel={() => setMaking(false)} />
  return (
    <>
      <section className={`${card} flex flex-wrap items-center gap-3 p-5`}>
        <button onClick={() => { onNote(''); setMaking(true) }} className={main}>افتح غرفة جديدة</button>
        <form className="mr-auto flex gap-2" onSubmit={e => { e.preventDefault(); if (code.length === 6) open(code) }}>
          <input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} dir="ltr" autoComplete="off" placeholder="رمز الغرفة" aria-label="رمز الغرفة" className={`${field} w-32 text-center placeholder:text-right`} />
          <button disabled={code.length !== 6} className={quiet}>ادخل</button>
        </form>
      </section>
      <section className={card}>
        <h2 className="border-b border-line px-5 py-3.5 font-medium">غرف تنتظر متسابقين</h2>
        {err && !list ? <p className="px-5 py-6 text-sm text-muted">{err}</p>
          : !list ? <p className="px-5 py-6 text-sm text-muted">لحظة…</p>
            : !list.length ? <p className="px-5 py-6 text-sm text-muted">لا توجد غرف الآن. افتح غرفة وادعُ من تحب.</p>
              : <ul className="divide-y divide-line/70">{list.map(r => (
                <li key={r.id}>
                  <button onClick={() => open(r.id)} disabled={r.n >= r.max} className="flex w-full items-center gap-3 px-5 py-3.5 text-right transition enabled:hover:bg-accent-soft/50 disabled:opacity-50">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-medium">غرفة <bdi>{r.host}</bdi>{r.locked && <Lock />}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted">{summary(r.rules)}</span>
                      <span className="block truncate text-xs text-muted">{scopeText(r.rules)}</span>
                    </span>
                    <span className="shrink-0 text-sm tabular-nums text-muted">{r.n >= r.max ? 'مكتملة' : r.max < MOST ? `${ar(r.n)} من ${ar(r.max)}` : `فيها ${ar(r.n)}`}</span>
                  </button>
                </li>
              ))}</ul>}
      </section>
    </>
  )
}
const Lock = () => <svg viewBox="0 0 24 24" className="size-3.5 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="بكلمة مرور"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3" /></svg>

// ---------- what a contest is made of ----------
const RULES = 'contest.rules'
const TIMES = { turns: [15, 30, 45, 60, 90], together: [60, 120, 180, 300, 600] }
const startRules = (): Rules => {
  const d: Rules = { mode: 'turns', secs: 30, rounds: 3, ahead: 1, opening: false, segs: loadCfg().segs }
  const v = ls.get<Partial<Rules> | null>(RULES, null)
  return v?.mode && TIMES[v.mode] && Array.isArray(v.segs) && v.segs.length ? { ...d, ...v } as Rules : d
}
const ix = indexOf(SURAHS)
const askable = (r: Rules) => poolOf(r.segs, ix, SURAHS, JUZ, HIZB, ix.total - 1).some(([lo, hi]) => hi > lo)

// how many the room takes; unless its owner sets a number it is open, as far as a room can hold
const MOST = 10
const SizeRow = ({ value, least = 2, onChange }: { value: number; least?: number; onChange: (n: number) => void }) => (
  <Row title="عدد المتسابقين"><Pick name="عدد المتسابقين" value={value} items={[[MOST, `مفتوح (حتى ${ar(MOST)})`] as [number, string], ...[2, 3, 4, 6, 8].filter(n => n >= least).map(n => [n, ar(n)] as [number, string])]} onChange={onChange} /></Row>
)

// who may come in: anyone, or those with the password. kept: the room has one that this tab does not know, left as it is unless another is written
type Door = { locked: boolean; password: string; kept?: boolean }
const doorOk = (d: Door) => !d.locked || !!d.password.trim() || !!d.kept
function DoorRow({ door: d, onChange, onEnter }: { door: Door; onChange: (d: Door) => void; onEnter: () => void }) {
  const [picked, setPicked] = useState(false)
  return (
    <Row title="نوع الغرفة">
      <Pick name="نوع الغرفة" value={d.locked ? 'pass' : 'all'} items={[['all', 'عامة'], ['pass', 'خاصة بكلمة مرور']]} onChange={v => { setPicked(true); onChange({ ...d, locked: v === 'pass' }) }} />
      {d.locked && <input autoFocus={picked} value={d.password} onChange={e => onChange({ ...d, password: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') onEnter() }} maxLength={30} dir="auto" autoComplete="off" placeholder={d.kept ? 'كلمة مرور جديدة' : 'كلمة المرور'} aria-label="كلمة المرور" className={`${field} max-w-48`} />}
    </Row>
  )
}

function RulesFields({ rules: r, onChange }: { rules: Rules; onChange: (r: Rules) => void }) {
  const set = (p: Partial<Rules>) => onChange({ ...r, ...p })
  const mode = (m: Rules['mode'], title: string, note: string) => (
    <button type="button" role="radio" aria-checked={r.mode === m} onClick={() => { if (r.mode !== m) set({ mode: m, secs: m === 'turns' ? 30 : 120 }) }}
      className={`rounded-xl border p-4 text-right transition ${r.mode === m ? 'border-accent bg-accent-soft' : 'border-line hover:border-accent/50'}`}>
      <span className="font-medium">{title}</span><span className="mt-1 block text-xs leading-relaxed text-muted">{note}</span>
    </button>
  )
  return (
    <>
      <div className="grid gap-2.5 p-5 sm:grid-cols-2" role="radiogroup" aria-label="نوع المسابقة">
        {mode('turns', 'بالدور', 'لكل متسابق دوره وسؤاله، والباقون يتابعون في كم ثانية أجاب.')}
        {mode('together', 'في وقت واحد', 'الأسئلة نفسها للجميع معًا، ومن يجيب أكثر قبل انتهاء الوقت يفوز.')}
      </div>
      <Row title={r.mode === 'turns' ? 'وقت الدور' : 'الوقت كله'}>
        <Pick name="الوقت" value={r.secs} items={TIMES[r.mode].map(s => [s, secsWord(s)])} onChange={secs => set({ secs })} />
      </Row>
      {r.mode === 'turns' && <Row title="أدوار كل متسابق"><Pick name="الأدوار" value={r.rounds} items={[1, 2, 3, 5, 10].map(n => [n, ar(n)])} onChange={rounds => set({ rounds })} /></Row>}
      <HowRow ahead={r.ahead} opening={r.opening} max={10} onChange={set} />
      <div className="border-t border-line">
        <h3 className="px-5 pt-3.5 text-sm text-muted">من أين تُؤخذ الآيات</h3>
        <ScopeRows segs={r.segs} onChange={segs => set({ segs })} />
        <div className="px-5 pb-4"><button type="button" disabled={r.segs.length >= 20} onClick={() => set({ segs: [...r.segs, newSeg()] })} className="rounded-lg border border-dashed border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent/50 hover:text-accent">+ إضافة نطاق</button></div>
      </div>
      {!askable(r) && <p className="px-5 pb-4 text-xs text-[#e3a948]">اختر نطاقًا فيه آيتان متتاليتان على الأقل.</p>}
    </>
  )
}
const Row = ({ title, children }: { title: string; children: ReactNode }) => <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-5 py-3 text-sm"><span className="text-muted">{title}</span>{children}</div>
function Pick<T extends number | string>({ name, value, items, onChange }: { name: string; value: T; items: [T, ReactNode][]; onChange: (v: T) => void }) {
  return <div className="flex flex-wrap rounded-xl border border-line bg-bg-2/60 p-0.5 text-xs" role="radiogroup" aria-label={name}>{items.map(([v, t]) => <button type="button" key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={pill(v === value)}>{t}</button>)}</div>
}

// Not a <form>: any button of the choices, or Enter in a number, would open the room
function RoomForm({ me, onMade, onCancel }: { me: Me; onMade: (id: string) => void; onCancel: () => void }) {
  const [rules, setRules] = useState(startRules)
  const [max, setMax] = useState(MOST)
  const [door, setDoor] = useState<Door>({ locked: false, password: '' })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const can = !busy && askable(rules) && doorOk(door)
  const make = async () => {
    if (!can) return
    setBusy(true); setErr('')
    ls.set(RULES, rules)
    const pw = door.locked ? door.password.trim() : ''
    try {
      const r = await call('POST', 'rooms', me, { rules, max, password: pw })
      keepPass(r.id, pw)
      onMade(r.id)
    } catch (x) { setErr(why(x)); setBusy(false) }
  }
  return (
    <section className={card}>
      <h2 className="border-b border-line px-5 py-3.5 font-medium">غرفة جديدة</h2>
      <RulesFields rules={rules} onChange={setRules} />
      <SizeRow value={max} onChange={setMax} />
      <DoorRow door={door} onChange={setDoor} onEnter={make} />
      {err && <p className="px-5 pb-2 text-sm text-[#e0626f]" role="alert">{err}</p>}
      <div className="flex gap-2 border-t border-line px-5 py-4">
        <button onClick={make} disabled={!can} className={main}>افتح الغرفة</button>
        <button type="button" onClick={onCancel} className={quiet}>رجوع</button>
      </div>
    </section>
  )
}

// ---------- in a room ----------
// what the server's clock says, by this device's: the answer that came quickest is the closest to it
function useClock() {
  const best = useRef({ off: 0, took: Infinity })
  const tell = useCallback((now: number, sent: number) => {
    const took = Date.now() - sent
    if (took <= best.current.took) best.current = { off: now + took / 2 - Date.now(), took }
    else best.current.took += 20 // it is let to grow old: clocks drift
  }, [])
  const now = useCallback(() => Date.now() + best.current.off, [])
  return { tell, now }
}

function RoomPage({ id, me, onOut, onLost }: { id: string; me: Me; onOut: (why?: string) => void; onLost: (why: string) => void }) {
  const [room, setRoom] = useState<Room | null>(null)
  const [ask, setAsk] = useState(false) // for the password
  const [err, setErr] = useState('')
  const [off, setOff] = useState(false)
  const { tell, now } = useClock()
  const alive = useRef(true)
  const latest = useRef<Room | null>(null)

  const take = useCallback((r: Room, sent: number) => {
    tell(r.now, sent)
    setOff(false)
    if (!alive.current || (latest.current && r.v < latest.current.v)) return // an older answer, come late
    latest.current = r
    setRoom(r)
  }, [tell])
  const failed = useCallback((e: unknown) => {
    if (!alive.current) return
    const s = e instanceof Refused ? e.status : 0
    if (s === 401) onLost(why(e))
    else if (s === 404 || (s === 403 && latest.current)) onOut(s === 404 ? why(e) : 'لم تعد في الغرفة: انقطع اتصالك أو خرجت منها')
    else if (s === 0 || s >= 500) setOff(true)
    else setErr(why(e))
  }, [onLost, onOut])
  const act = useCallback(async (what: string, body: unknown = {}) => {
    const sent = Date.now()
    setErr('')
    const r = await call('POST', `rooms/${id}/${what}`, me, body)
    take(r, sent)
    return r
  }, [id, me, take])
  const press = (what: string, body?: unknown) => act(what, body).catch(failed)

  const join = useCallback(async (password: string) => {
    const sent = Date.now()
    setErr('')
    try {
      take(await call('POST', `rooms/${id}/join`, me, { password }), sent)
      keepPass(id, password)
      setAsk(false)
    } catch (e) {
      const s = e instanceof Refused ? e.status : 0
      if (!alive.current) return
      if (s === 401) onLost(why(e))
      else if (s === 403 || s === 429) { setAsk(true); if (password) setErr(why(e)) }
      else if (s === 0 || s >= 500) setErr(why(e))
      else onOut(why(e))
    }
  }, [id, me, take, onLost, onOut])
  useEffect(() => {
    alive.current = true
    join(passOf(id))
    return () => { alive.current = false }
  }, [join])

  // the room is asked for again and again: often while others are answering, seldom when nothing depends on it
  const inRoom = !!room, phase = room?.phase, mode = room?.rules.mode
  useEffect(() => {
    if (!inRoom) return
    let t = 0, on = true
    const every = phase === 'lobby' ? 2500 : phase === 'play' && mode === 'turns' ? 1300 : 5000
    const go = async () => {
      const sent = Date.now()
      try { const r = await call('GET', `rooms/${id}`, me); if (on) take(r, sent) } catch (e) { if (on) failed(e) }
      if (on) t = window.setTimeout(go, document.hidden ? Math.max(every, 8000) : every)
    }
    t = window.setTimeout(go, every)
    const back = () => { if (!document.hidden) { clearTimeout(t); go() } }
    document.addEventListener('visibilitychange', back)
    return () => { on = false; clearTimeout(t); document.removeEventListener('visibilitychange', back) }
  }, [inRoom, phase, mode, id, me, take, failed])

  const leave = async () => {
    if (phase === 'play' && !await askConfirm('الخروج من المسابقة؟', 'تنتهي مشاركتك فيها، ولا يمكنك العودة إليها.', 'اخرج')) return
    call('POST', `rooms/${id}/leave`, me, {}).catch(() => {})
    alive.current = false
    onOut()
  }

  if (!room) return ask ? <PasswordForm err={err} onDone={join} onBack={() => onOut()} /> : (
    <section className={`${card} p-5 text-sm text-muted`}>{err || 'لحظة…'}{err && <button onClick={() => join('')} className={`${quiet} mr-3`}>أعد المحاولة</button>}</section>
  )
  return (
    <>
      {off && <Warn>انقطع الاتصال، نحاول مرة أخرى…</Warn>}
      {err && <Warn>{err}</Warn>}
      {phase === 'lobby' ? <Lobby room={room} press={press} onLeave={leave} />
        : phase === 'play' ? <ContestPlay room={room} now={now} act={act} onLeave={leave} />
          : <ContestReport room={room} onAgain={() => press('again')} onLeave={leave} />}
    </>
  )
}

function PasswordForm({ err, onDone, onBack }: { err: string; onDone: (pw: string) => Promise<void>; onBack: () => void }) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form className={`${card} p-5`} onSubmit={async e => { e.preventDefault(); setBusy(true); await onDone(pw.trim()); setBusy(false) }}>
      <label htmlFor="contest-pass" className="block font-medium">هذه الغرفة بكلمة مرور</label>
      <div className="mt-3 flex gap-2">
        <input id="contest-pass" autoFocus value={pw} onChange={e => setPw(e.target.value)} dir="auto" maxLength={30} autoComplete="off" className={field} />
        <button disabled={busy || !pw.trim()} className={`${main} shrink-0`}>ادخل</button>
        <button type="button" onClick={onBack} className={`${quiet} shrink-0`}>رجوع</button>
      </div>
      <p className="mt-2 min-h-5 text-sm text-[#e0626f]" role="alert">{err}</p>
    </form>
  )
}

function Lobby({ room, press, onLeave }: { room: Room; press: (what: string, body?: unknown) => void; onLeave: () => void }) {
  const ear = useEar()
  const [edit, setEdit] = useState<Rules | null>(null)
  const [size, setSize] = useState(MOST)
  const [door, setDoor] = useState<Door>({ locked: false, password: '' })
  const can = !!edit && askable(edit) && doorOk(door)
  const save = () => {
    if (!edit || !can) return
    const pw = door.locked ? door.password.trim() : '', same = door.locked && !pw // the password it has
    ls.set(RULES, edit)
    if (!same) keepPass(room.id, pw)
    press('rules', { ...edit, max: size, ...(same ? {} : { password: pw }) })
    setEdit(null)
  }
  const [inviting, setInviting] = useState(false)
  const mine = room.me === room.host, ready = room.players[room.me].ready
  const waiting = room.players.filter(p => !p.ready).length
  const hears = ear.status !== 'off' && ear.status !== 'loading'
  // One says they are ready, and only with the microphone open: closed, or lost with a reload, they no longer are
  // (unless it is another tab of theirs that listens)
  useEffect(() => {
    if (!ready || hears) return
    let on = true
    micElsewhere().then(yes => { if (on && !yes) press('ready', { on: false }) })
    return () => { on = false }
  }, [ready, hears, room]) // eslint-disable-line react-hooks/exhaustive-deps
  const [nudge, setNudge] = useState(0) // times they said they are ready with it closed
  useEffect(() => { if (hears) setNudge(0) }, [hears])
  const getReady = () => { if (ready || hears) press('ready', { on: !ready }); else setNudge(n => n + 1) }
  const link = `${location.origin}/#/contest/${room.id}`
  return (
    <>
      {inviting && <InviteSheet text={`سمّع معي القرآن في مسابقة، رمز الغرفة ${room.id}`} link={link} onClose={() => setInviting(false)} />}
      <section className={card}>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3.5">
          <h2 className="flex items-center gap-1.5 font-medium">غرفة <bdi>{room.players[room.host].name}</bdi>{room.locked && <Lock />}</h2>
          <span className="mr-auto text-sm text-muted">الرمز <b className="font-mono tracking-widest text-ink select-all" dir="ltr">{room.id}</b></span>
          <button onClick={() => setInviting(true)} className="rounded-lg border border-line px-3 py-1.5 text-xs transition hover:border-accent/50 hover:text-accent">ادعُ غيرك</button>
        </div>
        <ul className="divide-y divide-line/70">
          {room.players.map((p, i) => (
            <li key={p.name} className="flex items-center gap-2 px-5 py-3 text-sm">
              <bdi className={i === room.me ? 'font-medium text-accent' : ''}>{p.name}</bdi>
              {i === room.host && <span className="text-xs text-muted">صاحب الغرفة</span>}
              <span className={`mr-auto flex items-center gap-1 text-xs ${p.ready ? 'text-accent' : 'text-muted'}`}>{p.ready ? <><CheckIcon />مستعد</> : 'لم يستعد بعد'}</span>
            </li>
          ))}
          {room.players.length < room.max && <li className="px-5 py-3 text-xs text-muted">{room.max < MOST && `${ar(room.players.length)} من ${ar(room.max)}، `}بانتظار متسابقين</li>}
        </ul>
      </section>
      <section className={`${card} flex flex-col items-center px-5 pt-3 pb-5 text-center`}>
        <MicOrb nudge={nudge} />
        <p className={`min-h-6 text-sm ${nudge ? 'font-medium text-[#e0626f]' : ''}`} role={nudge ? 'alert' : 'status'} key={nudge}>
          {ear.status === 'loading' ? (nudge ? 'انتظر حتى يُفتح الميكروفون' : 'يُجهَّز الميكروفون…')
            : hears ? 'نسمعك. اضغط لإغلاق الميكروفون' : nudge ? 'افتح الميكروفون أولًا لتكون مستعدًا' : 'اضغط لفتح الميكروفون'}</p>
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">تجيب بصوتك، ويُصحَّح على جهازك ولا يُرسل إلى أحد.{!hasModel() && ` أول مرة يُنزَّل ${ar(MODEL_MB)} م.ب.`}</p>
        {ear.error && <p className="mt-2 text-sm text-[#e3a948]" role="alert">{ear.error}</p>}
        <button onClick={getReady} aria-pressed={ready}
          className={`mt-5 flex h-14 w-full max-w-sm items-center justify-center gap-2 rounded-2xl text-lg font-medium transition ${ready ? 'bg-accent-soft text-accent inset-ring inset-ring-accent/50' : 'bg-accent text-bg hover:opacity-90'}`}>
          {ready ? <><CheckIcon className="size-5" />أنت مستعد<span className="text-sm font-normal opacity-75">· إلغاء</span></> : 'أنا مستعد'}
        </button>
        <p className="mt-3 min-h-5 text-xs text-muted" role="status">{room.players.length < 2 ? 'تبدأ المسابقة باثنين على الأقل.' : waiting ? 'تبدأ حين يستعد الجميع.' : mine ? 'الجميع مستعد.' : 'الجميع مستعد، ننتظر صاحب الغرفة.'}</p>
        <div className="mt-3 flex w-full max-w-sm gap-2">
          {mine && <button onClick={() => press('start')} disabled={room.players.length < 2 || waiting > 0} className={`${main} flex-1`}>ابدأ المسابقة</button>}
          <button onClick={onLeave} className={`${quiet} ${mine ? '' : 'flex-1'}`}>خروج</button>
        </div>
      </section>
      <section className={card}>
        {edit ? <>
          <RulesFields rules={edit} onChange={setEdit} />
          <SizeRow value={size} least={room.players.length} onChange={setSize} />
          <DoorRow door={door} onChange={setDoor} onEnter={save} />
          <div className="flex gap-2 border-t border-line px-5 py-4">
            <button disabled={!can} onClick={save} className={main}>حفظ</button>
            <button onClick={() => setEdit(null)} className={quiet}>رجوع</button>
          </div>
        </> : (
          <div className="flex items-start gap-3 px-5 py-4 text-sm">
            <p className="min-w-0 flex-1 leading-relaxed">{summary(room.rules)}{room.rules.mode === 'turns' && ` · ${ar(room.rules.rounds)} لكل متسابق`}<span className="block text-muted">{scopeText(room.rules)}</span><span className="block text-muted">{room.locked ? 'غرفة خاصة بكلمة مرور' : 'غرفة عامة'}</span></p>
            {mine && <button onClick={() => { setEdit(room.rules); setSize(room.max); const pw = passOf(room.id); setDoor({ locked: room.locked, password: room.locked ? pw : '', kept: room.locked && !pw }) }} className="shrink-0 text-muted transition hover:text-accent">تعديل</button>}
          </div>
        )}
      </section>
    </>
  )
}
