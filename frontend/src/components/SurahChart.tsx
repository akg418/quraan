import { useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'

type Props = {
  data: number[] // index 1..114
  surahs: Surah[]
  unit: string // e.g. "آية" / "مرة"
  onPick?: (surah: number) => void
}

// One bar per surah in mushaf order (right → left), single hue; hover shows the exact value.
export default function SurahChart({ data, surahs, unit, onPick }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.slice(1))
  const W = 1140, H = 150, step = W / 114, bw = step - 2
  const x = (i: number) => W - i * step // surah 1 at the right edge (RTL)
  const h = (v: number) => (v / max) * (H - 6)
  const bar = (i: number, v: number) => {
    const bh = h(v)
    if (bh <= 0) return null
    const r = Math.min(3, bh, bw / 2)
    const x0 = x(i) + 1, y0 = H - bh
    return `M${x0},${H} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${H} Z`
  }
  const hs = hover ? surahs.find(s => s.id === hover) : undefined
  return (
    <div className="relative" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full" onMouseLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H - 6 - (H - 6) / 2} y2={H - 6 - (H - 6) / 2} stroke="var(--line)" strokeDasharray="2 4" />
        {data.slice(1).map((v, k) => {
          const i = k + 1
          const d = bar(i, v)
          return (
            <g key={i}>
              {d && <path d={d} fill="var(--accent)" opacity={hover && hover !== i ? 0.45 : 1} />}
              <rect x={x(i)} y={0} width={step} height={H} fill="transparent" className={onPick ? 'cursor-pointer' : ''}
                onMouseEnter={() => setHover(i)} onClick={() => v > 0 && onPick?.(i)} />
            </g>
          )
        })}
        <line x1="0" x2={W} y1={H} y2={H} stroke="var(--line)" />
        {[1, 20, 40, 60, 80, 100, 114].map(i => (
          <text key={i} x={x(i) + step / 2} y={H + 14} textAnchor="middle" fontSize="11" fill="var(--muted)">{toArabicDigits(i)}</text>
        ))}
      </svg>
      <span className="pointer-events-none absolute top-0 left-0 text-[11px] text-muted">{toArabicDigits(max)}</span>
      {hover && hs && (
        <div dir="rtl" className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-xl border border-line bg-bg-2 px-3 py-1.5 text-xs whitespace-nowrap shadow-xl"
          style={{ left: `${((x(hover) + step / 2) / W) * 100}%` }}>
          <span className="font-quran text-base">{hs.name}</span>
          <span className="text-muted"> – </span>
          <span className="font-semibold tabular-nums">{toArabicDigits(data[hover])}</span> <span className="text-muted">{unit}</span>
        </div>
      )}
    </div>
  )
}
