import { toArabicDigits, type Surah } from '../api'

// the list around the rows: one soft panel, the rows parted by lines that fade out at both ends
export const surahList = 'rounded-3xl bg-bg-2/45 p-1.5 sm:p-2'

// one line of the surah index: "١ - سورة الفاتحة", then where it was revealed and its verse count; its page and an arrow on the left
export default function SurahRow({ s, current, onOpen }: { s: Surah; current?: boolean; onOpen: () => void }) {
  return (
    <button onClick={onOpen} data-current={current || undefined}
      className={`surah-row relative flex w-full items-center gap-3 rounded-2xl px-3 py-3.5 text-right transition hover:bg-accent-soft sm:px-4 ${current ? 'bg-accent-soft/70' : ''}`}>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-xl leading-normal ${current ? 'text-accent' : ''}`}>{toArabicDigits(s.id)} - سورة {s.name}</span>
        <span className="mt-1 flex items-center gap-1.5 text-sm text-muted">
          <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" />
          </svg>
          {s.revelation === 'makkah' ? 'مكية' : 'مدنية'} - آياتها {toArabicDigits(s.versesCount)}
        </span>
      </span>
      <span className="shrink-0 text-sm text-muted">صفحة {toArabicDigits(s.startPage)}</span>
      <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
    </button>
  )
}
