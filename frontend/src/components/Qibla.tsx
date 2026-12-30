import { useMemo, useRef, useState } from 'react'
import { toArabicDigits as ar } from '../api'
import { turnTo, useCompass } from '../compass'
import { hapticConfirm } from '../haptics'
import type { Place } from '../prayer'
import { qiblaFrom } from '../prayerTimes'

// The qibla: a dial that turns with the phone, and the Kaaba on it. Without a compass the dial stays with the north up.
const NEAR = 4 // degrees off that count as facing it
const WINDS = [['ش', 0], ['ق', 90], ['ج', 180], ['غ', 270]] as const
const at = (deg: number, r: number) => ({ x: 150 + r * Math.sin((deg * Math.PI) / 180), y: 150 - r * Math.cos((deg * Math.PI) / 180) })
const TICKS = Array.from({ length: 72 }, (_, i) => { const a = at(i * 5, 138), b = at(i * 5, i % 18 === 0 ? 124 : i % 6 === 0 ? 128 : 133); return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}` }).join('')
const SIDES = ['الشمال', 'الشمال الشرقي', 'الشرق', 'الجنوب الشرقي', 'الجنوب', 'الجنوب الغربي', 'الغرب', 'الشمال الغربي']

type Told = 'facing' | 'right' | 'left' | 'tilt'
export default function Qibla({ place }: { place: Place }) {
  const qibla = useMemo(() => qiblaFrom(place), [place])
  const dial = useRef<SVGGElement>(null), box = useRef<HTMLDivElement>(null), left = useRef<HTMLSpanElement>(null)
  const turned = useRef(0), was = useRef<Told | null>(null)
  const [told, setTold] = useState<Told | null>(null)
  const { state, start } = useCompass(place, (heading, flat) => {
    // drawn directly, with no render for each reading; the angle goes on past 360, so it never spins back round
    turned.current += turnTo(turned.current, -heading)
    if (dial.current) dial.current.style.setProperty('--turn', `${turned.current}deg`)
    const off = turnTo(heading, qibla), facing = Math.abs(off) <= (was.current === 'facing' ? NEAR + 2 : NEAR)
    const now: Told = !flat ? 'tilt' : facing ? 'facing' : off > 0 ? 'right' : 'left'
    if (left.current) left.current.textContent = `${ar(Math.round(Math.abs(off)))}°`
    if (now !== was.current) { was.current = now; setTold(now); if (now === 'facing') hapticConfirm() }
  })
  const live = state === 'on', facing = live && told === 'facing'
  const k = at(qibla, 96)
  return (
    <section className="flex flex-col items-center rounded-2xl border border-line bg-bg-2/70 px-5 py-7">
      <div ref={box} className={`qibla ${facing ? 'is-facing' : ''}`}>
        <svg viewBox="0 0 300 300" role="img" aria-label={`القبلة على ${Math.round(qibla)} درجة من الشمال باتجاه عقارب الساعة`}>
          <circle cx="150" cy="150" r="146" className="qibla-ring" />
          <g ref={dial} className="qibla-dial">
            <path d={TICKS} className="qibla-ticks" />
            {WINDS.map(([w, deg]) => { const p = at(deg, 112); return <text key={w} x={p.x} y={p.y} dy=".35em" textAnchor="middle" className={deg ? 'qibla-wind qibla-up' : 'qibla-wind qibla-up is-north'}>{w}</text> })}
            <path d={`M150 150L${k.x} ${k.y}`} className="qibla-line" />
            <g transform={`translate(${k.x} ${k.y})`}><g className="qibla-up">
              <circle r="25" className="qibla-spot" />
              <path d="M-11 -11h22v22h-22z" className="qibla-kaaba" /><path d="M-11 -5.500h22" className="qibla-belt" /><path d="M2 11v-9h5v9z" className="qibla-door" />
            </g></g>
          </g>
          <circle cx="150" cy="150" r="5" className="qibla-hub" />
          {live && <path d="M150 -2l9 15h-18z" className="qibla-top" />}
        </svg>
      </div>
      <p className={`mt-6 min-h-8 text-center text-lg font-medium ${facing ? 'text-accent' : ''}`}>
        {live ? <><span role="status">{told === 'facing' ? 'أنت تواجه القبلة' : told === 'tilt' ? 'ضع الهاتف مستويًا على راحة يدك' : told === 'right' ? 'لُفّ يمينًا' : 'لُفّ يسارًا'}</span>{' '}<span ref={left} aria-hidden className={told === 'right' || told === 'left' ? 'inline-block min-w-12 tabular-nums' : 'hidden'} /></>
          : state === 'waiting' ? 'لحظة…' : `${ar(Math.round(qibla))}° من الشمال، نحو ${SIDES[Math.round(qibla / 45) % 8]}`}
      </p>
      {state === 'ask' && <button onClick={start} className="mt-4 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-bg transition hover:opacity-90">شغّل البوصلة</button>}
      <p className="mt-3 max-w-sm text-center text-xs leading-relaxed text-muted">
        {live ? 'أبعد الهاتف عن المعادن والمغناطيس. وإن بدا الاتجاه غير دقيق فحرّكه في الهواء على شكل ٨.'
          : state === 'none' ? 'لا توجد بوصلة في هذا الجهاز. أعلى الدائرة هو الشمال. وعلى الهاتف تدور الدائرة معك.' : ''}
      </p>
    </section>
  )
}
