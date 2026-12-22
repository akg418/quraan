import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Waiting from './components/Waiting'
import App from './App.tsx'
import UpdateNotice from './components/UpdateNotice'
import Intro from './components/Intro'
import { ping } from './app'
import ConfirmHost from './components/ConfirmDialog'

ping()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<div className="grid h-full place-items-center p-6 text-muted"><Waiting><a href="#/home" className="mt-3 block text-accent">العودة إلى المصحف</a></Waiting></div>}>
      <App />
    </Suspense>
    <UpdateNotice />
    <Intro />
    <ConfirmHost />
  </StrictMode>,
)

// the other pages are split out so the mushaf opens sooner; fetch them once it's idle, so opening one is instant
const later = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 2500))
later(() => {
  import('./components/Search')
  import('./components/Hifz')
  import('./components/Similar')
  import('./components/Downloads')
})
