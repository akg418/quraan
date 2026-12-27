import { useEffect, useState } from 'react'
import { SURAHS, toArabicDigits as ar } from '../api'
import { ranking, type Answer, type Room } from '../contest'
import { hush, verseWords } from '../voice/answer'
import { indexOf } from '../recitePool'
import { surahName } from './Answering'
import { outcome, refName, slipsWord } from './ContestPlay'

// How it ended: who won, and for each what they answered, what they did not know and where they slipped
const card = 'rounded-2xl border border-line bg-bg-2/70'
const ix = indexOf(SURAHS)
const count = (n: number, text: string) => `${ar(n)} ${text}`

export default function ContestReport({ room, onAgain, onLeave }: { room: Room; onAgain: () => void; onLeave: () => void }) {
  useEffect(() => hush(), [])
  const order = ranking(room.players), top = order.filter(x => x.place === 1).map(x => room.players[x.i])
  const [open, setOpen] = useState([room.me]) // any number at once
  const answers = room.answers ?? []
  return (
    <>
      <section className={`${card} px-5 py-7 text-center`}>
        {top[0].pts > 0 ? <>
          <p className="text-sm text-muted">{top.length > 1 ? 'تعادل في المركز الأول' : 'الفائز'}</p>
          <p className="mt-1 text-2xl font-semibold text-accent">{top.map((p, k) => <span key={p.name}>{k > 0 && ' و '}<bdi>{p.name}</bdi></span>)}</p>
          <p className="mt-1 text-sm text-muted">{ar(top[0].pts)} نقطة</p>
        </> : <p className="text-muted">انتهت المسابقة دون إجابة صحيحة.</p>}
      </section>
      <section className={`${card} overflow-hidden`}>
        <ul className="divide-y divide-line/70">
          {order.map(({ i, place }) => {
            const p = room.players[i], mine = answers.filter(a => a.by === i)
            return (
              <li key={i}>
                <button onClick={() => setOpen(o => (o.includes(i) ? o.filter(x => x !== i) : [...o, i]))} aria-expanded={open.includes(i)} className="flex w-full items-center gap-3 px-5 py-3.5 text-right transition hover:bg-accent-soft/50">
                  <span className="w-5 shrink-0 text-muted tabular-nums">{ar(place)}</span>
                  <span className="min-w-0 flex-1">
                    <bdi className={`font-medium ${i === room.me ? 'text-accent' : ''}`}>{p.name}</bdi>{p.gone && <span className="text-xs text-muted"> · خرج</span>}
                    <span className="mt-0.5 block text-xs text-muted">{[count(p.right, 'صحيحة'), p.skip && count(p.skip, 'لم يعرفها'), p.time && count(p.time, 'انتهى وقتها'), slipsWord(p.slips)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <b className="text-lg font-medium tabular-nums">{ar(p.pts)}</b>
                  <svg viewBox="0 0 24 24" className={`size-4 text-muted transition ${open.includes(i) ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
                </button>
                {open.includes(i) && <ul className="fade-in space-y-2.5 px-5 pb-4 pr-13 text-sm">{mine.length ? mine.map(a => <Line key={a.n} a={a} g={room.asks?.[a.n]?.g ?? 0} />) : <li className="text-muted">لم يجب عن شيء.</li>}</ul>}
              </li>
            )
          })}
        </ul>
      </section>
      <p className="px-1 text-xs leading-relaxed text-muted">للإجابة الصحيحة ١٠ نقاط، تنقص ٢ مع كل خطأ صُحّح ولا تقل عن ٤{room.rules.mode === 'turns' && '، ويُزاد حتى ٥ للسرعة'}.</p>
      <div className="flex flex-wrap items-center gap-2">
        {room.me === room.host ? <button onClick={onAgain} className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-bg transition hover:opacity-90">مسابقة أخرى مع المجموعة</button>
          : <p className="text-sm text-muted">يمكن لصاحب الغرفة أن يبدأ مسابقة أخرى.</p>}
        <button onClick={onLeave} className="mr-auto rounded-xl border border-line px-4 py-2.5 text-sm transition hover:border-accent/50 hover:text-accent">خروج</button>
      </div>
    </>
  )
}

function Line({ a, g }: { a: Answer; g: number }) {
  return (
    <li>
      <span className="font-quran text-base">بعد {refName(g)}</span>
      <span className={`mr-2 ${a.r === 'right' ? 'text-accent' : 'text-muted'}`}>{outcome(a.r, a.ms, a.slips?.length ?? 0)}</span>
      {a.slips?.map(x => <SlipWord key={`${x.s}:${x.a}:${x.p}`} {...x} />)}
    </li>
  )
}
function SlipWord({ s, a, p }: { s: number; a: number; p: number }) {
  const [word, setWord] = useState('')
  useEffect(() => { let on = true; if (a) verseWords(ix.gi(s, a)).then(ws => { if (on) setWord(ws.find(w => w.p === p)?.t ?? '') }).catch(() => {}); return () => { on = false } }, [s, a, p])
  return <span className="block text-xs text-muted">أخطأ عند {word && <span className="font-quran text-base text-[#e0626f]">«{word}»</span>} · {surahName(s)} {ar(a)}</span>
}
