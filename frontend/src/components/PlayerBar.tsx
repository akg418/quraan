import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { surahAtPage, toArabicDigits } from '../api'
import type { VRef } from '../player'
import type { Division } from '../api'
import { RECITERS, WORD_SYNC_COUNT, getPlayer, hasWordSync, openPlayer, parseCommand, play, setJuz, setRange, setReciter, setRepeat, setFollow, setSurahs, skip, stop, toggle, toggleLoop, toggleWordSync, usePlayer, warm } from '../player'
import { NumBox } from './NumBox'
import { useBack } from '../back'
import Select from './Select'
import Switch from './Switch'

// first verse visible on screen in the reader (default start of the range); a page being left doesn't count
const firstOnScreen = (): VRef | null => {
  const at = Number(location.hash.match(/^#\/\w+\/\d+\/(\d+)/)?.[1])
  const el = [...document.querySelectorAll<HTMLElement>('.mushaf-page .q-word[data-v]')].find(e => { if (e.closest('.book [aria-hidden]')) return false; if (at && Math.abs(Number(e.closest<HTMLElement>('[data-pg]')?.dataset.pg) - at) > 1) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 30 && r.top < innerHeight })
  if (!el) return null
  const [s, a] = el.dataset.v!.split(':').map(Number)
  return { s, a }
}

const I = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" className="size-5" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)

const PLAY = 'M8 5v14l11-7z', PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'
const FOLD = 3000 // the open bar folds after this long untouched (ms)
const HOLD = 450 // a press this long on the folded player opens it (ms)

// The player folded, on phones: one button in the empty strip under the page's last line, so nothing being read is
// covered. A tap plays or pauses, a long press opens the bar. The ring is how much of the range has been recited.
function Folded({ playing, loading, progress, bottom, onOpen }: { playing: boolean; loading: boolean; progress: number; bottom: number | string; onOpen: () => void }) {
  const timer = useRef(0)
  const [held, setHeld] = useState(false)
  const drop = () => clearTimeout(timer.current)
  useEffect(() => drop, [])
  // It opens when the finger lifts, and that touch's click is dropped: it would land on the bar's button now under it.
  const lift = () => {
    drop()
    if (!held) return
    const eat = (e: Event) => { e.preventDefault(); e.stopPropagation() }
    addEventListener('click', eat, { capture: true, once: true })
    setTimeout(() => removeEventListener('click', eat, true), 350)
    onOpen()
  }
  return (
    <button data-player-folded className={`fade-in fixed right-3.5 z-40 grid size-10 touch-none place-items-center rounded-full bg-accent text-bg shadow-lg transition-transform select-none ${held ? 'scale-125' : ''}`}
      style={{ bottom, WebkitTouchCallout: 'none' }}
      aria-label={`${playing ? 'إيقاف مؤقت' : 'تشغيل'}، اضغط مطولًا لفتح المشغّل`}
      onPointerDown={() => { drop(); timer.current = window.setTimeout(() => setHeld(true), HOLD) }}
      onPointerUp={lift} onPointerCancel={lift} onContextMenu={e => e.preventDefault()}
      onClick={toggle}>
      <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="20" cy="20" r="17" opacity=".25" />
        <circle cx="20" cy="20" r="17" pathLength="100" strokeDasharray={`${progress} 100`} className="transition-[stroke-dasharray] duration-300" />
      </svg>
      {loading && playing ? <span className="size-4 animate-spin rounded-full border-2 border-bg/40 border-t-bg" /> : <I fill d={playing ? PAUSE : PLAY} />}
    </button>
  )
}

// Recitation player: pick a reciter and a range (or type it as a sentence), then listen verse by verse.
// folds: where it sits once folded (phones); barsHidden: the reader's bars, whose coming back opens it again
export default function PlayerBar({ surahs, juz, bottom, folds, barsHidden }: { surahs: Surah[]; juz: Division[]; bottom: number | string; folds?: number | string; barsHidden: boolean }) {
  setSurahs(surahs); setJuz(juz) // the command parser and queue need them (module state survives hot reloads poorly)
  const p = usePlayer()
  const [panel, setPanel] = useState(!p.cur)
  useBack(panel, () => setPanel(false)) // the bar itself stays: only what covers the page closes
  useEffect(() => {
    if (!panel) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setPanel(false) }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [panel])
  const [folded, setFolded] = useState(false)
  const [touched, setTouched] = useState(0)
  useEffect(() => { if (!barsHidden) setFolded(false) }, [barsHidden])
  const canFold = folds !== undefined && !panel && !!p.cur && !p.error
  useEffect(() => {
    if (!canFold || folded) return
    const t = setTimeout(() => setFolded(true), FOLD)
    return () => clearTimeout(t)
  }, [canFold, folded, touched, barsHidden])
  const [cmd, setCmd] = useState('')
  const [cmdErr, setCmdErr] = useState('')

  useEffect(() => { // opening with nothing set: start from the verse on screen to its surah's end
    if (p.cur) return
    let t = 0
    let from = p.from
    const start = () => {
      if (getPlayer().cur || getPlayer().from !== from) return // already playing, or a start was picked
      const f = firstOnScreen()
      if (f) { setRange(f, { s: f.s, a: surahs[f.s - 1]?.versesCount ?? f.a }); warm(f) }
      else { // the page is still loading: its surah for now, then the verse
        const s = surahAtPage(surahs, Number(location.hash.match(/^#\/\w+\/\d+\/(\d+)/)?.[1]))
        if (s && from.s !== s.id) { from = { s: s.id, a: 1 }; setRange(from, { s: s.id, a: s.versesCount }) }
        t = window.setTimeout(start, 200)
      }
    }
    start()
    return () => clearTimeout(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const count = (s: number) => surahs[s - 1]?.versesCount ?? 1
  const surahOpts = surahs.map(s => ({ value: s.id, label: <span className="font-quran text-lg leading-none">{s.name}</span>, hint: toArabicDigits(s.id), text: `${s.name} ${s.nameSimple} ${s.id}` }))
  const recOpts = RECITERS.map(r => ({
    value: r.id,
    label: <span className="text-xs">{r.name}</span>,
    hint: hasWordSync(r.id) ? 'تتبع الكلمات' : undefined,
    text: `${r.name} ${r.alias.join(' ')}`,
  }))
  const reciterSupportsSync = hasWordSync(p.reciter)
  const runCmd = () => {
    const r = parseCommand(cmd)
    if ('error' in r) { setCmdErr(r.error); return }
    setCmdErr('')
    if (r.reciter) setReciter(r.reciter)
    if (r.repeat) setRepeat(r.repeat)
    if (r.loop !== undefined && r.loop !== getPlayer().loopAll) toggleLoop()
    play(r.from, r.to)
    setPanel(false)
  }
  const ref = (v: VRef) => <><span className="font-quran text-base">{name(v.s)}</span> {v.a ? toArabicDigits(v.a) : '· البسملة'}</>
  const btn = 'grid size-9 place-items-center rounded-full transition hover:bg-accent-soft disabled:opacity-40'
  // progress across the selected verse range (0..100%)
  const progress = (() => {
    if (!p.cur || !surahs.length) return 0
    const idx = (v: VRef) => {
      let sum = Math.max(1, v.a)
      for (let s = 1; s < v.s; s++) sum += surahs[s - 1]?.versesCount ?? 0
      return sum
    }
    const lo = idx(p.from), hi = idx(p.to), cur = idx(p.cur)
    if (hi <= lo) return p.playing ? 100 : 0
    return Math.max(0, Math.min(100, Math.round(((cur - lo + 1) / (hi - lo + 1)) * 100)))
  })()

  if (folded && canFold) return <Folded playing={p.playing} loading={p.loading} progress={progress} bottom={folds} onOpen={() => { setFolded(false); setTouched(n => n + 1) }} />
  return (
    <div onPointerDown={() => setTouched(n => n + 1)} className="fade-in fixed left-1/2 z-40 w-[min(640px,calc(100vw-16px))] -translate-x-1/2" style={{ bottom }} role="region" aria-label="مشغّل التلاوة">
      <div className="relative rounded-2xl border border-accent/35 bg-bg-2/95 shadow-2xl backdrop-blur">
        {/* only the progress strip is clipped to the rounded corners: the dropdowns open above the card */}
        {progress > 0 && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl" aria-hidden="true">
            <div className="h-[2.5px] w-full bg-line/40">
              <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}
        {panel && (
          <div data-player-panel className="space-y-3 border-b border-line p-3 text-sm">
            <div>
              <div className="flex gap-2">
                <input value={cmd} onChange={e => setCmd(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') runCmd() }}
                  placeholder="مثال: الدوسري البقرة ١–٥ · جزء عم"
                  className="min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none placeholder:text-muted/70 focus:border-accent/60" />
                <button onClick={runCmd} className="rounded-xl bg-accent px-4 text-sm font-medium text-bg hover:opacity-90">تشغيل</button>
              </div>
              {cmdErr && <p className="mt-1.5 text-xs text-[#e0626f]">{cmdErr}</p>}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-muted"><span className="h-px flex-1 bg-line" />أو اختر<span className="h-px flex-1 bg-line" /></div>
            <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-2">
              <span className="text-muted">من</span>
              <Select up wide className="min-w-0" value={p.from.s} onChange={s => setRange({ s, a: 1 }, p.to.s < s ? { s, a: count(s) } : p.to)} options={surahOpts} />
              <span className="flex items-center gap-1.5 text-muted">آية <NumBox label="من آية" value={p.from.a} max={count(p.from.s)} onChange={a => setRange({ s: p.from.s, a }, p.to)} /></span>
              <span className="text-muted">إلى</span>
              <Select up wide className="min-w-0" value={p.to.s} onChange={s => setRange(p.from, { s, a: count(s) })} options={surahOpts} />
              <span className="flex items-center gap-1.5 text-muted">آية <NumBox label="إلى آية" value={p.to.a} max={count(p.to.s)} onChange={a => setRange(p.from, { s: p.to.s, a })} /></span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted">القارئ</span>
              <Select up wide className="w-52" value={p.reciter} onChange={setReciter} options={recOpts} />
              <span className="text-muted">تكرار كل آية</span>
              <Select up className="w-20" value={p.repeat} onChange={setRepeat} options={[1, 2, 3, 5, 10].map(n => ({ value: n, label: <span className="text-xs">{n === 1 ? 'مرة' : `${toArabicDigits(n)} مرات`}</span> }))} />
              <button onClick={toggleLoop} aria-pressed={p.loopAll} className={`rounded-lg border px-2.5 py-1.5 text-xs transition ${p.loopAll ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`} title="إعادة تشغيل النطاق عند انتهائه">إعادة النطاق</button>
              <button onClick={() => { play(p.from, p.to); setPanel(false) }} className="mr-auto rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg hover:opacity-90">تشغيل النطاق</button>
            </div>
            <button onClick={toggleWordSync} role="switch" aria-checked={p.wordSync}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-line/70 bg-bg/50 px-3 py-2 text-right transition hover:border-accent/40">
              <span className="min-w-0">
                <span className="block text-xs font-medium text-ink">تظليل كلمة بكلمة أثناء التلاوة</span>
                <span className="mt-0.5 block text-[11px] text-muted">
                  {reciterSupportsSync
                    ? `متاح لهذا القارئ (و${toArabicDigits(WORD_SYNC_COUNT)} قارئًا مميّزًا في القائمة)`
                    : `غير متاح لهذا القارئ · اختر قارئًا مميّزًا بـ «تتبع الكلمات» (${toArabicDigits(WORD_SYNC_COUNT)} قارئًا)`}
                </span>
              </span>
              <Switch slim on={p.wordSync} />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1 px-2 py-1">
          <button className={btn} onClick={() => skip(-1)} aria-label="الآية السابقة" title="الآية السابقة"><I d="M13 6l6 6-6 6M5 6l6 6-6 6" /></button>
          <button className={`${btn} size-10 bg-accent text-bg hover:bg-accent hover:opacity-90`} onClick={toggle} aria-label={p.playing ? 'إيقاف مؤقت' : 'تشغيل'}>
            {p.loading && p.playing ? <span className="size-4 animate-spin rounded-full border-2 border-bg/40 border-t-bg" />
              : p.playing ? <I fill d={PAUSE} /> : <I fill d={PLAY} />}
          </button>
          <button className={btn} onClick={() => skip(1)} aria-label="الآية التالية" title="الآية التالية"><I d="M11 6l-6 6 6 6M19 6l-6 6 6 6" /></button>
          <div className="min-w-0 flex-1 px-2 leading-tight max-[419px]:px-1">
            <div className="q-trunc text-sm">{p.cur ? <button onClick={() => setFollow(true)} title="اذهب إلى موضع التلاوة" className="q-trunc max-w-full align-bottom transition hover:text-accent"><span className="max-sm:hidden">سورة </span>{ref(p.cur)}</button> : <span className="text-muted">{p.from.s === p.to.s ? <>{ref(p.from)} – {toArabicDigits(p.to.a)}</> : <>من {ref(p.from)} إلى {ref(p.to)}</>}</span>}</div>
            {/* a narrow phone cuts the reciter's name, never what is being repeated */}
            <div className="mt-1 flex text-[11px] text-muted">
              <span className="q-trunc min-w-0">{p.error || RECITERS.find(r => r.id === p.reciter)?.name}</span>
              {!p.error && p.repeat > 1 && <span className="shrink-0 whitespace-pre" title="تكرار كل آية"> · ×{toArabicDigits(p.repeat)}</span>}
              {!p.error && p.loopAll && <span className="shrink-0 whitespace-pre" title="إعادة النطاق عند انتهائه"> · إعادة</span>}
            </div>
          </div>
          <button onClick={() => setFollow(!p.follow)} aria-pressed={p.follow} title={p.follow ? 'الصفحة تتبع التلاوة' : 'اذهب إلى موضع التلاوة وتتبّعه'}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs transition max-[419px]:px-1.5 max-[419px]:[&>svg]:hidden ${p.follow ? 'bg-accent-soft text-accent' : 'border border-accent/60 text-ink hover:bg-accent-soft'}`}>
            <I d="M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3" />تتبّع
          </button>
          <button className={`${btn} ${panel ? 'text-accent' : 'text-muted'}`} onClick={() => setPanel(o => !o)} aria-label="اختيار المدى والقارئ" title="اختيار المدى والقارئ">
            <I d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />
          </button>
          <button className={`${btn} text-muted`} onClick={() => { stop(); openPlayer(false) }} aria-label="إغلاق المشغّل" title="إغلاق"><I d="M6 6l12 12M18 6L6 18" /></button>
        </div>
      </div>
    </div>
  )
}
