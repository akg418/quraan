import { useEffect, useMemo, useState } from 'react'
import { HIZB, JUZ, SURAHS, toArabicDigits, versesWord as verses } from '../api'
import { CFG_KEY, loadCfg, ls, type Seg } from '../recitePool'
import { askRandom, canAsk, clearPast, endDrill, findAgain, reciteFrom, sayVerse, startDrill, usePast, useVoice, voicePool } from '../voice/voice'
import { CheckIcon, CloseIcon, SvgIcon } from './Icons'
import { NumBox } from './NumBox'
import Select from './Select'
import { useBack } from '../back'

// The test by voice: choose what to be tested on, be given a random verse (or say one), and go on from it.
export const SHUFFLE = 'M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5'
const WANT = 'voice.want'
const ar = toArabicDigits
const name = (s: number) => SURAHS[s - 1]?.name ?? ''
const count = (s: number) => SURAHS[s - 1]?.versesCount ?? 1
const KINDS: [Seg['kind'], string][] = [['surah', 'سور'], ['juz', 'أجزاء'], ['hizb', 'أحزاب']]
const surahOpts = SURAHS.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: verses(s.versesCount) }))
const divOpts = (list: typeof JUZ, word: string) => list.map(d => ({ value: d.number, text: `${word} ${d.number} ${name(d.first.s)}`, label: `${word} ${ar(d.number)}`, hint: <span className="font-quran">{name(d.first.s)} {ar(d.first.a)}</span> }))
const juzOpts = divOpts(JUZ, 'الجزء'), hizbOpts = divOpts(HIZB, 'الحزب')
const pill = 'rounded-lg px-2.5 py-1.5 text-xs transition'
const segBox = 'flex rounded-xl border border-line bg-bg/50 p-0.5'

function label(g: Seg) {
  if (g.kind === 'surah') return <>سورة <span className="font-quran text-base">{name(g.s)}</span>{(g.from !== 1 || g.to !== count(g.s)) && <span className="text-muted"> {ar(g.from)}–{ar(g.to)}</span>}</>
  const word = g.kind === 'juz' ? 'الجزء' : 'الحزب'
  return g.from === g.to ? `${word} ${ar(g.from)}` : `${word} ${ar(g.from)}–${ar(g.to)}`
}

export function DrillPanel({ onClose }: { onClose: () => void }) {
  const { status, drill } = useVoice()
  const [tab, setTab] = useState<'scope' | 'past'>('scope')
  const [segs, setSegs] = useState<Seg[]>(() => loadCfg().segs)
  const [want, setWant] = useState<number>(() => ls.get(WANT, 3))
  const [draft, setDraft] = useState<Seg>({ kind: 'surah', s: 78, from: 1, to: count(78) })
  const past = usePast()
  const pool = useMemo(() => voicePool(segs), [segs])
  const size = pool.reduce((n, [lo, hi]) => n + hi - lo + 1, 0), ok = canAsk(pool)
  useEffect(() => ls.set(CFG_KEY, { segs }), [segs])
  useEffect(() => ls.set(WANT, want), [want])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-expanded="true"][aria-haspopup="listbox"]')) { e.stopPropagation(); onClose() } }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [onClose])
  useBack(true, onClose)
  const has = segs.some(g => JSON.stringify(g) === JSON.stringify(draft))
  const opts = draft.kind === 'juz' ? juzOpts : hizbOpts
  const start = (say: boolean) => { startDrill(pool, want, say); onClose() }
  const tabBtn = (t: typeof tab, text: string) => <button role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`${pill} ${tab === t ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:text-ink'}`}>{text}</button>
  return (
    <div className="fade-in border-b border-line p-3 text-sm">
      <div className="mb-2.5 flex items-center gap-1" role="tablist">
        {tabBtn('scope', 'اختبرني')}{tabBtn('past', `ما سمّعته${past.length ? ` (${ar(past.length)})` : ''}`)}
        <span className="mr-auto" />
        {status === 'following' && !drill && <button onClick={() => { findAgain(); onClose() }} className={`${pill} text-muted hover:text-ink sm:hidden`}>موضع آخر</button>}
        <button onClick={onClose} aria-label="إغلاق الاختيارات" className="grid size-8 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink"><CloseIcon /></button>
      </div>
      {tab === 'past' ? (
        <div className="drill-list scroll-thin h-56 overflow-y-auto overscroll-contain rounded-xl border border-line bg-bg/40">
          {!past.length ? <p className="grid h-full place-items-center px-4 text-center text-xs text-muted">ما تسمّعه بصوتك يظهر هنا، آخر ٣٠ مرة.</p> : <>
            {past.map(x => (
              <button key={x.at} onClick={() => { reciteFrom(x); onClose() }} title="سمّع من هنا مرة أخرى" className="flex w-full items-center justify-between gap-3 border-b border-line/60 px-3 py-2 text-right transition hover:bg-accent-soft/50">
                <span className="min-w-0 truncate"><span className="font-quran text-base">{name(x.s)}</span> <span className="text-muted">من آية {ar(x.a)}</span></span>
                <span className="shrink-0 text-[11px] text-muted">{x.n ? verses(x.n) : 'لم تكتمل آية'}{x.m > 0 && <span className="text-[#e0626f]"> · {x.m === 1 ? 'تنبيه' : `${ar(x.m)} تنبيهات`}</span>}</span>
              </button>
            ))}
            <div className="px-3 py-2 text-left"><button onClick={clearPast} className="text-[11px] text-muted hover:text-[#e0626f]">مسح السجل</button></div>
          </>}
        </div>
      ) : (
        <div className="drill-cols grid gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className={segBox} role="radiogroup" aria-label="نوع النطاق">
                {KINDS.map(([k, text]) => <button key={k} role="radio" aria-checked={draft.kind === k} onClick={() => setDraft(k === 'surah' ? { kind: k, s: 78, from: 1, to: count(78) } : { kind: k, from: 30, to: 30 })} className={`${pill} ${draft.kind === k ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{text}</button>)}
              </div>
              {draft.kind === 'surah' ? <>
                <Select up wide className="min-w-28 flex-1" value={draft.s} onChange={s => setDraft({ kind: 'surah', s, from: 1, to: count(s) })} options={surahOpts} />
                <span className="flex items-center gap-1.5 text-xs text-muted">من <NumBox label="من آية" value={draft.from} max={count(draft.s)} onChange={from => setDraft({ ...draft, from, to: Math.max(from, draft.to) })} /> إلى <NumBox label="إلى آية" value={draft.to} max={count(draft.s)} onChange={to => setDraft({ ...draft, to, from: Math.min(to, draft.from) })} /></span>
              </> : <span className="flex min-w-0 flex-1 basis-56 items-center gap-1.5 text-xs text-muted">من
                <Select up wide className="min-w-0 flex-1" value={draft.from} onChange={from => setDraft({ ...draft, from, to: Math.max(from, draft.to) })} options={opts} /> إلى
                <Select up wide className="min-w-0 flex-1" value={draft.to} onChange={to => setDraft({ ...draft, to, from: Math.min(to, draft.from) })} options={opts} /></span>}
              <button disabled={has} onClick={() => setSegs([...segs, draft])} className="rounded-xl border border-accent/50 px-3.5 py-1.5 text-xs font-medium text-accent transition hover:bg-accent-soft disabled:opacity-40">{has ? 'مضاف' : 'أضف'}</button>
            </div>
            <div className="mt-2.5 mb-1 flex justify-between px-1 text-[11px] text-muted"><span>سأختبرك في</span><span>{verses(size)}</span></div>
            <ul className="drill-list scroll-thin h-24 overflow-y-auto overscroll-contain rounded-xl border border-line bg-bg/40" aria-label="ما اخترته">
              {!segs.length && <li className="grid h-full place-items-center text-xs text-muted">أضف سورة أو جزءًا أو حزبًا</li>}
              {segs.map((g, i) => (
                <li key={JSON.stringify(g)} className="flex items-center justify-between border-b border-line/60 py-1 pr-3 pl-1">
                  <span>{label(g)}</span>
                  <button onClick={() => setSegs(segs.filter((_, j) => j !== i))} aria-label="إزالة" className="grid size-7 place-items-center rounded-full text-muted transition hover:text-[#e0626f]"><CloseIcon className="size-3" /></button>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid content-end gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">أكمل بعد الآية</span>
              <div className={segBox} role="radiogroup" aria-label="كم أكمل">
                <button role="radio" aria-checked={!want} onClick={() => setWant(0)} className={`${pill} ${!want ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>براحتي</button>
                <button role="radio" aria-checked={!!want} onClick={() => setWant(w => w || 3)} className={`${pill} ${want ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>عدد آيات</button>
              </div>
              {want > 0 && <NumBox label="عدد الآيات" value={want} max={50} onChange={setWant} />}
            </div>
            {size > 0 && !ok && <p className="text-xs text-[#e3a948]">أضف أكثر من آية، ليكون بعدها ما تكمله.</p>}
            <div className="grid grid-cols-2 gap-2">
              <button disabled={!ok} onClick={() => start(false)} className="flex items-center justify-center gap-1.5 rounded-xl bg-accent py-2.5 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-40"><SvgIcon d={SHUFFLE} className="size-4" />آية عشوائية</button>
              <button disabled={!ok} onClick={() => start(true)} className="rounded-xl border border-line py-2.5 text-sm transition hover:border-accent/50 hover:text-accent disabled:opacity-40">أبدأ بآية أقولها</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

type Asked = Pick<ReturnType<typeof useVoice>, 'drill' | 'said'>
// well under way with the verse asked for: it gives its room back to the page
const underWay = ({ drill: d, said }: Asked) => !!said && !!d?.from && (said.s !== d.from.s || said.a > d.from.a || said.p > 3)
// the test is showing or asking something the reader needs to see
export const drillAsks = (v: Asked) => !!v.drill && !(v.drill.phase === 'going' && (!v.drill.ask || underWay(v)))

// above the bar during a test: the verse to go on from, how far along, and the ways to another
export function DrillStrip() {
  const { drill: d, next, said } = useVoice()
  if (!d) return null
  const done = Math.max(0, d.said - (d.ask ? 0 : 1)), total = d.want
  const begun = underWay({ drill: d, said })
  const small = 'shrink-0 rounded-lg px-2.5 py-1.5 text-xs transition'
  return (
    <div className="border-b border-line px-3.5 py-2">
      {d.phase === 'done' ? <p className="flex items-center gap-1.5 py-1 text-sm text-accent" role="status"><CheckIcon />أحسنت، الآية التالية…</p>
        : d.phase === 'say' ? <p className="py-1 text-sm">قل آية، وأكمل بعدها{total > 0 && ` ${verses(total)}`}</p>
          : d.ask && !begun ? (
            <div key={`${d.ask.s}:${d.ask.a}`} className="fade-in">
              <p className="text-[11px] text-muted">أكمل بعد · سورة <span className="font-quran text-sm">{name(d.ask.s)}</span> {ar(d.ask.a)}</p>
              <p className="drill-ask scroll-thin max-h-28 overflow-y-auto overscroll-contain font-quran text-lg leading-loose">{d.ask.text} <span className="text-accent/80">﴿{ar(d.ask.a)}﴾</span></p>
              {d.from && d.from.s !== d.ask.s && <p className="text-[11px] text-muted">ثم أول سورة <span className="font-quran text-sm">{name(d.from.s)}</span></p>}
            </div>
          ) : d.phase === 'loading' ? <p className="py-1 text-sm text-muted">أختار آية…</p> : null}
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-xs text-muted">{d.phase === 'going' ? (total ? (done ? `${ar(Math.min(done, total))} من ${verses(total)}` : `سمّع ${verses(total)}`) : done ? `سمّعت ${verses(done)}` : next ? 'أكمل براحتك' : '') : ''}</span>
        <button onClick={askRandom} className={`${small} flex items-center gap-1.5 bg-accent-soft text-accent hover:bg-accent/20`}><SvgIcon d={SHUFFLE} className="size-3.5" />آية أخرى</button>
        {d.phase !== 'say' && <button onClick={sayVerse} className={`${small} text-muted hover:text-ink`}>أقول آية</button>}
        <button onClick={endDrill} className={`${small} text-muted hover:text-ink`}>إنهاء الاختبار</button>
      </div>
    </div>
  )
}
