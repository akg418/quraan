import { useEffect, useId, useRef, useState } from 'react'

export type Option<T extends string | number> = { value: T; label: React.ReactNode; hint?: React.ReactNode; text?: string } // text: what the search box matches

const plain = (t: string) => t.replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).toLowerCase()
const textOf = (o: Option<string | number>) => o.text ?? (typeof o.label === 'string' ? o.label : String(o.value))
export const matches = (o: Option<string | number>, q: string) => !q.trim() || plain(textOf(o)).includes(plain(q.trim())) || String(o.value) === q.trim()

// Themed dropdown replacing the native <select>: keyboard (↑↓ Home End Enter Esc, type-to-jump), outside click closes.
export default function Select<T extends string | number>({ value, options, onChange, className = '', title, wide, up }: {
  value: T
  options: Option<T>[]
  onChange: (v: T) => void
  className?: string
  title?: string
  wide?: boolean
  up?: boolean // open above (for controls near the bottom of the screen)
}) {
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [q, setQ] = useState('')
  const [at, setAt] = useState({ left: false, up: !!up, max: 320 }) // where there is room for the list
  const searchable = options.length > 12 // long lists (surahs, reciters…) get a filter box
  const shown = q.trim() ? options.filter(o => matches(o, q)) : options
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef({ s: '', t: 0 })
  const id = useId()
  const cur = options.find(o => o.value === value) ?? options[0]

  useEffect(() => {
    if (!open) { setQ(''); return }
    const i = Math.max(0, options.findIndex(o => o.value === value))
    setHi(i)
    requestAnimationFrame(() => list.current?.children[i]?.scrollIntoView({ block: 'center' }))
    const close = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const place = () => {
    const r = root.current?.getBoundingClientRect()
    if (!r) return
    const above = r.top - 14, below = innerHeight - r.bottom - 14
    const goUp = up ? above >= 200 || above >= below : false
    setAt({ left: !!wide && r.right < 264, up: goUp, max: up ? Math.min(320, goUp ? above : below) : 320 })
  }
  const move = (i: number) => {
    const n = Math.min(shown.length - 1, Math.max(0, i))
    setHi(n)
    list.current?.children[n]?.scrollIntoView({ block: 'nearest' })
  }
  const pick = (i: number) => { if (shown[i]) onChange(shown[i].value); setOpen(false) }

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); place(); setOpen(true) }
      return
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); move(hi + 1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(hi - 1) }
    else if (e.key === 'Home') { e.preventDefault(); move(0) }
    else if (e.key === 'End' && !searchable) { e.preventDefault(); move(shown.length - 1) }
    else if (e.key === 'Enter' || (e.key === ' ' && !searchable)) { e.preventDefault(); pick(hi) }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false) } // only the list: what it is in stays open
    else if (e.key === 'Tab') setOpen(false)
    else if (e.key.length === 1 && !searchable) { // type-to-jump on the label text
      const now = Date.now()
      typed.current = { s: (now - typed.current.t < 700 ? typed.current.s : '') + e.key, t: now }
      const i = options.findIndex(o => String(typeof o.label === 'string' ? o.label : o.value).includes(typed.current.s))
      if (i >= 0) move(i)
    }
  }

  return (
    <div ref={root} className={`relative ${className}`}>
      <button type="button" title={title} onClick={() => { place(); setOpen(o => !o) }} onKeyDown={onKey}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border bg-bg-2 px-3 py-2 text-sm transition ${open ? 'border-accent' : 'border-line hover:border-accent/60'}`}>
        <span className="q-trunc">{cur?.label}</span>
        <svg viewBox="0 0 24 24" className={`size-3.5 shrink-0 text-muted transition ${open ? 'rotate-180 text-accent' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div style={{ maxHeight: at.max }} className={`absolute ${at.up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${at.left ? 'left-0' : 'right-0'} z-50 flex flex-col overflow-hidden rounded-xl border border-accent/30 bg-bg-2 shadow-2xl ${wide ? 'w-64' : 'min-w-full'}`}>
        {searchable && (
          <input autoFocus value={q} onChange={e => { setQ(e.target.value); setHi(0); list.current?.scrollTo(0, 0) }} onKeyDown={onKey}
            placeholder="ابحث…" aria-label="ابحث في القائمة"
            className="m-1 mb-0 shrink-0 rounded-lg border border-line bg-bg px-3 py-1.5 text-sm outline-none placeholder:text-muted/70 focus:border-accent/60" />
        )}
        <ul ref={list} id={id} role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
          {shown.length === 0 && <li className="px-3 py-2 text-xs text-muted">لا توجد نتائج</li>}
          {shown.map((o, i) => {
            const sel = o.value === value
            return (
              <li key={String(o.value)} role="option" aria-selected={sel}
                onPointerEnter={() => setHi(i)} onClick={() => pick(i)}
                className={`flex cursor-pointer items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${i === hi ? 'bg-accent-soft' : ''} ${sel ? 'text-accent' : 'text-ink'}`}>
                <span>{o.label}</span>
                <span className="flex items-center gap-2 text-xs text-muted">
                  {o.hint}
                  {sel && <svg viewBox="0 0 24 24" className="size-3.5 text-accent" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>}
                </span>
              </li>
            )
          })}
        </ul>
        </div>
      )}
    </div>
  )
}
