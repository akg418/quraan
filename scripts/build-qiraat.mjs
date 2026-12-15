// Build backend/app/data/qiraat.json from:
//   1. Quranpedia qiraat.json.gz (القراءات المتواترة في كل آية — 10 Qira'at / 20 Rawis + audio)
//   2. Quranpedia book-99.json (حجة القراءات — أبو زرعة ابن زنجلة، تحقيق سعيد الأفغاني)
//
// Usage:
//   node scripts/build-qiraat.mjs path/to/qiraat.json.gz path/to/book-99.json

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const AUDIO_PREFIX = 'https://files.quranpedia.net/recitations/'

const norm = s =>
  String(s || '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const arDigits = s => String(s).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))

function cleanHtml(html) {
  if (!html) return ''
  return String(html)
    .replace(/\r/g, '')
    .replace(/\n/g, ' ')
    .replace(/<span[^>]*class="[^"]*book-ayah[^"]*"[^>]*>/g, '<span class="tafsir-q">')
    .replace(/<span[^>]*class="[^"]*text-danger[^"]*"[^>]*>[\s\S]*?<\/span>/g, '')
    .replace(/<(?!\/?(?:br|strong|b|span|p)\b)[^>]*>/g, '')
    .replace(/<span(?! class="tafsir-q")[^>]*>/g, '<span>')
    .replace(/(<br\s*\/?>\s*){3,}/g, '<br /><br />')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const [qiraatPath, bookPath] = process.argv.slice(2)
if (!qiraatPath || !bookPath) {
  console.error('Usage: node scripts/build-qiraat.mjs path/to/qiraat.json.gz path/to/book-99.json')
  process.exit(1)
}

const surahs = JSON.parse(fs.readFileSync(path.join(root, 'backend/app/data/surahs.json'), 'utf8'))
const verses = JSON.parse(fs.readFileSync(path.join(root, 'backend/app/data/verses.json'), 'utf8'))
const pages = JSON.parse(fs.readFileSync(path.join(root, 'backend/app/data/pages.json'), 'utf8'))

// Index normalized words per "s:a" from pages.json (1-based word position matching runtime w.p)
const pageWords = new Map()
for (const pg of pages) {
  for (const line of pg.lines) {
    if (!line.words) continue
    for (const w of line.words) {
      if (w.e) continue
      const k = `${w.s}:${w.a}`
      if (!pageWords.has(k)) pageWords.set(k, [])
      pageWords.get(k).push(norm(w.t))
    }
  }
}

// Also index modern-spelling normalized verse text per surah for matching book-99.json chapters
const surahVerses = new Map()
for (const v of verses) {
  if (!surahVerses.has(v.s)) surahVerses.set(v.s, [])
  const modernWords = (v.m || v.u || []).map(norm)
  const uthmaniWords = (v.u || []).map(norm)
  surahVerses.get(v.s).push({
    a: v.a,
    modern: modernWords.join(' '),
    uthmani: uthmaniWords.join(' '),
    modernWords,
  })
}

// Helper: find [pos (1-based), len] of ayah_word inside verse s:a
function locateWord(s, a, ayahWord) {
  const k = `${s}:${a}`
  const ws = pageWords.get(k) || []
  const sv = (surahVerses.get(s) || []).find(x => x.a === a)
  const mws = sv?.modernWords || []
  const needle = norm(ayahWord).split(' ').filter(Boolean)
  if (!needle.length) return [0, 0]

  const tryMatch = arr => {
    for (let i = 0; i <= arr.length - needle.length; i++) {
      let ok = true
      for (let j = 0; j < needle.length; j++) {
        if (arr[i + j] !== needle[j]) { ok = false; break }
      }
      if (ok) return [i + 1, needle.length]
    }
    // Partial substring fallback for single word or prefix/suffix spelling difference
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].includes(needle[0]) || needle[0].includes(arr[i])) {
        if (needle[0].length >= 3 && arr[i].length >= 3) return [i + 1, Math.min(needle.length, arr.length - i)]
      }
    }
    return null
  }

  return tryMatch(mws) || tryMatch(ws) || [0, 0]
}

// 1. Parse qiraat.json.gz
const qBuf = fs.readFileSync(qiraatPath)
const qRaw = JSON.parse((qiraatPath.endsWith('.gz') ? zlib.gunzipSync(qBuf) : qBuf).toString('utf8'))

const rawiMap = new Map() // rawi.id -> index in rawis[]
const rawis = [] // [rawiName, qiraaShort]
const getRawiIdx = r => {
  if (rawiMap.has(r.id)) return rawiMap.get(r.id)
  const idx = rawis.length
  rawis.push([r.name || '', r.qiraa?.short_name || ''])
  rawiMap.set(r.id, idx)
  return idx
}

const vMap = {} // "s:a" -> { w: [...], t?: [...] }
let matchedWords = 0
let totalWords = 0

for (const item of qRaw.data) {
  const k = `${item.surah}:${item.ayah}`
  const wEntries = []
  for (const qw of item.qiraat || []) {
    totalWords++
    const [pos, len] = locateWord(item.surah, item.ayah, qw.ayah_word)
    if (pos > 0) matchedWords++
    const faces = []
    for (const f of qw.qiraat || []) {
      const rIds = []
      let audio = ''
      for (const rw of f.rewayat || []) {
        if (rw.rawi) rIds.push(getRawiIdx(rw.rawi))
        if (!audio && rw.audio) {
          audio = rw.audio.startsWith(AUDIO_PREFIX) ? rw.audio.slice(AUDIO_PREFIX.length) : rw.audio
        }
      }
      const text = String(f.qiraa_text || '').trim()
      if (text) faces.push(audio ? [text, rIds, audio] : [text, rIds])
    }
    if (faces.length) wEntries.push([pos, len, String(qw.ayah_word || '').trim(), faces])
  }
  if (wEntries.length) vMap[k] = { w: wEntries }
}

// 2. Parse book-99.json (حجة القراءات — ابن زنجلة) and attach to vMap
const book = JSON.parse(fs.readFileSync(bookPath, 'utf8'))

// Map normalized surah names (with common classical aliases) -> surah id
const surahNameToId = new Map()
for (const s of surahs) {
  const n = norm(s.name)
  surahNameToId.set(n, s.id)
  if (n.startsWith('ال')) surahNameToId.set(n.slice(2), s.id)
}
// Classical book aliases
const EXTRA_SURAH_NAMES = {
  'فاتحه الكتاب': 1, 'الفاتحه': 1, 'ام القران': 1,
  'ال عمران': 3, 'براءه': 9, 'بني اسرائيل': 17, 'سبحان': 17,
  'المومن': 40, 'حم السجده': 41, 'القتال': 47, 'حجرات': 49,
  'الدهر': 76, 'عم': 78, 'المطففين': 83, 'تبت': 111, 'المسد': 111, 'اللهب': 111,
  'الاخلاص': 112, 'قل هو الله احد': 112,
}
for (const [alias, id] of Object.entries(EXTRA_SURAH_NAMES)) surahNameToId.set(alias, id)

function detectSurahHeading(name) {
  const cleaned = norm(name)
    .replace(/^سوره\s+/, '')
    .replace(/\s+(عليه|عليها)\s+السلام$/g, '')
    .replace(/\s+صلي\s+الله\s+عليه\s+وسلم$/g, '')
    .trim()
  if (!cleaned) return 0
  if (surahNameToId.has(cleaned)) return surahNameToId.get(cleaned)
  if (cleaned.startsWith('ال') && surahNameToId.has(cleaned.slice(2))) return surahNameToId.get(cleaned.slice(2))
  return 0
}

// Group book contents by chapter_id in order
const chapContent = new Map()
for (const c of book.contents || []) {
  const arr = chapContent.get(c.chapter_id) || []
  const cleaned = cleanHtml(c.text)
  if (cleaned) arr.push(cleaned)
  chapContent.set(c.chapter_id, arr)
}

function matchAyahsInSurah(surahId, snippetText) {
  const svs = surahVerses.get(surahId) || []
  if (!svs.length) return []
  const q = norm(snippetText)
  if (q.length < 4) return []

  // Exact substring match first
  const hits = []
  for (const v of svs) {
    if (v.modern.includes(q) || v.uthmani.includes(q)) hits.push(v.a)
  }
  if (hits.length) return [hits[0]]

  // Token overlap match (best ayah with >= 60% of snippet words matching)
  const qWords = q.split(' ').filter(w => w.length >= 2)
  if (!qWords.length) return []
  let bestA = 0
  let bestScore = 0
  for (const v of svs) {
    const vSet = new Set(v.modernWords)
    let hit = 0
    for (const w of qWords) if (vSet.has(w)) hit++
    const score = hit / qWords.length
    if (score > bestScore && score >= 0.6) {
      bestScore = score
      bestA = v.a
    }
  }
  return bestA ? [bestA] : []
}

const tawjihTexts = []
const tawjihIdx = new Map()
const addTawjih = html => {
  if (tawjihIdx.has(html)) return tawjihIdx.get(html)
  const i = tawjihTexts.length
  tawjihTexts.push(html)
  tawjihIdx.set(html, i)
  return i
}

let curSurah = 0
let matchedChapters = 0
let totalVerseChapters = 0
const tawjihVerses = new Set()

for (const ch of book.chapters || []) {
  const name = String(ch.name || '').trim()
  const detected = !name.includes('{') ? detectSurahHeading(name) : 0
  if (detected) {
    curSurah = detected
    // Some surah-heading chapters (like Fatiha 64610) also contain the first verse discussion!
    const chunks = chapContent.get(ch.id) || []
    if (chunks.length) {
      const full = chunks.join('<br /><br />')
      const ayahMatches = [...full.matchAll(/<span class="tafsir-q">([^<]+)<\/span>\s*([٠-٩0-9]+)/g)]
      if (ayahMatches.length) {
        const aNum = Number(arDigits(ayahMatches[0][2]))
        if (aNum >= 1) {
          const ti = addTawjih(full)
          const k = `${curSurah}:${aNum}`
          if (!vMap[k]) vMap[k] = { w: [] }
          vMap[k].t = vMap[k].t || []
          if (!vMap[k].t.includes(ti)) vMap[k].t.push(ti)
          tawjihVerses.add(k)
        }
      }
    }
    continue
  }

  if (!curSurah) continue
  const braced = [...name.matchAll(/\{([^}]+)\}/g)].map(m => m[1])
  const snippets = braced.length ? braced : [name]
  totalVerseChapters++

  const chunks = chapContent.get(ch.id) || []
  if (!chunks.length) continue
  const fullHtml = chunks.join('<br /><br />')

  const matchedAyahs = new Set()
  for (const sn of snippets) {
    for (const a of matchAyahsInSurah(curSurah, sn)) matchedAyahs.add(a)
  }
  // Also scan first prominent book-ayah span inside the chapter text if heading didn't match
  if (matchedAyahs.size === 0) {
    for (const m of fullHtml.matchAll(/<span class="tafsir-q">([^<]+)<\/span>/g)) {
      const hits = matchAyahsInSurah(curSurah, m[1])
      if (hits.length) { matchedAyahs.add(hits[0]); break }
    }
  }

  if (matchedAyahs.size > 0) {
    matchedChapters++
    const ti = addTawjih(fullHtml)
    for (const a of matchedAyahs) {
      const k = `${curSurah}:${a}`
      if (!vMap[k]) vMap[k] = { w: [] }
      vMap[k].t = vMap[k].t || []
      if (!vMap[k].t.includes(ti)) vMap[k].t.push(ti)
      tawjihVerses.add(k)
    }
  }
}

const outPath = path.join(root, 'backend/app/data/qiraat.json')
fs.writeFileSync(
  outPath,
  JSON.stringify({
    source: 'الموسوعة القرآنية (quranpedia.net)',
    tawjihBook: 'حجة القراءات — أبو زرعة ابن زنجلة',
    audioBase: AUDIO_PREFIX,
    rawis,
    tawjih: tawjihTexts,
    v: vMap,
  }),
  'utf8',
)

const sizeKB = Math.round(fs.statSync(outPath).size / 1024)
console.log(`Built ${outPath} (${sizeKB} KB)`)
console.log(`Rawis: ${rawis.length}`)
console.log(`Qiraat words matched to exact position: ${matchedWords}/${totalWords} (${Math.round((matchedWords / totalWords) * 100)}%)`)
console.log(`Hujjat al-Qira'at chapters matched: ${matchedChapters}/${totalVerseChapters} (${Math.round((matchedChapters / totalVerseChapters) * 100)}%), unique verses with tawjih: ${tawjihVerses.size}`)
