import { useEffect, useState } from 'react'
import { LETTERS, PEN, WRITE_END } from '../introArt'
import { baseOf, useSettings } from '../settings'

// the logo, بالحق أنزلناه, written out by a pen when the app opens: once per session, on any device.
// The letters are revealed through a mask of pen strokes; a tap skips it, and reduced motion skips it entirely.
const HOLD = 0.5 // seconds the finished logo stays before fading
const FADE = 0.45
const KEY = 'intro-seen'

const COLORS = {
  light: { bg: '#f7f4ec', ink: '#0c1b34', hint: 'rgba(12,27,52,.06)', hintLine: 'rgba(12,27,52,.14)' },
  dark: { bg: '#09182e', ink: '#e6c25e', hint: 'rgba(230,194,94,.08)', hintLine: 'rgba(230,194,94,.22)' },
}

export default function Intro() {
  const base = baseOf(useSettings())
  const [state, setState] = useState<'on' | 'out' | 'off'>(() => {
    try {
      if (sessionStorage.getItem(KEY) || matchMedia('(prefers-reduced-motion: reduce)').matches) return 'off'
      sessionStorage.setItem(KEY, '1')
      return 'on'
    } catch { return 'off' } // storage blocked: it can't be known whether it was shown
  })

  useEffect(() => {
    if (state === 'on') { const t = setTimeout(() => setState('out'), (WRITE_END + HOLD) * 1000); return () => clearTimeout(t) }
    if (state === 'out') { const t = setTimeout(() => setState('off'), FADE * 1000); return () => clearTimeout(t) }
  }, [state])

  if (state === 'off') return null
  const c = COLORS[base]
  return (
    <div aria-hidden className="intro-screen fixed inset-0 z-[100] grid place-items-center"
      style={{ background: c.bg, opacity: state === 'out' ? 0 : 1, transition: `opacity ${FADE}s ease-in` }}
      onPointerDown={() => setState('out')}>
      {/* a tap anywhere ends the intro; this says so, so nobody waits for it to finish */}
      <span className="intro-hint absolute right-4 top-[max(1rem,env(safe-area-inset-top))] rounded-full border px-3.5 py-1.5 text-xs backdrop-blur-sm"
        style={{ background: c.hint, borderColor: c.hintLine, color: c.ink }}>اضغط في أي مكان للتخطي</span>
      <svg viewBox="250 250 1500 1500" className="w-[min(70vw,60vh,420px)]">
        <defs>
          <mask id="intro-pen" maskUnits="userSpaceOnUse" x="0" y="0" width="2000" height="2000">
            <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
              {PEN.map(([d, w, at, dur], i) => (
                <path key={i} d={d} pathLength={1} strokeWidth={w} className="intro-stroke"
                  style={{ animationDelay: `${at}s`, animationDuration: `${dur}s` }} />
              ))}
            </g>
          </mask>
        </defs>
        <path d={LETTERS} fillRule="evenodd" fill={c.ink} mask="url(#intro-pen)" />
      </svg>
    </div>
  )
}
