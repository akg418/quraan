// Arabic Surah info & maqasid (تعريف ومقاصد السور) served from the app's own Go API (offline-ready).

export type SurahInfoSection = {
  key: string
  title: string
  html: string
}

export type SurahInfo = {
  source: string
  descent: number
  sections: SurahInfoSection[]
}

const mem = new Map<number, Promise<SurahInfo>>()

export function fetchSurahInfo(id: number): Promise<SurahInfo> {
  let p = mem.get(id)
  if (!p) {
    p = fetch(`/api/surah-info/${id}`)
      .then(r => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then(d => ({
        source: String(d?.source ?? ''),
        descent: Number(d?.info?.descent ?? 0),
        sections: Array.isArray(d?.info?.sections) ? (d.info.sections as SurahInfoSection[]) : [],
      }))
    p.catch(() => mem.delete(id))
    mem.set(id, p)
  }
  return p
}
