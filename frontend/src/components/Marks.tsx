import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import type { Fasil } from '../marks'
import { COLORS, addColor, deleteFasil, editFasil, moveFasil, removeColor, reorderFasil, resetPalette, setHighlight, undoFasil, useMarks } from '../marks'
import { hapticConfirm } from '../haptics'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, CloseIcon, SvgIcon } from './Icons'
import { askConfirm } from './ConfirmDialog'

// when a mark was last moved: the time today, the weekday this week, the date before that
export function when(at: number) {
  const d = new Date(at), now = new Date()
  const days = (now.getTime() - at) / 864e5
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })
  if (days < 6) return d.toLocaleDateString('ar-EG', { weekday: 'long' })
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })
}

export const Ribbon = ({ color, className = 'size-5' }: { color: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden><path d="M6 3h12v18l-6-4.5L6 21z" fill={color} /></svg>
)

// a native colour picker that reports once, when the picker closes (React's onChange fires on every drag)
export function ColorInput({ onPick, label }: { onPick: (c: string) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  const cb = useRef(onPick)
  cb.current = onPick
  useEffect(() => {
    const el = ref.current
    const on = () => el && cb.current(el.value)
    el?.addEventListener('change', on)
    return () => el?.removeEventListener('change', on)
  }, [])
  return <input ref={ref} type="color" defaultValue="#ff7a00" className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
}

// The colour row used by highlights and فواصل: the palette, a clear button (optional) and + for any colour.
export function ColorChoices({ value, onPick, onClear, size = 'size-8' }: { value?: string; onPick: (c: string) => void; onClear?: () => void; size?: string }) {
  const { palette } = useMarks()
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onClear && (
        <button onClick={onClear} aria-label="بدون لون" title="بدون لون" className={`grid ${size} place-items-center rounded-full border-2 border-line text-muted hover:text-ink`}>
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="8" /><path d="M6.5 17.5l11-11" /></svg>
        </button>
      )}
      {palette.map(c => (
        <button key={c} onClick={() => onPick(c)} aria-label={`لون ${c}`} aria-pressed={value === c}
          className={`${size} rounded-full transition hover:scale-110 ${value === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-bg-2' : ''}`} style={{ background: c }} />
      ))}
      <label title="لون جديد" className={`relative grid ${size} cursor-pointer place-items-center rounded-full border-2 border-dashed border-line text-muted hover:border-accent hover:text-accent`}>
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        <ColorInput onPick={c => { addColor(c); onPick(c) }} label="اختيار لون جديد" />
      </label>
    </div>
  )
}

const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink disabled:opacity-25'
const PENCIL = 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4'
const TRASH = 'M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'
const UNDO = 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3'

// One فاصل: its name and verse, then edit (name, colour, order) and delete. With `here` (the verse menu) it can also
// be moved to that verse, and put back where it was; with onGo, tapping it opens its verse.
export function FasilRow({ f, name, index, count, here, onGo }: {
  f: Fasil; name: (s: number) => string; index: number; count: number; here?: { s: number; a: number; page: number }; onGo?: (f: Fasil) => void
}) {
  const [edit, setEdit] = useState(false)
  const isHere = !!here && f.s === here.s && f.a === here.a
  const back = f.back?.[f.back.length - 1]
  const del = async () => { if (await askConfirm('حذف الفاصل', `سيُحذف الفاصل «${f.name}». لا يمكن التراجع عن ذلك. إذا كنت متأكدًا فاضغط «احذف».`)) deleteFasil(f.id) }
  const text = <>
    <span className="block truncate text-sm font-medium">{f.name}</span>
    <span className="block truncate text-[11px] text-muted"><span className="font-quran text-sm">{name(f.s)}</span>: {toArabicDigits(f.a)}{!here && <> – الصفحة {toArabicDigits(f.page)} · {when(f.at)}</>}</span>
  </>
  if (edit) return (
    <div data-fasil={f.id} className="space-y-2.5 px-3 py-3">
      <div className="flex items-center gap-2">
        <Ribbon color={f.color} className="size-6 shrink-0" />
        <input autoFocus defaultValue={f.name} onBlur={e => editFasil(f.id, { name: e.target.value.trim() || f.name })} onKeyDown={e => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); setEdit(false) } }}
          className="min-w-0 flex-1 rounded-lg border border-line bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent" aria-label="اسم الفاصل" />
        <button onClick={() => setEdit(false)} className="shrink-0 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-bg">تم</button>
      </div>
      <ColorChoices value={f.color} onPick={c => editFasil(f.id, { color: c })} size="size-7" />
      {count > 1 && (
        <div className="flex items-center gap-1 text-xs text-muted">الترتيب
          <button className={iconBtn} disabled={index === 0} onClick={() => reorderFasil(f.id, -1)} aria-label="نقل للأعلى"><ChevronUpIcon className="size-4" /></button>
          <button className={iconBtn} disabled={index === count - 1} onClick={() => reorderFasil(f.id, 1)} aria-label="نقل للأسفل"><ChevronDownIcon className="size-4" /></button>
        </div>
      )}
    </div>
  )
  return (
    <div data-fasil={f.id} className={`flex items-center gap-0.5 py-2 pr-3 pl-1.5 ${isHere ? 'bg-accent-soft' : ''}`}>
      <Ribbon color={f.color} className="size-5 shrink-0" />
      {onGo ? <button onClick={() => onGo(f)} className="min-w-0 flex-1 px-2 text-right">{text}</button> : <div className="min-w-0 flex-1 px-2">{text}</div>}
      {here && (isHere
        ? <span className="inline-flex shrink-0 items-center gap-1 px-1.5 text-xs text-accent"><CheckIcon className="size-3" />هنا</span>
        : <button onClick={() => { moveFasil(f.id, here); hapticConfirm() }} title="انقل الفاصل إلى هذه الآية" className="shrink-0 rounded-lg bg-accent/12 px-2 py-1.5 text-xs font-medium text-accent transition hover:bg-accent/20">انقله هنا</button>)}
      {here && back && (
        <button className={iconBtn} onClick={() => { undoFasil(f.id); hapticConfirm() }} aria-label="إرجاع الفاصل" title={`إرجاعه إلى ${name(back.s)}: ${toArabicDigits(back.a)}`}><SvgIcon d={UNDO} className="size-4" /></button>
      )}
      <button className={iconBtn} onClick={() => setEdit(true)} aria-label="تعديل الفاصل" title="تعديل"><SvgIcon d={PENCIL} className="size-4" /></button>
      <button className={`${iconBtn} hover:text-[#e5484d]`} onClick={del} aria-label="حذف الفاصل" title="حذف"><SvgIcon d={TRASH} className="size-4" /></button>
    </div>
  )
}

// فواصل: tap to go; the pencil renames, recolours and reorders.
export function FawasilList({ surahs, fawasil, onGo }: { surahs: Surah[]; fawasil: Fasil[]; onGo: (f: Fasil) => void }) {
  const all = useMarks().fawasil
  if (!fawasil.length)
    return (
      <div className="p-6 text-center text-sm leading-relaxed text-muted">
        لا توجد فواصل بعد.<br />اضغط على <b className="text-accent">رقم أي آية</b> واختر <b className="text-accent">فاصل جديد</b>؛ سمّه (ورد، ختمة، مراجعة…) واختر لونه، وانقله مع تقدّمك في القراءة بعدد غير محدود.
      </div>
    )
  return (
    <div className="px-2 pt-1">
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-bg/40">
        {fawasil.map(f => <FasilRow key={f.id} f={f} name={s => surahs[s - 1]?.name ?? ''} index={all.findIndex(x => x.id === f.id)} count={all.length} onGo={onGo} />)}
      </div>
    </div>
  )
}

// تمييز: every coloured verse, filterable by colour; the palette can be extended or trimmed here.
export function HighlightList({ surahs, onGo, only: given }: { surahs: Surah[]; onGo: (s: number, a: number, page: number) => void; only?: string | null }) {
  const { hl, palette } = useMarks()
  const [own, setOnly] = useState<string | null>(null)
  const outside = given !== undefined // filtered by the parent's colour chips
  const only = outside ? given : own
  const [editPalette, setEditPalette] = useState(false)
  const all = Object.entries(hl).map(([k, h]) => { const [s, a] = k.split(':').map(Number); return { s, a, ...h } }).sort((x, y) => x.s - y.s || x.a - y.a)
  const used = [...new Set(all.map(x => x.color))]
  const shown = only ? all.filter(x => x.color === only) : all
  return (
    <div className="px-2 pt-1">
      {!outside && used.length > 1 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
          <button onClick={() => setOnly(null)} className={`rounded-full border px-2.5 py-0.5 text-xs ${!only ? 'border-accent text-accent' : 'border-line text-muted'}`}>الكل ({toArabicDigits(all.length)})</button>
          {used.map(c => (
            <button key={c} onClick={() => setOnly(o => (o === c ? null : c))} aria-pressed={only === c}
              className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${only === c ? 'border-accent text-ink' : 'border-line text-muted'}`}>
              <span className="size-3 rounded-full" style={{ background: c }} />{toArabicDigits(all.filter(x => x.color === c).length)}
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-bg/40">
          {shown.map(x => (
            <div key={`${x.s}:${x.a}`} className="flex items-center gap-3 px-3 py-2">
              <span className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: x.color }} />
              <button onClick={() => onGo(x.s, x.a, x.page)} className="min-w-0 flex-1 text-right text-sm">
                <span className="font-quran text-base">سورة {surahs[x.s - 1]?.name}</span> – آية {toArabicDigits(x.a)}
                <span className="block text-[11px] text-muted">الصفحة {toArabicDigits(x.page)} · {when(x.at)}</span>
              </button>
              <button onClick={() => setHighlight(x.s, x.a, x.page, null)} className="grid size-7 place-items-center rounded-full text-muted hover:text-ink" aria-label="إزالة التمييز">
                <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="p-6 text-center text-sm leading-relaxed text-muted">لا توجد آيات مميزة بعد.<br />اضغط على <b className="text-accent">رقم أي آية</b> واختر لونًا من «التمييز» لتلوين الآيات باللون نفسه أو بألوان مختلفة.</p>
      )}

      <div className="mt-4 rounded-2xl border border-line p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs text-muted">ألوان التمييز</span>
          <button onClick={() => setEditPalette(e => !e)} className="text-xs text-accent hover:underline">{editPalette ? 'تم' : 'تعديل'}</button>
        </div>
        {editPalette ? (
          <div className="flex flex-wrap gap-2">
            {palette.map(c => (
              <button key={c} onClick={() => removeColor(c)} title="إزالة اللون" className="relative size-8 rounded-full" style={{ background: c }}>
                <span className="absolute -top-1 -left-1 grid size-4 place-items-center rounded-full bg-bg-2 text-ink shadow"><CloseIcon className="size-2.5" /></span>
              </button>
            ))}
            <label className="relative grid size-8 cursor-pointer place-items-center rounded-full border-2 border-dashed border-line text-muted hover:border-accent">+
              <ColorInput onPick={addColor} label="إضافة لون" />
            </label>
            {palette.join() !== COLORS.join() && <button onClick={resetPalette} className="text-[11px] text-muted hover:text-ink">الألوان الأصلية</button>}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">{palette.map(c => <span key={c} className="size-5 rounded-full" style={{ background: c }} />)}</div>
        )}
      </div>
    </div>
  )
}

// Every verse mark in one place — فواصل and highlighted verses — filterable by colour.
export function AllMarks({ surahs, onGo }: { surahs: Surah[]; onGo: (s: number, a: number, page: number) => void }) {
  const { fawasil, hl } = useMarks()
  const [only, setOnly] = useState<string | null>(null)
  const hls = Object.values(hl)
  const count = (c: string) => fawasil.filter(f => f.color === c).length + hls.filter(h => h.color === c).length
  const colors = [...new Set([...fawasil.map(f => f.color), ...hls.map(h => h.color)])]
  const shownF = only ? fawasil.filter(f => f.color === only) : fawasil
  const h = 'mb-1.5 mt-3 px-3 text-xs font-medium text-muted'
  return (
    <div>
      {colors.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1.5 bg-bg-2/97 px-3 py-2 backdrop-blur">
          <span className="text-[11px] text-muted">فلترة باللون:</span>
          <button onClick={() => setOnly(null)} className={`rounded-full border px-2.5 py-0.5 text-xs ${!only ? 'border-accent text-accent' : 'border-line text-muted'}`}>الكل ({toArabicDigits(fawasil.length + hls.length)})</button>
          {colors.map(c => (
            <button key={c} onClick={() => setOnly(o => (o === c ? null : c))} aria-pressed={only === c} aria-label={`اللون ${c}`}
              className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${only === c ? 'border-accent text-ink' : 'border-line text-muted'}`}>
              <span className="size-3.5 rounded-full" style={{ background: c }} />{toArabicDigits(count(c))}
            </button>
          ))}
        </div>
      )}
      <h3 className={h}>الفواصل</h3>
      {fawasil.length && !shownF.length ? <p className="px-3 text-xs text-muted">لا توجد فواصل بهذا اللون.</p>
        : <FawasilList surahs={surahs} fawasil={shownF} onGo={f => onGo(f.s, f.a, f.page)} />}
      <h3 className={h}>الآيات المميزة بالألوان</h3>
      <HighlightList surahs={surahs} onGo={onGo} only={only} />
    </div>
  )
}
