import { useEffect, useState, useSyncExternalStore } from 'react'
import { toArabicDigits } from '../api'
import { openTafsir } from '../meanings'
import { openNote } from '../notes'
import { openPlayer, play } from '../player'
import { COLORS, addFasil, moveFasil, setHighlight, useMarks, vkey } from '../marks'
import { ColorChoices, Ribbon } from './Marks'
import { openNavigator } from './Navigator'

// Tapping a verse number opens this menu: tafsir, أسباب النزول, listen, note, the فواصل (move one here or
// add a new one) and highlight colours.
type M = { s: number; a: number; page: number; x: number; y: number } | null
let st: M = null
const subs = new Set<() => void>()
const set = (m: M) => { st = m; subs.forEach(f => f()) }
export const openVerseMenu = (m: NonNullable<M>) => { markTried(); set(m) }
const close = () => set(null)

// the verse's words as shown on the page (each word once, even where the page repeats it), then its number
function copyVerse(s: number, a: number) {
  const seen = new Set<string>()
  const words = [...document.querySelectorAll<HTMLElement>(`.q-word[data-v="${s}:${a}"]`)]
    .filter(w => { const p = w.dataset.p ?? ''; if (seen.has(p)) return false; seen.add(p); return true })
    .sort((x, y) => Number(x.dataset.p) - Number(y.dataset.p)).map(w => w.dataset.w)
  navigator.clipboard?.writeText(`${words.join(' ')} ﴿${toArabicDigits(a)}﴾`).catch(() => {})
}

// First-visit hint: "tap a verse number". Gone for good once the reader has opened the menu (or closed the hint).
const TIP = 'tip.verseMenu'
let tried = (() => { try { return localStorage.getItem(TIP) === '1' } catch { return true } })()
function markTried() {
  if (tried) return
  tried = true
  try { localStorage.setItem(TIP, '1') } catch { /* blocked */ }
  document.documentElement.classList.remove('hint-marks')
  subs.forEach(f => f())
}
export const useVerseTipDone = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => tried)
export function VerseHint({ bottom }: { bottom: number }) {
  const done = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => tried)
  useEffect(() => {
    document.documentElement.classList.toggle('hint-marks', !done)
    return () => document.documentElement.classList.remove('hint-marks')
  }, [done])
  if (done) return null
  return (
    <div role="note" className="verse-hint fixed inset-x-0 z-40 mx-auto flex w-fit max-w-[calc(100vw-24px)] items-center gap-2.5 rounded-2xl border border-accent/50 bg-bg-2/95 py-2 pr-3 pl-1.5 text-sm shadow-2xl backdrop-blur" style={{ bottom }}>
      <span className="relative grid size-7 shrink-0 place-items-center text-accent" aria-hidden>
        <svg viewBox="0 0 40 40" className="absolute inset-0" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="9" y="9" width="22" height="22" rx="1.5" /><rect x="9" y="9" width="22" height="22" rx="1.5" transform="rotate(45 20 20)" /></svg>
        <span className="relative text-[10px] font-semibold">١</span>
      </span>
      <span className="leading-snug"><b className="text-accent">جرّب:</b> دوس على <b>رقم الآية</b><span className="max-sm:hidden"> للفواصل والتمييز بالألوان والتفسير وأسباب النزول</span><span className="sm:hidden"> للفواصل والتمييز بالألوان</span></span>
      <button onClick={markTried} aria-label="إخفاء" className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  )
}

// One-time note on how a page shows its place in the printed mushaf (MushafPage: lift-right / lift-left).
const SIDE_TIP = 'tip.pageSide'
let sideSeen = (() => { try { return localStorage.getItem(SIDE_TIP) === '1' } catch { return true } })()
export function PageSideHint({ bottom }: { bottom: number }) {
  const seen = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => sideSeen)
  if (seen) return null
  const close = () => { sideSeen = true; try { localStorage.setItem(SIDE_TIP, '1') } catch { /* blocked */ } subs.forEach(f => f()) }
  return (
    <div role="note" className="verse-hint fixed inset-x-0 z-40 mx-auto flex w-fit max-w-[calc(100vw-24px)] items-center gap-2.5 rounded-2xl border border-accent/50 bg-bg-2/95 py-2 pr-3 pl-1.5 text-sm shadow-2xl backdrop-blur" style={{ bottom }}>
      <svg viewBox="0 0 40 28" className="h-7 w-10 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
        <path d="M20 5C15 3 9 2.5 3 3v20c6-.5 12 0 17 2 5-2 11-2.5 17-2V3c-6-.5-12 0-17 2zm0 0v20" />
        <path d="M33 23l4-4" />
      </svg>
      <span className="leading-snug">
        كل صفحة بتبيّن مكانها في المصحف المطبوع: <b className="text-accent">صفحة اليمين</b> طرفها اليمين مرفوع والكعب على شمالها، و<b className="text-accent">صفحة الشمال</b> العكس.
      </span>
      <button onClick={close} aria-label="إخفاء" className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  )
}

export default function VerseMenu({ count, name }: { count: (s: number) => number; name: (s: number) => string }) {
  const m = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
  const marks = useMarks()
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(COLORS[5])
  useEffect(() => {
    setAdding(false); setNewName('')
    if (!m) return
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.verse-menu')) close() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    // scrolling the page closes the menu, scrolling inside it doesn't
    const scroll = (e: Event) => { if (!(e.target as Element).closest?.('.verse-menu')) close() }
    document.addEventListener('pointerdown', away, true)
    addEventListener('keydown', key)
    addEventListener('scroll', scroll, true)
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); removeEventListener('scroll', scroll, true) }
  }, [m])
  if (!m) return null

  const here = { s: m.s, a: m.a, page: m.page }
  const hc = marks.hl[vkey(m.s, m.a)]?.color
  const sheet = innerWidth < 640 // phones: a bottom sheet
  const W = 340
  const left = Math.max(8, Math.min(innerWidth - W - 8, m.x - W / 2))
  const up = m.y > innerHeight / 2
  const pos: React.CSSProperties = sheet ? { left: 8, right: 8, bottom: 8, maxHeight: '78dvh' }
    : { left, width: W, ...(up ? { bottom: innerHeight - m.y + 22, maxHeight: m.y - 40 } : { top: m.y + 22, maxHeight: innerHeight - m.y - 40 }) }

  const tile = 'flex items-center gap-2 rounded-xl bg-bg/60 px-3 py-2.5 text-right text-sm transition hover:bg-accent-soft'
  const I = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  const h = 'mb-1.5 mt-3 text-xs font-medium text-muted'
  const saveNew = () => { addFasil(newName || `فاصل ${toArabicDigits(marks.fawasil.length + 1)}`, newColor, here); setAdding(false); setNewName('') }

  return (
    <div role="menu" className="verse-menu fade-in fixed z-[58] overflow-y-auto overscroll-contain rounded-2xl border border-accent/35 bg-bg-2/97 p-3 shadow-2xl backdrop-blur" style={pos}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium"><span className="font-quran text-base">{name(m.s)}</span>: {toArabicDigits(m.a)}</span>
        <button onClick={close} aria-label="إغلاق" className="grid size-7 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button role="menuitem" className={tile} onClick={() => { close(); openTafsir(m.s, m.a, 'tafsir') }}><I d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" />التفسير</button>
        <button role="menuitem" className={tile} onClick={() => { close(); openTafsir(m.s, m.a, 'asbab') }}><I d="M12 8v4l3 2M12 3a9 9 0 100 18 9 9 0 000-18z" />أسباب النزول</button>
        <button role="menuitem" className={tile} onClick={() => { close(); openTafsir(m.s, m.a, 'gharib') }}><I d="M4 7V5h16v2M9 19h6M12 5v14" />غريب الكلمات</button>
        <button role="menuitem" className={tile} onClick={() => { close(); openPlayer(true); play({ s: m.s, a: m.a }, { s: m.s, a: count(m.s) }) }}><I d="M8 5v14l11-7z" />استمع من هنا</button>
        <button role="menuitem" className={tile} onClick={() => { close(); openNote(here) }}><I d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />ملاحظة</button>
        <button role="menuitem" className={tile} onClick={() => { copyVerse(m.s, m.a); close() }}><I d="M8 8h11v13H8zM5 16V3h11" />نسخ الآية</button>
      </div>

      <div className="flex items-center justify-between">
        <h3 className={h}>الفواصل</h3>
        {marks.fawasil.length > 0 && <button onClick={() => { close(); openNavigator('marks') }} className="mt-2 text-xs text-accent hover:underline">الكل ‹</button>}
      </div>
      <div className="space-y-1.5">
        {marks.fawasil.map(f => {
          const isHere = f.s === m.s && f.a === m.a
          return (
            <button key={f.id} onClick={() => !isHere && moveFasil(f.id, here)} title={isHere ? 'الفاصل هنا' : 'انقل الفاصل لهذه الآية'}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-right transition ${isHere ? 'bg-accent-soft' : 'bg-bg/60 hover:bg-accent-soft'}`}>
              <Ribbon color={f.color} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{f.name}</span>
                <span className="block text-[11px] text-muted"><span className="font-quran">{name(f.s)}</span>: {toArabicDigits(f.a)}</span>
              </span>
              <span className="text-[11px] text-accent">{isHere ? 'هنا ✓' : 'انقله هنا'}</span>
            </button>
          )
        })}
        {adding ? (
          <div className="rounded-xl border border-line p-2.5">
            <input autoFocus value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveNew() }} placeholder="اسم الفاصل (ورد، ختمة، مراجعة…)"
              className="mb-2 w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm outline-none focus:border-accent" />
            <ColorChoices value={newColor} onPick={setNewColor} size="size-7" />
            <div className="mt-2.5 flex gap-2">
              <button onClick={saveNew} className="flex-1 rounded-lg bg-accent py-1.5 text-sm font-medium text-bg">حفظ</button>
              <button onClick={() => setAdding(false)} className="rounded-lg px-3 py-1.5 text-sm text-muted hover:text-ink">إلغاء</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line py-2 text-sm text-muted transition hover:border-accent hover:text-accent">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>فاصل جديد هنا
          </button>
        )}
      </div>

      <h3 className={h}>التمييز</h3>
      <ColorChoices value={hc} onPick={c => setHighlight(m.s, m.a, m.page, c === hc ? null : c)} onClear={hc ? () => setHighlight(m.s, m.a, m.page, null) : undefined} />
    </div>
  )
}
