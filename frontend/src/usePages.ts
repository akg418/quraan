import { useEffect, useState } from 'react'
import type { PageData } from './api'
import { TOTAL_PAGES, cachedPage, fetchPage, layoutOf } from './api'
import { loadPageFont } from './qcf'
import { useSettings, type MushafId } from './settings'

// how many pages on each side of the ones on screen are fetched ahead, so turning a page never waits
const AHEAD = 3

const idle = (f: () => void) => {
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (ric) ric(f, { timeout: 800 })
  else setTimeout(f, 200)
}

function prefetch(nums: number[], layout: 'v1' | 'v2', mushaf: MushafId) {
  if (!nums.length) return
  const lo = Math.max(1, Math.min(...nums) - AHEAD), hi = Math.min(TOTAL_PAGES, Math.max(...nums) + AHEAD)
  idle(() => {
    for (let n = lo; n <= hi; n++) {
      fetchPage(n, layout).catch(() => {})
      loadPageFont(mushaf, n).catch(() => {}) // printed mushafs: one font per page
    }
  })
}

export function usePages(nums: number[]) {
  const mushaf = useSettings().mushaf
  const layout = layoutOf(mushaf)
  const [data, setData] = useState<{ layout: string; pages: Record<number, PageData> }>({ layout, pages: {} })
  const key = nums.join(',')
  useEffect(() => {
    setData(d => (d.layout === layout ? d : { layout, pages: {} }))
    nums.forEach(n => {
      if (n < 1 || n > TOTAL_PAGES) return
      fetchPage(n, layout).then(p => setData(d => (d.layout !== layout || d.pages[n] ? d : { layout, pages: { ...d.pages, [n]: p } }))).catch(() => {})
    })
    prefetch(nums.filter(n => n >= 1 && n <= TOTAL_PAGES), layout, mushaf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, layout, mushaf])
  const pages = data.layout === layout ? data.pages : {}
  // pages fetched earlier (prefetched, or seen before) are drawn at once instead of a frame later
  let extra: Record<number, PageData> | null = null
  for (const n of nums) if (!pages[n]) { const p = cachedPage(n, layout); if (p) (extra ??= { ...pages })[n] = p }
  return extra ?? pages
}
