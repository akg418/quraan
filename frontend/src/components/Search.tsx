import { useEffect, useMemo, useRef, useState } from 'react'
import SearchGuide, { type GuideAction } from './SearchGuide'
import Select from './Select'
import type { CountResult, Division, SearchResult, Seg, Stats, Surah, Variant } from '../api'
import { countText, fetchStats, formatTook, searchText, suggest, toArabicDigits } from '../api'
import SurahChart from './SurahChart'
import Credit from './Credit'

type Tab = 'words' | 'count' | 'stats' | 'guide'
type Props = {
  surahs: Surah[]
  juz: Division[]
  hizb: Division[]
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onHome: () => void
  onOpenVerse: (s: number, a: number, p: number) => void
}

const LETTERS = 'ا ب ت ث ج ح خ د ذ ر ز س ش ص ض ط ظ ع غ ف ق ك ل م ن ه و ي ء ة ى أ إ آ ؤ ئ ٱ'.split(' ')
const TEXT_EXAMPLES: { q: string; d: string }[] = [
  { q: 'موسى', d: 'تشمل وموسى ولموسى' },
  { q: 'واه', d: 'حروف داخل الكلمات (فسواها)' },
  { q: 'وإذ أخذنا ميثاقكم', d: 'حروف وكلمات بالترتيب' },
  { q: 'ون', d: 'أي موضع فيه الحرفان' },
  { q: ' وال', d: 'مسافة قبلها = بداية كلمة' },
  { q: 'رحيم ', d: 'مسافة بعدها = نهاية كلمة' },
]
const ROOT_EXAMPLES: { q: string; d: string }[] = [
  { q: 'رحم', d: 'رحيم، رحمة، يرحم، أرحام…' },
  { q: 'كتب', d: 'كتاب، كتبنا، مكتوب…' },
  { q: 'صبر', d: 'الصبر، صابرين، اصبروا…' },
  { q: 'رحم غفر', d: 'جذران في نفس الآية' },
  { q: 'علم', d: 'أحد أكثر الجذور' },
  { q: 'نور ظلم', d: 'النور والظلمات معًا' },
]
const EXAMPLES: { q: string; d: string }[] = [
  { q: 'الله', d: 'تحتوي على' },
  { q: 'الصلاة الزكاة', d: 'كلمتان في نفس الآية' },
  { q: '"إن الله"', d: 'عبارة متتالية' },
  { q: 'رحم*', d: 'تبدأ بـ' },
  { q: '*ون', d: 'تنتهي بـ' },
  { q: '*كتب*', d: 'تحتوي على' },
  { q: 'جنة|جنات', d: 'إحداهما' },
  { q: 'موسى -فرعون', d: 'مع استبعاد' },
  { q: 'صبر~', d: 'إملاء تقريبي' },
  { q: 'جذر:رحم جذر:غفر', d: 'بالجذر داخل الاستعلام' },
  { q: 'أصل:رحمة', d: 'كل صيغ كلمة واحدة' },
]
const KIND: Record<string, string> = { root: 'جذر', lemma: 'أصل الكلمة', text: 'حروف متتالية', word: 'كلمة كاملة', prefix: 'تبدأ بـ', suffix: 'تنتهي بـ', contains: 'داخل الكلمات', fuzzy: 'تقريبي', phrase: 'عبارة', or: 'أيٌّ منها' }

function readHash() {
  const p = new URLSearchParams(location.hash.split('?')[1] ?? '')
  return { tab: (p.get('tab') as Tab) || 'words', q: p.get('q') ?? '', scope: p.get('scope') ?? '' }
}

const card = 'rounded-2xl border border-line bg-bg-2/70'
const chip = 'rounded-full border border-line bg-bg-2/70 px-3 py-1 text-xs transition hover:border-accent/60 hover:bg-accent-soft'

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={`${card} px-4 py-3`}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
    </div>
  )
}

const NEAR = [{ value: 0, label: 'في أي مكان من الآية' }, ...[1, 2, 3, 5, 8, 10].map(n => ({ value: n, label: `متقاربة خلال ${toArabicDigits(n)} كلمات` }))]

function ScopePicker({ value, onChange, surahs, juz, hizb }: { value: string; onChange: (v: string) => void; surahs: Surah[]; juz: Division[]; hizb: Division[] }) {
  const [kind, num] = value ? value.split(':') : ['all', '']
  const kinds = [{ value: 'all', label: 'القرآن كله' }, { value: 'surah', label: 'سورة' }, { value: 'juz', label: 'جزء' }, { value: 'hizb', label: 'حزب' }]
  return (
    <div className="flex items-center gap-2">
      <Select value={kind} options={kinds} onChange={k => onChange(k === 'all' ? '' : `${k}:1`)} />
      {kind === 'surah' && (
        <Select className="w-44" wide value={num} onChange={v => onChange(`surah:${v}`)}
          options={surahs.map(s => ({ value: String(s.id), text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: toArabicDigits(s.id) }))} />
      )}
      {(kind === 'juz' || kind === 'hizb') && (
        <Select value={num} onChange={v => onChange(`${kind}:${v}`)}
          options={(kind === 'juz' ? juz : hizb).map(d => ({ value: String(d.number), label: `${kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(d.number)}` }))} />
      )}
    </div>
  )
}

// Colour only the matched letters: split each word into plain / highlighted runs (by code point).
function Word({ w, segs }: { w: string; segs?: Seg[] }) {
  if (!segs?.length) return <>{w}</>
  const chars = Array.from(w)
  const out: React.ReactNode[] = []
  let at = 0
  segs.forEach((g, i) => {
    if (g.from > at) out.push(chars.slice(at, g.from).join(''))
    out.push(<span key={i} className="text-accent [text-shadow:0_0_14px_var(--accent-soft)]">{chars.slice(g.from, g.to).join('')}</span>)
    at = g.to
  })
  if (at < chars.length) out.push(chars.slice(at).join(''))
  return <>{out}</>
}

function Verse({ words, hl, segs, s, a, p, n, surahs, onOpen, badge }: {
  words: string[]; hl?: number[] | null; segs?: Seg[] | null; s: number; a: number; p: number; n?: number; surahs: Surah[]
  onOpen: (s: number, a: number, p: number) => void; badge?: string
}) {
  const set = new Set(hl ?? [])
  const byWord = new Map<number, Seg[]>()
  for (const g of segs ?? []) byWord.set(g.w, [...(byWord.get(g.w) ?? []), g])
  const name = surahs.find(x => x.id === s)?.name
  return (
    <button onClick={() => onOpen(s, a, p)} className={`${card} group block w-full p-4 text-right transition hover:border-accent/50`}>
      <div className="mb-2 flex items-center justify-between text-xs text-muted">
        <span><span className="font-quran text-base text-ink/90">سورة {name}</span> – آية {toArabicDigits(a)}</span>
        <span className="flex items-center gap-2">
          {badge && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">{badge}</span>}
          <span>ص {toArabicDigits(p)}</span>
          <svg viewBox="0 0 24 24" className="size-4 opacity-0 transition group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
        </span>
      </div>
      <p className="font-quran text-xl leading-[2.1] text-ink sm:text-2xl">
        {words.map((w, i) => (
          <span key={i}>
            {byWord.size ? <Word w={w} segs={byWord.get(i)} /> : <span className={set.has(i) ? 'text-accent' : ''}>{w}</span>}{' '}
          </span>
        ))}
        <span className="text-accent/80">﴿{toArabicDigits(a)}﴾</span>
      </p>
      {n !== undefined && n > 1 && !badge && <div className="mt-1 text-[11px] text-muted">{toArabicDigits(n)} مرات في هذه الآية</div>}
    </button>
  )
}

export default function Search({ surahs, juz, hizb, theme, onToggleTheme, onHome, onOpenVerse }: Props) {
  const init = readHash()
  const [tab, setTab] = useState<Tab>(init.tab)
  const [scope, setScope] = useState(init.scope)

  // follow external hash changes (links into the search page)
  useEffect(() => {
    const on = () => {
      if (!location.hash.startsWith('#/search')) return // leaving the search page (e.g. opening a verse)
      const h = readHash()
      setTab(h.tab)
      setScope(h.scope)
      if (h.tab === 'words') setWq(h.q)
      if (h.tab === 'count') setCq(h.q)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  useEffect(() => {
    if (!location.hash.startsWith('#/search')) return // never pull the user back after navigating away
    const q = tab === 'words' ? wq : tab === 'count' ? cq : ''
    const p = new URLSearchParams()
    p.set('tab', tab)
    if (q) p.set('q', q)
    if (scope) p.set('scope', scope)
    if (tab === 'words' && mode !== 'text') p.set('mode', mode)
    history.replaceState(null, '', `#/search?${p.toString()}`)
  })

  // ---------- words ----------
  const [wq, setWq] = useState(init.tab === 'words' ? init.q : '')
  const [mode, setMode] = useState<'text' | 'words' | 'root'>(() => { const m = new URLSearchParams(location.hash.split('?')[1] ?? '').get('mode'); return m === 'words' || m === 'root' ? m : 'text' })
  const [whole, setWhole] = useState(false)
  // word forms the user removed from the count (kept with their last count so they can be restored)
  // forms unchecked per search term (t = the term they belong to), kept with their last count so they stay listed
  const [excluded, setExcluded] = useState<(Variant & { t: string })[]>([])
  useEffect(() => setExcluded([]), [wq, mode])
  const ex = [...new Set(excluded.map(v => v.w))].join(',')
  const [exact, setExact] = useState(false)
  const [near, setNear] = useState(0)
  const [res, setRes] = useState<SearchResult | null>(null)
  const [err, setErr] = useState('')
  const [distMode, setDistMode] = useState<'verses' | 'occ'>('occ')
  const [loadingMore, setLoadingMore] = useState(false)
  const [sugs, setSugs] = useState<Variant[]>([])
  const [sugOpen, setSugOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // root mode = words mode where every token is a root
  const params = (extra: { offset?: number; limit?: number }) =>
    mode === 'text' ? { q: wq, scope, ex, ...extra }
      : mode === 'root' ? { q: wq.trim().split(/\s+/).map(t => (t.startsWith('-') ? `-جذر:${t.slice(1)}` : `جذر:${t}`)).join(' '), mode: 'words' as const, scope, near, ex, ...extra }
        : { q: wq, mode: 'words' as const, scope, exact, whole, near, ex, ...extra }
  useEffect(() => {
    if (tab !== 'words') return
    if (!wq.trim()) { setRes(null); setErr(''); return }
    const ac = new AbortController()
    const t = setTimeout(() => {
      searchText(params({ limit: 30 }), ac.signal)
        .then(r => { setRes(r); setErr('') })
        .catch(e => { if (e.name !== 'AbortError') { setErr(e.message); setRes(null) } })
    }, 160)
    return () => { clearTimeout(t); ac.abort() }
  }, [wq, scope, exact, near, tab, mode, whole, ex])

  // suggestions for the word being typed
  const lastTok = wq.split(/\s+/).pop() ?? ''
  useEffect(() => {
    const t = lastTok.replace(/^[-"]/, '')
    if (mode === 'text' || (mode === 'words' && t.length < 2) || t.length < 1 || /[*~|"]/.test(t)) { setSugs([]); return }
    const ac = new AbortController()
    suggest(t, ac.signal, mode === 'root' ? 'root' : undefined).then(s => setSugs((s ?? []).filter(x => !(s?.length === 1 && x.w === t)))).catch(() => {})
    return () => ac.abort()
  }, [lastTok, mode])
  const applySug = (w: string) => {
    const parts = wq.split(/(\s+)/)
    const lead = (parts[parts.length - 1].match(/^[-"]/) ?? [''])[0]
    parts[parts.length - 1] = lead + w
    setWq(parts.join('') + ' ')
    setSugOpen(false)
    inputRef.current?.focus()
  }

  const more = () => {
    if (!res) return
    setLoadingMore(true)
    searchText(params({ offset: res.hits?.length ?? 0, limit: 30 }))
      .then(r => setRes({ ...res, hits: [...(res.hits ?? []), ...(r.hits ?? [])] }))
      .finally(() => setLoadingMore(false))
  }

  // ---------- count ----------
  const [cq, setCq] = useState(init.tab === 'count' ? init.q : '')
  const [script, setScript] = useState<'u' | 'i'>('u')
  const [fold, setFold] = useState(false)
  const [csort, setCsort] = useState<'' | 'count'>('')

  const scroller = useRef<HTMLDivElement>(null)
  // run an example from the guide tab: set the tab, mode, options and query exactly as described
  const runGuide = (x: GuideAction) => {
    setScope(x.scope ?? '')
    if (x.tab === 'words') { setMode(x.mode); setWhole(!!x.whole); setExact(!!x.exact); setNear(x.near ?? 0); setWq(x.q) }
    if (x.tab === 'count') { setScript(x.script ?? 'u'); setFold(!!x.fold); setCsort(x.sort ?? ''); setCq(x.q) }
    setTab(x.tab)
    scroller.current?.scrollTo({ top: 0, behavior: 'smooth' }) // the page scrolls in its own container, not the window
  }
  const [cres, setCres] = useState<CountResult | null>(null)
  const [cerr, setCerr] = useState('')
  useEffect(() => {
    if (tab !== 'count') return
    if (!cq.trim()) { setCres(null); setCerr(''); return }
    const ac = new AbortController()
    const t = setTimeout(() => {
      countText({ q: cq, script, fold, scope, sort: csort, limit: 30 }, ac.signal)
        .then(r => { setCres(r); setCerr('') })
        .catch(e => { if (e.name !== 'AbortError') { setCerr(e.message); setCres(null) } })
    }, 160)
    return () => { clearTimeout(t); ac.abort() }
  }, [cq, script, fold, scope, csort, tab])
  const cmore = () => {
    if (!cres) return
    countText({ q: cq, script, fold, scope, sort: csort, offset: cres.hits?.length ?? 0, limit: 30 })
      .then(r => setCres({ ...cres, hits: [...(cres.hits ?? []), ...(r.hits ?? [])] }))
  }

  // ---------- stats ----------
  const [stats, setStats] = useState<Stats | null>(null)
  useEffect(() => {
    if (tab !== 'stats') return
    const ac = new AbortController()
    fetchStats(scope, ac.signal).then(setStats).catch(() => {})
    return () => ac.abort()
  }, [tab, scope])

  const scopeLabel = useMemo(() => {
    if (!scope) return 'القرآن كله'
    const [k, v] = scope.split(':')
    if (k === 'surah') return `سورة ${surahs.find(s => s.id === +v)?.name ?? ''}`
    return `${k === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(v)}`
  }, [scope, surahs])

  const positive = res?.terms.filter(t => !t.neg) ?? []
  const input = 'w-full rounded-2xl border border-line bg-bg-2/80 py-3.5 pr-12 pl-4 text-lg shadow-lg shadow-black/10 outline-none backdrop-blur transition placeholder:text-muted placeholder:text-base focus:border-accent'
  const toggle = (on: boolean) => `rounded-xl border px-3 py-2 text-sm transition ${on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-bg-2 text-muted hover:text-ink'}`

  return (
    <div ref={scroller} className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 pb-20 sm:px-8">
        {/* top bar */}
        <div className="flex h-16 items-center justify-between">
          <button onClick={onHome} className="flex items-center gap-2 rounded-full px-2 py-1.5 text-sm text-muted transition hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>
            الفهرس
          </button>
          <h1 className="font-semibold">البحث في القرآن</h1>
          <button onClick={onToggleTheme} aria-label="تبديل الوضع" className="grid size-10 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d={theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} />
            </svg>
          </button>
        </div>

        {/* tabs */}
        <div className="mt-2 mb-5 grid grid-cols-4 rounded-2xl bg-bg-2 p-1 text-sm">
          {([['words', 'بحث الكلمات', 'الكلمات'], ['count', 'عدّ الحروف والنصوص', 'عدّ الحروف'], ['stats', 'إحصائيات', 'إحصائيات'], ['guide', 'دليل الاستخدام', 'الدليل']] as const).map(([k, l, short]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`rounded-xl py-2 transition ${tab === k ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:text-ink'}`}>
              <span className="hidden sm:inline">{l}</span><span className="sm:hidden">{short}</span>
            </button>
          ))}
        </div>

        {tab === 'guide' && <SearchGuide run={runGuide} />}

        {/* ================= words ================= */}
        {tab === 'words' && (
          <>
            <div className="relative">
              <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 right-4 z-10 size-5 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
              <input ref={inputRef} value={wq} autoFocus
                onChange={e => { setWq(e.target.value); setSugOpen(true) }}
                onFocus={() => setSugOpen(true)} onBlur={() => setTimeout(() => setSugOpen(false), 150)}
                onKeyDown={e => { if (e.key === 'Tab' && sugs[0] && sugOpen) { e.preventDefault(); applySug(sugs[0].w) } }}
                placeholder={mode === 'root' ? 'اكتب الجذر… مثال: رحم، كتب، صبر' : mode === 'text' ? 'اكتب حروفًا أو كلمات بالترتيب… مثال: واه، وإذ أخذنا ميثاقكم' : 'كلمات في نفس الآية… مثال: الصلاة الزكاة، رحم*، موسى -فرعون'} className={input} />
              {sugOpen && sugs.length > 0 && (
                <div className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-2xl border border-line bg-bg-2 shadow-2xl">
                  {sugs.map(s => (
                    <button key={s.w} onMouseDown={e => e.preventDefault()} onClick={() => applySug(s.w)}
                      className="flex w-full items-center justify-between px-4 py-2 text-right transition hover:bg-accent-soft">
                      <span className="font-quran text-lg">{s.w}</span>
                      <span className="text-xs text-muted tabular-nums">{toArabicDigits(s.n)} مرة</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl border border-line bg-bg-2 p-0.5 text-sm">
                <button onClick={() => setMode('text')} className={`rounded-lg px-3 py-1.5 ${mode === 'text' ? 'bg-accent-soft text-accent' : 'text-muted'}`} title="الحروف بنفس الترتيب بالضبط، داخل الكلمات وعبرها">نص متتالي</button>
                <button onClick={() => setMode('words')} className={`rounded-lg px-3 py-1.5 ${mode === 'words' ? 'bg-accent-soft text-accent' : 'text-muted'}`} title="كل كلمة في أي مكان من نفس الآية">كلمات في نفس الآية</button>
                <button onClick={() => setMode('root')} className={`rounded-lg px-3 py-1.5 ${mode === 'root' ? 'bg-accent-soft text-accent' : 'text-muted'}`} title="كل الكلمات المشتقة من الجذر">الجذر</button>
              </div>
              <ScopePicker value={scope} onChange={setScope} surahs={surahs} juz={juz} hizb={hizb} />
              {mode === 'root' && (
                <Select value={near} onChange={setNear} options={NEAR} />
              )}
              {mode === 'words' && (
                <>
                  <button className={toggle(whole)} onClick={() => setWhole(x => !x)} title="لا تطابق داخل كلمات أطول">كلمة كاملة فقط</button>
                  <button className={toggle(exact)} onClick={() => setExact(x => !x)} title="مطابقة التشكيل حرفيًا">مطابقة التشكيل</button>
                  <Select value={near} onChange={setNear} options={NEAR} />
                </>
              )}
            </div>

            {!wq && (
              <div className={`${card} mt-6 p-5`}>
                <h3 className="mb-3 text-sm font-medium">طرق البحث</h3>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(mode === 'text' ? TEXT_EXAMPLES : mode === 'root' ? ROOT_EXAMPLES : EXAMPLES).map(e => (
                    <button key={e.q} onClick={() => setWq(e.q)} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-right transition hover:border-accent/60 hover:bg-accent-soft">
                      <span className="font-quran text-lg" dir="rtl">{e.q}</span>
                      <span className="text-[11px] text-muted">{e.d}</span>
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-muted">
                  {mode === 'root'
                    ? 'اكتب حروف الجذر (مثل: رحم، كتب، قول). يعتمد على التحليل الصرفي لمدونة القرآن العربية (Quranic Arabic Corpus)، ويلوّن الكلمة دون حرف العطف. أكثر من جذر = في نفس الآية، وضع - قبل الجذر لاستبعاده.'
                    : mode === 'text'
                    ? 'يبحث عن الحروف بنفس ترتيبها بالضبط، داخل الكلمات وعبرها، ويلوّن الحروف المطابقة فقط. لا يتأثر بالتشكيل ولا بأشكال الهمزة والألف والتاء المربوطة، ويقبل الإملاء الحديث ورسم المصحف (الصلاة = الصلوة).'
                    : 'المسافة بين الكلمات تعني أنها في نفس الآية بأي ترتيب. كل كلمة تُطابق داخل الكلمات الأطول أيضًا إلا مع «كلمة كاملة فقط».'}
                </p>
              </div>
            )}

            {err && <p className="mt-6 text-center text-sm text-muted">{err === 'empty query' ? '' : err}</p>}

            {res && (
              <div className="fade-in mt-6 space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tile label="عدد مرات الذكر" value={toArabicDigits(res.occurrences)}
                    sub={excluded.length ? `${scopeLabel} – بعد استبعاد ${toArabicDigits(excluded.length)} صيغة` : scopeLabel} />
                  <Tile label={positive.length > 1 ? 'آيات تجمع الكلمات' : 'عدد الآيات'} value={toArabicDigits(res.verses)} />
                  <Tile label="عدد السور" value={toArabicDigits(res.surahs)} />
                  <Tile label="زمن البحث" value={formatTook(res.tookUs)} sub="على الخادم" />
                </div>

                {res.verses === 0 && res.didYouMean && res.didYouMean.length > 0 && (
                  <div className={`${card} p-4 text-sm`}>
                    لا توجد نتائج. هل تقصد:
                    <div className="mt-2 flex flex-wrap gap-2">
                      {res.didYouMean.map(v => <button key={v.w} className={chip} onClick={() => setWq(v.w)}><span className="font-quran text-base">{v.w}</span> <span className="text-muted">{toArabicDigits(v.n)}</span></button>)}
                    </div>
                  </div>
                )}

                {/* per-term breakdown */}
                <div className={`${card} divide-y divide-line`}>
                  {res.terms.map((t, i) => (
                    <div key={i} className="p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`font-quran text-xl ${t.neg ? 'text-muted line-through' : ''}`}>{t.term.replace(/^(جذر|root|أصل|اصل|lemma):=?/, '').replace(/\/.*/, '')}</span>
                          <span className="rounded-full bg-bg px-2 py-0.5 text-[11px] text-muted">{t.neg ? 'مستبعدة' : KIND[t.kind]}</span>
                        </div>
                        <div className="flex gap-4 text-xs text-muted">
                          <span><b className="text-sm text-ink tabular-nums">{toArabicDigits(t.total)}</b> مرة في {scopeLabel}</span>
                          <span><b className="text-sm text-ink tabular-nums">{toArabicDigits(t.verses)}</b> آية</span>
                          {positive.length > 1 && !t.neg && <span><b className="text-sm text-accent tabular-nums">{toArabicDigits(t.inResults)}</b> مرة مع باقي الكلمات</span>}
                        </div>
                      </div>
                      {!t.neg && t.senses && t.senses.length > 1 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          <span className="py-1 text-[11px] text-muted">أكثر من أصل بنفس الحروف، اختر واحدًا:</span>
                          {t.senses.map(v => (
                            <button key={v.w} className={chip} onClick={() => { setMode('words'); setWq(`أصل:=${v.w}`) }} title="اعرض هذا الأصل وحده">
                              <span className="font-quran text-base">{v.w.split('/')[0]}</span>{v.w.includes('/') && <span className="text-[11px] text-muted"> جذر {v.w.split('/')[1]}</span>} <span className="text-muted tabular-nums">{toArabicDigits(v.n)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {!t.neg && ((t.variants && t.variants.length > 1) || excluded.some(e => e.t === t.term)) && (() => {
                        // excluded forms stay in place (unchecked) so the list never jumps around
                        const mine = excluded.filter(e => e.t === t.term) // only this term's unchecked forms
                        const all = [...(t.variants ?? []), ...mine.filter(e => !t.variants?.some(v => v.w === e.w))]
                          .sort((x, y) => y.n - x.n || x.w.localeCompare(y.w, 'ar'))
                        const off = (w: string) => mine.some(e => e.w === w)
                        const toggle = (v: Variant) => setExcluded(x => off(v.w) ? x.filter(e => !(e.t === t.term && e.w === v.w)) : [...x, { w: v.w, n: v.n, t: t.term }])
                        return (
                          <div className="mt-3">
                            <div className="mb-2 flex flex-wrap items-center gap-3 text-[11px] text-muted">
                              <span>{t.kind === 'text' ? 'ظهرت في' : t.kind === 'root' || t.kind === 'lemma' ? 'الكلمات المشتقة' : 'الصيغ'} — اختر ما يدخل في العدّ:</span>
                              <button className="text-accent hover:underline disabled:opacity-40 disabled:no-underline" disabled={!mine.length} onClick={() => setExcluded(x => x.filter(e => e.t !== t.term))}>تحديد الكل</button>
                              <button className="text-accent hover:underline disabled:opacity-40 disabled:no-underline" disabled={all.every(v => off(v.w))} onClick={() => setExcluded(x => [...x.filter(e => e.t !== t.term), ...all.map(v => ({ w: v.w, n: v.n, t: t.term }))])}>إلغاء الكل</button>
                              {mine.length > 0 && <span>({toArabicDigits(all.length - all.filter(v => off(v.w)).length)} من {toArabicDigits(all.length)})</span>}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {all.map(v => {
                                const on = !off(v.w)
                                return (
                                  <span key={v.w} className={`group inline-flex items-center rounded-full border transition ${on ? 'border-accent/40 bg-accent-soft/60' : 'border-dashed border-line opacity-60 hover:opacity-90'}`}>
                                    <label className="flex cursor-pointer select-none items-center gap-2 py-1 pr-2.5 pl-1.5 text-xs">
                                      <input type="checkbox" className="peer sr-only" checked={on} onChange={() => toggle(v)} />
                                      <span className={`grid size-4 place-items-center rounded-[5px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-accent/50 ${on ? 'border-accent bg-accent text-bg' : 'border-muted/60'}`}>
                                        {on && <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>}
                                      </span>
                                      <span className={`font-quran text-base ${on ? 'text-ink' : 'text-muted line-through'}`}>{v.w}</span>
                                      <span className="tabular-nums text-muted">{toArabicDigits(v.n)}</span>
                                    </label>
                                    <button onClick={() => { if (mode === 'root') setMode('text'); setWq(v.w) }} title="ابحث عن هذه الصيغة وحدها" aria-label={`ابحث عن ${v.w} وحدها`}
                                      className="ml-1 grid size-5 place-items-center rounded-full text-muted opacity-0 transition group-hover:opacity-100 hover:bg-bg hover:text-ink focus-visible:opacity-100">
                                      <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
                                    </button>
                                  </span>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })()}
                    </div>
                  ))}
                  {positive.length > 1 && (
                    <div className="p-4 text-sm">
                      ذُكرت {positive.map(t => `«${t.term.replace(/^(جذر|root|أصل|اصل|lemma):=?/, '').replace(/\/.*/, '')}»`).join(' و')} معًا {near ? `خلال ${toArabicDigits(near)} كلمات ` : ''}في <b className="text-accent">{toArabicDigits(res.verses)}</b> آية.
                    </div>
                  )}
                </div>

                {res.verses > 0 && (
                  <div className={`${card} p-4`}>
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-medium">التوزيع على السور <span className="text-xs font-normal text-muted">(اضغط على سورة لحصر البحث فيها)</span></h3>
                      <div className="flex rounded-full bg-bg p-0.5 text-xs">
                        <button onClick={() => setDistMode('occ')} className={`rounded-full px-3 py-1 ${distMode === 'occ' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>مرات</button>
                        <button onClick={() => setDistMode('verses')} className={`rounded-full px-3 py-1 ${distMode === 'verses' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>آيات</button>
                      </div>
                    </div>
                    <SurahChart data={distMode === 'occ' ? res.distOcc : res.dist} surahs={surahs} unit={distMode === 'occ' ? 'مرة' : 'آية'} onPick={s => setScope(`surah:${s}`)} />
                  </div>
                )}

                <div className="space-y-3">
                  {res.hits?.map(h => <Verse key={`${h.s}:${h.a}`} {...h} surahs={surahs} onOpen={onOpenVerse} />)}
                </div>
                {res.hits && res.hits.length < res.verses && (
                  <button onClick={more} disabled={loadingMore} className="mx-auto block rounded-full border border-line px-6 py-2 text-sm text-muted transition hover:border-accent hover:text-ink">
                    {loadingMore ? '…' : `عرض المزيد (${toArabicDigits(res.verses - res.hits.length)} آية متبقية)`}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* ================= count ================= */}
        {tab === 'count' && (
          <>
            <div className="relative">
              <input value={cq} onChange={e => setCq(e.target.value)} autoFocus
                placeholder="حرف أو مجموعة حروف أو نص… مثال: ق، الله، ون" className={`${input} pr-4`} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <ScopePicker value={scope} onChange={setScope} surahs={surahs} juz={juz} hizb={hizb} />
              <div className="flex rounded-xl border border-line bg-bg-2 p-0.5 text-sm">
                <button onClick={() => setScript('u')} className={`rounded-lg px-3 py-1.5 ${script === 'u' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>رسم المصحف</button>
                <button onClick={() => setScript('i')} className={`rounded-lg px-3 py-1.5 ${script === 'i' ? 'bg-accent-soft text-accent' : 'text-muted'}`}>الإملاء الحديث</button>
              </div>
              <button className={toggle(fold)} onClick={() => setFold(f => !f)} title="أ إ آ ٱ = ا ، ى = ي ، ة = ه">توحيد أشكال الحروف</button>
              <Select value={csort} onChange={setCsort} options={[{ value: '' as const, label: 'ترتيب المصحف' }, { value: 'count' as const, label: 'الأكثر تكرارًا أولًا' }]} />
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {LETTERS.map(l => (
                <button key={l} onClick={() => setCq(l)} className={`grid size-10 place-items-center rounded-xl border font-quran text-xl transition ${cq === l ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-bg-2/70 hover:border-accent/60'}`}>{l}</button>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              يُحسب كل ظهور للنص حتى داخل الكلمات. ضع مسافة قبل النص لتعني «بداية كلمة» أو بعده لتعني «نهاية كلمة» (مثال: « وال»). عدّ الحروف يعتمد على الرسم المختار، فـ«ٱ» في رسم المصحف حرف مستقل إلا مع توحيد الأشكال.
            </p>
            {cerr && <p className="mt-6 text-center text-sm text-muted">{cerr === 'empty query' ? '' : cerr}</p>}
            {cres && (
              <div className="fade-in mt-6 space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tile label={`عدد مرات «${cres.needle.trim()}»`} value={toArabicDigits(cres.total)} sub={scopeLabel} />
                  <Tile label="في عدد آيات" value={toArabicDigits(cres.verses)} />
                  <Tile label="في عدد سور" value={toArabicDigits(cres.surahs)} />
                  <Tile label="زمن العدّ" value={formatTook(cres.tookUs)} sub={cres.method === 'prefix-sums' ? 'مجاميع تراكمية (Prefix Sums)' : 'مصفوفة اللواحق (Suffix Array)'} />
                </div>
                {cres.total > 0 && (
                  <div className={`${card} p-4`}>
                    <h3 className="mb-3 text-sm font-medium">التوزيع على السور</h3>
                    <SurahChart data={cres.dist} surahs={surahs} unit="مرة" onPick={s => setScope(`surah:${s}`)} />
                  </div>
                )}
                <div className="space-y-3">
                  {cres.hits?.map(h => <Verse key={`${h.s}:${h.a}`} {...h} surahs={surahs} onOpen={onOpenVerse} badge={`${toArabicDigits(h.n)} مرة`} />)}
                </div>
                {cres.hits && cres.hits.length < cres.verses && (
                  <button onClick={cmore} className="mx-auto block rounded-full border border-line px-6 py-2 text-sm text-muted transition hover:border-accent hover:text-ink">
                    عرض المزيد ({toArabicDigits(cres.verses - cres.hits.length)} آية متبقية)
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* ================= stats ================= */}
        {tab === 'stats' && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <ScopePicker value={scope} onChange={setScope} surahs={surahs} juz={juz} hizb={hizb} />
              {stats && <span className="text-xs text-muted">حُسبت في {formatTook(stats.tookUs)}</span>}
            </div>
            {stats && (
              <div className="fade-in mt-5 space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tile label="الآيات" value={toArabicDigits(stats.verses)} sub={scopeLabel} />
                  <Tile label="الكلمات" value={toArabicDigits(stats.words)} />
                  <Tile label="الكلمات المختلفة" value={toArabicDigits(stats.uniqueWords)} />
                  <Tile label="الحروف (رسم المصحف)" value={toArabicDigits(stats.letters)} sub={`${toArabicDigits(stats.roots)} جذرًا مختلفًا`} />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <button className={`${card} p-4 text-right transition hover:border-accent/50`}
                    onClick={() => onOpenVerse(stats.longestVerse.s, stats.longestVerse.a, stats.longestVerse.p)}>
                    <div className="text-xs text-muted">أطول آية</div>
                    <div className="mt-1"><span className="font-quran text-lg">سورة {surahs.find(x => x.id === stats.longestVerse.s)?.name}</span> – آية {toArabicDigits(stats.longestVerse.a)} <span className="text-xs text-muted">({toArabicDigits(stats.longestVerse.w)} كلمة)</span></div>
                  </button>
                  <div className={`${card} p-4 text-right`}>
                    <div className="text-xs text-muted">أطول الكلمات ({toArabicDigits(stats.longestLen)} أحرف بالإملاء الحديث، دون واو أو فاء العطف)</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {stats.longestWords?.map(w => (
                        <button key={w.w} className={chip} onClick={() => { setTab('words'); setMode('text'); setWq(w.w) }}>
                          <span className="font-quran text-base">{w.w}</span> {w.n > 1 && <span className="text-muted">×{toArabicDigits(w.n)}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className={`${card} p-4`}>
                  <h3 className="mb-3 text-sm font-medium">تكرار الحروف <span className="text-xs font-normal text-muted">(اضغط على حرف لعرض مواضعه)</span></h3>
                  <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {stats.letterFreq.map(l => (
                      <button key={l.l} onClick={() => { setTab('count'); setScript('u'); setFold(false); setCq(l.l) }} className="group flex items-center gap-3 text-right">
                        <span className="w-6 text-center font-quran text-xl">{l.l}</span>
                        <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-bg">
                          <span className="absolute inset-y-0 right-0 rounded-full bg-accent transition group-hover:brightness-110" style={{ width: `${(l.n / stats.letterFreq[0].n) * 100}%` }} />
                        </span>
                        <span className="w-16 text-left text-xs tabular-nums text-muted">{toArabicDigits(l.n)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`${card} p-4`}>
                  <h3 className="mb-3 text-sm font-medium">أكثر الجذور تكرارًا <span className="text-xs font-normal text-muted">(اضغط لعرض الكلمات المشتقة)</span></h3>
                  <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {stats.topRoots?.map((w, i) => (
                      <button key={w.w} onClick={() => { setTab('words'); setMode('root'); setWq(w.w) }} className="group flex items-center gap-3 text-right">
                        <span className="w-6 text-[11px] text-muted tabular-nums">{toArabicDigits(i + 1)}</span>
                        <span className="w-16 font-quran text-lg">{w.w}</span>
                        <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-bg">
                          <span className="absolute inset-y-0 right-0 rounded-full bg-accent" style={{ width: `${(w.n / stats.topRoots![0].n) * 100}%` }} />
                        </span>
                        <span className="w-12 text-left text-xs tabular-nums text-muted">{toArabicDigits(w.n)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`${card} p-4`}>
                  <h3 className="mb-3 text-sm font-medium">أكثر الكلمات تكرارًا <span className="text-xs font-normal text-muted">(اضغط للبحث)</span></h3>
                  <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {stats.topWords.map((w, i) => (
                      <button key={w.w} onClick={() => { setTab('words'); setMode('words'); setWhole(true); setWq(w.w) }} className="group flex items-center gap-3 text-right">
                        <span className="w-6 text-[11px] text-muted tabular-nums">{toArabicDigits(i + 1)}</span>
                        <span className="w-24 q-trunc font-quran text-lg">{w.w}</span>
                        <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-bg">
                          <span className="absolute inset-y-0 right-0 rounded-full bg-accent" style={{ width: `${(w.n / stats.topWords[0].n) * 100}%` }} />
                        </span>
                        <span className="w-12 text-left text-xs tabular-nums text-muted">{toArabicDigits(w.n)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
        <Credit />
      </div>
    </div>
  )
}
