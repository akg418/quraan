// What the reader keeps in this browser (marks, notes, memorization…) is held by several tabs at once, and may have been
// written by an older version or by hand. So it is checked when read, one broken entry being left out and not all of it,
// and a tab takes up what another has just saved: it writes the whole list, and would otherwise wipe the other's change.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const read = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }

export const listOf = <T>(k: string, ok: (x: Obj) => boolean): T[] => {
  const v = read(k)
  return (Array.isArray(v) ? v.filter(x => isObj(x) && ok(x)) : []) as T[]
}
export const mapOf = <T>(k: string, ok: (x: Obj) => boolean): Record<string, T> => {
  const v = read(k)
  return (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => isObj(x) && ok(x))) : {}) as Record<string, T>
}
export const nums = (x: Obj, ...keys: string[]) => keys.every(k => typeof x[k] === 'number')

// f runs when another tab has saved one of these (or cleared everything), and when the browser brings this tab back
// from its memory, where it was told nothing. It must not save.
export function whenStored(keys: string[], f: () => void) {
  const stored = (e: StorageEvent) => { if (e.key === null || keys.includes(e.key)) f() }
  const back = (e: PageTransitionEvent) => { if (e.persisted) f() }
  addEventListener('storage', stored)
  addEventListener('pageshow', back)
  return () => { removeEventListener('storage', stored); removeEventListener('pageshow', back) }
}
