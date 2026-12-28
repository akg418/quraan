import { useLayoutEffect, useRef, useState } from 'react'
import { baseOf, useSettings } from '../settings'
import { FRAMES } from '../surahFrameArt'

// The surah header, drawn from the frame artwork: the light frame on light themes, the dark one on dark themes, both in
// the theme's own colours (and the reader's, where the page or the ink was changed). The two ends keep their shape; the chain between them
// repeats link by link to fill the width it is given, so nothing is stretched. The name is set in Thuluth.
const c = { bg: 'color-mix(in srgb, var(--accent) 9%, var(--page))', gold: 'var(--accent)', line: 'color-mix(in srgb, var(--ink) 88%, var(--page))', text: 'var(--ink)' }
type Art = { gold: string; line: string }

const Piece = ({ p, x }: { p: Art; x: number }) => (
  <g transform={x ? `translate(${x.toFixed(2)} 0)` : undefined}>
    <path d={p.gold} fill={c.gold} fillRule="evenodd" />
    <path d={p.line} fill={c.line} fillRule="evenodd" />
  </g>
)

export default function SurahFrame({ id, name, dim, onInfo }: { id?: number; name: string; dim: boolean; onInfo?: () => void }) {
  const mode = baseOf(useSettings()) === 'dark' ? 'dark' : 'light'
  const art = FRAMES[mode]
  const { w, h, cutL, cutR, period } = art
  const ends = cutL + (w - cutR)
  const box = useRef<HTMLDivElement>(null)
  const [links, setLinks] = useState(30)
  const shape = useRef(0) // width to height, kept: measuring it in a change of theme had the whole screen's colours worked out twice
  // as many chain links as the box's shape needs (at its height, the frame is h tall)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => { if (shape.current) setLinks(Math.max(1, Math.round((shape.current * h - ends) / period))) }
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      if (width && height) shape.current = width / height
      fit()
    }
    if (shape.current) fit(); else measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [h, ends, period])

  const W = ends + links * period
  // each tile is traced a little past its cut on both sides, so neighbours overlap and leave no seam
  return (
    <div ref={box} className={`relative h-full w-full ${dim ? 'opacity-30' : ''}`}>
      <svg viewBox={`0 0 ${W.toFixed(2)} ${h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`سورة ${name}`}
        data-w={`سورة ${name}`} className="block h-full w-full select-none">
        <g className="surah-art">
        <rect width={W} height={h} fill={c.bg} />
        <Piece p={art.left} x={0} />
        {Array.from({ length: links }, (_, i) => <Piece key={i} p={art.tile} x={cutL + i * period} />)}
        <Piece p={art.right} x={cutL + links * period} />
        </g>
        {id ? (
          // "سورة" and the name are one glyph (fonts/surah-names.woff2), its ink centred on the baseline and in its width, so
          // every name stands in the very middle. The ground eats a hair of the letters, which are heavier in the font than
          // they should look
          <text x={W / 2} y={h / 2} textAnchor="middle" direction="ltr" fill={c.text} stroke={c.bg} strokeWidth={0.003 * h} strokeLinejoin="round"
            style={{ fontFamily: 'surah-frame', fontSize: 0.7 * h, unicodeBidi: 'isolate' }}>{String.fromCharCode(0xe000 + id)}</text>
        ) : (
          <text x={W / 2} y={h / 2 + 0.125 * h} textAnchor="middle" fill={c.text} className="font-quran" style={{ fontSize: 0.354 * h }}>سُورَةُ {name}</text>
        )}
      </svg>
      {/* pressing the frame opens the surah's introduction */}
      {onInfo && !dim && (
        <button aria-label={`تعريف سورة ${name} ومقاصدها`} title="تعريف السورة ومقاصدها" onClick={e => { e.stopPropagation(); onInfo() }}
          className="absolute inset-0 z-10 cursor-pointer rounded-md" />
      )}
    </div>
  )
}
