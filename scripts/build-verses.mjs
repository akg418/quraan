// Builds backend/app/data/verses.json: per verse the mushaf (uthmani) words aligned with imlaei (modern spelling) words.
import { readFile, writeFile } from 'node:fs/promises'
const dataDir = new URL('../backend/app/data/', import.meta.url)
const pages = JSON.parse(await readFile(new URL('pages.json', dataDir), 'utf8'))
const divs = JSON.parse(await readFile(new URL('divisions.json', dataDir), 'utf8'))
const res = await fetch('https://api.quran.com/api/v4/quran/verses/imlaei')
const imlaei = (await res.json()).verses

const isMark = t => /^[ۖ-ۭؕ-ؚ۞۩\s]+$/.test(t)
const words = new Map(), pageOf = new Map()
for (const p of pages) for (const l of p.lines) if (l.type === 'text') for (const w of l.words) {
  const k = `${w.s}:${w.a}`
  if (!pageOf.has(k)) pageOf.set(k, p.number)
  if (w.c) words.get(k).push(`${words.get(k).pop()} ${w.t}`) // a word the print breaks over two lines
  else if (!w.e) { if (!words.has(k)) words.set(k, []); words.get(k).push(w.t) }
}
const inDiv = (list, s, a) => list.find(d => (s > d.first.s || (s === d.first.s && a >= d.first.a)) && (s < d.last.s || (s === d.last.s && a <= d.last.a)))?.number

// Quranic Arabic Corpus morphology: root, lemma and the leading و/ف particles of every word
const morphRes = await fetch('https://raw.githubusercontent.com/mustafa0x/quran-morphology/master/quran-morphology.txt')
const morph = new Map() // "s:a" → [{ r, l, c }] per word
for (const line of (await morphRes.text()).trim().split('\n')) {
  const [loc, form, , feat] = line.split('\t')
  const [s, a, w, seg] = loc.split(':').map(Number)
  const k = `${s}:${a}`
  if (!morph.has(k)) morph.set(k, [])
  const ws = morph.get(k)
  ws[w - 1] ??= { r: '', l: '', c: 0, stem: false }
  const x = ws[w - 1]
  const lem = (feat.match(/LEM:([^|]+)/) || [])[1] || ''
  const root = (feat.match(/ROOT:([^|]+)/) || [])[1] || ''
  // و / ف prefixes (conjunction, resumption, oath, cause...) are particles, not part of the word
  if (!x.stem && feat.includes('PREF') && (lem === 'و' || lem === 'ف')) x.c++
  else if (!feat.includes('PREF')) {
    if (!x.stem) { x.stem = true }
    if (root && !x.r) x.r = root
    if (lem && !x.l && !feat.includes('SUFF')) x.l = lem
  }
}

let mismatch = 0
const verses = imlaei.map(v => {
  const [s, a] = v.verse_key.split(':').map(Number)
  const u = words.get(v.verse_key)
  let i = v.text_imlaei.trim().split(/\s+/).filter(t => !isMark(t))
  // imlaei writes vocative "يا"/"ها" as separate words; the mushaf joins them (يَـٰٓأَيُّهَا)
  const bare = t => t.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
  for (let k = 0; i.length > u.length && k < i.length - 1; k++) {
    if (['يا', 'ها', 'ويا'].includes(bare(i[k]))) { i = [...i.slice(0, k), i[k] + i[k + 1], ...i.slice(k + 2)]; k-- }
  }
  if (i.length !== u.length) mismatch++
  const m = morph.get(v.verse_key) ?? []
  return {
    s, a, p: pageOf.get(v.verse_key), j: inDiv(divs.juz, s, a), h: inDiv(divs.hizb, s, a), u, i: i.length === u.length ? i : null,
    r: u.map((_, k) => m[k]?.r ?? ''), l: u.map((_, k) => m[k]?.l ?? ''), c: u.map((_, k) => m[k]?.c ?? 0),
  }
})
await writeFile(new URL('verses.json', dataDir), JSON.stringify(verses))

// a verse's p is its page in the 1405 print: the verses the 1422 print has on another page → that page, and (v1) their p
const v2 = JSON.parse(await readFile(new URL('pages-v2.json', dataDir), 'utf8'))
const pageV2 = new Map()
for (const p of v2) for (const l of p.lines) for (const w of l.words ?? []) if (!pageV2.has(`${w.s}:${w.a}`)) pageV2.set(`${w.s}:${w.a}`, p.number)
const moved = verses.map(v => [`${v.s}:${v.a}`, v.p]).filter(([k, p]) => pageV2.get(k) !== p).map(([k]) => [k, pageV2.get(k)])
await writeFile(new URL('moved-v2.json', dataDir), JSON.stringify(Object.fromEntries(moved)))
await writeFile(new URL('moved-v1.json', dataDir), JSON.stringify(Object.fromEntries(verses.map(v => [`${v.s}:${v.a}`, v.p]).filter(([k, p]) => pageV2.get(k) !== p))))
console.log('verses', verses.length, 'unaligned', mismatch)
