import { useEffect, useState } from 'react'
import { LETTERS, PEN, WRITE_END } from '../introArt'
import { themeOf, useSettings, type Settings } from '../settings'

// the logo, بالحق أنزلناه, written out by a pen when the app opens: once per session, on any device.
// The letters are revealed through a mask of pen strokes; a tap skips it, and reduced motion skips it entirely.
const HOLD = 0.5 // seconds the finished logo stays before fading
const FADE = 0.45
const KEY = 'intro-seen'

// how bright a #rrggbb colour is, 0 to 1 (WCAG)
const light = (hex: string) => [1, 3, 5].reduce((sum, at, i) => {
  const v = parseInt(hex.slice(at, at + 2), 16) / 255
  return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
}, 0)

// the colours of the mushaf about to open: the theme's page and text, or the reader's own. Their own two may be too
// close to each other to read the name; it is then written in black or white, whichever shows on that page.
function colorsOf(s: Settings) {
  const t = themeOf(s.theme), bg = s.page ?? t.page, ink = s.ink ?? t.ink
  const [a, b] = [light(bg), light(ink)]
  if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5) return { bg, ink }
  return { bg, ink: a > 0.18 ? '#111111' : '#f4f4f4' }
}

export default function Intro() {
  const c = colorsOf(useSettings())
  const [state, setState] = useState<'on' | 'out' | 'off'>(() => {
    try {
      if (sessionStorage.getItem(KEY) || matchMedia('(prefers-reduced-motion: reduce)').matches) return 'off'
      sessionStorage.setItem(KEY, '1')
      return 'on'
    } catch { return 'off' } // storage blocked: it can't be known whether it was shown
  })

  // the screen was given this colour before the app was there (index.html): from now on the intro covers it
  useEffect(() => { document.documentElement.classList.remove('opening') }, [])

  useEffect(() => {
    if (state === 'on') { const t = setTimeout(() => setState('out'), (WRITE_END + HOLD) * 1000); return () => clearTimeout(t) }
    if (state === 'out') { const t = setTimeout(() => setState('off'), FADE * 1000); return () => clearTimeout(t) }
  }, [state])

  if (state === 'off') return null
  return (
    <div aria-hidden className="intro-screen fixed inset-0 z-[100] grid place-items-center"
      style={{ background: c.bg, opacity: state === 'out' ? 0 : 1, transition: `opacity ${FADE}s ease-in` }}
      onPointerDown={() => setState('out')}>
      {/* a tap anywhere ends the intro; this says so, so nobody waits for it to finish */}
      <span className="intro-hint absolute right-4 top-[max(1rem,env(safe-area-inset-top))] rounded-full border px-3.5 py-1.5 text-xs backdrop-blur-sm"
        style={{ background: `color-mix(in srgb, ${c.ink} 6%, transparent)`, borderColor: `color-mix(in srgb, ${c.ink} 16%, transparent)`, color: c.ink }}>اضغط في أي مكان للتخطي</span>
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
