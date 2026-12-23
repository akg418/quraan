import { useEffect, useMemo, useState } from 'react'
import { HIZB, JUZ, SURAHS, toArabicDigits, versesWord as verses } from '../api'
import { CFG_KEY, loadCfg, ls, type Seg } from '../recitePool'
import { askRandom, canAsk, clearPast, endDrill, findAgain, reciteFrom, sayVerse, setHide, setTajweed, startDrill, stopVoice, usePast, useVoice, voicePool } from '../voice/voice'
import { CloseButton, CheckIcon, CloseIcon, SvgIcon } from './Icons'
import { Card, Go, Line, Main, PickList, Pills, Sheet, Stepper, Tabs, Toggle } from './Sheet'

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

function label(g: Seg) {
  if (g.kind === 'surah') return <>سورة <span className="font-quran text-base">{name(g.s)}</span>{(g.from !== 1 || g.to !== count(g.s)) && <span className="text-muted"> {ar(g.from)}–{ar(g.to)}</span>}</>
  const word = g.kind === 'juz' ? 'الجزء' : 'الحزب'
  return g.from === g.to ? `${word} ${ar(g.from)}` : `${word} ${ar(g.from)}–${ar(g.to)}`
}

type Tab = 'say' | 'ask' | 'past'
// Everything about reciting by voice: how it goes, the test, and what was recited before.
export function VoiceSheet({ first, onClose }: { first: Tab; onClose: () => void }) {
  const { drill, hide, tajweed } = useVoice()
  const [tab, setTab] = useState<Tab>(first)
  const [pick, setPick] = useState<'s' | 'from' | 'to' | null>(null)
  const [segs, setSegs] = useState<Seg[]>(() => loadCfg().segs)
  const [want, setWant] = useState<number>(() => ls.get(WANT, 3))
  const [draft, setDraft] = useState<Seg>({ kind: 'surah', s: 78, from: 1, to: count(78) })
  const past = usePast()
  const pool = useMemo(() => voicePool(segs), [segs])
  const size = pool.reduce((n, [lo, hi]) => n + hi - lo + 1, 0), ok = canAsk(pool)
  useEffect(() => ls.set(CFG_KEY, { segs }), [segs])
  useEffect(() => ls.set(WANT, want), [want])
  const has = segs.some(g => JSON.stringify(g) === JSON.stringify(draft))
  const word = draft.kind === 'juz' ? 'الجزء' : 'الحزب'
  const from = (from: number) => setDraft({ ...draft, from, to: Math.max(from, draft.to) })
  const to = (to: number) => setDraft({ ...draft, to, from: Math.min(to, draft.from) })
  return (
    <Sheet name="التسميع بالصوت" onClose={onClose}>{close => {
      const start = (say: boolean) => { startDrill(pool, want, say); close() }
      if (pick === 's' && draft.kind === 'surah') return <PickList title="السورة" value={draft.s} options={surahOpts} onPick={s => setDraft({ kind: 'surah', s, from: 1, to: count(s) })} onBack={() => setPick(null)} />
      if (pick && draft.kind !== 'surah') return <PickList title={pick === 'from' ? `من ${word}` : `إلى ${word}`} value={pick === 'from' ? draft.from : draft.to} options={draft.kind === 'juz' ? juzOpts : hizbOpts} onPick={pick === 'from' ? from : to} onBack={() => setPick(null)} />
      return (
        <>
          <div className="flex items-start gap-1.5">
            <div className="min-w-0 flex-1"><Tabs name="التسميع بالصوت" value={tab} onChange={setTab} tabs={[['say', 'التسميع'], ['ask', 'اختبرني'], ['past', 'ما سمّعته']]} /></div>
            <CloseButton label="إنهاء التسميع" onClick={stopVoice} className="mt-1 -ml-1.5" />
          </div>
          {tab === 'say' ? (
            <Card>
              <Toggle on={hide} title="إخفاء النص" note="تظهر الكلمة بعد أن تقرأها" onClick={() => setHide(!hide)} />
              <Toggle on={tajweed} title="تدقيق التشكيل والتجويد" note="ملاحظات على الحركات والمدود والغنة وغيرها، لا توقفك وقد تخطئ" onClick={() => setTajweed(!tajweed)} />
              {!drill && <Go title="ابدأ من موضع آخر" note="اقرأ أي آية، فأجدها وأتابعك" onClick={() => { findAgain(); close() }} />}
            </Card>
          ) : tab === 'past' ? (
            <div className="scroll-thin mb-3 max-h-[min(52vh,24rem)] min-h-40 overflow-y-auto overscroll-contain rounded-2xl bg-ink/[0.055]">
              {!past.length ? <p className="grid h-40 place-items-center px-6 text-center text-[13px] text-muted">ما تسمّعه بصوتك يظهر هنا، آخر ٣٠ مرة.</p> : <>
                {past.map(x => (
                  <button key={x.at} onClick={() => { reciteFrom(x); close() }} title="سمّع من هنا مرة أخرى" className="flex min-h-13 w-full items-center justify-between gap-3 border-b border-ink/[0.05] px-4 text-right transition hover:bg-accent-soft">
                    <span className="min-w-0 q-trunc">{name(x.s)} <span className="text-muted">من آية {ar(x.a)}</span></span>
                    <span className="shrink-0 text-xs text-muted">{x.n ? verses(x.n) : 'لم تكتمل آية'}{x.m > 0 && <span className="text-[#e0626f]"> · {x.m === 1 ? 'تنبيه' : `${ar(x.m)} تنبيهات`}</span>}</span>
                  </button>
                ))}
                <button onClick={clearPast} className="block min-h-11 w-full text-center text-xs text-muted transition hover:text-[#e0626f]">مسح السجل</button>
              </>}
            </div>
          ) : (
            <>
              <p className="mb-2.5 px-1 text-[13px] text-muted">أعطيك آية عشوائية مما تختاره، وتكمل أنت بعدها.</p>
              <Tabs name="نوع النطاق" value={draft.kind} tabs={KINDS} onChange={k => setDraft(k === 'surah' ? { kind: k, s: 78, from: 1, to: count(78) } : { kind: k, from: 30, to: 30 })} />
              <Card>
                {draft.kind === 'surah' ? <>
                  <Go title={<>سورة {name(draft.s)}</>} does="تغيير" onClick={() => setPick('s')} />
                  <Line title="من آية"><Stepper name="من آية" value={draft.from} max={count(draft.s)} onChange={from} /></Line>
                  <Line title="إلى آية"><Stepper name="إلى آية" value={draft.to} max={count(draft.s)} onChange={to} /></Line>
                </> : <>
                  <Go title={`من ${word} ${ar(draft.from)}`} does="تغيير" onClick={() => setPick('from')} />
                  <Go title={`إلى ${word} ${ar(draft.to)}`} does="تغيير" onClick={() => setPick('to')} />
                </>}
                <button disabled={has} onClick={() => setSegs([...segs, draft])} className="flex min-h-12 w-full items-center justify-center text-[13px] font-medium text-accent transition disabled:text-muted">{has ? 'مضاف إلى الاختبار' : '+ أضف إلى الاختبار'}</button>
              </Card>
              <div className="mb-1.5 flex justify-between px-1 text-xs text-muted"><span>سأختبرك في</span><span>{verses(size)}</span></div>
              <ul className="mb-3 flex flex-wrap gap-2" aria-label="ما اخترته">
                {!segs.length && <li className="px-1 py-2 text-[13px] text-muted">أضف سورة أو جزءًا أو حزبًا</li>}
                {segs.map((g, i) => (
                  <li key={JSON.stringify(g)} className="flex items-center rounded-xl bg-ink/[0.055] pr-3">
                    <span className="text-[13px]">{label(g)}</span>
                    <button onClick={() => setSegs(segs.filter((_, j) => j !== i))} aria-label="إزالة" className="grid size-10 place-items-center text-muted transition hover:text-[#e0626f]"><CloseIcon className="size-3" /></button>
                  </li>
                ))}
              </ul>
              <Card>
                <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">أكمل بعدها
                  <Pills name="كم أكمل" value={!want ? 'free' : 'count'} onChange={v => setWant(v === 'free' ? 0 : want || 3)} items={[['free', 'براحتي'], ['count', 'عدد آيات']]} />
                </div>
                {want > 0 && <Line title="عدد الآيات"><Stepper name="عدد الآيات" value={want} max={50} onChange={setWant} /></Line>}
              </Card>
              {size > 0 && !ok && <p className="mb-3 px-1 text-xs text-[#e3a948]">أضف أكثر من آية، ليكون بعدها ما تكمله.</p>}
              <Main disabled={!ok} onClick={() => start(false)}><SvgIcon d={SHUFFLE} className="size-4" />ابدأ بآية عشوائية</Main>
              <button disabled={!ok} onClick={() => start(true)} className="mt-2 h-12 w-full rounded-2xl bg-ink/[0.07] text-[13px] font-medium transition hover:bg-ink/[0.12] disabled:opacity-40">أبدأ بآية أقولها</button>
            </>
          )}
        </>
      )
    }}</Sheet>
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
  const small = 'min-h-9 shrink-0 rounded-xl px-3 text-xs transition'
  return (
    <div className="px-4 py-3">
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
        <span className="min-w-0 flex-1 q-trunc text-xs text-muted">{d.phase === 'going' ? (total ? (done ? `${ar(Math.min(done, total))} من ${verses(total)}` : `سمّع ${verses(total)}`) : done ? `سمّعت ${verses(done)}` : next ? 'أكمل براحتك' : '') : ''}</span>
        <button onClick={askRandom} className={`${small} flex items-center gap-1.5 bg-accent-soft text-accent hover:bg-accent/20`}><SvgIcon d={SHUFFLE} className="size-3.5" />آية أخرى</button>
        {d.phase !== 'say' && <button onClick={sayVerse} className={`${small} text-muted hover:text-ink`}>أقول آية</button>}
        <button onClick={endDrill} className={`${small} text-muted hover:text-ink`}>إنهاء الاختبار</button>
      </div>
    </div>
  )
}
