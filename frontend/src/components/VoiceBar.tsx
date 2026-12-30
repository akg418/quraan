import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Surah } from '../api'
import { toArabicDigits, tied } from '../api'
import { fetchLatest, updateLink } from '../app'
import { VOICE_OLD_APP, beginVoice, goOn, have, hearWord, passWord, peek, pickVerse, setHide, speaking, startVoice, stopVoice, useVoice, verseOf, pauseVoice, resumeVoice } from '../voice/voice'
import type { Stop } from '../voice/voice'
import { micBands } from '../voice/mic'
import { CheckIcon, CloseButton, SvgIcon } from './Icons'
import { DrillStrip, SHUFFLE, VoiceSheet, drillAsks } from './VoiceDrill'
import { Mini, SoundBars } from './Sheet'
import { Folded, useFold } from './Fold'
import type { Place, Press } from './Fold'
import { leaves } from '../leaves'
import { useBack } from '../back'

const EYE = 'M2 12c1.500-3 5-7 10-7s8.500 4 10 7c-1.500 3-5 7-10 7s-8.500-4-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z'
const EYE_OFF = 'M3 3l18 18M10.600 10.600a2 2 0 002.800 2.800M9.900 5.100A9.800 9.800 0 0112 5c5 0 9 4.500 10 7a11 11 0 01-3 4.100M6.100 6.100A11.400 11.400 0 002 12c1 2.500 5 7 10 7a9.600 9.600 0 004.300-1'
export const MIC = 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM6 11v1a6 6 0 0012 0v-1M12 18v3'
export const Beta = ({ className = '' }: { className?: string }) => <span className={`rounded-full border border-accent/50 px-1.5 py-px text-[10px] leading-4 font-medium text-accent ${className}`}>بيتا</span>

// the button in the middle of the reader's bottom bar
export function VoiceButton({ className, slim }: { className: string; slim?: boolean }) {
  return (
    <button onClick={startVoice} aria-label="التسميع بالصوت (بيتا)" title="التسميع بالصوت (بيتا): اقرأ من أي موضع" className={`relative ${className}`}>
      <SvgIcon d={MIC} className={slim ? 'size-[22px]' : 'size-5'} />
      <span className={`absolute rounded-full px-1 text-[9px] font-medium ${slim ? '-top-0.5 -left-1.5' : 'top-0.5 -left-1'} leading-3.5 text-accent`} aria-hidden>بيتا</span>
    </button>
  )
}

const REST = 700 // ms of silence before the microphone comes back

// how strong the voice is, for the bars: the low band, the strongest of a voice, goes in the middle
const voiceNow = () => { const b = speaking() ? micBands() : [0, 0, 0]; return [b[1], b[0], b[2]].map(x => x ** 1.5) }

// The voice itself while reciting, the microphone while silent. Pressed, it closes the microphone and keeps the place;
// pressed again, it goes on.
// press, label: from the folded bar, whose button this is too
function Pulse({ stopped, paused, busy, press, label }: { stopped: boolean; paused: boolean; busy: boolean; press?: Press; label?: string }) {
  const box = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let last = -REST
    const t = setInterval(() => {
      const now = performance.now()
      if (speaking()) last = now
      if (box.current) box.current.dataset.on = String(now - last < REST)
    }, 60)
    return () => clearInterval(t)
  }, [])
  return (
    <button ref={box} disabled={busy} onClick={() => (paused ? resumeVoice() : pauseVoice())} {...press} aria-pressed={press ? undefined : !paused}
      aria-label={label ?? (paused ? 'افتح الميكروفون' : 'أغلق الميكروفون')} title={press ? label : paused ? 'افتح الميكروفون' : 'أغلق الميكروفون'} className={`voice-pulse ${paused ? 'is-paused' : stopped ? 'is-stopped' : ''}`}>
      <SoundBars read={voiceNow} />
      <SvgIcon d={MIC} className="voice-mic size-5" />
    </button>
  )
}

export default function VoiceBar({ surahs, bottom, folds, onFold, barsHidden }: { surahs: Surah[]; bottom: number; folds: Place; onFold: (folded: boolean) => void; barsHidden: boolean }) {
  const v = useVoice()
  const [panel, setPanel] = useState<false | 'say' | 'ask'>(false)
  const closed = useRef(false) // the microphone was closed for the panel, not by the reader
  const openPanel = (tab: 'say' | 'ask' = v.drill ? 'ask' : 'say') => { if (v.status === 'loading') return; closed.current = !v.paused; pauseVoice(); setPanel(tab) }
  const closePanel = useCallback(() => { setPanel(false); if (closed.current) resumeVoice(); closed.current = false }, [])
  // folds while it only follows; looking for the verse, or asking for one, keeps it open. After a mistake it is open too,
  // and stays until the verse is said again, unless it is pushed down off the text.
  const off = !!v.wrong || v.unsure
  const fold = useFold((v.status === 'following' || v.status === 'finished') && !panel && !v.error && !v.stopped && !drillAsks(v), barsHidden, onFold, off ? 0 : v.paused ? 8000 : undefined)
  const { open } = fold
  useEffect(() => { if (v.wrong || v.unsure) open() }, [v.wrong, v.unsure]) // eslint-disable-line react-hooks/exhaustive-deps
  useBack(!['off', 'notice', 'intro'].includes(v.status), stopVoice) // back ends the recitation, and the page stays
  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const ref = (x: { s: number; a: number }) => <><span className="font-quran text-base">{name(x.s)}</span> {toArabicDigits(Math.max(1, x.a))}</>
  if (v.status === 'off') return null
  if (v.status === 'notice') return <Notice />
  if (v.status === 'intro') return <Intro error={v.error} size={v.size} />
  const btn = 'min-h-10 shrink-0 rounded-xl px-4 text-[13px] font-medium transition'
  const bottomOf = `calc(${bottom}px + var(--sys-bottom, 0px) + var(--gest))`
  if (v.wrong && v.stopped) return <Stopped wrong={v.wrong} hidden={v.hide} bottom={bottomOf} name={name} />
  if (fold.folded) {
    const say = (v.wrong && 'أعد الآية من أولها') || (v.unsure ? 'ما سمعته لا يوافق هذا الموضع' : '')
    return (
      <Folded place={folds} name="التسميع بالصوت" alert={off} dark onTap={fold.open} onOpen={fold.open}>{press => (
        <>
          <Pulse stopped={off} paused={v.paused && !off} busy={false} press={press} label={say ? `${say}، اضغط للتفاصيل` : 'افتح التسميع بالصوت'} />
          <span className="sr-only" role="alert">{say}</span>
        </>
      )}</Folded>
    )
  }
  const finding = v.status === 'finding'
  // where it follows, as the player says it; a random verse's surah is for the reader to know
  const here = v.status === 'following' && !v.drill ? v.said ?? v.next : null
  // one thing at a time over the bar
  const above = v.drill ? <DrillStrip /> : finding && v.hits.length > 0 ? (
    <div className="p-4">
      <p className="mb-2.5 text-[13px] text-muted">تبدأ عدة آيات بما قرأت. أكمل القراءة، أو اختر:</p>
      <div className="flex flex-wrap gap-2">
        {v.hits.map(h => <button key={`${h.s}:${h.a}:${h.p}`} onClick={() => pickVerse(h)} className={`${btn} bg-accent-soft text-accent hover:bg-accent/20`}>{ref(h)}</button>)}
      </div>
    </div>
  ) : finding ? (
    <button onClick={() => openPanel('ask')} className="flex w-full items-center gap-2.5 px-4 py-3.5 text-right text-[13px] text-muted transition hover:text-ink">
      <SvgIcon d={SHUFFLE} className="size-4 shrink-0 text-accent" /><span className="flex-1">اختبرني: آية عشوائية مما أختاره، وأكمل بعدها</span><SvgIcon d="M15 6l-6 6 6 6" className="size-4" />
    </button>
  ) : v.unsure && v.status === 'following' ? (
    <div className="px-4 py-3" role="status">
      <p className="text-sm">ما سمعته لا يوافق هذا الموضع</p>
      {v.next && !v.hide && <p className="text-xs text-muted">أكمل من: <b className="font-quran text-lg font-normal text-ink">{v.next.t}</b></p>}
    </div>
  ) : null
  return (
    <>
      <Mini bar={fold.bar} bottom={bottomOf} name="التسميع بالصوت" onUp={openPanel} onDown={fold.shut} above={!panel && above} data-voice-bar>
        <button onClick={() => openPanel()} aria-haspopup="dialog" aria-label="خيارات التسميع بالصوت" disabled={v.status === 'loading'} className="min-w-0 flex-1 pr-3.5 pl-2 text-right leading-snug" aria-live="polite">
          <span className={`flex items-center text-[15px] font-semibold ${here ? '' : 'gap-1.5'}`}>
            <span className="q-trunc">{
              v.status === 'loading' ? (v.got ? `جارٍ التنزيل ${toArabicDigits(Math.min(100, Math.round((v.got / Math.max(v.got, v.size)) * 100)))}٪` : 'جارٍ التجهيز…')
                : finding ? 'اقرأ من أي موضع…' : v.status === 'finished' ? 'ختمت، تقبّل الله' : here ? `سورة ${name(here.s)}` : 'التسميع'
            }</span>{here ? <span className="shrink-0 whitespace-pre font-normal text-muted"> · {toArabicDigits(Math.max(1, here.a))}</span> : !finding && <Beta />}
          </span>
          <span className={`block q-trunc text-xs ${v.error ? 'text-[#e0626f]' : 'text-muted'}`}>{
            v.error || (v.paused && !panel ? 'الميكروفون مغلق' : v.status === 'loading' ? (v.got ? `${toArabicDigits(Math.round(v.got / 1e6))} من ${toArabicDigits(Math.round(Math.max(v.got, v.size) / 1e6))} ميجابايت، مرة واحدة فقط` : 'لحظات') : finding ? 'سأجد الآية وأتابعك'
              : v.wrong ? 'أعد الآية من أولها'
              : v.right ? <span className="inline-flex items-center gap-1 text-accent"><CheckIcon className="size-3" />صحيح، أكمل</span>
              : v.mistakes ? `تنبيهات: ${toArabicDigits(v.mistakes)}` : 'أتابع قراءتك')
          }</span>
        </button>
        {v.status !== 'loading' && (
          <button role="switch" aria-checked={v.hide} onClick={() => setHide(!v.hide)} aria-label="إخفاء النص" title={v.hide ? 'النص مخفي حتى تقرأه' : 'أخفِ النص حتى تقرأه'} className={`grid size-10 shrink-0 place-items-center rounded-full transition hover:bg-accent-soft ${v.hide ? 'text-accent' : 'text-muted hover:text-ink'}`}>
            <SvgIcon d={v.hide ? EYE_OFF : EYE} className="size-5" />
          </button>
        )}
        <CloseButton label="إنهاء التسميع" onClick={stopVoice} className="ml-2.5 opacity-60 hover:opacity-100 [&>svg]:size-4" />
        <Pulse stopped={!!v.wrong} paused={v.paused} busy={v.status === 'loading'} />
      </Mini>
      {panel && <VoiceSheet first={panel} onClose={closePanel} />}
    </>
  )
}

const WHY: Record<Stop['kind'], string> = { word: 'كلمة مختلفة', skip: 'نسيت كلمة', extra: 'كلمة زائدة', verse: 'هذه ليست الآية التالية', tashkeel: 'خطأ في التشكيل', tajweed: 'خطأ في التجويد' }
const HEAR = 'M4 9.500v5h3.500L12 18V6L7.500 9.500zM15.500 9a4 4 0 010 6M18 6.500a8 8 0 010 11'
const LINES = 'M4 7h16M4 12h16M9 17h11'
const LED = 4 // words before the one stopped at, to know the place by
const playing = () => [0, 1, 2].map(i => 0.35 + 0.65 * Math.abs(Math.sin(performance.now() / 190 + i * 1.3)))

// Stopped at a mistake: the last words said, then the place of the one that was not, covered until it is asked for.
function Stopped({ wrong, hidden, bottom, name }: { wrong: Stop; hidden: boolean; bottom: string; name: (s: number) => string }) {
  const { at, kind, msg, heard } = wrong
  const [open, setOpen] = useState<'word' | 'verse' | null>(null)
  const [sound, setSound] = useState(false)
  const main = useRef<HTMLButtonElement>(null)
  useEffect(() => { main.current?.focus({ preventScroll: true }) }, [])
  const show = (what: 'word' | 'verse') => { const to = open === what ? null : what; setOpen(to); peek(to) }
  const verse = verseOf(at), before = verse.filter(w => w.p < at.p), whole = open === 'verse', seen = !hidden || !!open
  const led = whole ? before : before.slice(-LED)
  // a long verse opens at the word
  const text = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const box = text.current, word = box?.querySelector<HTMLElement>('.stop-word')
    if (box && word) box.scrollTop += word.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight * 0.4
  }, [open])
  const does = (d: ReactNode, label: string, on: boolean, act: () => void) => (
    <button onClick={act} aria-pressed={on} className={`stop-does flex min-h-16 flex-1 flex-col items-center justify-center gap-1.5 text-xs transition active:scale-95 ${on ? 'text-accent' : ''}`}><span className="grid h-5 place-items-center">{d}</span>{label}</button>
  )
  return (
    // keys stay in it: the arrows would turn the page, and the space bar uncover a word
    <div ref={leaves} className="fixed right-[calc(8px+var(--dock-r))] left-[calc(8px+var(--dock))] z-40 mx-auto max-w-[26rem]" style={{ bottom }} role="region" aria-label="التسميع متوقف" data-voice-bar
      onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation() }}>
      <div className="sheet stop-card glass sheet-up rounded-[2rem] px-4 pt-3 pb-2.5">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 q-trunc text-[15px]" role="alert"><b className="font-semibold text-[#e0626f]">{WHY[kind]}</b><span className="text-muted"> · {name(at.s)} {toArabicDigits(Math.max(1, at.a))}</span></p>
          <CloseButton label="إنهاء التسميع" onClick={stopVoice} className="-ml-1.5 opacity-60 hover:opacity-100 [&>svg]:size-4" />
        </div>
        <p ref={text} className={`stop-verse scroll-thin max-h-[26vh] overflow-y-auto overscroll-contain py-2 text-center font-quran ${whole ? 'text-xl' : 'text-[1.65rem]'}`}>
          {led.length < before.length && <span className="text-muted">… </span>}
          {led.map(w => <span key={w.p}>{tied(w.t)} </span>)}
          <span className={`stop-word ${seen ? 'is-seen' : ''}`} aria-hidden={!seen}>{tied(at.t)}</span>
          {whole && verse.filter(w => w.p > at.p).map(w => <span key={w.p} className="fade-in"> {tied(w.t)}</span>)}
        </p>
        {(msg || heard) && <p className="pb-1 text-center text-[13px] text-muted">{heard ? <>قرأت من سورة {name(heard.s)} {toArabicDigits(Math.max(1, heard.a))}</> : msg}</p>}
        <div className="mt-2 flex gap-2">
          {does(sound ? <SoundBars read={playing} /> : <SvgIcon d={HEAR} className="size-5" />, 'استماع', sound, () => { setSound(true); hearWord(() => setSound(false)) })}
          {hidden && does(<SvgIcon d={open === 'word' ? EYE_OFF : EYE} className="size-5" />, 'إظهار الكلمة', open === 'word', () => show('word'))}
          {hidden && does(<SvgIcon d={LINES} className="size-5" />, 'إظهار الآية', whole, () => show('verse'))}
        </div>
        {heard && <button onClick={() => pickVerse(heard)} className="stop-does mt-2 min-h-11 w-full text-[13px] transition active:scale-[.98]">انتقل إلى ما قرأت</button>}
        <button ref={main} onClick={goOn} className="stop-go mt-2 flex h-13 w-full items-center justify-center gap-2 rounded-full bg-accent text-bg outline-none transition hover:opacity-90 active:scale-[.98]"><SvgIcon d={MIC} className="size-5" /><b className="font-semibold">متابعة</b><span className="text-xs opacity-85">من أول الآية</span></button>
        <button onClick={passWord} className="mx-auto mt-1 block min-h-10 px-4 text-[13px] text-muted transition hover:text-ink">لم يكن خطأً، تابع</button>
      </div>
    </div>
  )
}

function Notice() {
  useBack(true, stopVoice)
  const ok = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    ok.current?.focus({ preventScroll: true })
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stopVoice() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  return (
    <div ref={leaves} className="fixed inset-0 z-[70] flex items-end justify-center px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom),calc(0.75rem+var(--sys-bottom,0px)))] sm:items-center" role="alertdialog" aria-modal="true" aria-labelledby="voice-notice" aria-describedby="voice-notice-text">
      <div className="fade-in absolute inset-0 bg-black/40" onClick={stopVoice} />
      <div className="sheet glass sheet-up relative max-h-full w-full max-w-sm overflow-y-auto rounded-3xl p-6 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-accent-soft text-accent"><SvgIcon d={MIC} className="size-6" /></span>
        <h2 id="voice-notice" className="mt-3 font-semibold">قبل أن تبدأ التسميع</h2>
        <div id="voice-notice-text" className="mt-2 space-y-2 text-sm leading-relaxed text-ink/90">
          <p>القرآن لا يؤخذ إلا بالمشافهة، فاقرأ على شيخ متقن.</p>
          <p className="text-muted">هذا التسميع مساعد على المراجعة فقط، وقد يخطئ: فينبّهك على قراءة صحيحة، أو تفوته غلطة.</p>
        </div>
        <button ref={ok} onClick={startVoice} className="mt-5 w-full rounded-xl bg-accent py-3 text-sm font-medium text-bg transition hover:opacity-90">فهمت، ابدأ</button>
      </div>
    </div>
  )
}

// first time: what it does, what it can't, and the one download it needs
function Intro({ error, size }: { error: string; size: number }) {
  useBack(true, stopVoice)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stopVoice() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  const points = [
    'اقرأ من أي موضع، فيجد الآية ويفتح صفحتها ويتابعك كلمة بكلمة.',
    'اختبر حفظك: اختر سورًا أو أجزاء أو أحزابًا، فيعطيك آية عشوائية وتكمل بعدها.',
    'تختفي الآيات حين تبدأ، وتظهر كل كلمة بعد أن تقرأها صحيحة. وإن أخطأت أو نسيت كلمة أوقفك.',
    'يعمل على جهازك: صوتك لا يُرسل إلى أي مكان.',
    'يوقفك عند الخطأ في الكلمات والتشكيل وأحكام التجويد الأساسية (المدود، الشدة، الغنة، الإخفاء، الإقلاب، القلقلة)، وقد يخطئ. لا يغني عن القراءة على معلّم.',
  ]
  return (
    <div ref={leaves} className="fixed inset-0 z-[70] flex items-end justify-center px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom),calc(0.75rem+var(--sys-bottom,0px)))] sm:items-center" role="dialog" aria-modal="true" aria-label="التسميع بالصوت (بيتا)">
      <div className="fade-in absolute inset-0 bg-black/40" onClick={stopVoice} />
      <div className="sheet glass sheet-up relative max-h-full w-full max-w-sm overflow-y-auto rounded-3xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold"><SvgIcon d={MIC} className="size-5 text-accent" />التسميع بالصوت <Beta className="text-xs" /></h2>
          <CloseButton onClick={stopVoice} className="-my-1 -ml-1" />
        </div>
        <p className="mt-2 text-xs text-accent">{have() ? 'تحديث: يتابعك أسرع ويسمعك أدق.' : 'نسخة تجريبية ما زلنا نحسّنها.'}</p>
        <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-ink/90">
          {points.map(p => <li key={p} className="flex gap-2.5"><span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" />{p}</li>)}
        </ul>
        {error && <p role="alert" className="mt-4 rounded-xl bg-[#e0626f]/12 px-3 py-2 text-sm text-[#e0626f]">{error}</p>}
        {VOICE_OLD_APP ? (
          <button onClick={async () => { location.href = updateLink((await fetchLatest()) ?? { version: 0, name: '', message: '', url: '' }) }}
            className="mt-5 w-full rounded-xl bg-accent py-3 text-sm font-medium text-bg transition hover:opacity-90">حدّث التطبيق لاستخدام الميكروفون</button>
        ) : (
          <>
            <button onClick={beginVoice} className="mt-5 w-full rounded-xl bg-accent py-3 text-sm font-medium text-bg transition hover:opacity-90">نزّل وابدأ{size > 0 && ` (${toArabicDigits(Math.round(size / 1e6))} ميجابايت)`}</button>
            <p className="mt-2 text-center text-xs text-muted">مرة واحدة فقط، ويُفضّل على الواي فاي.</p>
          </>
        )}
      </div>
    </div>
  )
}
