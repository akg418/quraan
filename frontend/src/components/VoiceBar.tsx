import { useCallback, useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import { fetchLatest, updateLink } from '../app'
import { MODEL_MB, VOICE_OLD_APP, beginVoice, findAgain, passWord, pickVerse, setHide, showWord, speaking, startVoice, stopVoice, useHeard, useVoice, pauseVoice, resumeVoice } from '../voice/voice'
import { micBands } from '../voice/mic'
import { CheckIcon, ChevronUpIcon, CloseIcon, SvgIcon } from './Icons'
import Switch from './Switch'
import { DrillPanel, DrillStrip, SHUFFLE, drillAsks } from './VoiceDrill'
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

// The voice itself while reciting, the microphone while silent (drawn directly: no re-render per sound). Pressed, it
// closes the microphone and keeps the place; pressed again, it goes on.
// press, label: from the folded bar, whose button this is too
function Pulse({ stopped, paused, busy, press, label }: { stopped: boolean; paused: boolean; busy: boolean; press?: Press; label?: string }) {
  const box = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = box.current!, bars = [...el.querySelectorAll<HTMLElement>('i')], v = [0, 0, 0, 0, 0]
    let id = 0, last = -REST
    const draw = (now: number) => {
      if (speaking()) last = now
      const on = now - last < REST, b = micBands()
      // the low bands, the strongest of a voice, go in the middle
      ;[3, 1, 0, 2, 4].forEach((band, i) => {
        const to = on ? b[band] ** 1.5 : 0
        v[i] += (to - v[i]) * (to > v[i] ? 0.5 : 0.18)
        bars[i].style.transform = `scaleY(${0.16 + 0.84 * v[i]})`
      })
      el.dataset.on = String(on)
      el.style.setProperty('--v', String((v[1] + v[2] + v[3]) / 3))
      id = requestAnimationFrame(draw)
    }
    id = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <button ref={box} disabled={busy} onClick={() => (paused ? resumeVoice() : pauseVoice())} {...press} aria-pressed={!paused}
      aria-label={label ?? (paused ? 'افتح الميكروفون' : 'أغلق الميكروفون')} title={paused ? 'افتح الميكروفون' : 'أغلق الميكروفون'} className={`voice-pulse ${paused ? 'is-paused' : stopped ? 'is-stopped' : ''}`}>
      <span className="voice-bars"><i /><i /><i /><i /><i /></span>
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
  const [panel, setPanel] = useState(false)
  const closed = useRef(false) // the microphone was closed for the panel, not by the reader
  const openPanel = () => { closed.current = !v.paused; pauseVoice(); setPanel(true) }
  const closePanel = useCallback(() => { setPanel(false); if (closed.current) resumeVoice(); closed.current = false }, [])
  // folds while it only follows; looking for the verse, asking for one or an error keep it open. A mistake turns the
  // folded button red, and opened to read about it, the bar stays longer.
  const off = !!v.wrong || v.unsure
  const fold = useFold((v.status === 'following' || v.status === 'finished') && !panel && !v.error && !drillAsks(v), barsHidden, onFold, off ? 9000 : undefined)
  const at = v.wrong ? `${v.wrong.at.s}:${v.wrong.at.a}:${v.wrong.at.p}` : ''
  const name = (s: number) => surahs[s - 1]?.name ?? ''
  const ref = (x: { s: number; a: number }) => <><span className="font-quran text-base">{name(x.s)}</span> {toArabicDigits(Math.max(1, x.a))}</>
  if (v.status === 'off') return null
  if (v.status === 'intro') return <Intro error={v.error} />
  const btn = 'shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition'
  const why = v.wrong && {
    skip: 'نسيت كلمة', word: 'كلمة غير مطابقة', extra: 'كلمة زائدة قبل هذا الموضع', verse: 'هذه ليست الآية التالية',
  }[v.wrong.kind]
  if (fold.folded) {
    const say = why || (v.unsure ? 'ما سمعته لا يوافق هذا الموضع' : '')
    return (
      <Folded place={folds} name="التسميع بالصوت" alert={off} onTap={() => { if (off) fold.open(); else if (v.paused) resumeVoice(); else pauseVoice() }} onOpen={fold.open}>{press => (
        <>
          <Pulse stopped={off} paused={v.paused && !off} busy={false} press={press} label={`${say ? `${say}، اضغط للتفاصيل` : v.paused ? 'افتح الميكروفون' : 'أغلق الميكروفون'}، اضغط مطولًا لفتح التسميع بالصوت`} />
          <span className="sr-only" role="alert">{say}</span>
        </>
      )}</Folded>
    )
  }
  return (
    <div ref={fold.bar} className="fade-in fixed left-1/2 z-40 w-[min(640px,calc(100vw-16px))] -translate-x-1/2" style={{ bottom: `calc(${bottom}px + var(--sys-bottom, 0px))` }} data-voice-bar role="region" aria-label="التسميع بالصوت">
      <div className={`rounded-2xl border bg-bg-2/95 shadow-2xl backdrop-blur ${v.wrong ? 'border-[#e0626f]/60' : 'border-accent/35'}`}>
        {panel ? <DrillPanel onClose={closePanel} /> : <DrillStrip />}
        {!panel && !v.drill && v.status === 'finding' && !heard && !v.hits.length && (
          <button onClick={openPanel} className="flex w-full items-center gap-2 border-b border-line px-3.5 py-2.5 text-right text-xs text-muted transition hover:text-ink">
            <SvgIcon d={SHUFFLE} className="size-4 shrink-0 text-accent" /><span className="flex-1">اختبرني: آية عشوائية مما أختاره، وأكمل بعدها</span><ChevronUpIcon />
          </button>
        )}
        {!panel && v.status === 'finding' && heard && (
          <div className="flex items-center gap-3 border-b border-line px-3.5 py-2.5">
            <Seeking />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-muted">أبحث في المصحف عن</p>
              <p className="font-quran text-lg leading-loose text-ink"><HeardWords /></p>
            </div>
          </div>
        )}
        {!panel && v.unsure && !v.wrong && v.status === 'following' && (
          <div className="border-b border-line px-3.5 py-2.5" role="status">
            <p className="text-sm text-ink">ما سمعته لا يوافق هذا الموضع</p>
            {heard && <p className="font-quran text-base leading-loose text-muted"><HeardWords /></p>}
            {v.next && !v.hide && <p className="text-xs text-muted">أكمل من: <b className="font-quran text-lg font-normal text-ink">{v.next.t}</b></p>}
          </div>
        )}
        {!panel && v.hits.length > 0 && v.status === 'finding' && (
          <div className="border-b border-line p-2.5">
            <p className="mb-2 px-1 text-xs text-muted">تبدأ عدة آيات بما قرأت. أكمل القراءة، أو اختر:</p>
            <div className="flex flex-wrap gap-1.5">
              {v.hits.map(h => <button key={`${h.s}:${h.a}:${h.p}`} onClick={() => pickVerse(h)} className={`${btn} bg-accent-soft text-accent hover:bg-accent/20`}>{ref(h)}</button>)}
            </div>
          </div>
        )}
        {!panel && v.wrong && (
          <div className="border-b border-line p-3" role="alert">
            <p className="text-sm font-medium text-[#e0626f]">{why}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {v.wrong.heard && <>قرأت من سورة {ref(v.wrong.heard)}. </>}
              المطلوب في سورة {ref(v.wrong.at)}{v.hide && shown !== at ? '' : <>: <b className="font-quran text-lg font-normal text-ink">{v.wrong.at.t}</b></>}. أعدها صحيحة لتكمل.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {v.hide && shown !== at && <button onClick={() => { setShown(at); showWord() }} className={`${btn} bg-accent-soft text-accent hover:bg-accent/20`}>أظهر الكلمة</button>}
              <button onClick={passWord} className={`${btn} border border-line text-ink hover:border-accent/50`}>تجاوزها</button>
              {v.wrong.heard && <button onClick={() => pickVerse(v.wrong!.heard!)} className={`${btn} border border-line text-ink hover:border-accent/50`}>انتقل إلى ما قرأت</button>}
            </div>
          </div>
        )}
        <div className="flex items-center gap-2.5 px-2.5 py-1.5">
          <Pulse stopped={!!v.wrong} paused={v.paused} busy={v.status === 'loading'} />
          <div className="min-w-0 flex-1 leading-tight" aria-live="polite">
            <div className="flex items-center gap-1.5 text-sm">
              <span className="truncate">{
                v.status === 'loading' ? (v.got ? `جارٍ التنزيل ${toArabicDigits(Math.round(v.got / 1e4 / MODEL_MB))}٪` : 'جارٍ التجهيز…')
                  : v.status === 'finding' ? 'اقرأ من أي موضع…'
                    : v.status === 'finished' ? 'ختمت، تقبّل الله'
                      : v.next ? <><span className="max-sm:hidden">سورة </span>{ref(v.said ?? v.next)}</> : ''
              }</span><Beta />
            </div>
            <div className="truncate text-[11px] text-muted">{
              v.error || (v.paused && !panel ? 'الميكروفون مغلق، اضغط عليه لتكمل' : v.status === 'loading' ? (v.got ? `${toArabicDigits(Math.round(v.got / 1e6))} من ${toArabicDigits(MODEL_MB)} ميجابايت، مرة واحدة فقط` : 'لحظات') : v.status === 'finding' ? 'سأجد الآية وأتابعك'
                : v.right ? <span className="inline-flex items-center gap-1 text-accent"><CheckIcon className="size-3" />صحيح، أكمل</span>
                : v.mistakes ? `تنبيهات: ${toArabicDigits(v.mistakes)}` : 'أتابع قراءتك')
            }</div>
          </div>
          {v.status === 'following' && !v.drill && !panel && <button onClick={findAgain} className={`${btn} text-muted hover:text-ink max-sm:hidden`} title="اقرأ من موضع آخر">موضع آخر</button>}
          {v.status !== 'loading' && (
            <button onClick={panel ? closePanel : openPanel} aria-expanded={panel} aria-label="الاختبار وما سمّعته" title="الاختبار وما سمّعته"
              className={`grid size-9 shrink-0 place-items-center rounded-full transition hover:bg-accent-soft ${panel ? 'text-accent' : 'text-muted hover:text-ink'}`}><SvgIcon d={SHUFFLE} className="size-4" /></button>
          )}
          <button role="switch" aria-checked={v.hide} onClick={() => setHide(!v.hide)} className="flex shrink-0 items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-xs text-ink" title="يبقى النص مخفيًا حتى تقرأه">
            إخفاء <Switch slim on={v.hide} />
          </button>
          <button onClick={stopVoice} aria-label="إنهاء التسميع" title="إنهاء" className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink"><CloseIcon className="size-4" /></button>
        </div>
      </div>
    </div>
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
      <div className="sheet-up relative w-full rounded-t-3xl border-t border-accent/35 bg-bg-2/98 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl sm:border">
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
