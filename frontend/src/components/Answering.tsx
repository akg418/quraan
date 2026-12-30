import { SURAHS, toArabicDigits, versesWord, tied } from '../api'
import type { Expected } from '../voice/track'
import { hasModel, useEar, useModelGot, type Due } from '../voice/answer'
import { MODEL_MB, MODEL_SIZE } from '../voice/voice'
import { NumBox } from './NumBox'

// What the completion drill and the contest share: the verses due, covered until they are said, and the microphone.
type Ear = ReturnType<typeof useEar>
const MIC = 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3'
export const surahName = (s: number) => SURAHS[s - 1]?.name ?? ''

const Mark = ({ a }: { a: number }) => <span className="text-accent/80">﴿{toArabicDigits(a)}﴾</span>
export const VerseText = ({ words }: { words: Expected[] }) => <>{tied(words.map(w => w.t).join(' '))} {words[0] && <Mark a={words[0].a} />}</>

// after a verb or «من»: آيتين
export const versesOf = (n: number) => (n === 2 ? 'آيتين' : versesWord(n))
const versesIn = (ws: Expected[]) => new Set(ws.map(w => `${w.s}:${w.a}`)).size
export function askWord(due: Due, opening: boolean) {
  const n = versesIn(due.text)
  if (opening) return n === 1 ? 'قل أول الآية التالية' : `قل أول كل آية من ${versesOf(n)} بعدها`
  return n === 1 ? 'ما الآية التي تليها؟' : `أكمل ${versesOf(n)} بعدها`
}

// open: all of it shows. Otherwise each word once it has been said right. What was only to be begun is shown faint after its opening.
export function DueText({ due, from, open, ear, slips = ear?.slips ?? [] }: { due: Due; from: number; open: boolean; ear?: Ear | null; slips?: Expected[] }) {
  const ask = new Set(due.ask), verses: Expected[][] = []
  for (const w of due.text) { const v = verses.at(-1); if (v && v[0].s === w.s && v[0].a === w.a) v.push(w); else verses.push([w]) }
  return (
    <>
      {verses.map((v, i) => {
        const surah = v[0].s !== (i ? verses[i - 1][0].s : from)
        return (
          <span key={`${v[0].s}:${v[0].a}`}>
            {surah && <span className={`block text-base text-muted ${open ? '' : 'invisible'}`}>سورة {surahName(v[0].s)}</span>}
            {v.map(w => {
              const said = open || !!ear?.said.has(w), wrong = ear?.wrong === w && !open, slip = slips.some(x => x.s === w.s && x.a === w.a && x.p === w.p)
              return <span key={w.p}><span aria-hidden={!said} className={`rounded-md transition-colors duration-300 ${said ? (slip ? 'text-[#e0626f]' : open && !ask.has(w) ? 'text-muted' : '') : `text-transparent select-none ${wrong ? 'bg-[#e0626f]/25' : ear && ask.has(w) ? 'bg-ink/[0.06]' : ''}`}`}>{tied(w.t)}</span> </span>
            })}
            <span className={open ? '' : 'opacity-40'}><Mark a={v[0].a} /></span>{' '}
          </span>
        )
      })}
    </>
  )
}

// how it is going, in a few words
export function EarLine({ ear }: { ear: Ear }) {
  if (ear.wrong) return <p className="text-sm text-[#e0626f]" role="status">توقّف: ليست هذه الكلمة. أعد الآية من أولها</p>
  if (ear.status === 'done') return <p className="text-sm text-accent" role="status">{ear.slips.length ? `اكتملت، مع ${ear.slips.length === 1 ? 'خطأ واحد' : ear.slips.length === 2 ? 'خطأين' : `${toArabicDigits(ear.slips.length)} أخطاء`}` : 'أحسنت'}</p>
  if (ear.status === 'listening') return <p className="flex items-center gap-2 text-sm text-muted" role="status"><i className="size-2 animate-pulse rounded-full bg-accent" />{ear.said.size ? 'أكمل…' : 'أسمعك…'}</p>
  return null
}

export function VoiceButton({ on, loading, onClick, label = 'سمّع بصوتك', off = 'أغلق الميكروفون' }: { on: boolean; loading: boolean; onClick: () => void; label?: string; off?: string }) {
  const got = useModelGot()
  const first = !on && !loading && !hasModel()
  return (
    <button onClick={onClick} aria-pressed={on} className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm transition ${on ? 'border-accent bg-accent-soft text-accent' : 'border-line hover:border-accent/50 hover:text-accent'}`}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={MIC} /></svg>
      {loading ? (got ? `يُنزَّل ${toArabicDigits(Math.min(99, Math.floor((100 * got) / MODEL_SIZE)))}٪ · إلغاء` : 'لحظة… · إلغاء') : on ? off : label}
      {first && <span className="text-xs text-muted">(تنزيل {toArabicDigits(MODEL_MB)} م.ب مرة واحدة)</span>}
    </button>
  )
}

const pill = (on: boolean) => `rounded-lg px-3 py-1.5 transition ${on ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`
export function HowRow({ ahead, opening, max, onChange }: { ahead: number; opening: boolean; max: number; onChange: (h: { ahead: number; opening: boolean }) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-5 py-3 text-sm">
      <span className="flex items-center gap-2"><span className="text-muted">أكمل بعدها</span><NumBox label="عدد الآيات بعدها" value={ahead} max={max} onChange={n => onChange({ ahead: n, opening })} /><span className="text-muted">{ahead > 2 && ahead < 11 ? 'آيات' : 'آية'}</span></span>
      <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-xs" role="radiogroup" aria-label="ما يُقال من كل آية">
        {([[false, 'الآية كاملة'], [true, 'أولها فقط']] as const).map(([v, text]) => <button key={text} role="radio" aria-checked={opening === v} onClick={() => onChange({ ahead, opening: v })} className={pill(opening === v)}>{text}</button>)}
      </div>
    </div>
  )
}
