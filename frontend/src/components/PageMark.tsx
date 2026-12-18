import { useEffect } from 'react'
import { toArabicDigits } from '../api'
import { setPageMarkMode, usePageMarkMode } from '../pageMark'
import { SvgIcon } from './Icons'

const RIBBON = 'M6 3h12v18l-6-4-6 4z'

// The reader bar's mark button: filled while the page on screen is the marked one.
export function PageMarkButton({ marked, onToggle, className, iconClass = 'size-5' }: { marked: boolean; onToggle: () => void; className: string; iconClass?: string }) {
  const label = marked ? 'إزالة علامة الصفحة' : 'حفظ علامة للصفحة'
  return (
    <button className={`${className} ${marked ? '!text-accent' : ''}`} onClick={onToggle} aria-pressed={marked} aria-label={label} title={label}>
      <SvgIcon d={RIBBON} className={`${iconClass} ${marked ? 'fill-current' : ''}`} />
    </button>
  )
}

// One page or several: on the features page and in the menu's features tab.
export function PageMarkChoice() {
  const mode = usePageMarkMode()
  return (
    <div role="group" aria-label="علامة الصفحة" className="inline-flex shrink-0 rounded-xl border border-line bg-bg p-0.5 text-xs">
      {([['one', 'صفحة واحدة'], ['many', 'أكثر من صفحة']] as const).map(([id, name]) => (
        <button key={id} onClick={() => setPageMarkMode(id)} aria-pressed={mode === id}
          className={`rounded-lg px-2.5 py-1.5 font-medium whitespace-nowrap transition ${mode === id ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{name}</button>
      ))}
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
  const choose = (m: 'one' | 'many') => { setPageMarkMode(m); onChoose(m) }
  return (
    <div className="fade-in fixed inset-0 z-[95] grid place-items-center bg-black/55 p-4" onClick={onCancel}>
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
