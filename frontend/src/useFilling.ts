import { useEffect, useState, type RefObject } from 'react'
import { afterPaint } from './afterPaint'

// A long list of cards opens with those on the screen; the others hold their places empty (data-late, index.css) and are
// filled a few a frame straight after, before they can be scrolled to. True until all of them are.
export function useFilling(box: RefObject<HTMLElement | null>) {
  const [filling, setFilling] = useState(true)
  useEffect(() => {
    let live = true
    const step = () => {
      if (!live) return
      const late = box.current?.querySelectorAll('[data-late]') ?? []
      for (let i = 0; i < Math.min(16, late.length); i++) late[i].removeAttribute('data-late')
      if (late.length > 16) requestAnimationFrame(step)
      else setFilling(false)
    }
    afterPaint(step)
    return () => { live = false }
  }, [box])
  return filling
}
