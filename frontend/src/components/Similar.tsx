import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import Select from './Select'
import Credit from './Credit'

type SimVerse = { s: number; a: number; p: number; words: string[]; diff: number[] | null }
type SimOther = SimVerse & { score: number; same: boolean }
type SimGroup = { verse: SimVerse; others: SimOther[] }
type SimResult = { groups: SimGroup[] | null; bySurah: number[]; verses: number; pairs: number }
type Tab = 'surah' | 'top'

const readHash = () => {
  const p = new URLSearchParams(location.hash.split('?')[1] ?? '')
  return { tab: (p.get('tab') === 'top' ? 'top' : 'surah') as Tab, s: Number(p.get('s')) || 2 }
}
const card = 'rounded-2xl border border-line bg-bg-2/70'

// "I stopped here" marks on verses of this page (several allowed), kept in this browser
type SimMark = { s: number; a: number; at: number }
const MARKS_KEY = 'sim.marks'
const loadMarks = (): SimMark[] => { try { return JSON.parse(localStorage.getItem(MARKS_KEY) ?? '[]') } catch { return [] } }
const vid = (s: number, a: number) => `sim-${s}-${a}`

// One verse with its differing words highlighted.
function Text({ v, tone }: { v: SimVerse; tone: 'main' | 'other' }) {
  const diff = new Set(v.diff ?? [])
  return (
    <p className="font-quran text-xl leading-[2.1] sm:text-2xl">
      {v.words.map((w, i) => (
        <span key={i}><span className={diff.has(i) ? (tone === 'main' ? 'sim-diff' : 'sim-diff-o') : ''}>{w}</span>{' '}</span>
      ))}
      <span className="text-accent/80">﴿{toArabicDigits(v.a)}﴾</span>
    </p>
  )
}

// Mutashabihat: verses whose wording nearly matches another verse, with the differences marked.
export default function Similar({ surahs, theme, onToggleTheme, onHome, onOpenVerse }: {
  surahs: Surah[]
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onHome: () => void
  onOpenVerse: (s: number, a: number, p: number) => void
}) {
  const init = readHash()
  const [tab, setTab] = useState<Tab>(init.tab)
  const [surah, setSurah] = useState(init.s)
  const [res, setRes] = useState<SimResult | null>(null)
  const [err, setErr] = useState('')
  const [marks, setMarks] = useState<SimMark[]>(loadMarks)
  const [jump, setJump] = useState('') // element id to scroll to once the surah loads
  const [showTop, setShowTop] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const isMarked = (v: { s: number; a: number }) => marks.some(m => m.s === v.s && m.a === v.a)
  const toggleMark = (v: { s: number; a: number }) => {
    const next = isMarked(v) ? marks.filter(m => !(m.s === v.s && m.a === v.a)) : [...marks, { s: v.s, a: v.a, at: Date.now() }]
    next.sort((x, y) => x.s - y.s || x.a - y.a)
    setMarks(next)
    try { localStorage.setItem(MARKS_KEY, JSON.stringify(next)) } catch { /* blocked */ }
  }
  const goMark = (m: SimMark) => { setJump(vid(m.s, m.a)); if (tab !== 'surah' || surah !== m.s) { setTab('surah'); setSurah(m.s) } }
  useEffect(() => {
    if (!jump || !res) return
    const el = document.getElementById(jump)
    if (!el) return // the surah's verses are still loading; retry when they arrive
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.classList.add('sim-flash'); setTimeout(() => el.classList.remove('sim-flash'), 1600)
    setJump('')
  }, [jump, res])

  useEffect(() => { history.replaceState(null, '', tab === 'top' ? '#/similar?tab=top' : `#/similar?s=${surah}`) }, [tab, surah])
  useEffect(() => {
    const ctl = new AbortController()
    setRes(null); setErr('')
    fetch(tab === 'top' ? '/api/similar?top=150' : `/api/similar?scope=surah:${surah}`, { signal: ctl.signal })
      .then(r => r.json()).then(setRes).catch(e => { if (e.name !== 'AbortError') setErr('تعذّر التحميل') })
    return () => ctl.abort()
  }, [tab, surah])

  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const ref = (v: SimVerse) => (
    <button onClick={() => onOpenVerse(v.s, v.a, v.p)} className="group inline-flex items-center gap-1 text-xs text-muted transition hover:text-accent" title="افتح في المصحف">
      <span className="font-quran text-base text-ink/90 group-hover:text-accent">سورة {name(v.s)}</span> – آية {toArabicDigits(v.a)} · ص {toArabicDigits(v.p)}
      <svg viewBox="0 0 24 24" className="size-3.5 opacity-0 transition group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
    </button>
  )
  const pct = (x: number) => `${toArabicDigits(Math.round(x * 100))}٪`
  const groups = res?.groups ?? []
  const surahOpts = surahs.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: res?.bySurah?.[s.id] ? `${toArabicDigits(res.bySurah[s.id])} آية` : toArabicDigits(s.id) }))

  return (
    <div ref={scroller} onScroll={e => setShowTop(e.currentTarget.scrollTop > 600)} className="scroll-thin h-full overflow-y-auto">{/* body doesn't scroll (reader layout); pages scroll themselves */}
      <div className="mx-auto max-w-4xl px-4 pb-16">
        <div className="flex h-16 items-center justify-between">
          <button onClick={onHome} className="flex items-center gap-1 rounded-full px-3 py-2 text-sm text-muted transition hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
            الفهرس
          </button>
          <h1 className="font-medium">المتشابهات</h1>
          <button onClick={onToggleTheme} aria-label="تبديل الوضع" className="grid size-10 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d={theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} />
            </svg>
          </button>
        </div>

        <div className={`${card} mb-4 p-4 text-sm leading-relaxed text-ink/85`}>
          آيات ألفاظها متقاربة جدًا، وده من أكتر الحاجات اللي بتلخبط الحافظ. الكلمات الملوّنة هي <span className="sim-diff">مواضع الاختلاف</span> في الآية، و<span className="sim-diff-o">المقابل ليها</span> في الآية الشبيهة.
          {res && <span className="text-muted"> في القرآن كله {toArabicDigits(res.verses)} آية ليها متشابهات ({toArabicDigits(res.pairs)} زوج).</span>}
        </div>

        {marks.length > 0 && (
          <div className={`${card} mb-4 flex flex-wrap items-center gap-2 px-4 py-3`}>
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="currentColor"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
              وقفت عند:
            </span>
            {marks.map(m => (
              <span key={`${m.s}:${m.a}`} className="flex items-center rounded-full border border-accent/40 bg-accent-soft text-xs">
                <button onClick={() => goMark(m)} className="py-1 pr-3 pl-1.5 text-accent hover:underline"><span className="font-quran text-sm">{name(m.s)}</span> {toArabicDigits(m.a)}</button>
                <button onClick={() => toggleMark(m)} className="pl-2.5 pr-1 text-muted hover:text-ink" aria-label="شيل العلامة">✕</button>
              </span>
            ))}
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-sm">
            <button onClick={() => setTab('surah')} className={`rounded-lg px-3 py-1.5 ${tab === 'surah' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>حسب السورة</button>
            <button onClick={() => setTab('top')} className={`rounded-lg px-3 py-1.5 ${tab === 'top' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>الأشد تشابهًا</button>
          </div>
          {tab === 'surah' && <Select className="w-56" wide value={surah} onChange={setSurah} options={surahOpts} />}
          {tab === 'surah' && res && <span className="text-xs text-muted">{toArabicDigits(groups.length)} آية في سورة {name(surah)} ليها متشابهات</span>}
        </div>

        {err && <div className={`${card} p-6 text-center text-sm text-muted`}>{err}</div>}
        {!res && !err && <div className={`${card} p-6 text-center text-sm text-muted`}>جارٍ التحميل…</div>}
        {res && groups.length === 0 && <div className={`${card} p-6 text-center text-sm text-muted`}>مفيش آيات متشابهة في السورة دي.</div>}

        <div className="space-y-4">
          {groups.map(g => (
            <article key={`${g.verse.s}:${g.verse.a}:${g.others[0]?.s}:${g.others[0]?.a}`} id={vid(g.verse.s, g.verse.a)}
              className={`${card} scroll-mt-4 transition ${isMarked(g.verse) ? 'border-accent/60' : ''}`}>
              <div className="p-4 pb-3">
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  {ref(g.verse)}
                  <button onClick={() => toggleMark(g.verse)} title={isMarked(g.verse) ? 'شيل العلامة' : 'علامة: وقفت هنا'} aria-pressed={isMarked(g.verse)}
                    className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] transition ${isMarked(g.verse) ? 'text-accent' : 'text-muted hover:text-ink'}`}>
                    <svg viewBox="0 0 24 24" className="size-4" fill={isMarked(g.verse) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
                    {isMarked(g.verse) ? 'وقفت هنا' : ''}
                  </button>
                </div>
                <Text v={g.verse} tone="main" />
              </div>
              <div className="space-y-3 border-t border-line bg-bg/40 p-4 pt-3">
                {g.others.map(o => (
                  <div key={`${o.s}:${o.a}`}>
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      {ref(o)}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] ${o.same ? 'bg-accent text-bg' : 'bg-accent-soft text-accent'}`}>{o.same ? 'مكررة بنصها' : `تشابه ${pct(o.score)}`}</span>
                    </div>
                    <Text v={o} tone="other" />
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
        <Credit />
      </div>
      <button onClick={() => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="لفوق" title="لفوق"
        className={`fixed bottom-6 left-6 z-30 grid size-11 place-items-center rounded-full border border-accent/40 bg-bg-2/95 text-accent shadow-xl backdrop-blur transition hover:bg-accent hover:text-bg ${showTop ? '' : 'pointer-events-none translate-y-4 opacity-0'}`}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
      </button>
    </div>
  )
}
