import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toArabicDigits } from '../api'
import { openTafsir } from '../meanings'
import { openNote, useNotes } from '../notes'
import { openPlayer, play, warm } from '../player'
import { COLORS, addFasil, colorVerses, editFasil, removeHighlight, useMarks, vkey } from '../marks'
import { ColorChoices, FasilRow, MarkLine, removeFasil } from './Marks'
import { MARKER, startPick } from '../pick'
import { getHifz } from '../hifz'
import { CloseButton, SvgIcon } from './Icons'
import { openNavigator } from './Navigator'
import { openShareVerse } from './ShareVerseModal'
import VerseCard, { ARROW, EDGE, eatClick } from './VerseCard'
import type { Box } from './VerseCard'
import { useFeatures } from '../features'
import { openQiraat, usePageQiraat, verseHasAnyQiraat } from '../qiraat'
import { hapticConfirm, hapticTick } from '../haptics'
import { setSelectedVerse } from '../verseFocus'
import { leaves } from '../leaves'
import { useBack } from '../back'

// Tapping a verse number opens this menu under the verse: listen, tafsir, colour, فاصل, share and copy, and المزيد for
// what else is switched on. فاصل opens the list of them (move one here or add a new one).
type M = { s: number; a: number; page: number; x: number; y: number } | null
let st: M = null
const subs = new Set<() => void>()
const set = (m: M) => { st = m; setSelectedVerse(m ? `${m.s}:${m.a}` : null); subs.forEach(f => f()) }
export const openVerseMenu = (m: NonNullable<M>) => { markTried(); set(m) }
const close = () => set(null)

// the verse's words as shown on the page (each word once, even where the page repeats it)
export function verseTextOnPage(s: number, a: number) {
  const seen = new Set<string>()
  return [...document.querySelectorAll<HTMLElement>(`.q-word[data-v="${s}:${a}"]`)]
    .filter(w => { const p = `${w.dataset.p}:${w.dataset.w}`; if (seen.has(p)) return false; seen.add(p); return true })
    .sort((x, y) => Number(x.dataset.p) - Number(y.dataset.p)).map(w => w.dataset.w).join(' ')
}
async function copyVerse(s: number, a: number, surah: string) {
  try { await navigator.clipboard.writeText(`${verseTextOnPage(s, a)} ﴿${toArabicDigits(a)}﴾ [سورة ${surah}]`); return true } catch { return false }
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
export function VerseHint({ bottom }: { bottom: number }) {
  const { wordAudio, gharib } = useFeatures() // only what a tap does now: saying a word is off until switched on
  const done = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => tried)
  useEffect(() => {
    document.documentElement.classList.toggle('hint-marks', !done)
    return () => document.documentElement.classList.remove('hint-marks')
  }, [done])
  if (done) return null
  const word = wordAudio ? <> · و<b>أي كلمة</b> لنطقها</> : gharib ? <> · و<b>الكلمة الملوّنة</b> لمعناها</> : null
  return (
    <div role="note" className="verse-hint fixed right-[var(--dock-r)] left-[var(--dock)] z-40 mx-auto flex w-fit max-w-[calc(100vw-24px)] items-center gap-2.5 rounded-2xl border border-accent/50 bg-bg-2/95 py-2 pr-3 pl-1.5 text-sm shadow-2xl backdrop-blur" style={{ bottom }}>
      <span className="relative grid size-7 shrink-0 place-items-center text-accent" aria-hidden>
        <svg viewBox="0 0 40 40" className="absolute inset-0" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="9" y="9" width="22" height="22" rx="1.5" /><rect x="9" y="9" width="22" height="22" rx="1.5" transform="rotate(45 20 20)" /></svg>
        <span className="relative text-[10px] font-semibold">١</span>
      </span>
      <span className="leading-snug">
        <b className="text-accent">تلميح:</b>{' '}
        <span className="max-sm:hidden">اضغط على <b>رقم الآية</b> أو بالزر الأيمن للتفسير والمشاركة والفواصل{word}</span>
        <span className="sm:hidden">المس <b>رقم الآية</b> للتفسير والمشاركة{word} · و<b>أعلى الصفحة</b> لإظهار القائمة</span>
      </span>
      <button onClick={markTried} aria-label="إخفاء" className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
        <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  )
}

type Item = { label: string; title?: string; d: string; fn: () => void; dot?: boolean }
const HIGH = 54, LINE = 44 // px: the choices, and each of the verse's marks under them
const GAP = 6 // px between the verse's shade and the arrow

// where the card stands: under the verse, its arrow at the middle of the verse's last line there; over it where the
// screen has no room below
function place(m: NonNullable<M>, wide: number, h: number): Box {
  const W = document.documentElement.clientWidth, H = innerHeight
  const w = Math.min(W - 16, wide)
  const top = 8 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sys-top')) || 0)
  const words = [...document.querySelectorAll<HTMLElement>(`[data-pg="${m.page}"] :is([data-v="${m.s}:${m.a}"], [data-mark="${m.s}:${m.a}"])`)].filter(e => !e.closest('.book [aria-hidden]')).map(e => {
    const r = e.getBoundingClientRect(), shade = getComputedStyle(e, '::after') // its shade reaches past the word
    return { l: r.left, r: r.right, t: r.top + (parseFloat(shade.top) || 0), b: r.bottom - (parseFloat(shade.bottom) || 0), mid: (r.top + r.bottom) / 2 }
  }).filter(r => r.r > r.l && r.mid > top && r.mid < H)
  // pressed on a word whose verse can't be measured: from the press itself
  const all = words.length ? words : [{ l: m.x - 20, r: m.x + 20, t: m.y - 20, b: m.y + 20, mid: m.y }]
  const line = (of: typeof all[number]) => all.filter(o => Math.abs(o.mid - of.mid) < (of.b - of.t) / 2)
  const high = line(all.reduce((x, o) => (o.mid < x.mid ? o : x))), low = line(all.reduce((x, o) => (o.mid > x.mid ? o : x)))
  const t = Math.min(...high.map(o => o.t)), b = Math.max(...low.map(o => o.b))
  const up = b + GAP + ARROW + h + 6 > H && t - GAP - ARROW - h > top
  const at = up ? high : low
  const mid = (Math.min(...at.map(o => o.l)) + Math.max(...at.map(o => o.r))) / 2
  const x = Math.max(8, Math.min(W - w - 8, mid - w / 2))
  return { x, y: up ? t - GAP - ARROW - h : Math.min(b + GAP + ARROW, H - h - 6), w, h, up, arrow: Math.max(EDGE, Math.min(w - EDGE, mid - x)) }
}

// The choices in one row. A light goes to the one under the finger (or the mouse) and slides with it from one to the
// next; lifting the finger takes the one it is on.
function Choices({ items }: { items: Item[] }) {
  const [at, setAt] = useState(-1)
  const [light, setLight] = useState({ i: 0, slid: false }) // it goes out where it was, and comes up where it is wanted
  const from = useRef(-1)
  const row = useRef<HTMLDivElement>(null)
  const under = (e: React.PointerEvent) => {
    const box = row.current!.getBoundingClientRect()
    if (e.clientY < box.top - 30 || e.clientY > box.bottom + 30) return -1
    return [...row.current!.querySelectorAll('button')].findIndex(b => { const r = b.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right })
  }
  const to = (i: number) => { if (i !== at) { if (i >= 0 && at >= 0) hapticTick(); if (i >= 0) setLight({ i, slid: at >= 0 }); setAt(i) } }
  return (
    <div ref={row} className="card-view flex touch-none items-stretch px-3.5 select-none" style={{ bottom: 'auto', height: HIGH }}
      onPointerDown={e => { if (e.button === 0) { from.current = under(e); to(from.current) } }}
      onPointerMove={e => { if (e.pointerType === 'mouse' || from.current >= 0) to(under(e)) }}
      onPointerUp={e => {
        const i = under(e), slid = from.current >= 0 && i !== from.current
        from.current = -1
        if (e.pointerType !== 'mouse') to(-1)
        if (slid && i >= 0) { eatClick(); items[i].fn() } // one just tapped is taken by its own click
      }}
      onPointerCancel={() => { from.current = -1; to(-1) }}
      onPointerLeave={() => { from.current = -1; to(-1) }}>
      <span className="card-light" data-on={at < 0 ? undefined : light.slid ? 'slid' : 'up'} style={{ width: `calc((100% - 1.75rem) / ${items.length})`, translate: `${-100 * light.i}%` }} aria-hidden="true" />
      {items.map((item, i) => (
        <button key={item.label} role="menuitem" title={item.title} onClick={item.fn}
          className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11.5px] leading-normal font-medium transition-transform duration-200 ${at === i ? 'scale-105' : ''}`}>
          <span className="relative"><SvgIcon d={item.d} className="card-icon size-[18px]" strokeWidth={1.8} />{item.dot && <span className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-accent" />}</span>
          <span className="whitespace-nowrap">{item.label}{item.dot && <span className="sr-only"> (ملاحظة محفوظة على هذه الآية)</span>}</span>
        </button>
      ))}
    </div>
  )
}

export default function VerseMenu({ count, name, busy }: { count: (s: number) => number; name: (s: number) => string; busy: boolean /* reciting by voice */ }) {
  const m = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
  const marks = useMarks()
  const f = useFeatures() // only the switched-on features' options
  const pageQiraat = usePageQiraat(m?.page, f.qiraat)
  const hasNote = useNotes().some(n => n.s === m?.s && n.a === m?.a)
  const [copied, setCopied] = useState<{ ok: boolean } | null>(null)
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(null), 2200); return () => clearTimeout(t) }, [copied])
  const [view, setView] = useState<'menu' | 'more' | 'marks'>('menu')
  const [box, setBox] = useState<Box | null>(null)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(COLORS[5])
  const listRef = useRef<HTMLDivElement>(null)
  // open the list on the فاصل of this verse; a new one is added on this verse, so it comes into view too
  useEffect(() => {
    const box = listRef.current, row = m && marks.fawasil.find(x => x.s === m.s && x.a === m.a)
    const el = row && box?.querySelector<HTMLElement>(`[data-fasil="${row.id}"]`)
    if (box && el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top
  }, [m, view, marks.fawasil.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setAdding(false); setNewName(''); setView('menu')
    if (!m) return
    warm(m) // listening from here is one of its choices
    const confirming = () => !!document.querySelector('[role="alertdialog"]') // deleting a فاصل asks first, above this menu
    const away = (e: PointerEvent) => {
      const on = e.target as Element
      if (e.button !== 0 || on.closest?.('.verse-menu') || confirming()) return
      close()
      // a finger that only meant to close it doesn't also press the page under it; another verse's number opens that one's
      if (e.pointerType === 'mouse' || !on.closest?.('.mushaf-page') || on.closest('[data-mark]')) return
      const t = performance.now()
      addEventListener('pointerup', () => { if (performance.now() - t < 400) eatClick() }, { once: true, capture: true })
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirming()) close() }
    // scrolling the page closes the menu, scrolling inside it doesn't; nor while a فاصل is being named, as a phone may
    // move the page itself when its keyboard comes up or goes
    const naming = () => !!document.querySelector('.verse-menu input:not([type="color"])')
    const scroll = (e: Event) => { if (!(e.target as Element).closest?.('.verse-menu') && !naming()) close() }
    const resize = () => { if (!document.querySelector('.verse-marks')) close() } // the list stays: a keyboard may have come up for a name
    document.addEventListener('pointerdown', away, true)
    addEventListener('resize', resize)
    addEventListener('keydown', key)
    addEventListener('scroll', scroll, true)
    return () => { removeEventListener('resize', resize); document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); removeEventListener('scroll', scroll, true) }
  }, [m])
  useBack(!!m, close)

  // the menu's choices, only those of the switched-on features
  const here = m && { s: m.s, a: m.a, page: m.page }
  const more: Item[] = m && here ? [
    ...(f.notes ? [{ label: 'ملاحظة', d: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', fn: () => { close(); openNote(here) }, dot: hasNote }] : []),
    ...(f.similar ? [{ label: 'المتشابهات', d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2', fn: () => { close(); location.hash = `#/similar?v=${m.s}:${m.a}` } }] : []),
    ...(f.qiraat && verseHasAnyQiraat(pageQiraat, m.s, m.a) ? [{ label: 'القراءات', d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6', fn: () => { close(); openQiraat({ s: m.s, a: m.a, p: 0, page: m.page }) } }] : []),
  ] : []
  const items: Item[] = !m || !here ? [] : view === 'more' ? [...more, { label: 'رجوع', d: 'M9 6l6 6-6 6', fn: () => setView('menu') }] : [
    ...(f.recitation ? [{ label: 'استماع', title: 'استمع من هنا', d: 'M8 5v14l11-7z', fn: () => { close(); openPlayer(true, false); play({ s: m.s, a: m.a }, { s: m.s, a: count(m.s) }) } }] : []),
    ...(f.tafsir ? [{ label: 'تفسير', d: 'M12 7v13M12 7c-2-2-5-2.5-9-2.5v13c4 0 7 .5 9 2.5 2-2 5-2.5 9-2.5v-13c-4 0-7 .5-9 2.5z', fn: () => { close(); openTafsir(m.s, m.a, 'tafsir') } }] : []),
    // not while the page is covered for a test: a tap uncovers a word there
    ...(f.marks && !busy && !getHifz().test ? [{ label: 'تحديد', title: 'تحديد الآيات وتلوينها', d: MARKER, fn: () => { close(); startPick(here) } }] : []),
    ...(f.marks ? [{ label: 'فاصل', d: 'M6 3h12v18l-6-4.5L6 21z', fn: () => setView('marks') }] : []),
    { label: 'مشاركة', d: 'M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13', fn: () => { const text = verseTextOnPage(m.s, m.a); close(); openShareVerse({ s: m.s, a: m.a, surahName: name(m.s), text }) } },
    { label: 'نسخ', d: 'M8 8h11v13H8zM5 16V3h11', fn: () => { copyVerse(m.s, m.a, name(m.s)).then(ok => setCopied({ ok })); close() } },
    ...(more.length ? [{ label: 'المزيد', d: 'M4 12a1 1 0 102 0 1 1 0 10-2 0M11 12a1 1 0 102 0 1 1 0 10-2 0M18 12a1 1 0 102 0 1 1 0 10-2 0', fn: () => setView('more'), dot: hasNote && f.notes }] : []),
  ]
  const wide = view === 'marks' ? 0 : items.length * (view === 'more' ? 67 : 51) // المزيد has the longer names
  // the marks already on this verse stand under the choices, three in sight and the rest by scrolling
  const onIt = m && f.marks && view === 'menu' ? marks.fawasil.filter(x => x.s === m.s && x.a === m.a) : []
  const tint = m && f.marks && view === 'menu' ? marks.hl[vkey(m.s, m.a)] : undefined
  const lines = onIt.length + (tint ? 1 : 0)
  const w = lines ? Math.max(wide, 320) : wide, high = HIGH + (lines ? Math.min(3, lines) * LINE + 8 : 0)
  useLayoutEffect(() => { setBox(m && wide ? place(m, w, high) : null) }, [m, wide, w, high])
  if (!m || !here) return copied && (
    <div role="status" aria-live="polite" style={{ top: 'calc(4.25rem + var(--sys-top, 0px))' }}
      className="fade-in pointer-events-none fixed right-[var(--dock-r)] left-[var(--dock)] z-[65] mx-auto w-fit max-w-[calc(100vw-24px)] rounded-full border border-accent/45 bg-bg-2/95 px-4 py-2 text-sm shadow-2xl backdrop-blur">
      {copied.ok ? 'تم نسخ الآية' : 'تعذّر نسخ الآية'}
    </div>
  )

  if (view !== 'marks') return box && (
    <VerseCard box={box} role="menu" aria-label={`خيارات الآية ${toArabicDigits(m.a)} من سورة ${name(m.s)}`} className="verse-menu z-[58]">
      <Choices key={view} items={items} />
      {lines > 0 && (
        <div className="mark-lines scroll-none" role="group" aria-label="علامات هذه الآية" style={{ top: HIGH }}>
          {onIt.map(x => <MarkLine key={x.id} color={x.color} name={x.name} onName={() => setView('marks')} onColor={color => editFasil(x.id, { color })} onRemove={() => removeFasil(x)} />)}
          {tint && <MarkLine key="tint" color={tint.color} name="آية محدّدة بلون" onColor={c => colorVerses([here], c)} onRemove={() => { removeHighlight(here.s, here.a); hapticConfirm() }} />}
        </div>
      )}
    </VerseCard>
  )

  const sheet = innerWidth < 640 // phones: a bottom sheet
  const W = 360
  const left = Math.max(8, Math.min(innerWidth - W - 8, m.x - W / 2))
  const up = m.y > innerHeight / 2
  const pos: React.CSSProperties = sheet ? { left: 0, right: 0, bottom: 0, maxHeight: '82dvh' }
    : { left, width: W, ...(up ? { bottom: innerHeight - m.y + 22, maxHeight: m.y - 40 } : { top: m.y + 22, maxHeight: innerHeight - m.y - 40 }) }

  const h = 'mb-1.5 mt-3 text-xs font-medium text-muted'
  const saveNew = () => { addFasil(newName || `فاصل ${toArabicDigits(marks.fawasil.length + 1)}`, newColor, here); hapticConfirm(); setAdding(false); setNewName('') }

  return (
    <>
      {sheet && <div ref={leaves} className="fade-in fixed inset-0 z-[57] bg-black/35 backdrop-blur-[1px]" onClick={close} />}
      <div ref={leaves} role="dialog" aria-label="الفواصل"
        className={`verse-menu verse-marks fixed z-[58] overflow-y-auto overscroll-contain border-accent/35 bg-bg-2/98 shadow-2xl backdrop-blur ${sheet ? 'sheet-up rounded-t-3xl border-t px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))]' : 'fade-in rounded-2xl border p-3'}`}
        style={pos}>
        {sheet && <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-line/90" aria-hidden="true" />}
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium"><span className="font-quran text-base">{name(m.s)}</span>: {toArabicDigits(m.a)}</span>
        <CloseButton onClick={close} className="-my-1 -ml-1" />
      </div>

      <div className="flex items-center justify-between">
        <h3 className={h}>الفواصل</h3>
        {marks.fawasil.length > 0 && <button onClick={() => { close(); openNavigator('marks') }} className="mt-2 text-xs text-accent hover:underline">الكل ‹</button>}
      </div>
      <div className="space-y-1.5">
        {/* a box of one fixed height, however many there are: the list scrolls inside it */}
        {marks.fawasil.length > 0 && (
          <div ref={listRef} className={`scroll-thin divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line bg-bg/60 ${marks.fawasil.length > 3 ? 'h-44' : ''}`}>
            {marks.fawasil.map((f, i) => <FasilRow key={f.id} f={f} name={name} index={i} count={marks.fawasil.length} here={here} />)}
          </div>
        )}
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
      </div>
    </>
  )
}
