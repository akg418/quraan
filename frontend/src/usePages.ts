import { useEffect, useRef, useState } from 'react'
import type { PageData } from './api'
import { TOTAL_PAGES, cachedPage, fetchPage, layoutOf, type Layout } from './api'
import { loadPageFont } from './qcf'
import { retryDelay } from './retry'
import { useSetting, type MushafId } from './settings'

// how many pages on each side of the ones on screen are fetched ahead, so turning a page never waits
const AHEAD = 3

const idle = (f: () => void) => {
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (ric) ric(f, { timeout: 800 })
  else setTimeout(f, 200)
}

// the pages being read come before their neighbours: these start once those can be drawn, or after this long (ms)
const PATIENCE = 3000

function prefetch(nums: number[], layout: Layout, mushaf: MushafId) {
  if (!nums.length) return
  // around each page, not from the first to the last: a far jump has both ends here, with hundreds of pages between them
  const around = new Set<number>()
  for (const n of nums) for (let i = Math.max(1, n - AHEAD); i <= Math.min(TOTAL_PAGES, n + AHEAD); i++) around.add(i)
  idle(() => {
    for (const n of around) {
      fetchPage(n, layout).catch(() => {})
      loadPageFont(mushaf, n, true).catch(() => {}) // printed mushafs: one font per page
    }
  })
}

// nums: the pages to draw, starting with the ones being read (`now` of them)
export function usePages(nums: number[], now = 1) {
  const mushaf = useSetting(s => s.mushaf)
  const layout = layoutOf(mushaf)
  const [data, setData] = useState<{ layout: string; pages: Record<number, PageData> }>({ layout, pages: {} })
  const [again, setAgain] = useState(0)
  const fails = useRef(0) // rounds in a row that failed
  const key = nums.join(',')
  useEffect(() => {
    setData(d => (d.layout === layout ? d : { layout, pages: {} }))
    const wanted = nums.filter(n => n >= 1 && n <= TOTAL_PAGES)
    if (!wanted.length) return
    let live = true
    let retry = 0
    // a page that could not be fetched is asked for again after a while, or as soon as the connection is back
    const retryNow = () => { if (retry && live) { clearTimeout(retry); retry = 0; setAgain(x => x + 1) } }
    const failed = () => { if (live && !retry) retry = window.setTimeout(retryNow, retryDelay(fails.current++)) }
    const online = () => { fails.current = 0; retryNow() }
    window.addEventListener('online', online)
    const show = (n: number) => fetchPage(n, layout).then(p => setData(d => (d.layout !== layout || d.pages[n] ? d : { layout, pages: { ...d.pages, [n]: p } })))
    // a printed page needs its font too: both are asked for together, not the font once the text is here
    const first = Promise.allSettled(wanted.slice(0, now).flatMap(n => [show(n).catch(failed), loadPageFont(mushaf, n)]))
    let timer = 0
    Promise.race([first, new Promise(r => { timer = window.setTimeout(r, PATIENCE) })]).then(() => {
      clearTimeout(timer)
      if (!live) return
      for (const n of wanted.slice(now)) {
        show(n).catch(failed)
        loadPageFont(mushaf, n).catch(() => {})
      }
      if (retry) return // the neighbours wait until these can be had
      fails.current = 0
      prefetch(wanted, layout, mushaf)
    })
    return () => { live = false; clearTimeout(timer); clearTimeout(retry); window.removeEventListener('online', online) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, layout, mushaf, again])
  const pages = data.layout === layout ? data.pages : {}
  // pages fetched earlier (prefetched, or seen before) are drawn at once instead of a frame later
  let extra: Record<number, PageData> | null = null
  for (const n of nums) if (!pages[n]) { const p = cachedPage(n, layout); if (p) (extra ??= { ...pages })[n] = p }
  return extra ?? pages
}
