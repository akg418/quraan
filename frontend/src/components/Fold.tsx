import { useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { ChevronUpIcon } from './Icons'

// The bars that float over the page (player, recitation by voice, memorization test) fold, once left alone, into one
// round button in the corner under the page, so nothing being read stays covered and the page keeps its size.
const REST = 3000 // left alone this long, a bar folds (ms)
const LIT = 1500 // the button stays bright this long after a touch, then softens beside the text (ms)
const HOLD = 450 // a press this long on the button opens the bar (ms)

const openers = new Set<() => void>() // the folded bars

const mouseOver = (el: HTMLElement) => matchMedia('(hover: hover)').matches && el.matches(':hover')
const inUse = (el: HTMLElement) => mouseOver(el) || !!el.querySelector('[aria-expanded="true"], :focus-visible')

// can: whether the bar has nothing the reader must see or answer; while it does, it stays open.
// rest: 0, and it folds only when pushed down.
// bar: goes on the open bar, whose touches put the folding off. onFold: told each time it folds or opens.
// barsHidden: the reader's bars, whose coming back opens it again.
export function useFold<T extends HTMLElement = HTMLDivElement>(can: boolean, barsHidden: boolean, onFold: (folded: boolean) => void, rest = REST): { folded: boolean; open: () => void; shut: () => void; bar: RefObject<T | null> } {
  const [folded, setFolded] = useState(false)
  const bar = useRef<T>(null)
  const [hid, setHid] = useState(barsHidden)
  if (hid !== barsHidden) { setHid(barsHidden); if (!barsHidden) setFolded(false) }
  const shut = folded && can
  useEffect(() => {
    if (!shut) return
    const open = () => setFolded(false)
    openers.add(open)
    return () => { openers.delete(open) }
  }, [shut])
  useEffect(() => { onFold(shut); return () => onFold(false) }, [shut]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = bar.current
    if (!can || shut || !el || !rest) return
    let t = 0
    const wait = () => {
      clearTimeout(t)
      t = window.setTimeout(() => { if (inUse(el)) wait(); else setFolded(true) }, rest)
    }
    // never under the finger that is on it
    const down = () => { clearTimeout(t); addEventListener('pointerup', wait); addEventListener('pointercancel', wait) }
    wait()
    el.addEventListener('pointerdown', down)
    el.addEventListener('keydown', wait)
    return () => {
      clearTimeout(t)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('keydown', wait)
      removeEventListener('pointerup', wait)
      removeEventListener('pointercancel', wait)
    }
  }, [can, shut, rest])
  return { folded: shut, open: () => setFolded(false), shut: () => { if (can) setFolded(true) }, bar }
}

export type Press = Pick<React.HTMLAttributes<HTMLElement>, 'onPointerDown' | 'onPointerUp' | 'onPointerCancel' | 'onContextMenu' | 'onClick'>

export type Place = { bottom: number | string; edge?: number; slot?: number; bare?: boolean; away?: boolean }
// edge: px from the side of the screen; slot: how many buttons stand between it and the corner; bare: no arrow, the
// button after it has the one for both; away: out of sight for now

// The button a folded bar leaves, soft unless touched or `alert` (dark: already quiet, it softens less). A tap opens the
// bar or does its main action; a long press always opens it, and the arrow at the end of the buttons opens every folded one.
export function Folded({ place, name, alert, dark, onTap, onOpen, children }: { place: Place; name: string; alert?: boolean; dark?: boolean; onTap: () => void; onOpen: () => void; children: (press: Press) => ReactNode }) {
  const timer = useRef(0)
  const [held, setHeld] = useState(false)
  const [lit, setLit] = useState(1) // counts the touches; 0 once it has softened
  const drop = () => clearTimeout(timer.current)
  useEffect(() => drop, [])
  useEffect(() => {
    if (!lit) return
    const t = setTimeout(() => setLit(0), LIT)
    return () => clearTimeout(t)
  }, [lit])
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
    <div data-folded={name} className={`fade-in fixed z-40 flex items-center gap-1 select-none ${place.away ? 'invisible' : ''}`} style={{ bottom: place.bottom, right: `calc(${(place.edge ?? 14) + (place.slot ?? 0) * 44}px + var(--dock-r))`, WebkitTouchCallout: 'none' }}>
      <div className={`rounded-full shadow-lg transition duration-300 hover:opacity-100 has-[:focus-visible]:opacity-100 [&>button]:touch-none ${held ? 'scale-125' : ''} ${lit || held || alert ? '' : dark ? 'opacity-85' : 'opacity-50'}`}>
        {children({
          onPointerDown: e => { if (e.button) return; setLit(n => n + 1); drop(); timer.current = window.setTimeout(() => setHeld(true), HOLD) },
          onPointerUp: lift, onPointerCancel: lift, onContextMenu: e => e.preventDefault(), onClick: onTap,
        })}
      </div>
      {!place.bare && (
        <button onClick={() => openers.forEach(open => open())} aria-label={place.slot ? 'افتح الشريطين' : `افتح ${name}`} title={place.slot ? 'افتح الشريطين' : `افتح ${name}`}
          className="grid size-7 place-items-center rounded-full border border-line bg-bg-2/90 text-muted transition hover:text-accent"><ChevronUpIcon /></button>
      )}
    </div>
  )
}
