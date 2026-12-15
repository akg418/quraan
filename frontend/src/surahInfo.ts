// Surah introduction & maqasid (مقاصد السور وتعريفها) from Quran.com API v4, cached locally.

export type SurahInfo = {
  shortText: string
  text: string
  source: string
}

const mem = new Map<number, Promise<SurahInfo>>()
const KEY = (id: number) => `surah.info.v1:${id}`

function readSaved(id: number): SurahInfo | null {
  try {
    const raw = localStorage.getItem(KEY(id))
    return raw ? (JSON.parse(raw) as SurahInfo) : null
  } catch {
    return null
  }
}

function saveInfo(id: number, info: SurahInfo) {
  try {
    localStorage.setItem(KEY(id), JSON.stringify(info))
  } catch {
    /* storage full or blocked */
  }
}

function sanitizeInfoHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const out = document.createElement('div')
  const walk = (from: Node, to: Node) => {
    from.childNodes.forEach(n => {
      if (n.nodeType === Node.TEXT_NODE) {
        to.appendChild(document.createTextNode(n.textContent ?? ''))
        return
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return
      const el = n as HTMLElement
      const tag = el.tagName.toLowerCase()
      const keep =
        tag === 'p' || tag === 'br' || tag === 'ul' || tag === 'ol' || tag === 'li'
          ? document.createElement(tag)
          : tag === 'h1' || tag === 'h2' || tag === 'h3'
            ? document.createElement('h3')
            : tag === 'b' || tag === 'strong'
              ? document.createElement('strong')
              : null
      if (keep) {
        walk(el, keep)
        to.appendChild(keep)
      } else {
        walk(el, to)
      }
    })
  }
  if (doc.body.firstChild) walk(doc.body.firstChild, out)
  return out.innerHTML
}

export function fetchSurahInfo(id: number): Promise<SurahInfo> {
  const saved = readSaved(id)
  if (saved) return Promise.resolve(saved)

  let p = mem.get(id)
  if (!p) {
    p = fetch(`https://api.quran.com/api/v4/chapters/${id}/info?language=ar`)
      .then(r => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then(d => {
        const ci = d?.chapter_info ?? {}
        const info: SurahInfo = {
          shortText: String(ci.short_text ?? '').trim(),
          text: sanitizeInfoHtml(String(ci.text ?? '')),
          source: String(ci.source ?? '').trim(),
        }
        if (info.text || info.shortText) saveInfo(id, info)
        return info
      })
    p.catch(() => mem.delete(id))
    mem.set(id, p)
  }
  return p
}
