import { useEffect, useRef } from 'react'
import { toArabicDigits as ar } from '../api'
import { closeEar, getEar, openEar, useEar, useModelGot } from '../voice/answer'
import { micBands } from '../voice/mic'
import { MODEL_SIZE } from '../voice/voice'

// The contest's microphone: a round button. Open, it shows waves, and a wide circle around it that grows with the voice,
// so the reciter sees that they are heard. Pressed again, it closes. nudge: raised to shake it, when it has to be opened first.
const MIC = 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3'
const ORDER = [3, 1, 0, 2, 4] // the strongest bands in the middle
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export default function MicOrb({ small, nudge = 0 }: { small?: boolean; nudge?: number }) {
  const { status } = useEar(), got = useModelGot()
  const on = status !== 'off' && status !== 'loading', loading = status === 'loading'
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (nudge && !still()) btn.current?.animate([0, -9, 8, -7, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 480, easing: 'ease-out' })
  }, [nudge])
  // drawn directly, with no render for each sound
  useEffect(() => {
    const el = btn.current
    if (!on || !el || still()) return
    const bars = [...el.querySelectorAll<HTMLElement>('.mic-waves i')], v = [0, 0, 0, 0, 0]
    let id = 0, halo = 0
    const draw = () => {
      const now = micBands()
      ORDER.forEach((b, i) => { v[i] += (now[b] - v[i]) * (now[b] > v[i] ? 0.45 : 0.14); bars[i].style.transform = `scaleY(${0.18 + 0.82 * v[i]})` })
      const loud = Math.max(...now)
      halo += (loud - halo) * (loud > halo ? 0.35 : 0.08)
      el.style.setProperty('--v', halo.toFixed(3))
      id = requestAnimationFrame(draw)
    }
    id = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(id); el.style.removeProperty('--v') }
  }, [on])
  const part = loading && got ? Math.min(99, Math.floor((100 * got) / MODEL_SIZE)) : 0
  return (
    <button ref={btn} aria-pressed={on} aria-label={on ? 'أغلق الميكروفون' : loading ? 'إلغاء فتح الميكروفون' : 'افتح الميكروفون'} title={on ? 'أغلق الميكروفون' : loading ? 'إلغاء' : 'افتح الميكروفون'}
      onClick={() => { if (getEar().status === 'off') openEar(); else closeEar() }}
      className={`mic-orb ${small ? 'is-small' : ''} ${on ? 'is-on' : ''} ${loading ? 'is-loading' : ''}`}>
      <i className="mic-halo" aria-hidden /><i className="mic-halo is-near" aria-hidden />
      <span className="mic-face">
        {loading ? (part ? <span className="text-sm tabular-nums">{ar(part)}٪</span> : <i className="mic-spin" aria-hidden />)
          : on ? <span className="mic-waves" aria-hidden><i /><i /><i /><i /><i /></span>
            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={MIC} /></svg>}
      </span>
    </button>
  )
}
