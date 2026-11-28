import { useEffect, useState } from 'react'
import { TOTAL_PAGES, fetchSurahs } from './api'
import { TAFASIR } from './meanings'
import { url as fontUrl } from './qcf'
import { MUSHAFS } from './settings'

// The Android app's "download everything" (MainActivity.Offline): every page font of the printed mushafs and
// every tafsir except al-Muyassar (bundled in the app), kept on the phone for reading without internet.
type Bridge = { check(job: string): string; start(job: string): void; stop(): void; status(): string }
const bridge = (window as unknown as { QuraanOffline?: Bridge }).QuraanOffline
export const CAN_DOWNLOAD = !!bridge

export type OfflineStatus = { running: boolean; done: number; total: number; bytes: number; error: string }

let job: Promise<string> | null = null
const getJob = () => job ??= fetchSurahs().then(surahs => JSON.stringify({
  fonts: MUSHAFS.filter(m => m.id !== 'default').flatMap(m => Array.from({ length: TOTAL_PAGES }, (_, i) => fontUrl(m.id, i + 1))),
  tafsirs: TAFASIR.filter(t => t.id !== 16).map(t => String(t.id)),
  ayahs: surahs.map(s => s.versesCount),
}))

const parse = (s: string): OfflineStatus => JSON.parse(s)

export function useOfflineDownload() {
  const [st, setSt] = useState<OfflineStatus | null>(null)
  useEffect(() => {
    if (!bridge) return
    let live = true
    getJob().then(j => live && setSt(parse(bridge.check(j)))).catch(() => {})
    const t = setInterval(() => { if (live) setSt(s => (s?.running ? parse(bridge.status()) : s)) }, 700)
    return () => { live = false; clearInterval(t) }
  }, [])
  const start = async () => {
    if (!bridge) return
    bridge.start(await getJob())
    setSt(parse(bridge.status()))
  }
  const stop = () => { bridge?.stop(); }
  return { st, start, stop }
}
