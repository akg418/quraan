import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Division, Surah } from '../api'
import { pageOf, toArabicDigits, versesWord } from '../api'
import { pressedByKey } from '../keys'
import Credit from './Credit'
import { NumBox } from './NumBox'
import Select from './Select'
import { listOf, nums } from '../stored'
import TopNav from './TopNav'
import { ScopeRows, newSeg, surahOpts } from './ScopeRows'
import { DueText, EarLine, HowRow, VerseText, VoiceButton, askWord } from './Answering'
import { closeEar, dueAfter, getEar, hush, listenFor, openEar, useEar, verseWords, type Due } from '../voice/answer'
import type { Expected } from '../voice/track'
import { CFG_KEY, inPool, indexOf, loadCfg, ls, poolOf, stepIn, type Cfg, type Ix, type Pool, type Seg } from '../recitePool'

// Recitation drill («أكمل الآية»): the user builds a scope out of segments — each one a run of juz, a run of
// hizb, or an ayah range in one surah — then starts from a random verse or from a verse they pick. We show a
// verse, they recite the one after it, then reveal it. Previous / next / random move through the scope.

type Q = { gi: number; verse: Expected[]; due: Due }
type Hist = { s: number; a: number; p: number }

const HIST_KEY = 'recite.history'
const HIST_MAX = 20
const HOW_KEY = 'recite.how'
type How = { ahead: number; opening: boolean } // how many verses to go on with, and whether their first words are enough
const AHEAD_MAX = 10
const card = 'rounded-2xl border border-line bg-bg-2/70'

export default function Recite({ surahs, juz, hizb, theme, onToggleTheme, onOpenVerse }: {
  surahs: Surah[]; juz: Division[]; hizb: Division[]
  theme: 'dark' | 'light'; onToggleTheme: () => void
  onOpenVerse: (s: number, a: number, p: number) => void
}) {
  const ix = useMemo(() => indexOf(surahs), [surahs])
  const [cfg, setCfg] = useState<Cfg>(loadCfg)
  const [cur, setCur] = useState<Q | null>(null)
  const [shown, setShown] = useState(false)
  const [note, setNote] = useState('')
  const [picking, setPicking] = useState(false)
  const [hist, setHist] = useState<Hist[]>(() => listOf(HIST_KEY, h => nums(h, 's', 'a', 'p')))
  const seq = useRef(0)

  useEffect(() => ls.set(CFG_KEY, cfg), [cfg])
  useEffect(() => ls.set(HIST_KEY, hist), [hist])
  const pool = useMemo(() => poolOf(cfg.segs, ix, surahs, juz, hizb), [cfg.segs, ix, surahs, juz, hizb])
  const poolSize = pool.reduce((n, [lo, hi]) => n + hi - lo + 1, 0)
  const update = (segs: Seg[]) => { setCfg({ segs }); setCur(null); setPicking(false); setNote('') }
  const [how, setHow] = useState<How>(() => { const h = ls.get<Partial<How>>(HOW_KEY, {}); return { ahead: Math.min(AHEAD_MAX, Math.max(1, Number(h?.ahead) || 1)), opening: !!h?.opening } })
  useEffect(() => ls.set(HOW_KEY, how), [how])
  const ear = useEar()
  const [byVoice, setByVoice] = useState(false)

  const load = useCallback(async (g: number): Promise<Q> => {
    const [verse, due] = await Promise.all([verseWords(g), dueAfter(g, Math.min(ix.total - 1, g + how.ahead), how.opening)])
    return { gi: g, verse, due }
  }, [ix, how])
  const show = useCallback(async (g: number) => {
    const my = ++seq.current
    try {
      const q = await load(g)
      if (my !== seq.current) return
      const { s, a, page: p } = q.verse[0]
      setCur(q); setShown(false); setNote('')
      setHist(h => [{ s, a, p }, ...h.filter(x => x.s !== s || x.a !== a)].slice(0, HIST_MAX))
      const n = stepIn(pool, g, 1) // the likely next question loads in the background
      if (n != null) load(n).catch(() => {})
    } catch { if (my === seq.current) setNote('تعذّر التحميل. تأكّد من اتصالك بالإنترنت.') }
  }, [load, pool])
  // asked otherwise: the same verse, with what is now to be said after it
  const asked = useRef(how)
  useEffect(() => { if (asked.current === how) return; asked.current = how; if (cur) show(cur.gi) }, [how, cur, show])

  // by voice: each question is listened to until it is answered or uncovered
  useEffect(() => { if (byVoice && ear.status === 'off') setByVoice(false) }, [byVoice, ear.status])
  const hears = byVoice && ear.status !== 'off' && ear.status !== 'loading'
  useEffect(() => {
    if (!hears || !cur || shown) return
    listenFor(cur.due, () => setShown(true))
    return () => { if (getEar().status === 'listening') hush() }
  }, [hears, cur, shown])
  useEffect(() => closeEar, [])
  const toggleVoice = async () => {
    if (byVoice || ear.status !== 'off') { setByVoice(false); closeEar(); return }
    if (await openEar()) setByVoice(true)
  }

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
    if (g == null) { setNote(dir > 0 ? 'هذه آخر آية في النطاق المحدّد' : 'هذه أول آية في النطاق المحدّد'); return }
    show(g)
  }, [cur, pool, show])
  const atStart = !cur || stepIn(pool, cur.gi, -1) == null
  const atEnd = !cur || stepIn(pool, cur.gi, 1) == null

  // keyboard: Space/Enter reveal then next · ← next · → previous (right-to-left) · R random
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (!cur || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, [role="listbox"], [role="dialog"]')) return
      if (e.key === 'Enter' ? t.closest('a, button, summary') : e.key === ' ' && pressedByKey(t)) return
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!shown) setShown(true); else step(1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(-1) }
      else if (e.key.toLowerCase() === 'r' || e.key === 'ق') random()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [cur, shown, step, random])

  const sname = (s: number) => surahs[s - 1]?.name ?? ''

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />
        <header className="mb-4">
          <h1 className="text-xl font-semibold">تسميع الآيات</h1>
          <p className="mt-1 text-sm text-muted">تُعرض لك آية لتسمّع ما بعدها بصوتك أو في نفسك، ثم تكشفه للتحقّق.</p>
        </header>

        {/* scope: segments of juz / hizb / surah ranges */}
        <section className={`${card} mb-4`}>
          <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 className="font-medium">نطاق التسميع</h2>
            <span className="text-[11px] text-muted">{versesWord(poolSize)}</span>
          </header>
          <ScopeRows segs={cfg.segs} onChange={update} />
          <HowRow ahead={how.ahead} opening={how.opening} max={AHEAD_MAX} onChange={setHow} />
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
            <button onClick={() => update([...cfg.segs, newSeg()])}
              className="rounded-lg border border-dashed border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent/50 hover:text-accent">+ إضافة نطاق</button>
            <span className="mr-auto" />
            <button onClick={() => setPicking(p => !p)} disabled={!poolSize}
              className={`rounded-xl border px-4 py-2 text-sm transition disabled:opacity-40 ${picking ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:border-accent/50'}`}>ابدأ من آية معيّنة</button>
            <button onClick={() => { setPicking(false); random() }} disabled={!poolSize}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40">ابدأ بآية عشوائية</button>
          </div>
          {picking && <StartPicker pool={pool} ix={ix} surahs={surahs} onStart={g => { setPicking(false); show(g) }} />}
        </section>

        {/* the drill */}
        <section className={`${card} mb-4 p-5`}>
          {note && <p className="mb-3 text-xs text-[#e3a948]">{note}</p>}
          {!cur ? <p className="text-sm text-muted">{poolSize ? 'اختر النطاق ثم اضغط «ابدأ».' : 'اختر نطاقًا يحتوي على آيات.'}</p> : (
            <>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted">
                <span>سورة {sname(cur.verse[0].s)} – آية {toArabicDigits(cur.verse[0].a)} · {askWord(cur.due, how.opening)}</span>
                <button onClick={() => onOpenVerse(cur.verse[0].s, cur.verse[0].a, pageOf({ s: cur.verse[0].s, a: cur.verse[0].a, p: cur.verse[0].page }))} className="shrink-0 hover:text-accent">في المصحف</button>
              </div>
              <p key={cur.gi} className="fade-in font-quran text-2xl leading-[2.4]"><VerseText words={cur.verse} /></p>
              {/* the answer's space is reserved (its words are covered) so nothing moves when it appears */}
              <div className={`relative mt-3 rounded-xl border border-dashed p-4 transition-colors ${hears && !shown ? 'border-accent/60' : 'border-line'}`}>
                <div className="font-quran text-2xl leading-[2.4]"><DueText due={cur.due} from={cur.verse[0].s} open={shown} ear={hears ? ear : null} /></div>
                {!shown && !hears && <button autoFocus onClick={() => setShown(true)} className="absolute inset-0 grid place-items-center rounded-xl text-sm text-muted transition hover:bg-accent-soft/40 hover:text-accent">سمّع، ثم اضغط هنا للكشف</button>}
              </div>
              <div className="mt-3 flex min-h-11 flex-wrap items-center gap-2">
                <VoiceButton on={byVoice} loading={ear.status === 'loading'} onClick={toggleVoice} />
                {hears && <EarLine ear={ear} />}
                {hears && !shown && <button onClick={() => setShown(true)} className="mr-auto rounded-xl px-3 py-2 text-sm text-muted transition hover:text-accent">اكشفها</button>}
                {!hears && ear.error && <p className="text-xs text-[#e3a948]" role="alert">{ear.error}</p>}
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
              <span className="font-medium">آخر الآيات التي سمّعتها <span className="text-xs font-normal text-muted">({toArabicDigits(hist.length)})</span></span>
              <svg viewBox="0 0 24 24" className="size-4 text-muted transition group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            </summary>
            <div className="divide-y divide-line/70 border-t border-line">
              {hist.map(h => (
                <button key={`${h.s}:${h.a}`} onClick={() => onOpenVerse(h.s, h.a, pageOf(h))}
                  className="flex w-full items-center justify-between gap-3 px-5 py-2.5 text-right text-sm transition hover:bg-accent-soft/50">
                  <span><span className="font-quran text-base">سورة {sname(h.s)}</span> <span className="text-muted">– آية {toArabicDigits(h.a)}</span></span>
                  <span className="text-[11px] text-muted">ص {toArabicDigits(pageOf(h))}</span>
                </button>
              ))}
              <div className="px-5 py-2 text-left"><button onClick={() => setHist([])} className="text-[11px] text-muted hover:text-[#e0626f]">مسح السجل</button></div>
            </div>
          </details>
        )}
        <Credit />
      </div>
    </div>
  )
}

// pick the starting verse: only surahs that are in the scope, and the ayah must be inside it too
function StartPicker({ pool, ix, surahs, onStart }: {
  pool: Pool; ix: Ix; surahs: Surah[]
  onStart: (g: number) => void
}) {
  const ok = useMemo(() => new Set(surahOpts.filter(o => pool.some(([lo, hi]) => ix.gi(o.value, 1) <= hi && ix.gi(o.value, surahs[o.value - 1].versesCount) >= lo)).map(o => o.value)), [pool, ix, surahs])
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
      <span className={`basis-full text-[11px] ${valid ? 'text-muted' : 'text-[#e0626f]'}`}>{valid ? `الآيات المتاحة في هذه السورة: ${within}` : `هذه الآية خارج النطاق. المتاح: ${within || '—'}`}</span>
    </div>
  )
}
