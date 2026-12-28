// The basmala over a surah as the Madinah mushafs draw it: one drawing for every surah. The page fonts hold the words of
// the verses alone, so it is not in them. It is from page 594 of the Complex's 1441 mushaf, made into a small font
// (fonts/basmala.woff2): as text it is smoothed like the verses under it, where an SVG looks rough on a computer screen.
// Each letter group is a glyph of its own, all drawn from one point (U+E000 on), so none is too large for that smoothing.
const GLYPHS = String.fromCharCode(...Array.from({ length: 31 }, (_, i) => 0xe000 + i))
// its size in the print's own letters, so it keeps its share of the line
const SIZE: Record<string, number> = { v1: 0.92, v2: 1.02, v4: 1, m1441: 1 }

export const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ'

export default function Basmala({ mushaf }: { mushaf: string }) {
  const k = SIZE[mushaf]
  return <span role="img" aria-label={BISMILLAH} data-w={BISMILLAH} className="q-bsm" style={{ fontSize: `min(${k}em, 9.4cqw)` }}>{GLYPHS}</span>
}
