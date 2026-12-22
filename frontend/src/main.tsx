import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import UpdateNotice from './components/UpdateNotice'
import Intro from './components/Intro'
import { ping } from './app'
import ConfirmHost from './components/ConfirmDialog'

ping()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <UpdateNotice />
    <Intro />
    <ConfirmHost />
  </StrictMode>,
)

// the other pages are split out so the mushaf opens sooner; fetch them once it's idle, so opening one is instant,
// and works if the connection drops
const later = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 2500))
later(() => {
  import('./components/Search')
  import('./components/Hifz')
  import('./components/Similar')
  import('./components/Recite')
  import('./components/Usul')
  import('./components/Downloads')
})
