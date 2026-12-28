import { Suspense, lazy, useState, type ComponentProps, type ComponentType } from 'react'
import Waiting from './components/Waiting'
import { retryDelay } from './retry'

const RELOADED = 'chunk.reloaded'

// Shown while a page's file is on its way. Around each page, not around the app: the app must be there to follow the link.
const Loading = () => (
  <div data-page-loading className="grid min-h-[60dvh] place-items-center p-6 text-muted">
    <span role="status" aria-label="جارٍ التحميل" className="page-spin col-start-1 row-start-1 size-7 rounded-full border-2 border-accent/25 border-t-accent" />
    <Waiting className="z-10 col-start-1 row-start-1"><a href="#/home" className="mt-3 block text-accent">العودة إلى المصحف</a></Waiting>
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

const loaders: (() => Promise<unknown>)[] = []
// fetch every page's file ahead of its first opening (main.tsx)
export const preloadPages = () => loaders.forEach(f => f().catch(() => {}))

// React.lazy for the pages that come in files of their own. Offline, a plain lazy() throws and takes the whole app down
// with it: here the file is asked for again until it comes. When the site answers but the file doesn't, it was most
// likely replaced by a newer build: the app is reloaded to get that one, at most once a minute.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as React.lazy itself is typed
export function lazyPage<T extends ComponentType<any>>(get: () => Promise<{ default: T }>, ahead = true) {
  // A page whose file is already here is drawn at once. Through lazy() its first opening still waited: React shows the
  // «loading» screen, and then holds the page back for 300ms
  let ready: T | undefined
  const load = () => get().then(m => { ready = m.default; return m })
  if (ahead) loaders.push(load)
  const Page = lazy(() => new Promise<{ default: T }>(done => {
    const go = (tries: number) => load().then(done, async () => {
      if (tries > 0 && await reloadHelps()) { location.reload(); return }
      const again = () => { clearTimeout(t); window.removeEventListener('online', again); go(tries + 1) }
      const t = setTimeout(again, retryDelay(tries))
      window.addEventListener('online', again)
    })
    go(0)
  }))
  return function LazyPage(props: ComponentProps<T>) {
    const [Ready] = useState(() => ready) // chosen once: a change would draw the page anew and lose what was done in it
    return Ready ? <Ready {...props} /> : <Suspense fallback={<Loading />}><Page {...props} /></Suspense>
  }
}
