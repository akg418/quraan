import { useEffect, useSyncExternalStore } from 'react'
import { leaves } from '../leaves'
import { useBack } from '../back'

// The app's own "are you sure?" before deleting, in place of window.confirm (which the Android app's WebView
// does not show as a dialog). askConfirm resolves true only when the delete button is pressed.
type Ask = { title: string; text: string; ok: string; done: (yes: boolean) => void }
let cur: Ask | null = null
const subs = new Set<() => void>()
const set = (a: Ask | null) => { cur = a; subs.forEach(f => f()) }

export function askConfirm(title: string, text: string, ok = 'احذف'): Promise<boolean> {
  cur?.done(false)
  return new Promise(done => set({ title, text, ok, done }))
}

export default function ConfirmHost() {
  const a = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => cur)
  const answer = (yes: boolean) => { a?.done(yes); set(null) }
  useEffect(() => {
    if (!a) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { a.done(false); set(null) } }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [a])
  useBack(!!a, () => answer(false))
  if (!a) return null
  return (
    <div ref={leaves} className="fade-in fixed inset-0 z-[95] grid place-items-center bg-black/55 p-4" onClick={() => answer(false)}>
      <div role="alertdialog" aria-modal aria-labelledby="confirm-title" aria-describedby="confirm-text" onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-red-400/40 bg-bg-2 p-5 text-center shadow-2xl">
        <svg viewBox="0 0 24 24" className="mx-auto mb-2 size-10 text-red-400" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 9v4m0 3.5v.01M10.3 3.9L2.4 17.5A2 2 0 004.1 20.5h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" />
        </svg>
        <h2 id="confirm-title" className="text-lg font-semibold">{a.title}</h2>
        <p id="confirm-text" className="mt-2 text-sm leading-relaxed text-muted">{a.text}</p>
        <div className="mt-5 flex gap-2">
          <button onClick={() => answer(true)} className="flex-1 rounded-xl bg-red-500 py-2.5 text-sm font-medium text-white transition hover:bg-red-600">{a.ok}</button>
          <button autoFocus onClick={() => answer(false)} className="flex-1 rounded-xl border border-line py-2.5 text-sm text-muted hover:text-ink">إلغاء</button>
        </div>
      </div>
    </div>
  )
}
