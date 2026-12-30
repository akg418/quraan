import { useEffect, useRef, useState } from 'react'
import { toArabicDigits } from '../api'
import { usePinched } from '../pinch'

const STAY = 1600 // ms after the last step

// The text's size, said near the page's bottom while two fingers change it. Drawn as the page number's own pill.
export default function ZoomNote({ bottom }: { bottom: string }) {
  const { zoom, n } = usePinched()
  const [on, setOn] = useState(false)
  const seen = useRef(n)
  const timer = useRef(0)
  useEffect(() => {
    if (seen.current === n) return
    seen.current = n
    setOn(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOn(false), STAY)
  }, [n])
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div role="status" className={`zoom-note ${on ? 'is-on' : ''}`} style={{ bottom }}>
      {zoom > 0 && <>حجم الخط <b>{toArabicDigits(Math.round(zoom * 100))}٪</b></>}
    </div>
  )
}
