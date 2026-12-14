import { LETTERS } from '../introArt'
import { MARKS } from '../logoMarks'
import { baseOf, useSettings } from '../settings'

// the app's logo, بِالْحَقِّ أَنزَلْنَاهُ, coloured for the reader's theme (outside the app, the icon is always the light one)
const COLORS = { light: { ink: '#0c1b34', mark: '#c8a24a' }, dark: { ink: '#e6c25e', mark: '#f5efe6' } }

export default function Logo({ className }: { className?: string }) {
  const c = COLORS[baseOf(useSettings())]
  return (
    <svg viewBox="250 230 1500 1500" className={className} role="img" aria-label="بالحق أنزلناه">
      <path d={LETTERS} fillRule="evenodd" fill={c.ink} />
      <g fill={c.mark}>{MARKS.map(([d, t], i) => <path key={i} d={d} transform={t} />)}</g>
    </svg>
  )
}
