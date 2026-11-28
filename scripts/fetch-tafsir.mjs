// Download a whole tafsir from api.quran.com into the Android app's assets, so it works offline.
// Usage: node scripts/fetch-tafsir.mjs [id=16]   → android/app/src/main/assets/tafsir-<id>.json  {"s:a": "html"}
// The by_chapter listing skips some verses, so those are filled verse by verse.
import { readFileSync, writeFileSync } from 'node:fs'
const id = process.argv[2] || '16'
const api = 'https://api.quran.com/api/v4/tafsirs/' + id
const get = async u => { for (let i = 0; ; i++) { const r = await fetch(u); if (r.ok) return r.json(); if (i > 4) throw new Error(`${u}: ${r.status}`); await new Promise(f => setTimeout(f, 1000 * (i + 1))) } }
const surahs = JSON.parse(readFileSync(new URL('../backend/app/data/surahs.json', import.meta.url)))
const out = {}
for (const { id: s } of surahs)
  for (let page = 1; ; page++) {
    const d = await get(`${api}/by_chapter/${s}?per_page=50&page=${page}`)
    for (const t of d.tafsirs) out[t.verse_key] = t.text
    if (!d.pagination?.next_page) break
  }
const missing = surahs.flatMap(x => Array.from({ length: x.versesCount }, (_, i) => `${x.id}:${i + 1}`)).filter(k => !(k in out))
for (let i = 0; i < missing.length; i += 8)
  await Promise.all(missing.slice(i, i + 8).map(async k => { out[k] = (await get(`${api}/by_ayah/${k}`)).tafsir?.text ?? '' }))
const n = Object.keys(out).length
if (n !== 6236) throw new Error(`got ${n} verses, expected 6236`)
writeFileSync(new URL(`../android/app/src/main/assets/tafsir-${id}.json`, import.meta.url), JSON.stringify(out))
console.log(`tafsir ${id}: ${n} verses (${missing.length} filled one by one)`)
