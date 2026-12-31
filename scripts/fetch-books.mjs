// The two books that come with the app and the site, one file for each surah: {"<verse>": "text"}.
//   node scripts/fetch-books.mjs [folder]   → frontend/public/books/<book>/<surah>.json
// 2003 is al-Mukhtasar and 316 the i'rab (al-I'rab al-Muyassar), under the ids of frontend/src/tafsirBooks.ts, which has
// where every book comes from. The texts are written as they come: every one says which verse it is, and is checked for it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const out = process.argv[2] ?? new URL('../frontend/public/books', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
const REPO = 'https://raw.githubusercontent.com/spa5k/tafsir_api/6b46e1a603c1c3dda6684a17279a196b6f79d374/tafsir'
const BOOKS = {
  2003: async s => (await get(`https://quranenc.com/api/v1/translation/sura/arabic_mokhtasar/${s}`)).result.map(x => [x.sura, x.aya, x.translation]),
  316: async s => { const d = await get(`${REPO}/al-i-rab-al-muyassar/${s}.json`); return (Array.isArray(d) ? d : d.ayahs).map(x => [x.surah, x.ayah, x.text]) },
}
const get = async u => { for (let i = 0; ; i++) { try { const r = await fetch(u); if (r.ok) return await r.json(); throw new Error(`${u}: ${r.status}`) } catch (e) { if (i > 3) throw e; await new Promise(f => setTimeout(f, 1000 * (i + 1))) } } }
const surahs = JSON.parse(readFileSync(new URL('../backend/app/data/surahs.json', import.meta.url)))
for (const [book, ask] of Object.entries(BOOKS)) {
  mkdirSync(`${out}/${book}`, { recursive: true })
  const left = [...surahs]
  let verses = 0, empty = 0
  const worker = async () => {
    for (let x = left.shift(); x; x = left.shift()) {
      const texts = new Map((await ask(x.id)).map(([s, a, text]) => {
        if (Number(s) !== x.id || typeof text !== 'string') throw new Error(`${book}: another verse in surah ${x.id}`)
        return [Number(a), text]
      }))
      const all = {}
      for (let a = 1; a <= x.versesCount; a++) {
        if (!texts.has(a)) throw new Error(`${book}: ${x.id}:${a} is missing`)
        all[a] = texts.get(a)
        verses++
        if (!all[a].trim()) { empty++; console.log(`${book}: ${x.id}:${a} is empty`) }
      }
      writeFileSync(`${out}/${book}/${x.id}.json`, JSON.stringify(all))
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  if (verses !== 6236) throw new Error(`${book}: ${verses} verses, expected 6236`)
  console.log(`${book}: ${verses} verses, ${empty} empty`)
}
