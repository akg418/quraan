// Build backend/app/data/surah-info.json (تعريف ومقاصد السور) from Quranpedia's surahs.json.gz dump.
// Source (free to use inside apps): https://quranpedia.net/dumps/surahs.json.gz
// Usage: node scripts/build-surah-info.mjs path/to/surahs.json.gz

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SECTIONS = [
  ['introduction', 'نبذة عن السورة'],
  ['purposes', 'مقاصد السورة'],
  ['topics', 'موضوعاتها'],
  ['asmaoha', 'أسماؤها'],
  ['grace', 'فضلها'],
  ['prophet', 'ما تعلق بها من هدي النبي ﷺ'],
]

// the dump repeats the numbers of surahs 13 and 2 here; these are quran.com's
const DESCENT = { 47: 95, 69: 78 }

function clean(html) {
  if (!html) return ''
  return String(html)
    .replace(/\r/g, '')
    .replace(/\n/g, ' ')
    .replace(/<span[^>]*class="[^"]*book-ayah[^"]*"[^>]*>/g, '<span class="tafsir-q">')
    .replace(/<(?!\/?(?:p|br|strong|b|span|ul|ol|li|h3)\b)[^>]*>/g, '')
    .replace(/<span(?! class="tafsir-q")[^>]*>/g, '<span>')
    // what Word leaves in a pasted text («Normal 0 false … /* Style Definitions */ table.MsoNormalTable {…}»), and empty paragraphs
    .replace(/\s*Normal 0 [^<{]*\/\* Style Definitions \*\/[^<{]*\{[^<}]*\}\s*/g, ' ')
    .replace(/<p[^>]*>\s*<\/p>/g, '')
    .replace(/(<br\s*\/?>\s*){3,}/g, '<br /><br />')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const inputPath = process.argv[2]
if (!inputPath) {
  console.error('Usage: node scripts/build-surah-info.mjs path/to/surahs.json.gz')
  process.exit(1)
}
const buf = fs.readFileSync(inputPath)
const raw = JSON.parse((inputPath.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8'))

const surahs = {}
for (const item of raw.data) {
  const sid = String(item.surah)
  const info = item.information || {}
  const m = String(info.descent?.value ?? '').match(/\d+/)
  const descent = DESCENT[sid] ?? (m ? Number(m[0]) : 0)
  const sections = []
  for (const [key, title] of SECTIONS) {
    const html = clean(info[key]?.value ?? '')
    if (html) sections.push({ key, title, html })
  }
  surahs[sid] = { descent, sections }
}

const outPath = path.join(root, 'backend/app/data/surah-info.json')
fs.writeFileSync(outPath, JSON.stringify({ source: 'الموسوعة القرآنية (quranpedia.net)', surahs }), 'utf8')
console.log(`Wrote ${Object.keys(surahs).length} surahs (${Math.round(fs.statSync(outPath).size / 1024)} KB)`)
