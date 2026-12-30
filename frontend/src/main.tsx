import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import UpdateNotice from './components/UpdateNotice'
import Intro from './components/Intro'
import { IN_APP, ping } from './app'
import { indexUnder } from './back'
import { preloadPages } from './lazyPage'
import ConfirmHost from './components/ConfirmDialog'
import AdhanCard from './components/AdhanCard'
import { startAdhan } from './adhan'

ping()
if (IN_APP || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) indexUnder()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <UpdateNotice />
    <Intro />
    <ConfirmHost />
    <AdhanCard />
  </StrictMode>,
)

// the other pages are split out so the mushaf opens sooner; fetch them once it's idle, so opening one is instant,
// and works if the connection drops
const later = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 2500))
later(preloadPages)
later(startAdhan)
// the letters of the menu: coming in as it opened, they had it laid out a second time while it slid (the space and the figures are in a file of their own)
later(() => { for (const w of [400, 500, 600]) document.fonts?.load(`${w} 16px "IBM Plex Sans Arabic"`, 'ا 1').catch(() => {}) })
