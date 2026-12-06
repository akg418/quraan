import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Division, Surah } from '../api'
import { toArabicDigits } from '../api'
import Credit from './Credit'
import Select from './Select'
import TopNav from './TopNav'

// Recitation drill («أكمل الآية»): the user builds a scope out of segments — each one a run of juz, a run of
// hizb, or an ayah range in one surah — then starts from a random verse or from a verse they pick. We show a
// verse, they recite the one after it, then reveal it. Previous / next / random move through the scope.

type QV = { s: number; a: number; p: number; words: string[] }
type Q = { verse: QV; next: QV; gi: number }
export type Seg =
  | { kind: 'juz'; from: number; to: number }
  | { kind: 'hizb'; from: number; to: number }
  | { kind: 'surah'; s: number; from: number; to: number }
type Cfg = { segs: Seg[] }
type Hist = { s: number; a: number; p: number }

const CFG_KEY = 'recite.cfg2'
const HIST_KEY = 'recite.history'
const HIST_MAX = 20
const ls = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* blocked */ } },
}
function loadCfg(): Cfg {
  const v = ls.get<Cfg | null>(CFG_KEY, null)
  if (Array.isArray(v?.segs) && v.segs.length) return v
  // the old drill kept surah ranges only
  const old = ls.get<{ ranges?: { s: number; from: number; to: number }[] } | null>('recite.cfg', null)
  if (Array.isArray(old?.ranges) && old.ranges.length) return { segs: old.ranges.map(r => ({ kind: 'surah' as const, ...r })) }
  return { segs: [{ kind: 'juz', from: 30, to: 30 }] }
}

// ---- verse numbering: every verse of the mushaf gets a global index 0..6235 ----
function useIndex(surahs: Surah[]) {
  return useMemo(() => {
    const off: number[] = [0]
    surahs.forEach(s => off.push(off.at(-1)! + s.versesCount))
    const total = off.at(-1)!
    const gi = (s: number, a: number) => off[s - 1] + a - 1
    const ref = (g: number) => { let lo = 0, hi = surahs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (off[m] <= g) lo = m; else hi = m - 1 } return { s: lo + 1, a: g - off[lo] + 1 } }
    return { gi, ref, total }
  }, [surahs])
}
type Ix = ReturnType<typeof useIndex>

// the scope as sorted, merged [lo, hi] runs of global indices. The very last verse has nothing after it.
function poolOf(segs: Seg[], ix: Ix, surahs: Surah[], juz: Division[], hizb: Division[]): [number, number][] {
  const runs: [number, number][] = []
  for (const g of segs) {
    if (g.kind === 'surah') {
      const n = surahs[g.s - 1]?.versesCount ?? 0
      const lo = Math.max(1, Math.min(g.from, g.to)), hi = Math.min(n, Math.max(g.from, g.to))
      if (n && lo <= hi) runs.push([ix.gi(g.s, lo), ix.gi(g.s, hi)])
    } else {
      const list = g.kind === 'juz' ? juz : hizb
      const a = list[Math.min(g.from, g.to) - 1], b = list[Math.max(g.from, g.to) - 1]
      if (a && b) runs.push([ix.gi(a.first.s, a.first.a), ix.gi(b.last.s, b.last.a)])
    }
  }
  runs.sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const r of runs) {
    const hi = Math.min(r[1], ix.total - 2)
    if (r[0] > hi) continue
    const last = out.at(-1)
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], hi)
    else out.push([r[0], hi])
  }
  return out
}
const inPool = (pool: [number, number][], g: number) => pool.some(([lo, hi]) => g >= lo && g <= hi)
// the next (dir 1) or previous (dir -1) verse of the scope, crossing into the next run; null at the ends
function stepIn(pool: [number, number][], g: number, dir: 1 | -1): number | null {
  const t = g + dir
  if (inPool(pool, t)) return t
  if (dir > 0) { const r = pool.find(([lo]) => lo > g); return r ? r[0] : null }
  const r = [...pool].reverse().find(([, hi]) => hi < g); return r ? r[1] : null
}

// verse + the verse after it (into the next surah at a surah's end); cached so stepping back is instant
const qcache = new Map<string, Promise<{ verse: QV; next: QV }>>()
function fetchQ(s: number, a: number) {
  const k = `${s}:${a}`
  let p = qcache.get(k)
  if (!p) {
    p = (async () => {
      const r = await fetch(`/api/verse?s=${s}&a=${a}`)
      if (!r.ok) throw new Error()
      const d: { verse: QV; next: QV | null } = await r.json()
      if (d.next) return { verse: d.verse, next: d.next }
      const r2 = await fetch(`/api/verse?s=${s + 1}&a=1`)
      if (!r2.ok) throw new Error()
      return { verse: d.verse, next: (await r2.json()).verse as QV }
    })()
    p.catch(() => qcache.delete(k))
    qcache.set(k, p)
    if (qcache.size > 80) qcache.delete(qcache.keys().next().value!)
  }
  return p
}

const card = 'rounded-2xl border border-line bg-bg-2/70'
const num = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none w-16 rounded-lg border border-line bg-bg px-2 py-1.5 text-center text-sm tabular-nums outline-none focus:border-accent/60'
const KINDS: [Seg['kind'], string][] = [['juz', 'أجزاء'], ['hizb', 'أحزاب'], ['surah', 'سورة']]

// number box that only commits (clamped) on blur/Enter, so typing "25" doesn't snap through 1
export function NumBox({ value, max, onChange, label }: { value: number; max: number; onChange: (n: number) => void; label?: string }) {
  const [txt, setTxt] = useState(String(value))
  useEffect(() => setTxt(String(value)), [value])
  const commit = () => { const n = Math.max(1, Math.min(max, Math.round(Number(txt)) || 1)); setTxt(String(n)); if (n !== value) onChange(n) }
  return <input type="number" dir="ltr" inputMode="numeric" className={num} min={1} max={max} value={txt} aria-label={label}
    onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />
}

export default function Recite({ surahs, juz, hizb, theme, onToggleTheme, onOpenVerse }: {
  surahs: Surah[]; juz: Division[]; hizb: Division[]
  theme: 'dark' | 'light'; onToggleTheme: () => void
  onOpenVerse: (s: number, a: number, p: number) => void
}) {
  const ix = useIndex(surahs)
  const [cfg, setCfg] = useState<Cfg>(loadCfg)
  const [cur, setCur] = useState<Q | null>(null)
  const [shown, setShown] = useState(false)
  const [note, setNote] = useState('')
  const [picking, setPicking] = useState(false)
  const [hist, setHist] = useState<Hist[]>(() => ls.get(HIST_KEY, []))
  const seq = useRef(0)

  useEffect(() => ls.set(CFG_KEY, cfg), [cfg])
  useEffect(() => ls.set(HIST_KEY, hist), [hist])
  const pool = useMemo(() => poolOf(cfg.segs, ix, surahs, juz, hizb), [cfg.segs, ix, surahs, juz, hizb])
  const poolSize = pool.reduce((n, [lo, hi]) => n + hi - lo + 1, 0)
  const count = (s: number) => surahs[s - 1]?.versesCount ?? 0

  const update = (segs: Seg[]) => { setCfg({ segs }); setCur(null); setPicking(false); setNote('') }
  const setSeg = (i: number, g: Seg) => update(cfg.segs.map((x, j) => (j === i ? g : x)))
  const setKind = (i: number, kind: Seg['kind']) => {
    const g = cfg.segs[i]
    if (g.kind === kind) return
    setSeg(i, kind === 'surah' ? { kind, s: 1, from: 1, to: count(1) } : { kind, from: 1, to: 1 })
  }

  const show = useCallback(async (g: number) => {
    const my = ++seq.current
    const { s, a } = ix.ref(g)
    try {
      const q = await fetchQ(s, a)
      if (my !== seq.current) return
      setCur({ ...q, gi: g }); setShown(false); setNote('')
      setHist(h => [{ s, a, p: q.verse.p }, ...h.filter(x => x.s !== s || x.a !== a)].slice(0, HIST_MAX))
      const n = stepIn(pool, g, 1) // the likely next question loads in the background
      if (n != null) { const r = ix.ref(n); fetchQ(r.s, r.a).catch(() => {}) }
    } catch { if (my === seq.current) setNote('تعذّر التحميل، اتأكد من الاتصال') }
  }, [ix, pool])

  const random = useCallback(() => {
    if (!poolSize) return
    for (let t = 0; t < 6; t++) {
      let k = Math.floor(Math.random() * poolSize)
      for (const [lo, hi] of pool) {
        const n = hi - lo + 1
        if (k < n) { const g = lo + k; if (poolSize === 1 || g !== cur?.gi || t === 5) { show(g); return } break }
        k -= n
      }
    }
  }, [pool, poolSize, cur, show])
  const step = useCallback((dir: 1 | -1) => {
    if (!cur) return
    const g = stepIn(pool, cur.gi, dir)
    if (g == null) { setNote(dir > 0 ? 'دي آخر آية في النطاق اللي اخترته' : 'دي أول آية في النطاق اللي اخترته'); return }
    show(g)
  }, [cur, pool, show])
  const atStart = !cur || stepIn(pool, cur.gi, -1) == null
  const atEnd = !cur || stepIn(pool, cur.gi, 1) == null

  // keyboard: Space/Enter reveal then next · ← next · → previous (right-to-left) · R random
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (!cur || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, [role="listbox"], [role="dialog"]')) return
      if (t.tagName === 'BUTTON' && e.key === 'Enter') return
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!shown) setShown(true); else step(1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(-1) }
      else if (e.key.toLowerCase() === 'r' || e.key === 'ق') random()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [cur, shown, step, random])

  const surahOpts = useMemo(() => surahs.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: `${toArabicDigits(s.versesCount)} آية` })), [surahs])
  const divOpts = (list: Division[], word: string) => list.map(d => ({ value: d.number, text: `${word} ${d.number} ${toArabicDigits(d.number)} ${surahs[d.first.s - 1]?.name ?? ''}`, label: `${word} ${toArabicDigits(d.number)}`, hint: <span className="font-quran">{surahs[d.first.s - 1]?.name} {toArabicDigits(d.first.a)}</span> }))
  const juzOpts = useMemo(() => divOpts(juz, 'الجزء'), [juz, surahs]) // eslint-disable-line react-hooks/exhaustive-deps
  const hizbOpts = useMemo(() => divOpts(hizb, 'الحزب'), [hizb, surahs]) // eslint-disable-line react-hooks/exhaustive-deps
  const seg = (on: boolean) => `rounded-lg px-3 py-1.5 transition ${on ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`
  const verseText = (v: QV) => <>{v.words.join(' ')} <span className="text-accent/80">﴿{toArabicDigits(v.a)}﴾</span></>
  const sname = (s: number) => surahs[s - 1]?.name ?? ''

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-16">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />
        <header className="mb-4">
          <h1 className="text-xl font-semibold">تسميع الآيات</h1>
          <p className="mt-1 text-sm text-muted">تظهرلك آية، وانت تسمّع اللي بعدها، وبعدين تكشفها.</p>
        </header>

        {/* scope: segments of juz / hizb / surah ranges */}
        <section className={`${card} mb-4`}>
          <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="font-medium">هتسمّع في إيه؟</h2>
            <span className="text-[11px] text-muted">{toArabicDigits(poolSize)} آية</span>
          </header>
          <div className="divide-y divide-line/70">
            {cfg.segs.map((g, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm">
                <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-xs" role="radiogroup" aria-label="نوع النطاق">
                  {KINDS.map(([k, label]) => <button key={k} role="radio" aria-checked={g.kind === k} onClick={() => setKind(i, k)} className={seg(g.kind === k)}>{label}</button>)}
                </div>
                {g.kind === 'surah' ? <>
                  <Select className="w-44" wide value={g.s} onChange={s => setSeg(i, { kind: 'surah', s, from: 1, to: count(s) })} options={surahOpts} />
                  <span className="text-muted">من آية</span>
                  <NumBox label="من آية" value={g.from} max={count(g.s)} onChange={from => setSeg(i, { ...g, from })} />
                  <span className="text-muted">لآية</span>
                  <NumBox label="لآية" value={g.to} max={count(g.s)} onChange={to => setSeg(i, { ...g, to })} />
                  {(g.from !== 1 || g.to !== count(g.s)) && <button onClick={() => setSeg(i, { ...g, from: 1, to: count(g.s) })} className="text-xs text-muted hover:text-accent">السورة كلها</button>}
                </> : <>
                  <span className="text-muted">من</span>
                  <Select className="w-36" wide value={g.from} onChange={from => setSeg(i, { ...g, from, to: Math.max(from, g.to) })} options={g.kind === 'juz' ? juzOpts : hizbOpts} />
                  <span className="text-muted">إلى</span>
                  <Select className="w-36" wide value={g.to} onChange={to => setSeg(i, { ...g, to, from: Math.min(to, g.from) })} options={g.kind === 'juz' ? juzOpts : hizbOpts} />
                </>}
                {cfg.segs.length > 1 && <button onClick={() => update(cfg.segs.filter((_, j) => j !== i))} className="mr-auto px-2 text-muted hover:text-[#e0626f]" aria-label="شيل النطاق">✕</button>}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
            <button onClick={() => update([...cfg.segs, { kind: 'surah', s: 1, from: 1, to: count(1) }])}
              className="rounded-lg border border-dashed border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent/50 hover:text-accent">+ نطاق كمان</button>
            <span className="mr-auto" />
            <button onClick={() => setPicking(p => !p)} disabled={!poolSize}
              className={`rounded-xl border px-4 py-2 text-sm transition disabled:opacity-40 ${picking ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:border-accent/50'}`}>ابدأ من آية معيّنة</button>
            <button onClick={() => { setPicking(false); random() }} disabled={!poolSize}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40">ابدأ بآية عشوائية</button>
          </div>
          {picking && <StartPicker pool={pool} ix={ix} surahs={surahs} surahOpts={surahOpts} onStart={g => { setPicking(false); show(g) }} />}
        </section>

        {/* the drill */}
        <section className={`${card} mb-4 p-5`}>
          {note && <p className="mb-3 text-xs text-[#e3a948]">{note}</p>}
          {!cur ? <p className="text-sm text-muted">{poolSize ? 'اختار النطاق، ودوس «ابدأ».' : 'اختار نطاق فيه آيات.'}</p> : (
            <>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted">
                <span>سورة {sname(cur.verse.s)} – آية {toArabicDigits(cur.verse.a)} · إيه اللي بعدها؟</span>
                <button onClick={() => onOpenVerse(cur.verse.s, cur.verse.a, cur.verse.p)} className="shrink-0 hover:text-accent">في المصحف</button>
              </div>
              <p key={cur.gi} className="fade-in font-quran text-2xl leading-[2.1]">{verseText(cur.verse)}</p>
              {/* the answer's space is reserved (rendered invisible) so nothing moves when it appears */}
              <div className="relative mt-3 rounded-xl border border-dashed border-line p-4">
                {cur.next.s !== cur.verse.s && <p className={`mb-1 text-xs text-muted ${shown ? '' : 'invisible'}`}>بداية سورة {sname(cur.next.s)}</p>}
                <p className={`font-quran text-2xl leading-[2.1] ${shown ? 'fade-in' : 'invisible'}`} aria-hidden={!shown}>{verseText(cur.next)}</p>
                {!shown && <button autoFocus onClick={() => setShown(true)} className="absolute inset-0 grid place-items-center rounded-xl text-sm text-muted transition hover:bg-accent-soft/40 hover:text-accent">سمّع الآية اللي بعدها، وبعدين دوس هنا تكشفها</button>}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <button onClick={() => step(-1)} disabled={atStart} className="flex items-center justify-center gap-1.5 rounded-xl border border-line py-2.5 text-sm transition hover:border-accent/50 hover:text-accent disabled:opacity-35">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>السابقة
                </button>
                <button onClick={random} className="flex items-center justify-center gap-1.5 rounded-xl border border-line py-2.5 text-sm transition hover:border-accent/50 hover:text-accent">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" /></svg>عشوائية
                </button>
                <button onClick={() => step(1)} disabled={atEnd} className="flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-35">
                  التالية<svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
                </button>
              </div>
            </>
          )}
        </section>

        {/* last verses asked; a tap opens the verse in the mushaf */}
        {hist.length > 0 && (
          <details className={`${card} group`}>
            <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 select-none [&::-webkit-details-marker]:hidden">
              <span className="font-medium">آخر الآيات اللي سمّعتها <span className="text-xs font-normal text-muted">({toArabicDigits(hist.length)})</span></span>
              <svg viewBox="0 0 24 24" className="size-4 text-muted transition group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            </summary>
            <div className="divide-y divide-line/70 border-t border-line">
              {hist.map(h => (
                <button key={`${h.s}:${h.a}`} onClick={() => onOpenVerse(h.s, h.a, h.p)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-2.5 text-right text-sm transition hover:bg-accent-soft/50">
                  <span><span className="font-quran text-base">سورة {sname(h.s)}</span> <span className="text-muted">– آية {toArabicDigits(h.a)}</span></span>
                  <span className="text-[11px] text-muted">ص {toArabicDigits(h.p)}</span>
                </button>
              ))}
              <div className="px-5 py-2 text-left"><button onClick={() => setHist([])} className="text-[11px] text-muted hover:text-[#e0626f]">امسح السجل</button></div>
            </div>
          </details>
        )}
        <Credit />
      </div>
    </div>
  )
}

// pick the starting verse: only surahs that are in the scope, and the ayah must be inside it too
function StartPicker({ pool, ix, surahs, surahOpts, onStart }: {
  pool: [number, number][]; ix: Ix; surahs: Surah[]
  surahOpts: { value: number; text: string; label: React.ReactNode; hint: string }[]
  onStart: (g: number) => void
}) {
  const ok = useMemo(() => new Set(surahOpts.filter(o => pool.some(([lo, hi]) => ix.gi(o.value, 1) <= hi && ix.gi(o.value, surahs[o.value - 1].versesCount) >= lo)).map(o => o.value)), [pool, ix, surahs, surahOpts])
  const first = pool.length ? ix.ref(pool[0][0]) : { s: 1, a: 1 }
  const [s, setS] = useState(first.s)
  const [a, setA] = useState(first.a)
  const g = ix.gi(s, a)
  const valid = ok.has(s) && inPool(pool, g)
  // the ayahs of this surah that are inside the scope, for the hint
  const within = pool.map(([lo, hi]) => [Math.max(lo, ix.gi(s, 1)), Math.min(hi, ix.gi(s, surahs[s - 1]?.versesCount ?? 1))]).filter(([lo, hi]) => lo <= hi)
    .map(([lo, hi]) => { const x = ix.ref(lo).a, y = ix.ref(hi).a; return x === y ? toArabicDigits(x) : `${toArabicDigits(x)}–${toArabicDigits(y)}` }).join('، ')
  return (
    <div className="fade-in flex flex-wrap items-center gap-2 border-t border-line bg-bg/30 px-5 py-3.5 text-sm">
      <span className="text-muted">ابدأ من</span>
      <Select className="w-44" wide value={s} options={surahOpts.filter(o => ok.has(o.value))}
        onChange={v => { setS(v); const lo = pool.find(([l, h]) => h >= ix.gi(v, 1) && l <= ix.gi(v, surahs[v - 1].versesCount)); setA(lo ? ix.ref(Math.max(lo[0], ix.gi(v, 1))).a : 1) }} />
      <span className="text-muted">آية</span>
      <NumBox label="آية" value={a} max={surahs[s - 1]?.versesCount ?? 1} onChange={setA} />
      <button onClick={() => valid && onStart(g)} disabled={!valid} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40">ابدأ</button>
      <span className={`basis-full text-[11px] ${valid ? 'text-muted' : 'text-[#e0626f]'}`}>{valid ? `الآيات المتاحة في السورة دي: ${within}` : `الآية دي برّه النطاق. المتاح: ${within || '—'}`}</span>
    </div>
  )
}
