import { useEffect, useState } from 'react'
import type { PageData } from './api'
import { TOTAL_PAGES, fetchPage } from './api'

export function usePages(nums: number[]) {
  const [data, setData] = useState<Record<number, PageData>>({})
  const key = nums.join(',')
  useEffect(() => {
    nums.forEach(n => {
      if (n < 1 || n > TOTAL_PAGES) return
      fetchPage(n).then(p => setData(d => (d[n] ? d : { ...d, [n]: p }))).catch(() => {})
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return data
}
