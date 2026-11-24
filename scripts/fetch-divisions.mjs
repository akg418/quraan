// Builds juz + hizb ranges (first/last verse, start/end page) into backend/app/data/divisions.json
import { readFile, writeFile } from 'node:fs/promises'
const API = 'https://api.quran.com/api/v4'
const dataDir = new URL('../backend/app/data/', import.meta.url)
const pages = JSON.parse(await readFile(new URL('pages.json', dataDir), 'utf8'))

const verseStart = new Map(), verseEnd = new Map()
for (const p of pages) for (const l of p.lines) if (l.type === 'text') for (const w of l.words) {
  const k = `${w.s}:${w.a}`
  if (!verseStart.has(k)) verseStart.set(k, p.number)
  verseEnd.set(k, p.number)
}

async function get(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r.json() } catch {}
    await new Promise(r => setTimeout(r, 700 * (i + 1)))
  }
  throw new Error('failed ' + url)
}
const key = k => { const [s, a] = k.split(':').map(Number); return { s, a } }

async function range(kind, n) {
  const first = await get(`${API}/verses/by_${kind}/${n}?per_page=1`)
  const total = first.pagination.total_records
  const last = await get(`${API}/verses/by_${kind}/${n}?per_page=1&page=${total}`)
  const fk = first.verses[0].verse_key, lk = last.verses[0].verse_key
  return { number: n, first: key(fk), last: key(lk), startPage: verseStart.get(fk), endPage: verseEnd.get(lk), versesCount: total }
}

const juz = await Promise.all(Array.from({ length: 30 }, (_, i) => range('juz', i + 1)))
const hizb = await Promise.all(Array.from({ length: 60 }, (_, i) => range('hizb', i + 1)))
await writeFile(new URL('divisions.json', dataDir), JSON.stringify({ juz, hizb }))
console.log('juz', juz.length, juz[29], 'hizb', hizb.length, hizb[1])
