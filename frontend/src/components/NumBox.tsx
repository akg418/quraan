import { useEffect, useState } from 'react'
import { toArabicDigits } from '../api'

const boxed = 'w-16 rounded-lg border border-line bg-bg px-2 py-1.5 focus:border-accent/60'
const digits = (t: string) => t.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').slice(0, 3)

// Number box in Arabic digits (typed either way), which only commits (clamped) on blur/Enter, so typing "25" doesn't
// snap through 1. A number input would always show Latin digits.
// bare: without a box of its own, inside another control
export function NumBox({ value, max, onChange, label, bare }: { value: number; max: number; onChange: (n: number) => void; label?: string; bare?: boolean }) {
  const [txt, setTxt] = useState(String(value))
  useEffect(() => setTxt(String(value)), [value])
  const commit = () => { const n = txt ? Math.max(1, Math.min(max, Number(txt))) : value; /* emptied: as it was */ setTxt(String(n)); if (n !== value) onChange(n) }
  return <input type="text" dir="ltr" inputMode="numeric" className={`text-center text-sm outline-none ${bare ? 'h-10 w-9 bg-transparent font-medium text-accent' : boxed}`} value={toArabicDigits(txt)}
    role="spinbutton" aria-valuemin={1} aria-valuemax={max} aria-valuenow={value} aria-label={label} onFocus={e => e.target.select()}
    onChange={e => setTxt(digits(e.target.value))} onBlur={commit}
    onKeyDown={e => {
      if (e.key === 'Enter') commit()
      const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
      if (by) { e.preventDefault(); onChange(Math.max(1, Math.min(max, value + by))) }
    }} />
}
