import { useEffect, useState } from 'react'
import type { PageData } from './api'
import { TOTAL_PAGES, fetchPage, layoutOf } from './api'
import { useSettings } from './settings'

export function usePages(nums: number[]) {
  const layout = layoutOf(useSettings().mushaf)
  const [data, setData] = useState<{ layout: string; pages: Record<number, PageData> }>({ layout, pages: {} })
  const key = nums.join(',')
  useEffect(() => {
    setData(d => (d.layout === layout ? d : { layout, pages: {} }))
    nums.forEach(n => {
      if (n < 1 || n > TOTAL_PAGES) return
      fetchPage(n, layout).then(p => setData(d => (d.layout !== layout || d.pages[n] ? d : { layout, pages: { ...d.pages, [n]: p } }))).catch(() => {})
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, layout])
  return data.layout === layout ? data.pages : {}
}
