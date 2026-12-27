import { HIZB, JUZ, SURAHS, toArabicDigits, versesWord, type Division } from '../api'
import type { Seg } from '../recitePool'
import { CloseIcon } from './Icons'
import { NumBox } from './NumBox'
import Select from './Select'

// What to be asked about: runs of juz, runs of hizb, or verses of a surah, a row each. For the completion drill and the contest.
const KINDS: [Seg['kind'], string][] = [['juz', 'أجزاء'], ['hizb', 'أحزاب'], ['surah', 'سورة']]
const count = (s: number) => SURAHS[s - 1]?.versesCount ?? 0
export const surahOpts = SURAHS.map(s => ({ value: s.id, text: `${s.name} ${s.nameSimple} ${s.id}`, label: <span className="font-quran text-base leading-none">{s.name}</span>, hint: versesWord(s.versesCount) }))
const divOpts = (list: Division[], word: string) => list.map(d => ({ value: d.number, text: `${word} ${d.number} ${toArabicDigits(d.number)} ${SURAHS[d.first.s - 1]?.name ?? ''}`, label: `${word} ${toArabicDigits(d.number)}`, hint: <span className="font-quran">{SURAHS[d.first.s - 1]?.name} {toArabicDigits(d.first.a)}</span> }))
const juzOpts = divOpts(JUZ, 'الجزء'), hizbOpts = divOpts(HIZB, 'الحزب')
const seg = (on: boolean) => `rounded-lg px-3 py-1.5 transition ${on ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`
export const newSeg = (): Seg => ({ kind: 'surah', s: 1, from: 1, to: count(1) })

export function segName(g: Seg) {
  const ar = toArabicDigits, run = `${ar(g.from)}–${ar(g.to)}`
  if (g.kind === 'surah') return `سورة ${SURAHS[g.s - 1]?.name ?? ''}${g.from !== 1 || g.to !== count(g.s) ? ` ${run}` : ''}`
  return `${g.kind === 'juz' ? 'الجزء' : 'الحزب'} ${g.from === g.to ? ar(g.from) : run}`
}

export function ScopeRows({ segs, onChange }: { segs: Seg[]; onChange: (segs: Seg[]) => void }) {
  const setSeg = (i: number, g: Seg) => onChange(segs.map((x, j) => (j === i ? g : x)))
  const setKind = (i: number, kind: Seg['kind']) => { if (segs[i].kind !== kind) setSeg(i, kind === 'surah' ? newSeg() : { kind, from: 1, to: 1 }) }
  return (
    <div className="divide-y divide-line/70">
      {segs.map((g, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm">
          <div className="flex rounded-xl border border-line bg-bg-2/60 p-0.5 text-xs" role="radiogroup" aria-label="نوع النطاق">
            {KINDS.map(([k, label]) => <button key={k} role="radio" aria-checked={g.kind === k} onClick={() => setKind(i, k)} className={seg(g.kind === k)}>{label}</button>)}
          </div>
          {g.kind === 'surah' ? <>
            <Select className="w-44" wide value={g.s} onChange={s => setSeg(i, { kind: 'surah', s, from: 1, to: count(s) })} options={surahOpts} />
            <span className="text-muted">من آية</span>
            <NumBox label="من آية" value={g.from} max={count(g.s)} onChange={from => setSeg(i, { ...g, from })} />
            <span className="text-muted">إلى آية</span>
            <NumBox label="إلى آية" value={g.to} max={count(g.s)} onChange={to => setSeg(i, { ...g, to })} />
            {(g.from !== 1 || g.to !== count(g.s)) && <button onClick={() => setSeg(i, { ...g, from: 1, to: count(g.s) })} className="text-xs text-muted hover:text-accent">السورة كاملة</button>}
          </> : <>
            <span className="text-muted">من</span>
            <Select className="w-36" wide value={g.from} onChange={from => setSeg(i, { ...g, from, to: Math.max(from, g.to) })} options={g.kind === 'juz' ? juzOpts : hizbOpts} />
            <span className="text-muted">إلى</span>
            <Select className="w-36" wide value={g.to} onChange={to => setSeg(i, { ...g, to, from: Math.min(to, g.from) })} options={g.kind === 'juz' ? juzOpts : hizbOpts} />
          </>}
          {segs.length > 1 && <button onClick={() => onChange(segs.filter((_, j) => j !== i))} className="mr-auto grid size-7 place-items-center rounded-full text-muted hover:text-[#e0626f]" aria-label="إزالة النطاق"><CloseIcon /></button>}
        </div>
      ))}
    </div>
  )
}
