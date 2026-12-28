import type { Seg, Surah } from '../api'
import { pageOf, timesWord, toArabicDigits, tied } from '../api'

const card = 'rounded-2xl border border-line bg-bg-2/70'

// Colour only the matched letters: split each word into plain / highlighted runs (by code point).
function Word({ w, segs }: { w: string; segs?: Seg[] }) {
  if (!segs?.length) return <>{w}</>
  const chars = Array.from(w)
  const out: React.ReactNode[] = []
  let at = 0
  segs.forEach((g, i) => {
    if (g.from > at) out.push(chars.slice(at, g.from).join(''))
    out.push(<span key={i} className="text-accent [text-shadow:0_0_14px_var(--accent-soft)]">{chars.slice(g.from, g.to).join('')}</span>)
    at = g.to
  })
  if (at < chars.length) out.push(chars.slice(at).join(''))
  return <>{out}</>
}

export default function Verse({ words, hl, segs, s, a, p, n, surahs, onOpen, badge }: {
  words: string[]; hl?: number[] | null; segs?: Seg[] | null; s: number; a: number; p: number; n?: number; surahs: Surah[]
  onOpen: (s: number, a: number, p: number) => void; badge?: string
}) {
  const set = new Set(hl ?? []), page = pageOf({ s, a, p })
  const byWord = new Map<number, Seg[]>()
  for (const g of segs ?? []) byWord.set(g.w, [...(byWord.get(g.w) ?? []), g])
  const name = surahs.find(x => x.id === s)?.name
  return (
    <button onClick={() => onOpen(s, a, page)} className={`${card} group block w-full p-4 text-right transition hover:border-accent/50`}>
      <div className="mb-2 flex items-center justify-between text-xs text-muted">
        <span><span className="font-quran text-base text-ink/90">سورة {name}</span> – آية {toArabicDigits(a)}</span>
        <span className="flex items-center gap-2">
          {badge && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent">{badge}</span>}
          <span>ص {toArabicDigits(page)}</span>
          <svg viewBox="0 0 24 24" className="size-4 opacity-0 transition group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
        </span>
      </div>
      <p className="font-quran text-xl leading-[2.4] text-ink sm:text-2xl">
        {words.map((w, i) => (
          <span key={i}>
            {byWord.size ? <Word w={tied(w)} segs={byWord.get(i)} /> : <span className={set.has(i) ? 'text-accent' : ''}>{tied(w)}</span>}{' '}
          </span>
        ))}
        <span className="text-accent/80">﴿{toArabicDigits(a)}﴾</span>
      </p>
      {n !== undefined && n > 1 && !badge && <div className="mt-1 text-[11px] text-muted">{timesWord(n)} في هذه الآية</div>}
    </button>
  )
}
