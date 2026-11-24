import { useEffect, useRef, useState } from 'react'
import { getHifz } from '../hifz'
import type { MeaningRow } from '../meanings'
import { bookName, loadPageMeanings, wordMeanings } from '../meanings'

type Tip = { x: number; top: number; bottom: number; word: string; rows: MeaningRow[] }

// Hovering a word in the mushaf shows its meaning (غريب القرآن) after a short pause. Mouse only;
// hidden during the memorization test so it can't give words away.
export default function WordTip() {
  const [tip, setTip] = useState<Tip | null>(null)
  const timer = useRef(0)
  const cur = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const hide = () => { clearTimeout(timer.current); cur.current = null; setTip(null) }
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const el = (e.target as Element).closest?.('.q-word[data-p]') as HTMLElement | null
      if (el === cur.current) return
      clearTimeout(timer.current)
      cur.current = el
      if (!el || getHifz().test || document.querySelector('.book.turning')) { setTip(null); return }
      const [s, a] = (el.dataset.v ?? '').split(':').map(Number)
      const p = Number(el.dataset.p)
      const page = Number((el.closest('[data-pg]') as HTMLElement | null)?.dataset.pg)
      if (page) loadPageMeanings(page).catch(() => {})
      timer.current = window.setTimeout(async () => {
        if (page) await loadPageMeanings(page).catch(() => null)
        if (cur.current !== el) return
        const rows = wordMeanings(s, a, p)
        if (!rows.length) { setTip(null); return }
        const r = el.getBoundingClientRect()
        setTip({ x: r.left + r.width / 2, top: r.top, bottom: r.bottom, word: rows[0][3], rows: rows.slice(0, 2) })
      }, 380)
    }
    document.addEventListener('pointerover', over)
    addEventListener('scroll', hide, true)
    addEventListener('keydown', hide)
    return () => { document.removeEventListener('pointerover', over); removeEventListener('scroll', hide, true); removeEventListener('keydown', hide); clearTimeout(timer.current) }
  }, [])

  if (!tip) return null
  const W = Math.min(340, innerWidth - 16)
  const left = Math.max(8, Math.min(innerWidth - W - 8, tip.x - W / 2))
  const below = tip.top < 190 // not enough room above the word
  return (
    <div role="tooltip" className="word-tip pointer-events-none fixed z-[60]"
      style={{ left, width: W, ...(below ? { top: tip.bottom + 10 } : { bottom: innerHeight - tip.top + 10 }) }}>
      <div className="rounded-2xl border border-accent/35 bg-bg-2/97 px-4 py-3 shadow-2xl backdrop-blur">
        <div className="mb-1.5 font-quran text-xl leading-snug text-accent">{tip.word}</div>
        {tip.rows.map((r, i) => (
          <p key={i} className={`text-sm leading-relaxed text-ink/90 ${i ? 'mt-2 border-t border-line pt-2' : ''}`}>
            {r[4]} <span className="text-[10px] text-muted">— {bookName(r[2])}</span>
          </p>
        ))}
      </div>
    </div>
  )
}
