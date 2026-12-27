import { useLayoutEffect, useRef, useState } from 'react'
import { SURAH_FONT, surahGlyph, useSurahFont } from '../qcf'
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
  // as many chain links as the box's shape needs (at its height, the frame is h tall)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => {
      const { width, height } = el.getBoundingClientRect()
      if (width && height) setLinks(Math.max(1, Math.round(((width / height) * h - ends) / period)))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [h, ends, period])

  const thuluth = useSurahFont() && !!id
  const W = ends + links * period
  // the mark stands just past the end of the name, raised like a note's number
  const title = useRef<SVGTextElement>(null)
  const [end, setEnd] = useState(0)
  useLayoutEffect(() => {
    const measure = () => { const b = title.current?.getBBox(); if (b?.width) setEnd(b.x) }
    measure()
    document.fonts?.addEventListener('loadingdone', measure)
    return () => document.fonts?.removeEventListener('loadingdone', measure)
  }, [thuluth, W, h, name])
  const markX = (end || W / 2 - h) - (thuluth ? 0.09 : 0.24) * h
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
        {thuluth ? (
          // the glyphs are left-to-right characters (name, then "سورة"); they sit on the baseline, 0.75em above
          // it and 0.08em below, so the baseline is set to centre them in the frame. The font leaves no room before يوسف,
          // alone of all the names: the two words ran into each other
          <text ref={title} x={W / 2} y={h / 2 + 0.335 * 0.645 * h} textAnchor="middle" direction="ltr" fill={c.text} stroke={c.bg} strokeWidth={0.011 * h} /* lighter than the verses under it: the ground eats a hair of the letters */
            style={{ fontFamily: SURAH_FONT, fontSize: 0.645 * h, unicodeBidi: 'isolate' }}>{[...surahGlyph(id)].map((g, i) => <tspan key={i} dx={i && id === 12 ? '0.27em' : undefined}>{g}</tspan>)}</text>
        ) : (
          <text ref={title} x={W / 2} y={h / 2 + 0.125 * h} textAnchor="middle" fill={c.text} className="font-quran" style={{ fontSize: 0.354 * h }}>سُورَةُ {name}</text>
        )}
        {onInfo && !dim && (
          <g className="surah-info" fill="none" stroke={c.gold} strokeWidth={0.03 * h} strokeLinecap="round" transform={`translate(${markX.toFixed(1)} ${(0.36 * h).toFixed(1)})`}>
            <circle r={0.165 * h} fill="color-mix(in srgb, var(--accent) 16%, var(--page))" /><path d={`M0 ${-0.078 * h}v0.01M0 ${-0.012 * h}V${0.082 * h}`} />
          </g>
        )}
      </svg>
      {onInfo && !dim && (
        <button aria-label={`تعريف سورة ${name} ومقاصدها`} title="تعريف السورة ومقاصدها" onClick={e => { e.stopPropagation(); onInfo() }}
          className="absolute top-1/2 z-10 size-10 -translate-1/2 rounded-full" style={{ left: `${(markX / W) * 100}%` }} />
      )}
    </div>
  )
}
