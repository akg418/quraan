import { useEffect, useState } from 'react'
import { fetchPage, type PageData } from './api'
import { loadPageFont, usePageFont } from './qcf'
import type { MushafId } from './settings'

// A print whose font can't be had now (offline, and not downloaded): its page is shown in the 1441 print, which comes
// with the Android app, instead of plain text. Only a page that holds the same verses in both: 36 of the 1405 print's
// begin or end at another verse, and beside the pages that are kept a verse would be missing or come twice.
export const STAND_IN: MushafId = 'm1441'
const WAIT = 3000 // ms for it to come, before the page is shown as text

const ends = (p: PageData) => {
  const words = p.lines.flatMap(l => (l.type === 'text' ? l.words : []))
  return [words[0], words[words.length - 1]].map(w => `${w?.s}:${w?.a}`).join()
}

export function useStandIn(page: PageData | undefined, chosen: MushafId): { page?: PageData; print: MushafId; state: ReturnType<typeof usePageFont> } {
  const printed = !!page?.lines.some(l => l.type === 'text' && l.words[0]?.g), n = page?.number
  const state = usePageFont(printed ? chosen : undefined, n)
  const lost = state === 'absent' && chosen !== STAND_IN
  const [other, setOther] = useState<{ n?: number; page?: PageData }>({})
  useEffect(() => {
    if (!lost || !n) return
    let live = true
    const none = setTimeout(() => { if (live) setOther(o => (o.n === n ? o : { n })) }, WAIT)
    Promise.all([fetchPage(n, 'v4'), loadPageFont(STAND_IN, n)]).then(([p]) => ({ n, page: p }), () => ({ n })).then(o => { if (live) setOther(o) })
    return () => { live = false; clearTimeout(none) }
  }, [lost, n])
  if (!lost || !page) return { page, print: chosen, state }
  if (other.n !== n) return { page, print: chosen, state: 'waiting' }
  return other.page && ends(other.page) === ends(page) ? { page: other.page, print: STAND_IN, state: 'ready' } : { page, print: chosen, state }
}
