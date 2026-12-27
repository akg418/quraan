// The basmala over a surah as the Madinah mushafs draw it: one drawing for every surah. The page fonts hold the words of
// the verses alone, so it is not in them. It is from page 594 of the Complex's 1441 mushaf, made into a small font
// (fonts/basmala.woff2): as text it is smoothed like the verses under it, where an SVG looks rough on a computer screen.
// Each letter group is a glyph of its own (U+E000 on), with a width of its own like any letter, and is put in its place
// here. When the font placed them itself (no widths, drawn up to 10em away), a laptop showed black streaks instead.
const AT = [6.034, -0.002, 2.277, 5.295, 4.393, 2.891, 5.952, 5.087, 3.578, 3.52, 5.872, 4.983, 3.842, 5.54, 2.495, 5.461,
  2.787, 4.003, 3.021, 8.979, 4.25, 9.248, 0.202, 4.61, 3.104, 6.244, 5.25, 4.539, 4, 3.856, 9.329] // each glyph's left edge, in em
// its size in the print's own letters, so it keeps its share of the line
const SIZE: Record<string, number> = { v1: 0.92, v2: 1.02, v4: 1 }

export const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ'

export default function Basmala({ mushaf }: { mushaf: string }) {
  const k = SIZE[mushaf]
  return (
    <span role="img" aria-label={BISMILLAH} data-w={BISMILLAH} className="q-bsm" style={{ fontSize: `min(${k}em, 9.4cqw)` }}>
      {AT.map((x, i) => <span key={i} style={{ left: `${x}em` }}>{String.fromCharCode(0xe000 + i)}</span>)}
    </span>
  )
}
