import { useEffect, useState } from 'react'

const num = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none w-16 rounded-lg border border-line bg-bg px-2 py-1.5 text-center text-sm tabular-nums outline-none focus:border-accent/60'

// number box that only commits (clamped) on blur/Enter, so typing "25" doesn't snap through 1
export function NumBox({ value, max, onChange, label }: { value: number; max: number; onChange: (n: number) => void; label?: string }) {
  const [txt, setTxt] = useState(String(value))
  useEffect(() => setTxt(String(value)), [value])
  const commit = () => { const n = Math.max(1, Math.min(max, Math.round(Number(txt)) || 1)); setTxt(String(n)); if (n !== value) onChange(n) }
  return <input type="number" dir="ltr" inputMode="numeric" className={num} min={1} max={max} value={txt} aria-label={label}
    onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit() }} />
}
