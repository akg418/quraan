import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { useBack } from '../back'
import { afterPaint } from '../afterPaint'
import { leaves } from '../leaves'
import { CheckIcon, SearchIcon, SvgIcon } from './Icons'
import { matches } from './Select'
import type { Option } from './Select'
import { NumBox } from './NumBox'
import Switch from './Switch'

// The player and the recitation by voice share one shape in three sizes: a round button in the corner (Fold.tsx), a
// small bar (Mini), and a sheet with everything (Sheet). Swiping up goes to the next size, swiping down to the one before.
const FLICK = 24 // px a finger moves on the small bar to change its size
const DROP = 90 // px the sheet is pulled down before letting go closes it
const LEAVE = 240 // ms the sheet takes to go

// The small bar. Every line of the page counts, so it is thin (thinner where it has to rise off the phone's gesture line). above: what the reader must see or answer, in a card of its own over it.
export function Mini({ bar, bottom, name, onUp, onDown, above, wide, children, ...rest }: { bar: RefObject<HTMLDivElement | null>; bottom: number | string; name: string; onUp: () => void; onDown: () => void; above?: ReactNode; wide?: boolean; children: ReactNode } & Record<`data-${string}`, boolean>) {
  const card = useRef<HTMLDivElement>(null)
  const from = useRef<{ y: number; id: number } | null>(null)
  const moved = useRef(false)
  const end = (y: number | null) => {
    const start = from.current
    from.current = null
    if (card.current) card.current.style.translate = ''
    if (!start || y === null || !moved.current) return
    if (y - start.y < -FLICK) onUp()
    else if (y - start.y > FLICK) onDown()
  }
  return (
    <div ref={bar} className={`fixed right-[calc(8px+var(--dock-r))] left-[calc(8px+var(--dock))] z-40 mx-auto flex ${wide ? 'max-w-[28rem]' : 'max-w-[21rem]'} flex-col gap-2`} style={{ bottom }} role="region" aria-label={name} {...rest}>
      {above && <div className="glass fade-in rounded-2xl">{above}</div>}
      <div ref={card} className="glass glass-pill fade-in relative touch-none rounded-full px-1 py-[calc(7px-var(--gest)*0.55)] transition-[translate] duration-200 select-none"
        onPointerDown={e => { if (e.button) return; from.current = { y: e.clientY, id: e.pointerId }; moved.current = false }}
        onPointerMove={e => {
          if (!from.current) return
          const d = e.clientY - from.current.y
          // held only once it is a swipe, so a tap still lands on the button under it
          if (!moved.current && Math.abs(d) > 8) { moved.current = true; e.currentTarget.setPointerCapture(from.current.id) }
          if (moved.current) e.currentTarget.style.translate = `0 ${Math.max(-20, Math.min(40, d))}px`
        }}
        onPointerUp={e => end(e.clientY)} onPointerCancel={() => end(null)}
        onClickCapture={e => { if (moved.current) { e.preventDefault(); e.stopPropagation(); moved.current = false } }}>
        <span className="absolute inset-x-0 top-1 mx-auto block h-[3px] w-7 rounded-full bg-ink/15" aria-hidden />
        <div className="flex items-center gap-0.5 px-2">{children}</div>
      </div>
    </div>
  )
}

// The big one, over the page. children get `close`, which lets it slide away first.
export function Sheet({ name, onClose, children }: { name: string; onClose: () => void; children: (close: () => void) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const from = useRef<number | null>(null)
  const [leaving, setLeaving] = useState(false)
  const close = useCallback(() => setLeaving(true), [])
  const done = useRef(onClose)
  useEffect(() => { done.current = onClose })
  useBack(!leaving, close)
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => done.current(), LEAVE)
    return () => clearTimeout(t)
  }, [leaving])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close() }
    addEventListener('keydown', k)
    const before = document.activeElement as HTMLElement | null
    afterPaint(() => box.current?.focus({ preventScroll: true })) // at once, it had the sheet laid out within the press
    return () => { removeEventListener('keydown', k); if (before?.isConnected) before.focus({ preventScroll: true }) }
  }, [close])
  const pull = (y: number) => { const el = box.current; if (el) { el.style.transition = 'none'; el.style.translate = `0 ${Math.max(0, y - from.current!)}px` } }
  const drop = (y: number) => {
    const d = y - (from.current ?? y)
    from.current = null
    if (box.current) { box.current.style.transition = ''; box.current.style.translate = '' }
    if (d > DROP) close()
  }
  return (
    <div className="fixed inset-0 z-50" data-sheet>
      <div className={`sheet-dim fade-in absolute inset-0 bg-black/12 transition-opacity duration-200 ${leaving ? 'opacity-0' : ''}`} onClick={close} />
      {/* keys stay in the sheet: the arrows would turn the page under it */}
      <div ref={box} role="dialog" aria-modal="true" aria-label={name} tabIndex={-1} onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation() }}
        className={`sheet sheet-up glass absolute inset-x-2 bottom-[calc(8px+max(var(--sys-bottom,0px),env(safe-area-inset-bottom)))] mx-auto flex max-h-[min(86%,44rem)] max-w-[30rem] flex-col overflow-hidden rounded-[2.25rem] outline-none ${leaving ? 'is-leaving' : ''}`}>
        <div className="mx-16 shrink-0 cursor-grab touch-none pt-2.5 pb-2" data-grip
          onPointerDown={e => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={e => { if (from.current !== null) pull(e.clientY) }}
          onPointerUp={e => drop(e.clientY)} onPointerCancel={() => drop(-1)}>
          <span className="mx-auto block h-1 w-10 rounded-full bg-ink/20" aria-hidden />
        </div>
        <div className="-mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4 [scrollbar-width:none] text-sm">{children(close)}</div>
      </div>
    </div>
  )
}

// The sheet on a wide screen: beside the page, which stays free to read, turn and press
export function Side({ name, width, head, onClose, children }: { name: string; width: number; head: ReactNode; onClose: () => void; children: ReactNode }) {
  useBack(true, onClose)
  return (
    <div ref={leaves} className="pointer-events-none fixed inset-0 z-[46]">
      <aside role="complementary" aria-label={name} style={{ width: width - 16 }} className="player-panel pointer-events-auto absolute inset-y-2 right-2 flex flex-col overflow-hidden rounded-[1.75rem]">
        {head}
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-sm"><div className="mx-auto max-w-[28rem] has-[>.pick]:h-full [&>.pick]:h-full">{children}</div></div>
      </aside>
    </div>
  )
}

// ---- what the sheets are made of ----
export const Card = ({ children }: { children: ReactNode }) => <div className="sheet-card mb-4 rounded-2xl">{children}</div>

const line = 'flex min-h-14 w-full items-center gap-3 px-4 py-2 text-right'
const Text = ({ title, note }: { title: ReactNode; note?: ReactNode }) => <span className="min-w-0 flex-1">{title}{note && <span className="block text-[11.5px] leading-normal text-muted">{note}</span>}</span>

// one line of a card, with its control
export const Line = ({ title, note, children }: { title: ReactNode; note?: ReactNode; children?: ReactNode }) => <div className={line}><Text title={title} note={note} />{children}</div>
// one that opens a list or does something
export const Go = ({ title, note, does, onClick }: { title: ReactNode; note?: ReactNode; does?: string; onClick: () => void }) => (
  <button onClick={onClick} className={`${line} transition hover:text-accent`}><Text title={title} note={note} />{does && <span className="shrink-0 text-[13px] text-muted">{does}</span>}<SvgIcon d="M15 6l-6 6 6 6" className="size-4 text-muted" /></button>
)
export const Toggle = ({ on, title, note, onClick }: { on: boolean; title: ReactNode; note?: ReactNode; onClick: () => void }) => (
  <button role="switch" aria-checked={on} onClick={onClick} className={line}><Text title={title} note={note} /><Switch soft on={on} /></button>
)

export function Tabs<T extends string>({ value, tabs, onChange, name }: { value: T; tabs: [T, ReactNode][]; onChange: (v: T) => void; name: string }) {
  const at = Math.max(0, tabs.findIndex(([v]) => v === value))
  return (
    <div className="relative mb-4 grid rounded-2xl p-1" role="tablist" aria-label={name} style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
      {/* the chosen one's back: it slides, and keeps the same 4px from the frame on every side */}
      <i aria-hidden className="absolute inset-y-1 right-1 rounded-xl bg-accent/15 transition-transform duration-[260ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none"
        style={{ width: `calc((100% - 8px) / ${tabs.length})`, transform: `translateX(${-100 * at}%)` }} />
      {tabs.map(([v, text]) => (
        <button key={v} role="tab" aria-selected={v === value} onClick={() => onChange(v)}
          className={`relative h-10 truncate rounded-xl px-1 text-[13px] font-medium transition-colors ${v === value ? 'text-accent' : 'text-muted hover:text-ink'}`}>{text}</button>
      ))}
    </div>
  )
}

export function Pills<T extends number | string>({ value, items, onChange, name }: { value: T; items: [T, ReactNode][]; onChange: (v: T) => void; name: string }) {
  return (
    <div className="flex shrink-0 gap-0.5" role="radiogroup" aria-label={name}>
      {items.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}
          className={`h-9 min-w-9 rounded-lg px-2 text-[13px] transition ${v === value ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:text-ink'}`}>{text}</button>
      ))}
    </div>
  )
}

export function Stepper({ value, max, onChange, name }: { value: number; max: number; onChange: (n: number) => void; name: string }) {
  const btn = 'h-10 w-9 text-lg text-muted transition hover:text-ink disabled:opacity-30'
  return (
    <div className="stepper flex shrink-0 items-center rounded-xl bg-bg/60">
      <button className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${name}: زيادة`}>+</button>
      <NumBox bare value={value} max={max} onChange={onChange} label={name} />
      <button className={btn} disabled={value <= 1} onClick={() => onChange(value - 1)} aria-label={`${name}: نقص`}>−</button>
    </div>
  )
}

export const Main = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...p} className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-accent font-medium text-bg transition hover:opacity-90 disabled:opacity-40">{children}</button>

export const Field = ({ children, ...p }: React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className="mb-4 flex h-[3.1rem] items-center gap-2.5 rounded-2xl bg-bg/35 pr-3.5 pl-1.5 text-muted inset-ring inset-ring-ink/10 focus-within:inset-ring-accent/50">
    <SearchIcon /><input {...p} className="h-full min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-muted/80" />{children}
  </label>
)

// a list to choose from, in place of what the sheet was showing; back returns to it
export function PickList<T extends string | number>({ title, value, options, onPick, onBack }: { title: string; value: T; options: Option<T>[]; onPick: (v: T) => void; onBack: () => void }) {
  const [q, setQ] = useState('')
  const now = useRef<HTMLButtonElement>(null)
  useBack(true, onBack)
  useEffect(() => {
    now.current?.scrollIntoView({ block: 'center' })
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onBack() } }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = options.filter(o => matches(o, q))
  return (
    <div className="pick flex h-[min(70vh,34rem)] flex-col">
      <div className="mb-2 flex items-center">
        <button onClick={onBack} aria-label="رجوع" title="رجوع" className="grid size-11 place-items-center rounded-full text-muted transition hover:text-ink"><SvgIcon d="M9 6l6 6-6 6" /></button>
        <h2 className="flex-1 text-center text-base font-semibold">{title}</h2><span className="size-11" />
      </div>
      <Field value={q} onChange={e => setQ(e.target.value)} placeholder="ابحث…" aria-label={`ابحث: ${title}`} />
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl bg-ink/[0.055]" role="listbox" aria-label={title}>
        {shown.map(o => (
          <button key={o.value} ref={o.value === value ? now : undefined} role="option" aria-selected={o.value === value} onClick={() => { onPick(o.value); onBack() }}
            className={`flex min-h-13 w-full items-center gap-3 border-b border-ink/[0.05] px-4 text-right transition last:border-0 hover:bg-accent-soft ${o.value === value ? 'text-accent' : ''}`}>
            <span className="min-w-0 flex-1 q-trunc">{o.label}</span><span className="shrink-0 text-xs text-muted">{o.hint}</span>{o.value === value && <CheckIcon className="size-4" />}
          </button>
        ))}
        {!shown.length && <p className="p-5 text-center text-xs text-muted">لا توجد نتائج</p>}
      </div>
    </div>
  )
}

// Three bars and a soft ring that follow a sound, drawn directly: no re-render per sound. read: how strong each is, 0..1
export function SoundBars({ read }: { read: () => number[] }) {
  const box = useRef<HTMLSpanElement>(null)
  const get = useRef(read)
  useEffect(() => { get.current = read })
  useEffect(() => {
    const el = box.current!, ring = el.parentElement!, bars = [...el.children] as HTMLElement[], v = [0, 0, 0]
    let id = 0, halo = 0
    const draw = () => {
      get.current().forEach((to, i) => {
        v[i] += (to - v[i]) * (to > v[i] ? 0.4 : 0.14)
        bars[i].style.transform = `scaleY(${[0.75, 1, 0.8][i] * (0.25 + 0.75 * v[i])})`
      })
      halo += (v[1] - halo) * (v[1] > halo ? 0.4 : 0.12)
      ring.style.setProperty('--v', halo.toFixed(3))
      id = requestAnimationFrame(draw)
    }
    id = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(id); ring.style.removeProperty('--v') }
  }, [])
  return <span ref={box} className="sound-bars" aria-hidden><i /><i /><i /></span>
}

