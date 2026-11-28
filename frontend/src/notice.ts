import { useSyncExternalStore } from 'react'

// "No internet" popup for recitation that isn't on the phone: 'word' (tapping a word) or 'recite' (the player).
export type NoticeKind = 'word' | 'recite'
let cur: NoticeKind | null = null
const subs = new Set<() => void>()
const set = (k: NoticeKind | null) => { cur = k; subs.forEach(f => f()) }
export const showOffline = (k: NoticeKind) => set(k)
export const hideOffline = () => set(null)
export const useOfflineNotice = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => cur)
// a failed fetch counts as "no internet" when the browser says it's offline or the request never got an answer
export const isNetError = (e: unknown) => !navigator.onLine || e instanceof TypeError
