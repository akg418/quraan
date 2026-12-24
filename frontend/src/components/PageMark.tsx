import { useEffect, useState } from 'react'
import { toArabicDigits } from '../api'
import { setFromMark, setPageMarkMode, useFromMark, usePageMarkMode, type FromMark } from '../pageMark'
import { SvgIcon } from './Icons'
import { leaves } from '../leaves'
import { useBack } from '../back'

export const RIBBON = 'M6 3h12v18l-6-4-6 4z'

// The reader bar's mark button: filled while the page on screen is the marked one.
export function PageMarkButton({ marked, onToggle, className, iconClass = 'size-5' }: { marked: boolean; onToggle: () => void; className: string; iconClass?: string }) {
  const label = marked ? 'إزالة علامة الصفحة' : 'حفظ علامة للصفحة'
  return (
    <button className={`${className} ${marked ? '!text-accent' : ''}`} onClick={onToggle} aria-pressed={marked} aria-label={label} title={label}>
      <SvgIcon d={RIBBON} className={`${iconClass} ${marked ? 'fill-current' : ''}`} />
    </button>
  )
}

function Segments<T extends string>({ label, value, options, onPick }: { label: string; value: T | null; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-xl border border-line bg-bg p-0.5 text-xs">
      {options.map(([id, name]) => (
        <button key={id} onClick={() => onPick(id)} aria-pressed={value === id}
          className={`rounded-lg px-2.5 py-1.5 font-medium whitespace-nowrap transition ${value === id ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{name}</button>
      ))}
    </div>
  )
}

// One page or several: on the features page and in the menu's features tab.
export function PageMarkChoice() {
  return <Segments label="علامة الصفحة" value={usePageMarkMode()} options={[['one', 'صفحة واحدة'], ['many', 'أكثر من صفحة']]} onPick={setPageMarkMode} />
}

// Several pages only: what marking another page does after opening a saved mark.
export function FromMarkChoice() {
  const mode = usePageMarkMode()
  const value = useFromMark()
  if (mode !== 'many') return null
  return (
    <div className="mt-2.5">
      <p className="mb-1.5 text-xs text-muted">عند القراءة من علامة محفوظة ثم وضع علامة على صفحة أخرى:</p>
      <Segments<FromMark> label="عند القراءة من علامة" value={value} options={[['ask', 'اسألني'], ['move', 'انقل العلامة'], ['new', 'علامة جديدة']]} onPick={setFromMark} />
    </div>
  )
}

// Asked before a new mark removes older ones; onCancel leaves everything as it was.
export function PageMarkAsk({ page, old, onChoose, onCancel }: { page: number; old: number[]; onChoose: (m: 'one' | 'many') => void; onCancel: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onCancel])
  useBack(true, onCancel)
  const choose = (m: 'one' | 'many') => { setPageMarkMode(m); onChoose(m) }
  return (
    <div ref={leaves} className="fade-in fixed inset-0 z-[95] grid place-items-center bg-black/55 p-4" onClick={onCancel}>
      <div role="alertdialog" aria-modal aria-labelledby="mark-title" aria-describedby="mark-text" onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-accent/40 bg-bg-2 p-5 text-center shadow-2xl">
        <SvgIcon d={RIBBON} className="mx-auto mb-2 size-9 text-accent" />
        <h2 id="mark-title" className="text-lg font-semibold">{old.length > 1 ? 'لديك علامات سابقة' : 'لديك علامة سابقة'}</h2>
        <p id="mark-text" className="mt-2 text-sm leading-relaxed text-muted">
          {old.length > 1 ? `لديك ${toArabicDigits(old.length)} صفحات محفوظة، وستُحذف كلها` : `ستُحذف علامة الصفحة ${toArabicDigits(old[0])}`} إذا اخترت الاحتفاظ بصفحة واحدة هي الصفحة {toArabicDigits(page)}. فهل تريد علامة واحدة دائمًا، أم حفظ أكثر من صفحة؟
        </p>
        <div className="mt-5 space-y-2">
          <button autoFocus onClick={() => choose('one')} className="w-full rounded-xl bg-accent py-2.5 text-sm font-medium text-bg transition hover:opacity-90">صفحة واحدة، واحذف السابق</button>
          <button onClick={() => choose('many')} className="w-full rounded-xl border border-accent/50 py-2.5 text-sm font-medium text-accent transition hover:bg-accent-soft">أكثر من صفحة</button>
          <button onClick={onCancel} className="w-full py-1.5 text-sm text-muted hover:text-ink">إلغاء</button>
        </div>
        <p className="mt-2 text-xs text-muted">يمكنك تغيير ذلك لاحقًا من صفحة المميزات.</p>
      </div>
    </div>
  )
}

// Reading was opened from a saved mark and another page is being marked: move that mark here, or add a new one?
export function PageMarkFromAsk({ page, from, onChoose, onCancel }: { page: number; from: number; onChoose: (how: 'move' | 'new') => void; onCancel: () => void }) {
  const [remember, setRemember] = useState(false)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onCancel])
  useBack(true, onCancel)
  const choose = (how: 'move' | 'new') => { if (remember) setFromMark(how); onChoose(how) }
  return (
    <div ref={leaves} className="fade-in fixed inset-0 z-[95] grid place-items-center bg-black/55 p-4" onClick={onCancel}>
      <div role="alertdialog" aria-modal aria-labelledby="from-title" aria-describedby="from-text" onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-accent/40 bg-bg-2 p-5 text-center shadow-2xl">
        <SvgIcon d={RIBBON} className="mx-auto mb-2 size-9 text-accent" />
        <h2 id="from-title" className="text-lg font-semibold">تقرأ من علامة محفوظة</h2>
        <p id="from-text" className="mt-2 text-sm leading-relaxed text-muted">
          بدأت القراءة من علامة الصفحة {toArabicDigits(from)}. هل تنقلها إلى الصفحة {toArabicDigits(page)}، أم تضيف علامة جديدة هنا؟
        </p>
        <div className="mt-5 space-y-2">
          <button autoFocus onClick={() => choose('move')} className="w-full rounded-xl bg-accent py-2.5 text-sm font-medium text-bg transition hover:opacity-90">انقل العلامة إلى هنا</button>
          <button onClick={() => choose('new')} className="w-full rounded-xl border border-accent/50 py-2.5 text-sm font-medium text-accent transition hover:bg-accent-soft">علامة جديدة</button>
          <button onClick={onCancel} className="w-full py-1.5 text-sm text-muted hover:text-ink">إلغاء</button>
        </div>
        <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          لا تسألني مرة أخرى، وكرّر اختياري دائمًا
        </label>
      </div>
    </div>
  )
}
