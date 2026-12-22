import { Suspense, lazy, type ComponentProps, type ComponentType } from 'react'
import Waiting from './components/Waiting'
import { retryDelay } from './retry'

const RELOADED = 'chunk.reloaded'

// Shown while a page's file is on its way. Around each page, not around the app: the app must be there to follow the link.
const Loading = () => (
  <div data-page-loading className="grid h-full place-items-center p-6 text-muted">
    <Waiting><a href="#/home" className="mt-3 block text-accent">العودة إلى المصحف</a></Waiting>
  </div>
)

// Reload only for a reader still waiting for the page, and only when the site answers: connected to a network without
// internet, a reload would end on the browser's error page.
async function reloadHelps() {
  if (!navigator.onLine) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < 60_000) return false
    if (!(await fetch('/', { method: 'HEAD', cache: 'no-store' })).ok) return false
    if (!document.querySelector('[data-page-loading]')) return false
    sessionStorage.setItem(RELOADED, String(Date.now()))
    return true
  } catch { return false } // no answer, or storage is blocked and there is no way to tell it was done: don't loop
}

// React.lazy for the pages that come in files of their own. Offline, a plain lazy() throws and takes the whole app down
// with it: here the file is asked for again until it comes. When the site answers but the file doesn't, it was most
// likely replaced by a newer build: the app is reloaded to get that one, at most once a minute.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as React.lazy itself is typed
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  const Page = lazy(() => new Promise<{ default: T }>(done => {
    const go = (tries: number) => load().then(done, async () => {
      if (tries > 0 && await reloadHelps()) { location.reload(); return }
      const again = () => { clearTimeout(t); window.removeEventListener('online', again); go(tries + 1) }
      const t = setTimeout(again, retryDelay(tries))
      window.addEventListener('online', again)
    })
    go(0)
  }))
  return (props: ComponentProps<T>) => <Suspense fallback={<Loading />}><Page {...props} /></Suspense>
}
