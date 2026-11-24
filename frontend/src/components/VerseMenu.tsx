import { useEffect, useSyncExternalStore } from 'react'
import { openTafsir } from '../meanings'
import { openNote } from '../notes'
import { openPlayer, play } from '../player'

// Tapping a verse number opens this small menu: tafsir, a note, or listen from here.
type M = { s: number; a: number; page: number; x: number; y: number } | null
let st: M = null
const subs = new Set<() => void>()
const set = (m: M) => { st = m; subs.forEach(f => f()) }
export const openVerseMenu = (m: NonNullable<M>) => set(m)
const close = () => set(null)

export default function VerseMenu({ count }: { count: (s: number) => number }) {
  const m = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
  useEffect(() => {
    if (!m) return
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.verse-menu')) close() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('pointerdown', away, true)
    addEventListener('keydown', key)
    addEventListener('scroll', close, true)
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); removeEventListener('scroll', close, true) }
  }, [m])
  if (!m) return null
  const W = 190
  const left = Math.max(8, Math.min(innerWidth - W - 8, m.x - W / 2))
  const up = m.y > innerHeight - 190
  const item = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right text-sm transition hover:bg-accent-soft'
  const I = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  return (
    <div role="menu" className="verse-menu fade-in fixed z-[58] rounded-2xl border border-accent/35 bg-bg-2/97 p-1.5 shadow-2xl backdrop-blur"
      style={{ left, width: W, ...(up ? { bottom: innerHeight - m.y + 22 } : { top: m.y + 22 }) }}>
      <button role="menuitem" className={item} onClick={() => { close(); openTafsir(m.s, m.a) }}><I d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" />التفسير ومعاني الكلمات</button>
      <button role="menuitem" className={item} onClick={() => { close(); openPlayer(true); play({ s: m.s, a: m.a }, { s: m.s, a: count(m.s) }) }}><I d="M8 5v14l11-7z" />استمع من هنا</button>
      <button role="menuitem" className={item} onClick={() => { close(); openNote({ s: m.s, a: m.a, page: m.page }) }}><I d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />ملاحظة</button>
    </div>
  )
}
