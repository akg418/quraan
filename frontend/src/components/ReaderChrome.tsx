import { useEffect } from 'react'
import { themeOf, useSettings } from '../settings'

// On a phone the mushaf page fills the screen, so the strips around it (status bar, home indicator, the space
// the hidden bars leave) take the page's colour instead of the app background. Mounted with the reader only.
const PHONE = '(max-width: 767px)'

export default function ReaderChrome() {
  const s = useSettings()
  useEffect(() => {
    const t = themeOf(s.theme)
    const page = s.page && /^#[0-9a-f]{6}$/i.test(s.page) ? s.page : t.page
    const root = document.documentElement
    const meta = document.querySelector('meta[name="theme-color"]')
    const mq = matchMedia(PHONE)
    const sync = () => {
      root.classList.toggle('reading-phone', mq.matches)
      root.style.setProperty('--reading-bg', page)
      meta?.setAttribute('content', mq.matches ? page : t.bg)
    }
    sync()
    mq.addEventListener('change', sync)
    return () => {
      mq.removeEventListener('change', sync)
      root.classList.remove('reading-phone')
      meta?.setAttribute('content', t.bg)
    }
  }, [s.theme, s.page])
  return null
}
