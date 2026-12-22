import { useCallback, useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import { fetchLatest, updateLink } from '../app'
import { MODEL_MB, VOICE_OLD_APP, beginVoice, passWord, pickVerse, setHide, showWord, speaking, startVoice, stopVoice, useHeard, useVoice, pauseVoice, resumeVoice } from '../voice/voice'
import { micBands } from '../voice/mic'
import { CheckIcon, CloseIcon, SvgIcon } from './Icons'
import Switch from './Switch'
import { DrillStrip, SHUFFLE, VoiceSheet, drillAsks } from './VoiceDrill'
import { Mini, SoundBars } from './Sheet'
import { Folded, useFold } from './Fold'
import type { Place, Press } from './Fold'
import { useBack } from '../back'

export const MIC = 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM6 11v1a6 6 0 0012 0v-1M12 18v3'
export const Beta = ({ className = '' }: { className?: string }) => <span className={`rounded-full border border-accent/50 px-1.5 py-px text-[10px] leading-4 font-medium text-accent ${className}`}>بيتا</span>

// the button in the middle of the reader's bottom bar
export function VoiceButton({ className }: { className: string }) {
  return (
    <button onClick={startVoice} aria-label="التسميع بالصوت (بيتا)" title="التسميع بالصوت (بيتا): اقرأ من أي موضع" className={`relative ${className}`}>
      <SvgIcon d={MIC} className="size-5" />
      <span className="absolute -top-1 -left-2 rounded-full bg-accent px-1 text-[9px] leading-3.5 font-medium text-bg" aria-hidden>بيتا</span>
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

// looking through the mushaf: the verse ornament (two crossed squares) turning around what was heard
const Seeking = () => (
  <svg viewBox="0 0 32 32" className="voice-seek size-8 shrink-0" fill="none" stroke="currentColor" aria-hidden>
    <g className="voice-seek-a"><rect x="7" y="7" width="18" height="18" rx="1.5" /></g>
    <g className="voice-seek-b"><rect x="7" y="7" width="18" height="18" rx="1.5" /></g>
    <circle cx="16" cy="16" r="2.5" fill="currentColor" stroke="none" />
  </svg>
)

// the words being heard, each coming in as it is said
function HeardWords() {
  const words = useHeard().split(' ').filter(Boolean), from = Math.max(0, words.length - 12)
  return <>{from > 0 && '… '}{words.slice(from).map((w, i) => <span key={from + i} className="fade-in">{w} </span>)}</>
}

export default function VoiceBar({ surahs, bottom, folds, onFold, barsHidden }: { surahs: Surah[]; bottom: number; folds: Place; onFold: (folded: boolean) => void; barsHidden: boolean }) {
  const v = useVoice(), heard = useHeard()
  const [shown, setShown] = useState('') // the stopped-at word, uncovered on request
  const [panel, setPanel] = useState<false | 'say' | 'ask'>(false)
  const closed = useRef(false) // the microphone was closed for the panel, not by the reader
  const openPanel = (tab: 'say' | 'ask' = v.drill ? 'ask' : 'say') => { if (v.status === 'loading') return; closed.current = !v.paused; pauseVoice(); setPanel(tab) }
  const closePanel = useCallback(() => { setPanel(false); if (closed.current) resumeVoice(); closed.current = false }, [])
  // folds while it only follows; looking for the verse, asking for one or an error keep it open. A mistake turns the
  // folded button red, and opened to read about it, the bar stays longer.
  const off = !!v.wrong || v.unsure
  const fold = useFold((v.status === 'following' || v.status === 'finished') && !panel && !v.error && !drillAsks(v), barsHidden, onFold, off ? 9000 : v.paused ? 8000 : undefined)
  useBack(v.status !== 'off' && v.status !== 'intro', stopVoice) // back ends the recitation, and the page stays
  const at = v.wrong ? `${v.wrong.at.s}:${v.wrong.at.a}:${v.wrong.at.p}` : ''
  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const ref = (x: { s: number; a: number }) => <><span className="font-quran text-base">{name(x.s)}</span> {toArabicDigits(Math.max(1, x.a))}</>
  if (v.status === 'off') return null
  if (v.status === 'intro') return <Intro error={v.error} />
  const btn = 'min-h-10 shrink-0 rounded-xl px-4 text-[13px] font-medium transition'
  const why = v.wrong && {
    skip: 'نسيت كلمة', word: 'كلمة غير مطابقة', extra: 'كلمة زائدة قبل هذا الموضع', verse: 'هذه ليست الآية التالية',
  }[v.wrong.kind]
  if (fold.folded) {
    const say = why || (v.unsure ? 'ما سمعته لا يوافق هذا الموضع' : '')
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
  // one thing at a time over the bar: a mistake first
  const above = v.wrong ? (
    <div className="p-4" role="alert">
      <p className="text-sm font-semibold text-[#e0626f]">{why}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">
        {v.wrong.heard && <>قرأت من سورة {ref(v.wrong.heard)}. </>}
        {v.hide && shown !== at ? 'أعدها صحيحة لتكمل.' : <>المطلوب: <b className="font-quran text-xl font-normal text-ink">{v.wrong.at.t}</b> أعدها لتكمل.</>}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {v.hide && shown !== at && <button onClick={() => { setShown(at); showWord() }} className={`${btn} bg-accent-soft text-accent hover:bg-accent/20`}>أظهر الكلمة</button>}
        <button onClick={passWord} className={`${btn} bg-ink/[0.07] hover:bg-ink/[0.12]`}>تجاوزها</button>
        {v.wrong.heard && <button onClick={() => pickVerse(v.wrong!.heard!)} className={`${btn} bg-ink/[0.07] hover:bg-ink/[0.12]`}>انتقل إلى ما قرأت</button>}
      </div>
    </div>
  ) : v.drill ? <DrillStrip /> : finding && v.hits.length > 0 ? (
    <div className="p-4">
      <p className="mb-2.5 text-[13px] text-muted">تبدأ عدة آيات بما قرأت. أكمل القراءة، أو اختر:</p>
      <div className="flex flex-wrap gap-2">
        {v.hits.map(h => <button key={`${h.s}:${h.a}:${h.p}`} onClick={() => pickVerse(h)} className={`${btn} bg-accent-soft text-accent hover:bg-accent/20`}>{ref(h)}</button>)}
      </div>
    </div>
  ) : finding && heard ? (
    <div className="flex items-center gap-3 px-4 py-3">
      <Seeking />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted">أبحث في المصحف عن</p>
        <p className="font-quran text-lg leading-loose text-ink"><HeardWords /></p>
      </div>
    </div>
  ) : finding ? (
    <button onClick={() => openPanel('ask')} className="flex w-full items-center gap-2.5 px-4 py-3.5 text-right text-[13px] text-muted transition hover:text-ink">
      <SvgIcon d={SHUFFLE} className="size-4 shrink-0 text-accent" /><span className="flex-1">اختبرني: آية عشوائية مما أختاره، وأكمل بعدها</span><SvgIcon d="M15 6l-6 6 6 6" className="size-4" />
    </button>
  ) : v.unsure && v.status === 'following' ? (
    <div className="px-4 py-3" role="status">
      <p className="text-sm">ما سمعته لا يوافق هذا الموضع</p>
      {heard && <p className="font-quran text-base leading-loose text-muted"><HeardWords /></p>}
      {v.next && !v.hide && <p className="text-xs text-muted">أكمل من: <b className="font-quran text-lg font-normal text-ink">{v.next.t}</b></p>}
    </div>
  ) : null
  return (
    <>
      <Mini bar={fold.bar} bottom={`calc(${bottom}px + var(--sys-bottom, 0px))`} name="التسميع بالصوت" onUp={openPanel} onDown={fold.shut} above={!panel && above} alert={!!v.wrong} data-voice-bar>
        <button onClick={() => openPanel()} aria-haspopup="dialog" aria-label="خيارات التسميع بالصوت" disabled={v.status === 'loading'} className="min-w-0 flex-1 px-2 py-1.5 text-right leading-snug" aria-live="polite">
          <span className="flex items-center gap-1.5 text-[15px] font-semibold">
            <span className="q-trunc">{
              v.status === 'loading' ? (v.got ? `جارٍ التنزيل ${toArabicDigits(Math.round(v.got / 1e4 / MODEL_MB))}٪` : 'جارٍ التجهيز…')
                : finding ? 'اقرأ من أي موضع…' : v.status === 'finished' ? 'ختمت، تقبّل الله' : 'التسميع'
            }</span><Beta />
          </span>
          <span className={`block q-trunc text-xs ${v.error ? 'text-[#e0626f]' : 'text-muted'}`}>{
            v.error || (v.paused && !panel ? 'الميكروفون مغلق، اضغط عليه لتكمل' : v.status === 'loading' ? (v.got ? `${toArabicDigits(Math.round(v.got / 1e6))} من ${toArabicDigits(MODEL_MB)} ميجابايت، مرة واحدة فقط` : 'لحظات') : finding ? 'سأجد الآية وأتابعك'
              : v.wrong ? 'راجع الكلمة'
              : v.right ? <span className="inline-flex items-center gap-1 text-accent"><CheckIcon className="size-3" />صحيح، أكمل</span>
              : v.mistakes ? `تنبيهات: ${toArabicDigits(v.mistakes)}` : 'أتابع قراءتك')
          }</span>
        </button>
        {v.status === 'loading' ? (
          <button onClick={stopVoice} aria-label="إنهاء التسميع" title="إنهاء" className="grid size-11 shrink-0 place-items-center rounded-full text-muted transition hover:text-ink"><CloseIcon className="size-4" /></button>
        ) : (
          <button role="switch" aria-checked={v.hide} onClick={() => setHide(!v.hide)} className="ml-1 flex h-11 shrink-0 items-center gap-2 px-2 text-[13px]" title="يبقى النص مخفيًا حتى تقرأه">إخفاء <Switch soft on={v.hide} /></button>
        )}
        <Pulse stopped={!!v.wrong} paused={v.paused} busy={v.status === 'loading'} />
      </Mini>
      {panel && <VoiceSheet first={panel} onClose={closePanel} />}
    </>
  )
}

// first time: what it does, what it can't, and the one download it needs
function Intro({ error }: { error: string }) {
  useBack(true, stopVoice)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stopVoice() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  const points = [
    'اقرأ من أي موضع، فيجد الآية ويفتح صفحتها ويتابعك كلمة بكلمة.',
    'اختبر حفظك: اختر سورًا أو أجزاء أو أحزابًا، فيعطيك آية عشوائية وتكمل بعدها.',
    'يمكنك إخفاء النص ليظهر ما تقرؤه فقط، وينبّهك إن نسيت كلمة أو انتقلت إلى آية أخرى.',
    'يعمل على جهازك: صوتك لا يُرسل إلى أي مكان.',
    'يتابع الكلمات لا التشكيل ولا التجويد، وقد يخطئ. لا يغني عن القراءة على معلّم.',
  ]
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="التسميع بالصوت (بيتا)">
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={stopVoice} />
      <div className="sheet glass sheet-up relative w-full rounded-t-[28px] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-[28px]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold"><SvgIcon d={MIC} className="size-5 text-accent" />التسميع بالصوت <Beta className="text-xs" /></h2>
          <button onClick={stopVoice} aria-label="إغلاق" className="grid size-8 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-ink"><CloseIcon className="size-4" /></button>
        </div>
        <p className="mt-2 text-xs text-accent">نسخة تجريبية ما زلنا نحسّنها.</p>
        <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-ink/90">
          {points.map(p => <li key={p} className="flex gap-2.5"><span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" />{p}</li>)}
        </ul>
        {error && <p role="alert" className="mt-4 rounded-xl bg-[#e0626f]/12 px-3 py-2 text-sm text-[#e0626f]">{error}</p>}
        {VOICE_OLD_APP ? (
          <button onClick={async () => { location.href = updateLink((await fetchLatest()) ?? { version: 0, name: '', message: '', url: '' }) }}
            className="mt-5 w-full rounded-xl bg-accent py-3 text-sm font-medium text-bg transition hover:opacity-90">حدّث التطبيق لاستخدام الميكروفون</button>
        ) : (
          <>
            <button onClick={beginVoice} className="mt-5 w-full rounded-xl bg-accent py-3 text-sm font-medium text-bg transition hover:opacity-90">نزّل وابدأ ({toArabicDigits(MODEL_MB)} ميجابايت)</button>
            <p className="mt-2 text-center text-xs text-muted">مرة واحدة فقط، ويُفضّل على الواي فاي.</p>
          </>
        )}
        <p className="mt-3 text-center text-[10px] text-muted" dir="ltr">Model: mrmuminov/quran-fastconformer-ctc-ar, from NVIDIA FastConformer · CC BY 4.0</p>
      </div>
    </div>
  )
}
