import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { surahAtPage, toArabicDigits } from '../api'
import { useFeatures } from '../features'
import type { VRef } from '../player'
import type { Division } from '../api'
import { RECITERS, WORD_SYNC_COUNT, closeSide, getPlayer, hasWordSync, openPlayer, openSheet, parseCommand, play, setJuz, setRange, setReciter, setRepeat, setFollow, setSurahs, setBreath, setSleep, skip, soundNow, stop, setVolume, toggle, toggleLoop, toggleWordSync, usePlayer, warm } from '../player'
import { Folded, useFold } from './Fold'
import type { Place } from './Fold'
import { CloseButton, SvgIcon } from './Icons'
import Listening from './Listening'
import Seek, { Ring } from './Seek'
import Volume, { VolumeIcon } from './Volume'
import { Card, Field, Go, Main, Mini, PickList, Pills, Sheet, Side, SoundBars, Stepper, Tabs, Toggle } from './Sheet'

// first verse visible on screen in the reader (default start of the range); a page being left doesn't count
const firstOnScreen = (): VRef | null => {
  const at = Number(location.hash.match(/^#\/\w+\/\d+\/(\d+)/)?.[1])
  const el = [...document.querySelectorAll<HTMLElement>('.mushaf-page .q-word[data-v]')].find(e => { if (e.closest('.book [aria-hidden]')) return false; if (at && Math.abs(Number(e.closest<HTMLElement>('[data-pg]')?.dataset.pg) - at) > 1) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 30 && r.top < innerHeight })
  if (!el) return null
  const [s, a] = el.dataset.v!.split(':').map(Number)
  return { s, a }
}

const I = ({ d, className = 'size-5' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
)
const PLAY = 'M8 5.5v13l10.5-6.5z', PAUSE = 'M7.5 6h2.5v12h-2.5zM14 6h2.5v12h-2.5z'
// the mushaf runs to the left, and so does the next verse
const PREV = 'M7 6.5v11l8.5-5.5zM18 6v12', NEXT = 'M17 6.5v11l-8.5-5.5zM6 6v12'
const REPEATS = [1, 2, 3, 5, 10]
const ar = toArabicDigits

// Recitation player: pick a reciter and a range (or type it as a sentence), then listen verse by verse.
// folds: where it sits once folded. side: on a wide screen its settings stand beside the mushaf, this wide (0: over it)
export default function PlayerBar({ surahs, juz, side, phone, tafsir, bottom, folds, onFold, barsHidden }: { surahs: Surah[]; juz: Division[]; side: number; phone: boolean; tafsir: boolean; bottom: number | string; folds: Place; onFold: (folded: boolean) => void; barsHidden: boolean }) {
  setSurahs(surahs); setJuz(juz) // the command parser and queue need them (module state survives hot reloads poorly)
  const p = usePlayer()
  const feat = useFeatures()
  const [nap, setNap] = useState(0) // the minutes chosen, for the buttons
  const sheet = p.sheet, setSheet = openSheet
  const [listen, setListen] = useState(false)
  const [tab, setTab] = useState<'quick' | 'range'>('quick')
  const [pick, setPick] = useState<'reciter' | 'from' | 'to' | null>(null)
  // paused, it waits longer: whoever stopped to think over a verse still gets the end of the page back
  const loudness = !phone && matchMedia('(hover: hover)').matches // phones and tablets have their own volume buttons
  const heard = useRef(1) // the volume before it was silenced
  const [louder, setLouder] = useState(0) // the volume in place of the name; counts its touches, 0: closed
  useEffect(() => {
    if (!louder) return
    const t = setTimeout(() => setLouder(0), 3000)
    return () => clearTimeout(t)
  }, [louder])
  const fold = useFold(!sheet && !listen && !louder && !!p.cur && !p.error, barsHidden, onFold, p.playing ? undefined : 8000)
  useEffect(() => { if (!sheet) setPick(null) }, [sheet])
  const [cmd, setCmd] = useState('')
  const [cmdErr, setCmdErr] = useState('')

  const [seen] = useState(() => (p.cur ? null : firstOnScreen())) // looked for before the sheet is in the page: after it, the look had everything laid out within the press
  useEffect(() => { // opening with nothing set: start from the verse on screen to its surah's end
    if (p.cur) return
    let t = 0
    let from = p.from
    const start = (f = firstOnScreen()) => {
      if (getPlayer().cur || getPlayer().from !== from) return // already playing, or a start was picked
      if (f) { setRange(f, { s: f.s, a: surahs[f.s - 1]?.versesCount ?? f.a }); warm(f) }
      else { // the page is still loading: its surah for now, then the verse
        const s = surahAtPage(surahs, Number(location.hash.match(/^#\/\w+\/\d+\/(\d+)/)?.[1]))
        if (s && from.s !== s.id) { from = { s: s.id, a: 1 }; setRange(from, { s: s.id, a: s.versesCount }) }
        t = window.setTimeout(() => start(), 200)
      }
    }
    start(seen ?? undefined)
    return () => clearTimeout(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const count = (s: number) => surahs[s - 1]?.versesCount ?? 1
  const runCmd = (close: () => void) => {
    const r = parseCommand(cmd)
    if ('error' in r) { setCmdErr(r.error); return }
    setCmdErr('')
    if (r.reciter) setReciter(r.reciter)
    if (r.repeat) setRepeat(r.repeat)
    if (r.loop !== undefined && r.loop !== getPlayer().loopAll) toggleLoop()
    play(r.from, r.to)
    close()
  }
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

  const at = p.cur ?? p.from
  const same = p.from.s === p.to.s
  // chosen by the reader, not just "from here to the end of the surah"
  const chosen = p.repeat > 1 || p.loopAll || !same || p.to.a !== count(p.to.s)
  const busy = p.loading && p.playing
  const spin = (c: string) => <span className={`size-4 animate-spin rounded-full border-2 ${c}`} />
  const playBtn = (size: string, icon: string, onClick = toggle, soft = false, rim = true) => (
    <button className={`grid shrink-0 place-items-center rounded-full transition ${soft ? `bg-accent/18 text-accent hover:bg-accent/28 ${rim ? 'ring-1 ring-accent/20 ring-inset' : ''}` : 'bg-accent text-bg hover:opacity-90'} ${size}`} onClick={onClick} aria-label={p.playing ? 'إيقاف مؤقت' : 'تشغيل'} title={p.playing ? 'إيقاف مؤقت' : 'تشغيل'}>
      {busy ? spin(soft ? 'border-accent/30 border-t-accent' : 'border-bg/40 border-t-bg') : <I d={p.playing ? PAUSE : PLAY} className={icon} />}
    </button>
  )
  const skipBtn = (dir: 1 | -1) => (
    <button className="grid size-11 shrink-0 place-items-center rounded-full transition hover:bg-accent-soft" onClick={() => skip(dir)} aria-label={dir > 0 ? 'الآية التالية' : 'الآية السابقة'} title={dir > 0 ? 'الآية التالية' : 'الآية السابقة'}><I d={dir > 0 ? NEXT : PREV} /></button>
  )
  // on the card: larger, filled and round at the corners, close to the play button
  const skipBig = (dir: 1 | -1) => (
    <button className="grid size-13 shrink-0 place-items-center rounded-full transition hover:bg-accent-soft active:scale-90" onClick={() => skip(dir)} aria-label={dir > 0 ? 'الآية التالية' : 'الآية السابقة'} title={dir > 0 ? 'الآية التالية' : 'الآية السابقة'}>
      <svg viewBox="0 0 24 24" className="size-7.5" fill="currentColor" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={dir > 0 ? 'M17 7.500v9l-7-4.500zM6.500 7v10' : 'M7 7.500v9l7-4.500zM17.500 7v10'} /></svg>
    </button>
  )
  // a small round one in the corner; the finger reaches past what is drawn
  const corner = 'size-8! bg-ink/[0.07] before:absolute before:-inset-1.5 [&>svg]:size-4'
  const small = 'grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink'
  const listenBtn = (
    <button onClick={() => setListen(true)} aria-haspopup="dialog" aria-label="شاشة الاستماع" title="شاشة الاستماع" className={small}>
      <SvgIcon d="M14 4h6v6M20 4l-6.500 6.500M10 20H4v-6M4 20l6.500-6.500" className="size-[1.1rem]" />
    </button>
  )
  const locate = p.cur && !p.follow && (
    <button onClick={() => setFollow(true)} aria-label="ارجع إلى موضع التلاوة" title="ارجع إلى موضع التلاوة" className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
    </button>
  )
  // back to the page, which did not move meanwhile: it comes to the verse being recited
  const unlisten = () => { setListen(false); if (getPlayer().cur && getPlayer().follow) setTimeout(() => setFollow(true), 50) }
  const end = () => { stop(); openPlayer(false) }
  const reciter = RECITERS.find(r => r.id === p.reciter)?.name

  const reciters = (back: () => void) => (
    <PickList title="القارئ" value={p.reciter} onPick={setReciter} onBack={back}
      options={RECITERS.map(r => ({ value: r.id, label: r.name, hint: hasWordSync(r.id) ? 'تتبع الكلمات' : undefined, text: `${r.name} ${r.alias.join(' ')}` }))} />
  )

  // everything it can do. close: what a start does to the sheet over the page
  const settings = (close: () => void) => pick === 'reciter' ? reciters(() => setPick(null)) : pick ? (
      <PickList title={pick === 'from' ? 'من سورة' : 'إلى سورة'} value={p[pick].s} onBack={() => setPick(null)}
        onPick={s => (pick === 'from' ? setRange({ s, a: 1 }, p.to.s <= s ? { s, a: count(s) } : p.to) : setRange(p.from.s > s ? { s, a: 1 } : p.from, { s, a: count(s) }))}
        options={surahs.map(s => ({ value: s.id, label: s.name, hint: ar(s.id), text: `${s.name} ${s.nameSimple} ${s.id}` }))} />
    ) : (
      <>
        {/* over the listening screen, its own buttons are the ones to play with */}
        {!listen && <>
          <div className="relative flex items-center justify-center pb-3">
            {!side && <CloseButton label="إغلاق الإعدادات" onClick={close} className={`absolute! -top-0.5 left-0 ${corner}`} />}
            {/* the first press starts from the page, so the page is what to see */}
            {/* on the glass there is no disc under it */}
            {skipBig(-1)}{playBtn('size-17 bg-transparent! text-ink!', 'size-12', () => { if (!p.cur) close(); toggle() })}{skipBig(1)}
          </div>
          <Seek surahs={surahs} ends className="mx-1 mb-4" />
        </>}
        {loudness && (
          <div className="mb-4 flex items-center gap-2">
            <button onClick={() => { if (p.volume) heard.current = p.volume; setVolume(p.volume ? 0 : heard.current) }} aria-pressed={p.volume === 0} aria-label="كتم الصوت" title="كتم الصوت" className="-mr-1.5 grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink"><VolumeIcon /></button>
            <Volume className="ml-1 flex-1" />
          </div>
        )}
        {p.error && <p role="alert" className="mb-3 text-center text-xs text-[#e0626f]">{p.error}</p>}
        <Card><Go title={reciter} does="تغيير القارئ" onClick={() => setPick('reciter')} /></Card>
        <Tabs name="إعدادات المشغّل" value={tab} onChange={setTab} tabs={[['quick', 'تشغيل سريع'], ['range', 'التحفيظ والتكرار']]} />
        {tab === 'quick' ? (
          <>
            <Field value={cmd} onChange={e => { setCmd(e.target.value); setCmdErr('') }} onKeyDown={e => { if (e.key === 'Enter') runCmd(close) }} enterKeyHint="go"
              placeholder="اكتب: الدوسري البقرة ١–٥" aria-label="اكتب ما تريد سماعه">
              {cmd.trim() && <button onClick={() => runCmd(close)} aria-label="شغّل ما كتبته" title="شغّل" className="fade-in grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-bg"><I d={PLAY} /></button>}
            </Field>
            {cmdErr && <p role="alert" className="-mt-1 mb-3 px-1 text-xs text-[#e0626f]">{cmdErr}</p>}
            <Card>
              <Toggle on={p.follow} title="تتبّع التلاوة" note="الصفحة تمشي مع القارئ" onClick={() => setFollow(!p.follow)} />
              <Toggle on={p.wordSync} title="تظليل كلمة بكلمة" onClick={toggleWordSync}
                note={hasWordSync(p.reciter) ? undefined : `غير متاح لهذا القارئ، ومتاح لـ${ar(WORD_SYNC_COUNT)} قارئًا في القائمة`} />
              {feat.sleep && <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 px-4 py-2">
                <span>مؤقت النوم<span className="block text-xs text-muted">{p.sleepAt ? `تتوقف التلاوة ${new Date(p.sleepAt).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })}` : 'بالدقائق'}</span></span>
                <Pills name="مؤقت النوم" value={p.sleepAt ? nap || -1 : 0} onChange={n => { setNap(n); setSleep(n) }} items={[[0, 'بلا'], [15, ar(15)], [30, ar(30)], [45, ar(45)], [60, ar(60)]]} />
              </div>}
            </Card>
          </>
        ) : (
          <>
            <Card>
              {(['from', 'to'] as const).map(k => (
                <div key={k} className="flex min-h-14 items-center gap-3 py-2 pr-4 pl-3">
                  <span className="w-6 shrink-0 text-muted">{k === 'from' ? 'من' : 'إلى'}</span>
                  <button onClick={() => setPick(k)} className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 text-right transition hover:text-accent"><span className="q-trunc">{name(p[k].s)}</span><svg viewBox="0 0 24 24" className="size-3.5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg></button>
                  <Stepper name={k === 'from' ? 'من آية' : 'إلى آية'} value={p[k].a} max={count(p[k].s)} onChange={a => (k === 'from' ? setRange({ s: p.from.s, a }, p.to) : setRange(p.from, { s: p.to.s, a }))} />
                </div>
              ))}
            </Card>
            <Card>
              <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 px-4 py-2">تكرار الآية<Pills name="تكرار كل آية" value={p.repeat} onChange={setRepeat} items={REPEATS.map(n => [n, n === 1 ? 'مرة' : ar(n)])} /></div>
              {feat.breath && <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 px-4 py-2">وقفة للترديد<Pills name="وقفة بعد كل آية للترديد" value={p.breath} onChange={setBreath} items={[[0, 'بلا'], [1, 'بطول الآية'], [1.5, 'أطول']]} /></div>}
              <Toggle on={p.loopAll} title="إعادة النطاق" note="يبدأ من الأول بعد آخر آية" onClick={toggleLoop} />
            </Card>
            <Main onClick={() => { play(p.from, p.to); close() }}>{same ? `شغّل من آية ${ar(p.from.a)} إلى ${ar(p.to.a)}` : 'شغّل النطاق'}</Main>
          </>
        )}
      </>
  )

  if (fold.folded) return (
    <Folded place={folds} name="المشغّل" dark onTap={fold.open} onOpen={fold.open}>{press => (
      <button {...press} className="sound-dot" aria-label="افتح المشغّل" title="افتح المشغّل">
        {/* how much of the range has been recited */}
        <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <circle cx="20" cy="20" r="18.5" opacity=".22" />
          <circle cx="20" cy="20" r="18.5" pathLength="100" strokeDasharray={`${progress} 100`} className="transition-[stroke-dasharray] duration-300" />
        </svg>
        {busy ? spin('border-accent/30 border-t-accent') : p.playing ? <SoundBars read={soundNow} /> : <I d={PLAY} />}
      </button>
    )}</Folded>
  )
  return (
    <>
      {!(sheet && side) && <Mini bar={fold.bar} bottom={bottom} name="مشغّل التلاوة" onUp={() => setListen(true)} onDown={fold.shut} wide={!phone} data-player>
        {/* the ring stands around the button, clear of it */}
        <div className="relative grid size-10.5 shrink-0 place-items-center text-accent"><Ring surahs={surahs} />{playBtn('size-8.5 before:absolute before:inset-0 before:rounded-full', 'size-4.5', toggle, true, false)}</div>
        {/* only what is needed while reading: a press on the name opens the settings, the arrows or a swipe up the listening screen */}
        {loudness && louder ? <Volume onUse={() => setLouder(n => n + 1)} className="fade-in mx-3 h-11 flex-1" /> : <>
        <button onClick={() => setSheet(true)} aria-haspopup="dialog" aria-label={`سورة ${name(at.s)}، افتح إعدادات المشغّل`} className="min-w-0 flex-1 px-2.5 text-right leading-snug">
          <span className="flex text-[15px] font-semibold"><span className="min-w-0 q-trunc">سورة {name(at.s)}</span>{at.a > 0 && <span className="shrink-0 whitespace-pre font-normal text-muted"> · {ar(at.a)}</span>}</span>
          {/* a narrow phone cuts the reciter's name, never what is being repeated */}
          <span className={`flex text-xs ${p.error ? 'text-[#e0626f]' : 'text-muted'}`}>
            <span className="min-w-0 q-trunc">{p.error || reciter}</span>
            {!p.error && chosen && <span className="shrink-0 whitespace-pre">{same ? ` • ${ar(p.from.a)}–${ar(p.to.a)}` : ''}{p.repeat > 1 && ` ×${ar(p.repeat)}`}{p.loopAll && ' • إعادة'}</span>}
          </span>
        </button>
        {locate}
        </>}
        {loudness && <button onClick={() => setLouder(n => (n ? 0 : 1))} aria-expanded={!!louder} aria-label="مستوى الصوت" title="مستوى الصوت" className={`grid size-10 shrink-0 place-items-center rounded-full transition hover:bg-accent-soft ${louder ? 'text-accent' : 'text-muted hover:text-ink'}`}><VolumeIcon /></button>}
        {/* a phone has no room for it: there the name opens them */}
        {!phone && <button onClick={() => setSheet(true)} aria-haspopup="dialog" aria-label="إعدادات المشغّل" title="إعدادات المشغّل" className={small}>
          <SvgIcon d="M4 7h9M18 7h2M4 17h2M11 17h9M15.500 4.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM8.500 14.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z" className="size-[1.15rem]" />
        </button>}
        {listenBtn}
        {/* faint, and at the far end from the play button: it is not pressed by mistake */}
        <CloseButton label="إغلاق المشغّل" onClick={end} className="opacity-60 hover:opacity-100 [&>svg]:size-4" />
      </Mini>}
      {listen && <Listening surahs={surahs} reciter={reciter} reciters={reciters} settings={settings} onSettled={() => setPick(null)} tafsir={tafsir} onClose={unlisten} prev={skipBtn(-1)} next={skipBtn(1)} play={playBtn('size-16', 'size-7', toggle, true)} />}
      {sheet && (side
        ? (
          <Side name="المشغّل" width={side} onClose={closeSide} head={
            <div className="flex items-center gap-1 px-3 py-3">
              {/* as wide as the buttons across from it, so the name stands in the middle */}
              <div className="flex w-[5.5rem] shrink-0">{listenBtn}{locate}</div>
              <button onClick={() => setListen(true)} aria-haspopup="dialog" aria-label={`سورة ${name(at.s)}، افتح شاشة الاستماع`} title="شاشة الاستماع" className="min-w-0 flex-1 rounded-xl text-center transition hover:bg-accent-soft">
                <span className="block q-trunc font-quran text-lg leading-[1.8]">سورة {name(at.s)}</span>
                <span className="block text-[11px] text-muted">آية {ar(Math.max(1, at.a))}</span>
              </button>
              <div className="flex w-[5.5rem] shrink-0 justify-end"><CloseButton label="إغلاق اللوحة" onClick={closeSide} className={`relative ${corner}`} /></div>
            </div>
          }>{settings(() => {})}</Side>
        )
        : <Sheet name="المشغّل" onClose={() => { setSheet(false); setPick(null) }}>{settings}</Sheet>
      )}
    </>
  )
}
