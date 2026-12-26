import { useEffect, useRef } from 'react'

// Back (the browser's button, the phone's button or gesture) closes what is open on top of the page, one layer at a
// time, instead of leaving the page. Every open layer has its own history entry, added when it opens: going back lands
// on the entry below and closes the layer. A layer closed any other way takes its entry with it.
// One entry each, not one shared by all: Chrome's back button skips an entry whose page added the next without a tap.
type Mark = { base: string; layer: number } // on history.state: the page under the layers, and how many are above it
type Layer = { close: () => void }

const markOf = (): Mark | null => { const s = history.state as Mark | null; return s && typeof s.layer === 'number' ? s : null }
const stack: Layer[] = []
let at = markOf() // the entry we are on
let url = location.href // and its address: the layers share it, even after pages are turned under them
let stale = '' // an address back came through that is out of date; its hashchange is not a move to another page
let going = false // our own history.go() has not landed yet
let queued = 0

// The app opens on the page last read, with nothing before it, so back would close the whole app. The index goes under it:
// back leaves the page for the index, and only from there the app. Not in a browser, where back returns to the site
// the reader came from.
export function indexUnder() {
  if (history.length > 1 || history.state || location.hash.startsWith('#/home')) return
  const here = location.hash || '#/'
  history.replaceState(null, '', '#/home')
  history.pushState(null, '', here)
  url = location.href
}

// history.replaceState for the current page's address, keeping the layer mark on the entry. Safari throws after 100 in
// half a minute, and an error in an effect would take the whole app down: the address then waits for the next change.
export function replaceUrl(hash: string) {
  if (new URL(hash, location.href).href === location.href) return
  try { history.replaceState(history.state, '', hash) } catch { return }
  url = location.href
}

// make the entries match the open layers. Deferred, so one panel giving way to another, or a panel closing as its
// button opens another page, settles first
const settle = () => { clearTimeout(queued); queued = window.setTimeout(sync, 0) }
function sync() {
  if (going) return // popstate settles again
  const have = at?.layer ?? 0
  if (have > stack.length) { going = true; history.go(stack.length - have); return }
  if (have === stack.length) return
  if (!at) { at = { base: `${Date.now()}.${Math.random()}`, layer: 0 }; history.replaceState(at, '') }
  for (let n = have + 1; n <= stack.length; n++) { at = { base: at.base, layer: n }; history.pushState(at, '') }
}

addEventListener('popstate', () => {
  going = false
  const was = at
  at = markOf()
  if (was && at && was.base === at.base) {
    // moved between the layers of one page: the page stays where it is
    if (location.href !== url) { stale = location.href; history.replaceState(at, '', url) }
    while (stack.length > at.layer) stack.pop()!.close()
  } else url = location.href
  settle()
})
// added before the app's own listeners, so it can keep the out-of-date address from them
window.addEventListener('hashchange', e => {
  if (stale && e.newURL === stale) e.stopImmediatePropagation()
  stale = ''
})
if (at?.layer) settle() // reloaded with a panel open: it is closed now

export function useBack(open: boolean, close: () => void) {
  const latest = useRef(close)
  useEffect(() => { latest.current = close })
  useEffect(() => {
    if (!open) return
    const l: Layer = { close: () => latest.current() }
    stack.push(l)
    settle()
    return () => {
      const i = stack.indexOf(l)
      if (i >= 0) stack.splice(i, 1)
      settle()
    }
  }, [open])
}
