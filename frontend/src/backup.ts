import { IN_APP } from './app'

// What the reader made here, in one file, to be put back in another browser or phone. Only these keys are written and
// only these are taken from a file: nothing that names the device or opens the dashboard.
const KEYS = [
  'bookmarks', 'last', 'mode', 'zoom', 'fawasil', 'highlights', 'hl.palette', 'notes', 'bookmark.mode', 'bookmark.from',
  'hifz.marks', 'hifz.cards', 'hifz.unit', 'wird.v1', 'khatma', 'review.plan', 'recite.cfg2', 'recite.history', 'recite.how', 'voice.history', 'voice.tajweed',
  'reader.settings', 'reader.mushaf-v2', 'features', 'features.defaults', 'player.reciter', 'player.repeat', 'player.wordSync', 'player.breath',
  'tafsir.source', 'gharib.book', 'listen.tafsir', 'sim.marks', 'sim.min',
]
const TEXT = ['bookmark.mode', 'bookmark.from', 'tafsir.source', 'gharib.book', 'listen.tafsir', 'voice.tajweed', 'features.defaults', 'sim.min', 'reader.mushaf-v2'] // may be plain words, not JSON
const MARK = 'quraan-backup', MAX = 5_000_000

type Bridge = { saveText?: (name: string, text: string) => boolean }
const bridge = () => (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen
export const canBackup = () => !IN_APP || !!bridge()?.saveText // the app before build 27 can neither save nor open a file

export function saveBackup() {
  const data: Record<string, string> = {}
  for (const k of KEYS) { const v = localStorage.getItem(k); if (v !== null) data[k] = v }
  const text = JSON.stringify({ app: MARK, v: 1, date: new Date().toISOString(), data })
  const d = new Date(), name = `quraan-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`
  if (IN_APP) { bridge()?.saveText?.(name, text); return }
  const u = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = u
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(u), 10000)
}

export type Backup = { date: string; data: Record<string, string> }
export async function readBackup(f: File): Promise<Backup | null> {
  try {
    if (f.size > MAX) return null
    const j = JSON.parse(await f.text())
    if (j?.app !== MARK || typeof j.data !== 'object' || !j.data) return null
    const data: Record<string, string> = {}
    for (const k of KEYS) {
      const v = (j.data as Record<string, unknown>)[k]
      if (typeof v !== 'string') continue
      if (!TEXT.includes(k)) try { JSON.parse(v) } catch { continue }
      data[k] = v
    }
    return Object.keys(data).length ? { date: typeof j.date === 'string' ? j.date : '', data } : null
  } catch { return null }
}
// In place of what is here; the page then opens anew with it. If the space runs out, what was here is put back.
export function restoreBackup(b: Backup): boolean {
  const before = KEYS.map(k => [k, localStorage.getItem(k)] as const)
  const put = (all: readonly (readonly [string, string | null])[]) => all.forEach(([k, v]) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)))
  try { put(KEYS.map(k => [k, b.data[k] ?? null])) } catch {
    KEYS.forEach(k => localStorage.removeItem(k))
    put(before)
    return false
  }
  location.reload()
  return true
}
