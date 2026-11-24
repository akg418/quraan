import { useEffect, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import Select from './Select'

// Recitation drill: the user picks surahs (each with an ayah range) and a mode. We show a verse,
// they recite the one after it, then reveal it. Sequential mode keeps walking forward in the same
// surah; random mode jumps to another verse from the chosen ranges each time.

type QV = { s: number; a: number; p: number; words: string[] }
type Range = { s: number; from: number; to: number }
type Mode = 'seq' | 'rand'
type Cfg = { ranges: Range[]; mode: Mode }

const CFG_KEY = 'recite.cfg'
const loadCfg = (): Cfg => {
  try { const v = JSON.parse(localStorage.getItem(CFG_KEY) ?? ''); if (Array.isArray(v?.ranges)) return v } catch { /* none saved */ }
  return { ranges: [{ s: 67, from: 1, to: 30 }], mode: 'rand' }
}
const saveCfg = (c: Cfg) => { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)) } catch { /* blocked */ } }

// verses that can be asked in a range: each needs a following verse in its surah
function candidates(r: Range, count: number): [number, number] | null {
  const lo = Math.max(1, Math.min(r.from, r.to)), hi = Math.min(count, Math.max(r.from, r.to))
  const last = hi > lo ? hi - 1 : lo // a one-verse range asks that verse
  return lo <= last && last < count ? [lo, last] : null
}

const fetchVerse = async (s: number, a: number): Promise<{ verse: QV; next: QV | null }> => {
  const r = await fetch(`/api/verse?s=${s}&a=${a}`)
  if (!r.ok) throw new Error()
  return r.json()
}

const card = 'rounded-2xl border border-line bg-bg-2/70'
const num = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none w-14 rounded-lg border border-line bg-bg px-2 py-1.5 text-center text-sm tabular-nums outline-none focus:border-accent/60'

// number box that only commits (clamped) on blur/Enter, so typing "25" doesn't snap through 1
export function NumBox({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  const [txt, setTxt] = useState(String(value))
  useEffect(() => setTxt(String(value)), [value])
  const commit = () => { const n = Math.max(1, Math.min(max, Math.round(Number(txt)) || 1)); setTxt(String(n)); if (n !== value) onChange(n) }
  return <input type="number" dir="ltr" inputMode="numeric" className={num} min={1} max={max} value={txt}
    onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />
}

export default function Recite({ surahs, onOpenVerse }: { surahs: Surah[]; onOpenVerse: (s: number, a: number, p: number) => void }) {
  const [cfg, setCfg] = useState<Cfg>(loadCfg)
  const [cur, setCur] = useState<{ verse: QV; next: QV } | null>(null)
  const [shown, setShown] = useState(false)
  const [chain, setChain] = useState(0) // verses recited in a row (sequential mode)
  const [note, setNote] = useState('')

  useEffect(() => saveCfg(cfg), [cfg])
  const count = (s: number) => surahs[s - 1]?.versesCount ?? 0
  const update = (p: Partial<Cfg>) => { setCfg(c => ({ ...c, ...p })); setCur(null) }
  const setRange = (i: number, p: Partial<Range>) => update({ ranges: cfg.ranges.map((r, j) => (j === i ? { ...r, ...p } : r)) })

  const pool = cfg.ranges.map(r => candidates(r, count(r.s)))
  const poolSize = pool.reduce((n, c) => n + (c ? c[1] - c[0] + 1 : 0), 0)

  // a random verse from the ranges, weighted by range size, avoiding the one just asked
  const pickRandom = async () => {
    if (!poolSize) { setNote('اختار سورة فيها آيتين على الأقل'); return }
    let s = 0, a = 0
    for (let tries = 0; tries < 5; tries++) {
      let k = Math.floor(Math.random() * poolSize)
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i]
        if (!c) continue
        const n = c[1] - c[0] + 1
        if (k < n) { s = cfg.ranges[i].s; a = c[0] + k; break }
        k -= n
      }
      if (poolSize === 1 || !cur || cur.verse.s !== s || cur.verse.a !== a) break
    }
    await show(s, a)
    setChain(0)
  }
  const show = async (s: number, a: number) => {
    try {
      const r = await fetchVerse(s, a)
      if (!r.next) throw new Error()
      setCur({ verse: r.verse, next: r.next }); setShown(false)
    } catch { setNote('تعذّر التحميل') }
  }

  // next question: sequential continues from the revealed verse while it stays inside its range
  const advance = async () => {
    setNote('')
    if (cfg.mode === 'seq' && cur) {
      const n = cur.next
      const inRange = cfg.ranges.some(r => {
        const c = r.s === n.s && candidates(r, count(r.s))
        return c && n.a >= c[0] && n.a <= c[1]
      })
      if (inRange) { await show(n.s, n.a); setChain(c => c + 1); return }
      setNote(`خلصت المدى عند سورة ${surahs[n.s - 1]?.name} آية ${toArabicDigits(n.a)}، وبدأنا من مكان جديد.`)
    }
    await pickRandom()
  }

  // Space/Enter: reveal, then go to the next question
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (!cur || t.closest('input, textarea, [role="listbox"], [role="dialog"]') || (e.key !== ' ' && e.key !== 'Enter')) return
      if (t.tagName === 'BUTTON' && e.key === 'Enter') return // let the focused button handle it
      e.preventDefault()
      if (!shown) setShown(true)
      else advance()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [cur, shown, cfg]) // eslint-disable-line react-hooks/exhaustive-deps

  const verseText = (v: QV) => <>{v.words.join(' ')} <span className="text-accent/80">﴿{toArabicDigits(v.a)}﴾</span></>
  const surahOpts = surahs.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: `${toArabicDigits(s.versesCount)} آية` }))
  const seg = (on: boolean) => `rounded-lg px-3 py-1.5 transition ${on ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`

  return (
    <section className={`${card} mb-8`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
        <h2 className="font-medium">أكمل الآية <span className="text-xs font-normal text-muted">(تظهرلك آية، وانت تسمّع اللي بعدها)</span></h2>
      </header>

      {/* setup: surahs with ranges + mode */}
      <div className="space-y-2 border-b border-line px-5 py-4">
        {cfg.ranges.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <Select className="w-48" wide value={r.s} onChange={s => setRange(i, { s, from: 1, to: count(s) })} options={surahOpts} />
            <span className="text-muted">من آية</span>
            <NumBox value={r.from} max={count(r.s)} onChange={from => setRange(i, { from })} />
            <span className="text-muted">لحد</span>
            <NumBox value={r.to} max={count(r.s)} onChange={to => setRange(i, { to })} />
            {(r.from !== 1 || r.to !== count(r.s)) && <button onClick={() => setRange(i, { from: 1, to: count(r.s) })} className="text-xs text-muted hover:text-accent">السورة كلها</button>}
            {cfg.ranges.length > 1 && <button onClick={() => update({ ranges: cfg.ranges.filter((_, j) => j !== i) })} className="mr-auto px-2 text-muted hover:text-[#e0626f]" aria-label="شيل السورة">✕</button>}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button onClick={() => { const s = Math.min(114, (cfg.ranges.at(-1)?.s ?? 0) + 1); update({ ranges: [...cfg.ranges, { s, from: 1, to: count(s) }] }) }}
            className="rounded-lg border border-dashed border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent/50 hover:text-accent">+ سورة كمان</button>
          <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-xs" role="radiogroup" aria-label="طريقة الأسئلة">
            <button role="radio" aria-checked={cfg.mode === 'seq'} onClick={() => update({ mode: 'seq' })} className={seg(cfg.mode === 'seq')} title="بعد ما تكشف الآية، تكمّل على اللي بعدها في نفس السورة">تسلسل</button>
            <button role="radio" aria-checked={cfg.mode === 'rand'} onClick={() => update({ mode: 'rand' })} className={seg(cfg.mode === 'rand')} title="كل مرة آية عشوائية جديدة من اللي اخترته">عشوائي كل مرة</button>
          </div>
          <span className="text-[11px] text-muted">{toArabicDigits(poolSize)} آية ممكن تتسأل فيها</span>
          <button onClick={() => { setNote(''); pickRandom() }} disabled={!poolSize}
            className="mr-auto rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40">{cur ? 'ابدأ من جديد' : 'ابدأ'}</button>
        </div>
      </div>

      <div className="p-5">
        {note && <p className="mb-3 text-xs text-[#e3a948]">{note}</p>}
        {!cur ? <p className="text-sm text-muted">اختار السور والآيات، وطريقة الأسئلة، ودوس ابدأ.</p> : (
          <>
            <div className="mb-1 flex items-center justify-between text-xs text-muted">
              <span>سورة {surahs[cur.verse.s - 1]?.name} – آية {toArabicDigits(cur.verse.a)} · إيه اللي بعدها؟</span>
              {cfg.mode === 'seq' && chain > 0 && <span>مكمّل {toArabicDigits(chain)} آية ورا بعض</span>}
            </div>
            <p className="font-quran text-2xl leading-[2.1]">{verseText(cur.verse)}</p>
            {/* the answer's space is reserved (rendered invisible) so nothing moves when it appears */}
            <div className="relative mt-3 rounded-xl border border-dashed border-line p-4">
              <p className={`font-quran text-2xl leading-[2.1] ${shown ? 'fade-in' : 'invisible'}`} aria-hidden={!shown}>{verseText(cur.next)}</p>
              {!shown && <button onClick={() => setShown(true)} className="absolute inset-0 grid place-items-center text-sm text-muted transition hover:text-accent">سمّع الآية اللي بعدها، وبعدين اكشفها</button>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button autoFocus onClick={() => (shown ? advance() : setShown(true))} className="min-w-44 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90">
                {!shown ? 'اضغط لإظهار الآية' : cfg.mode === 'seq' ? 'كمّل على اللي بعدها' : 'آية تانية'} <kbd className="mr-1 text-[10px] opacity-70">␣</kbd>
              </button>
              <button onClick={() => onOpenVerse(cur.next.s, cur.next.a, cur.next.p)} className={`mr-auto text-xs text-muted hover:text-accent ${shown ? '' : 'invisible'}`}>افتحها في المصحف</button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
