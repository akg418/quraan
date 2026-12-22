import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { normalizeArabic, toArabicDigits, type Hit } from '../api'
import Select, { type Option } from './Select'
import { NumBox } from './NumBox'
import Credit from './Credit'
import TopNav from './TopNav'
import { CloseIcon } from './Icons'
import { replaceUrl } from '../back'

type SimVerse = { s: number; a: number; p: number; words: string[]; diff: number[] | null }
type SimOther = SimVerse & { score: number; same: boolean; vdiff?: number[] }
type SimGroup = { verse: SimVerse; others: SimOther[] }
type SimResult = { groups: SimGroup[] | null; bySurah: number[]; verses: number; pairs: number }
type Tab = 'surah' | 'verse' | 'top'
type V = { s: number; a: number }

const readHash = () => {
  const p = new URLSearchParams(location.hash.split('?')[1] ?? '')
  const [s, a] = (p.get('v') ?? '').split(':').map(Number)
  const verse: V | null = s >= 1 && s <= 114 && a >= 1 ? { s, a } : null
  const tab: Tab = p.get('tab') === 'top' ? 'top' : verse || p.get('tab') === 'verse' ? 'verse' : 'surah'
  return { tab, s: Number(p.get('s')) || 2, verse }
}

// The least similarity (%) to show, kept in this browser. The surah lists hold 60% and up; one verse's, 30%.
const MIN_KEY = 'sim.min', FLOOR = { surah: 60, verse: 30 }
const loadMin = () => { const n = Number(localStorage.getItem(MIN_KEY)); return n >= 30 && n <= 100 ? n : 60 }
const score100 = (o: SimOther) => Math.round(o.score * 100)

// "2:48" · "البقرة 48" → a verse; anything else is searched as verse text
function parseRef(q: string, surahs: Surah[]): V | null {
  const t = normalizeArabic(q).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  const m = t.match(/^(?:سوره\s+)?(.+?)\s*(?:[:،,-]|\s)\s*(?:ايه\s*)?(\d+)$/)
  if (!m) return null
  const name = m[1].trim(), a = Number(m[2])
  const su = /^\d+$/.test(name) ? surahs[Number(name) - 1] : surahs.find(x => normalizeArabic(x.name) === name || normalizeArabic(x.name) === `ال${name}`)
  return su && a >= 1 && a <= su.versesCount ? { s: su.id, a } : null
}

// Pick a verse: by its words or reference, or by surah and number.
function VersePicker({ surahs, value, options, onPick }: { surahs: Surah[]; value: V | null; options: Option<number>[]; onPick: (v: V) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null) // null = nothing searched
  const [failed, setFailed] = useState(false)
  const at = parseRef(q, surahs)
  const isRef = !!at
  useEffect(() => {
    setHits(null); setFailed(false)
    if (isRef || normalizeArabic(q).length < 3) return
    const ctl = new AbortController()
    const t = setTimeout(() => {
      fetch(`/api/search?limit=20&q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal })
        .then(r => (r.ok ? r.json() : { hits: [] })).then(r => setHits(r.hits ?? [])).catch(e => { if (e.name !== 'AbortError') setFailed(true) })
    }, 300)
    return () => { clearTimeout(t); ctl.abort() }
  }, [q, isRef])
  const pick = (v: V) => { setQ(''); onPick(v) }
  const item = 'block w-full rounded-lg px-3 py-2 text-right transition hover:bg-accent-soft'
  const label = (v: V) => <span className="text-xs text-muted"><span className="font-quran text-sm text-accent">{surahs[v.s - 1]?.name}</span> – آية {toArabicDigits(v.a)}</span>
  const open = !!at || !!hits || failed
  return (
    <div className={`${card} mb-4 p-3`}>
      <form onSubmit={e => { e.preventDefault(); const v = at ?? hits?.[0]; if (v) pick({ s: v.s, a: v.a }) }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="اكتب جزءًا من الآية، أو البقرة ٤٨، أو ٢:٤٨" aria-label="ابحث عن آية"
          className="w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-base outline-none placeholder:text-sm placeholder:text-muted/70 focus:border-accent" />
      </form>
      {open && (
        <div className="scroll-thin mt-2 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line bg-bg p-1">
          {at ? <button className={item} onClick={() => pick(at)}>{label(at)}</button>
            : failed ? <p className="p-3 text-center text-sm text-muted">تعذّر البحث، حاول مجددًا.</p>
            : hits?.length ? hits.map(x => (
              <button key={`${x.s}:${x.a}`} className={item} onClick={() => pick({ s: x.s, a: x.a })}>
                {label(x)}
                <span className="line-clamp-2 block font-quran text-lg leading-[2.2]">{x.words.map((w, i) => <span key={i} className={x.segs?.some(g => g.w === i) ? 'text-accent' : ''}>{w} </span>)}</span>
              </button>
            )) : <p className="p-3 text-center text-sm text-muted">لا توجد آية بهذا النص.</p>}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
        أو اختر
        <Select className="w-40" wide value={value?.s ?? 1} onChange={s => onPick({ s, a: 1 })} options={options} />
        آية <NumBox label="رقم الآية" value={value?.a ?? 1} max={surahs[(value?.s ?? 1) - 1]?.versesCount ?? 1} onChange={a => onPick({ s: value?.s ?? 1, a })} />
      </div>
    </div>
  )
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
    <p className="font-quran text-xl leading-[2.4] sm:text-2xl">
      {v.words.map((w, i) => (
        <span key={i}><span className={diff.has(i) ? (tone === 'main' ? 'sim-diff' : 'sim-diff-o') : ''}>{w}</span>{' '}</span>
      ))}
      <span className="text-accent/80">﴿{toArabicDigits(v.a)}﴾</span>
    </p>
  )
}

// Mutashabihat: verses whose wording nearly matches another verse, with the differences marked.
export default function Similar({ surahs, theme, onToggleTheme, onOpenVerse }: {
  surahs: Surah[]
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onHome: () => void
  onOpenVerse: (s: number, a: number, p: number) => void
}) {
  const init = readHash()
  const [tab, setTab] = useState<Tab>(init.tab)
  const [surah, setSurah] = useState(init.s)
  const [verse, setVerse] = useState<V | null>(init.verse)
  const [min, setMinState] = useState(loadMin)
  const setMin = (n: number) => { setMinState(n); try { localStorage.setItem(MIN_KEY, String(n)) } catch { /* blocked */ } }
  const floor = tab === 'verse' ? FLOOR.verse : FLOOR.surah
  const least = tab === 'top' ? 0 : Math.max(min, floor)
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
  const goMark = (m: SimMark) => { if (min > FLOOR.surah) setMin(FLOOR.surah); setJump(vid(m.s, m.a)); if (tab !== 'surah' || surah !== m.s) { setTab('surah'); setSurah(m.s) } }
  useEffect(() => {
    if (!jump || !res) return
    const el = document.getElementById(jump)
    if (!el) return // the surah's verses are still loading; retry when they arrive
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.classList.add('sim-flash'); setTimeout(() => el.classList.remove('sim-flash'), 1600)
    setJump('')
  }, [jump, res])

  useEffect(() => { replaceUrl(tab === 'top' ? '#/similar?tab=top' : tab === 'surah' ? `#/similar?s=${surah}` : verse ? `#/similar?v=${verse.s}:${verse.a}` : '#/similar?tab=verse') }, [tab, surah, verse])
  useEffect(() => {
    const ctl = new AbortController()
    setRes(null); setErr('')
    if (tab === 'verse') {
      if (verse) fetch(`/api/similar-verse?s=${verse.s}&a=${verse.a}`, { signal: ctl.signal })
        .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
        .then((g: SimGroup) => setRes({ groups: [g], bySurah: [], verses: 0, pairs: 0 }))
        .catch(e => { if (e.name !== 'AbortError') setErr('تعذّر التحميل') })
      return () => ctl.abort()
    }
    fetch(tab === 'top' ? '/api/similar?top=150' : `/api/similar?scope=surah:${surah}`, { signal: ctl.signal })
      .then(r => r.json()).then(setRes).catch(e => { if (e.name !== 'AbortError') setErr('تعذّر التحميل') })
    return () => ctl.abort()
  }, [tab, surah, verse])

  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const ref = (v: SimVerse) => (
    <button onClick={() => onOpenVerse(v.s, v.a, v.p)} className="group inline-flex items-center gap-1 text-xs text-muted transition hover:text-accent" title="افتح في المصحف">
      <span className="font-quran text-base text-ink/90 group-hover:text-accent">سورة {name(v.s)}</span> – آية {toArabicDigits(v.a)} · ص {toArabicDigits(v.p)}
      <svg viewBox="0 0 24 24" className="size-3.5 opacity-0 transition group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
    </button>
  )
  const pct = (x: number) => `${toArabicDigits(Math.round(x * 100))}٪`
  // only look-alikes at or above the chosen percentage, and only their differences marked on the verse
  const groups = (res?.groups ?? []).map(g => {
    const others = g.others.filter(o => score100(o) >= least)
    const diff = others.every(o => o.vdiff) ? [...new Set(others.flatMap(o => o.vdiff!))] : g.verse.diff
    return { verse: { ...g.verse, diff }, others }
  }).filter(g => g.others.length || tab === 'verse')
  const surahOpts = surahs.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: res?.bySurah?.[s.id] ? `${toArabicDigits(res.bySurah[s.id])} آية` : toArabicDigits(s.id) }))

  return (
    <div ref={scroller} onScroll={e => setShowTop(e.currentTarget.scrollTop > 600)} className="scroll-thin h-full overflow-y-auto">{/* body doesn't scroll (reader layout); pages scroll themselves */}
      <div className="mx-auto max-w-4xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />

        <div className={`${card} mb-4 p-4 text-sm leading-relaxed text-ink/85`}>
          آيات متقاربة في ألفاظها، وهي من أكثر ما يُلتبس على الحافظ. الكلمات الملوّنة تمثّل <span className="sim-diff">مواضع الاختلاف</span> في الآية، و<span className="sim-diff-o">مقابلها</span> في الآية المشابهة.
          {!!res?.verses && <span className="text-muted"> في القرآن الكريم {toArabicDigits(res.verses)} آية لها متشابهات ({toArabicDigits(res.pairs)} زوجًا).</span>}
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
                <button onClick={() => toggleMark(m)} className="grid size-6 place-items-center rounded-full pl-1 text-muted hover:text-ink" aria-label="إزالة العلامة"><CloseIcon className="size-3" /></button>
              </span>
            ))}
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-sm">
            <button onClick={() => setTab('surah')} className={`rounded-lg px-3 py-1.5 ${tab === 'surah' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>حسب السورة</button>
            <button onClick={() => setTab('verse')} className={`rounded-lg px-3 py-1.5 ${tab === 'verse' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>ابحث بآية</button>
            <button onClick={() => setTab('top')} className={`rounded-lg px-3 py-1.5 ${tab === 'top' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>الأشد تشابهًا</button>
          </div>
          {tab === 'surah' && <Select className="w-56" wide value={surah} onChange={setSurah} options={surahOpts} />}
          {tab === 'surah' && res && <span className="text-xs text-muted">{toArabicDigits(groups.length)} آية في سورة {name(surah)} لها متشابهات</span>}
        </div>

        {tab === 'verse' && <VersePicker surahs={surahs} value={verse} options={surahOpts} onPick={setVerse} />}
        {tab !== 'top' && (
          <label className={`${card} mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm`}>
            <span>نسبة التشابه: <b className="font-medium text-accent tabular-nums">{least === 100 ? 'المكررة بنصها فقط' : `${toArabicDigits(least)}٪ فأكثر`}</b></span>
            <input type="range" min={floor} max={100} step={5} value={least} onChange={e => setMin(Number(e.target.value))} aria-label="أقل نسبة تشابه" className="page-range h-6 min-w-40 flex-1" />
          </label>
        )}

        {err && <div className={`${card} p-6 text-center text-sm text-muted`}>{err}</div>}
        {tab === 'verse' && !verse && <div className={`${card} p-6 text-center text-sm text-muted`}>اختر آية لعرض الآيات المتشابهة معها ونسبة تشابه كل منها.</div>}
        {!res && !err && (tab !== 'verse' || verse) && <div className={`${card} p-6 text-center text-sm text-muted`}>جارٍ التحميل…</div>}
        {res && groups.length === 0 && <div className={`${card} p-6 text-center text-sm text-muted`}>{least > floor ? 'لا توجد آيات بهذه النسبة. قلّل نسبة التشابه لعرض المزيد.' : 'لا توجد آيات متشابهة في هذه السورة.'}</div>}

        <div className="space-y-4">
          {groups.map(g => (
            <article key={`${g.verse.s}:${g.verse.a}:${g.others[0]?.s}:${g.others[0]?.a}`} id={vid(g.verse.s, g.verse.a)}
              className={`${card} scroll-mt-4 transition ${isMarked(g.verse) ? 'border-accent/60' : ''}`}>
              <div className="p-4 pb-3">
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  {ref(g.verse)}
                  <button onClick={() => toggleMark(g.verse)} title={isMarked(g.verse) ? 'إزالة العلامة' : 'علامة: توقّفت هنا'} aria-pressed={isMarked(g.verse)}
                    className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] transition ${isMarked(g.verse) ? 'text-accent' : 'text-muted hover:text-ink'}`}>
                    <svg viewBox="0 0 24 24" className="size-4" fill={isMarked(g.verse) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
                    {isMarked(g.verse) ? 'توقّفت هنا' : ''}
                  </button>
                </div>
                <Text v={g.verse} tone="main" />
              </div>
              <div className="space-y-3 border-t border-line bg-bg/40 p-4 pt-3">
                {tab === 'verse' && <p className="text-xs text-muted">{g.others.length ? `عدد الآيات المتشابهة: ${toArabicDigits(g.others.length)}` : least > floor ? 'لا توجد آيات بهذه النسبة. قلّل نسبة التشابه لعرض المزيد.' : 'لا توجد آيات متشابهة مع هذه الآية.'}</p>}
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
