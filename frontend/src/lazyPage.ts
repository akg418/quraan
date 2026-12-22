import { lazy, type ComponentType } from 'react'

const RETRY = 4000, RELOADED = 'chunk.reloaded'

// React.lazy for the pages that come in files of their own. Offline, a plain lazy() throws and takes the whole app down
// with it: here the file is asked for again when the connection is back. Online, a file that can't be fetched was most
// likely replaced by a newer build: the page is reloaded to get that one, at most once a minute.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as React.lazy itself is typed
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() => new Promise<{ default: T }>(done => {
    const go = (tries: number) => load().then(done, () => {
      if (navigator.onLine && tries > 0) {
        let last = 0
        try { last = Number(sessionStorage.getItem(RELOADED)) } catch { /* storage blocked */ }
        if (Date.now() - last > 60_000) {
          try { sessionStorage.setItem(RELOADED, String(Date.now())); location.reload(); return } catch { /* no way to tell it was done: don't loop */ }
        }
      }
      const again = () => { clearTimeout(t); window.removeEventListener('online', again); go(navigator.onLine ? tries + 1 : 0) }
      const t = setTimeout(again, RETRY)
      window.addEventListener('online', again)
    })
    go(0)
  }))
}
