import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toArabicDigits } from '../api'
import { loadPageAsbab, openTafsir, usePageAsbab } from '../meanings'
import { openNote, useNotes } from '../notes'
import { openPlayer, play, warm } from '../player'
import { COLORS, addFasil, removeHighlight, useMarks, vkey } from '../marks'
import { ColorChoices, FasilRow } from './Marks'
import { MARKER, startPick } from '../pick'
import { getHifz } from '../hifz'
import { CloseButton, SvgIcon } from './Icons'
import { openNavigator } from './Navigator'
import { openShareVerse } from './ShareVerseModal'
import { useFeatures } from '../features'
import { openQiraat, usePageQiraat, verseHasAnyQiraat } from '../qiraat'
import { hapticConfirm } from '../haptics'
import { setSelectedVerse } from '../verseFocus'
import { leaves } from '../leaves'
import { useBack } from '../back'

// Tapping a verse number opens this menu: tafsir, أسباب النزول, listen, note and the فواصل (move one here or add a new one).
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
    .filter(w => { const p = w.dataset.p ?? ''; if (seen.has(p)) return false; seen.add(p); return true })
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

export default function VerseMenu({ count, name, busy, pages }: { count: (s: number) => number; name: (s: number) => string; busy: boolean /* reciting by voice */; pages: number[] /* those open now */ }) {
  const m = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
  const marks = useMarks()
  const f = useFeatures() // only the switched-on features' options
  const pageQiraat = usePageQiraat(m?.page, f.qiraat)
  const pageAsbab = usePageAsbab(m?.page, f.tafsir)
  // asked for once the reader settles on a page, so that the menu opens with its choices in their places
  const open = pages.join()
  useEffect(() => {
    if (!f.tafsir) return
    const t = setTimeout(() => open.split(',').map(Number).forEach(p => { if (p) loadPageAsbab(p) }), 600)
    return () => clearTimeout(t)
  }, [open, f.tafsir])
  const hasNote = useNotes().some(n => n.s === m?.s && n.a === m?.a)
  const [copied, setCopied] = useState<{ ok: boolean } | null>(null)
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(null), 2200); return () => clearTimeout(t) }, [copied])
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(COLORS[5])
  const listRef = useRef<HTMLDivElement>(null)
  // open the list on the فاصل of this verse; a new one is added on this verse, so it comes into view too
  useEffect(() => {
    const box = listRef.current, row = m && marks.fawasil.find(x => x.s === m.s && x.a === m.a)
    const el = row && box?.querySelector<HTMLElement>(`[data-fasil="${row.id}"]`)
    if (box && el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top
  }, [m, marks.fawasil.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setAdding(false); setNewName('')
    if (!m) return
    warm(m) // listening from here is one of its choices
    const confirming = () => !!document.querySelector('[role="alertdialog"]') // deleting a فاصل asks first, above this menu
    const away = (e: PointerEvent) => { if (e.button === 0 && !(e.target as Element).closest?.('.verse-menu') && !confirming()) close() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirming()) close() }
    // scrolling the page closes the menu, scrolling inside it doesn't; nor while a فاصل is being named, as a phone may
    // move the page itself when its keyboard comes up or goes
    const naming = () => !!document.querySelector('.verse-menu input:not([type="color"])')
    const scroll = (e: Event) => { if (!(e.target as Element).closest?.('.verse-menu') && !naming()) close() }
    document.addEventListener('pointerdown', away, true)
    addEventListener('keydown', key)
    addEventListener('scroll', scroll, true)
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); removeEventListener('scroll', scroll, true) }
  }, [m])
  useBack(!!m, close)
  if (!m) return copied && (
    <div role="status" aria-live="polite" style={{ top: 'calc(4.25rem + var(--sys-top, 0px))' }}
      className="fade-in pointer-events-none fixed right-[var(--dock-r)] left-[var(--dock)] z-[65] mx-auto w-fit max-w-[calc(100vw-24px)] rounded-full border border-accent/45 bg-bg-2/95 px-4 py-2 text-sm shadow-2xl backdrop-blur">
      {copied.ok ? 'تم نسخ الآية' : 'تعذّر نسخ الآية'}
    </div>
  )

  const here = { s: m.s, a: m.a, page: m.page }
  const hc = marks.hl[vkey(m.s, m.a)]?.color
  const sheet = innerWidth < 640 // phones: a bottom sheet
  const W = 360
  const left = Math.max(8, Math.min(innerWidth - W - 8, m.x - W / 2))
  const up = m.y > innerHeight / 2
  const pos: React.CSSProperties = sheet ? { left: 0, right: 0, bottom: 0, maxHeight: '82dvh' }
    : { left, width: W, ...(up ? { bottom: innerHeight - m.y + 22, maxHeight: m.y - 40 } : { top: m.y + 22, maxHeight: innerHeight - m.y - 40 }) }

  const primaryTile = 'flex items-center justify-center gap-2 rounded-xl bg-accent/12 px-3 py-2.5 text-sm leading-relaxed font-medium text-accent whitespace-nowrap transition hover:bg-accent/20'
  const quickTile = 'flex flex-1 flex-col items-center justify-center gap-1 rounded-xl bg-bg/60 px-2 py-2 text-[11px] leading-normal text-ink/90 transition hover:bg-accent-soft hover:text-accent'
  const I = ({ d, className = 'size-4' }: { d: string; className?: string }) => <SvgIcon d={d} className={`${className} text-accent`} />
  const h = 'mb-1.5 mt-3 text-xs font-medium text-muted'
  const saveNew = () => { addFasil(newName || `فاصل ${toArabicDigits(marks.fawasil.length + 1)}`, newColor, here); hapticConfirm(); setAdding(false); setNewName('') }

  const quickItems: { label: string; d: string; fn: () => void; dot?: boolean }[] = [
    ...(f.tafsir ? [
      ...(pageAsbab === 'failed' || pageAsbab?.has(vkey(m.s, m.a)) ? [{ label: 'أسباب النزول', d: 'M8 21h12a2 2 0 002-2v-2H10v2a2 2 0 11-4 0V5a2 2 0 10-4 0v3h4M19 17V5a2 2 0 00-2-2H4M15 8h-5M15 12h-5', fn: () => { close(); openTafsir(m.s, m.a, 'asbab') } }] : []),
      { label: 'غريب القرآن', d: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9.2 9a2.8 2.8 0 015.4 1c0 1.8-2.6 2.2-2.6 3.5M12 17h.01', fn: () => { close(); openTafsir(m.s, m.a, 'gharib') } },
    ] : []),
    ...(f.similar ? [
      { label: 'المتشابهات', d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2', fn: () => { close(); location.hash = `#/similar?v=${m.s}:${m.a}` } },
    ] : []),
    ...(f.qiraat && verseHasAnyQiraat(pageQiraat, m.s, m.a) ? [
      { label: 'القراءات', d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6', fn: () => { close(); openQiraat({ s: m.s, a: m.a, p: 0, page: m.page }) } },
    ] : []),
    ...(f.notes ? [
      { label: 'ملاحظة', d: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', fn: () => { close(); openNote(here) }, dot: hasNote },
    ] : []),
    // not while the page is covered for a test: a tap uncovers a word there
    ...(f.marks && !busy && !getHifz().test ? [
      { label: 'تحديد الآية', d: MARKER, fn: () => { close(); startPick(here) } },
    ] : []),
    { label: 'مشاركة', d: 'M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13', fn: () => { const text = verseTextOnPage(m.s, m.a); close(); openShareVerse({ s: m.s, a: m.a, surahName: name(m.s), text }) } },
    { label: 'نسخ', d: 'M8 8h11v13H8zM5 16V3h11', fn: () => { copyVerse(m.s, m.a, name(m.s)).then(ok => setCopied({ ok })); close() } },
  ]
  const nq = quickItems.length
  const quickGrid = nq >= 7 ? 'grid-cols-4' : nq === 6 ? 'grid-cols-3' : nq === 5 ? 'grid-cols-6' : nq === 4 ? 'grid-cols-4' : nq === 3 ? 'grid-cols-3' : nq === 2 ? 'grid-cols-2' : 'grid-cols-1'

  return (
    <>
      {sheet && <div ref={leaves} className="fade-in fixed inset-0 z-[57] bg-black/35 backdrop-blur-[1px]" onClick={close} />}
      <div ref={leaves} role="menu"
        className={`verse-menu fixed z-[58] overflow-y-auto overscroll-contain border-accent/35 bg-bg-2/98 shadow-2xl backdrop-blur ${sheet ? 'sheet-up rounded-t-3xl border-t px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))]' : 'fade-in rounded-2xl border p-3'}`}
        style={pos}>
        {sheet && <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-line/90" aria-hidden="true" />}
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium"><span className="font-quran text-base">{name(m.s)}</span>: {toArabicDigits(m.a)}</span>
        <CloseButton onClick={close} className="-my-1 -ml-1" />
      </div>

      {/* Primary actions */}
      {(f.recitation || f.tafsir) && (
        <div className={`mt-2.5 grid gap-2 ${f.recitation && f.tafsir ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {f.recitation && (
            <button role="menuitem" className={primaryTile} onClick={() => { close(); openPlayer(true, false); play({ s: m.s, a: m.a }, { s: m.s, a: count(m.s) }) }}>
              <I d="M8 5v14l11-7z" />استمع من هنا
            </button>
          )}
          {f.tafsir && (
            <button role="menuitem" className={primaryTile} onClick={() => { close(); openTafsir(m.s, m.a, 'tafsir') }}>
              <I d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" />التفسير
            </button>
          )}
        </div>
      )}

      {/* Secondary compact quick actions (adapts cleanly from 1 to 5+ enabled features on mobile and PC) */}
      <div className={`mt-2 grid gap-1.5 ${quickGrid}`}>
        {quickItems.map((item, i) => (
          <button key={item.label} role="menuitem" onClick={item.fn}
            className={`${quickTile} ${nq === 5 ? (i < 3 ? 'col-span-2' : 'col-span-3') : ''}`}>
            <span className="relative"><I d={item.d} />{item.dot && <span className="absolute -top-1 -right-1.5 size-2 rounded-full bg-accent" />}</span>
            <span className="whitespace-nowrap">{item.label}{item.dot && <span className="sr-only"> محفوظة على هذه الآية</span>}</span>
          </button>
        ))}
      </div>

      {f.marks && <>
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

      {hc && (
        <button onClick={() => removeHighlight(m.s, m.a)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm text-muted transition hover:bg-accent-soft hover:text-ink">
          <span className="size-3.5 rounded-full" style={{ background: hc }} />إزالة تحديد الآية
        </button>
      )}
      </>}
      </div>
    </>
  )
}
