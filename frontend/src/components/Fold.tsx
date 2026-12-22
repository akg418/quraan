import { useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { ChevronUpIcon } from './Icons'

// The bars that float over the page (player, recitation by voice, memorization test) fold, once left alone, into one
// round button in the corner under the page, so nothing being read stays covered and the page keeps its size.
const REST = 3000 // left alone this long, a bar folds (ms)
const HOLD = 450 // a press this long on the button opens the bar (ms)

const mouseOver = (el: HTMLElement) => matchMedia('(hover: hover)').matches && el.matches(':hover')
const inUse = (el: HTMLElement) => mouseOver(el) || !!el.querySelector('[aria-expanded="true"], :focus-visible')

// can: whether the bar has nothing the reader must see or answer; while it does, it stays open.
// bar: goes on the open bar, whose touches put the folding off. onFold: told each time it folds or opens.
// barsHidden: the reader's bars, whose coming back opens it again.
export function useFold<T extends HTMLElement = HTMLDivElement>(can: boolean, barsHidden: boolean, onFold: (folded: boolean) => void, rest = REST): { folded: boolean; open: () => void; bar: RefObject<T | null> } {
  const [folded, setFolded] = useState(false)
  const bar = useRef<T>(null)
  const [hid, setHid] = useState(barsHidden)
  if (hid !== barsHidden) { setHid(barsHidden); if (!barsHidden) setFolded(false) }
  const shut = folded && can
  useEffect(() => { onFold(shut); return () => onFold(false) }, [shut]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = bar.current
    if (!can || shut || !el) return
    let t = 0
    const wait = () => {
      clearTimeout(t)
      t = window.setTimeout(() => { if (inUse(el)) wait(); else setFolded(true) }, rest)
    }
    wait()
    const on = ['pointerdown', 'keydown'] as const
    on.forEach(e => el.addEventListener(e, wait))
    return () => { clearTimeout(t); on.forEach(e => el.removeEventListener(e, wait)) }
  }, [can, shut, rest])
  return { folded: shut, open: () => setFolded(false), bar }
}

export type Press = Pick<React.HTMLAttributes<HTMLElement>, 'onPointerDown' | 'onPointerUp' | 'onPointerCancel' | 'onContextMenu' | 'onClick'>

export type Place = { bottom: number | string; slot?: number; away?: boolean } // slot: how many buttons stand between it and the corner; away: out of sight for now

// The button a folded bar leaves. A tap does the bar's main action and a long press opens the bar; `arrow` adds a small
// button that opens it too, always there on wide screens, where a long press is not expected.
export function Folded({ place, name, arrow, onTap, onOpen, children }: { place: Place; name: string; arrow?: boolean; onTap: () => void; onOpen: () => void; children: (press: Press) => ReactNode }) {
  const timer = useRef(0)
  const [held, setHeld] = useState(false)
  const drop = () => clearTimeout(timer.current)
  useEffect(() => drop, [])
  // It opens when the finger lifts, and that touch's click is dropped: it would land on the bar's button now under it.
  const lift = () => {
    drop()
    if (!held) return
    setHeld(false)
    const eat = (e: Event) => { e.preventDefault(); e.stopPropagation() }
    addEventListener('click', eat, { capture: true, once: true })
    setTimeout(() => removeEventListener('click', eat, true), 350)
    onOpen()
  }
  return (
    <div data-folded={name} className={`fade-in fixed z-40 flex items-center gap-1 select-none ${place.away ? 'invisible' : ''}`} style={{ bottom: place.bottom, right: 14 + (place.slot ?? 0) * 78, WebkitTouchCallout: 'none' }}>
      <div className={`rounded-full shadow-lg transition-transform [&>button]:touch-none ${held ? 'scale-125' : ''}`}>
        {children({
          onPointerDown: e => { if (e.button) return; drop(); timer.current = window.setTimeout(() => setHeld(true), HOLD) },
          onPointerUp: lift, onPointerCancel: lift, onContextMenu: e => e.preventDefault(), onClick: onTap,
        })}
      </div>
      <button onClick={onOpen} aria-label={`افتح ${name}`} title={`افتح ${name}`}
        className={`size-7 place-items-center rounded-full border border-line bg-bg-2/90 text-muted transition hover:text-accent ${arrow ? 'grid' : 'hidden sm:grid'}`}><ChevronUpIcon /></button>
    </div>
  )
}
