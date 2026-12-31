import { useSyncExternalStore } from 'react'

// The verse the reader is pointing at: the one whose number the mouse is over (hov), and the one open in the
// verse menu (sel). MushafPage shades the whole verse for both, so it's clear which words a number belongs to.
type Focus = { hov: string | null; sel: string | null; pin: string | null } // pin: the verse of the tafsir open beside the page
let st: Focus = { hov: null, sel: null, pin: null }
const subs = new Set<() => void>()
const set = (p: Partial<Focus>) => {
  if (Object.entries(p).every(([k, v]) => st[k as keyof Focus] === v)) return
  st = { ...st, ...p }
  subs.forEach(f => f())
}
export const setSelectedVerse = (v: string | null) => set({ sel: v })
export const setPinnedVerse = (v: string | null) => set({ pin: v })
// of them those that `on` takes, so that a page is drawn again for its own verses alone
export function useVerseFocus(on: (v: { s: number; a: number }) => boolean): Focus {
  const own = (v: string | null) => { if (!v) return ''; const [s, a] = v.split(':').map(Number); return on({ s, a }) ? v : '' }
  const [hov, sel, pin] = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => `${own(st.hov)}|${own(st.sel)}|${own(st.pin)}`).split('|')
  return { hov, sel, pin }
}

// mouse only: on touch screens a tap opens the menu straight away (sel covers it)
if (typeof document !== 'undefined') {
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return
    const mark = (e.target as Element).closest?.('[data-mark]') as HTMLElement | null
    set({ hov: mark?.dataset.mark ?? null })
  })
  // the mouse left the window
  document.addEventListener('pointerout', e => { if (!e.relatedTarget) set({ hov: null }) })
}
