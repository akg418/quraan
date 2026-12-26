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
import { fillRawis } from './qiraat-fill.mjs'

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

// Consonant skeleton: removes dagger-alif / hamza / repeated-yaa differences between Imla'i and Uthmani
const skel = s =>
  norm(s)
    .replace(/[ااء]/g, '')
    .replace(/ي+/g, 'ي')
    .replace(/و+/g, 'و')
    .trim()

function levenshtein(a, b) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const prev = new Array(b.length + 1)
  const curr = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]
  }
  return prev[b.length]
}

const arDigits = s => String(s).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))

// a bold text cut by the end of the book's page is left open, and makes bold all that comes after it
function closeStrong(html) {
  const open = (html.match(/<strong>/g) || []).length - (html.match(/<\/strong>/g) || []).length
  return open > 0 ? html + '</strong>'.repeat(open) : html
}

function cleanHtml(html) {
  if (!html) return ''
  return closeStrong(String(html)
    .replace(/\r/g, '')
    .replace(/\n/g, ' ')
    .replace(/<span[^>]*class="[^"]*book-ayah[^"]*"[^>]*>/g, '<span class="tafsir-q">')
    .replace(/<span[^>]*class="[^"]*text-danger[^"]*"[^>]*>[\s\S]*?<\/span>/g, '')
    .replace(/<(?!\/?(?:br|strong|b|span|p)\b)[^>]*>/g, '')
    .replace(/<span(?! class="tafsir-q")[^>]*>/g, '<span>')
    .replace(/(<br\s*\/?>\s*){3,}/g, '<br /><br />')
    .replace(/\s{2,}/g, ' ')
    .trim())
}

const [qiraatPath, bookPath, nuwayriPath] = process.argv.slice(2)
if (!qiraatPath || !bookPath) {
  console.error('Usage: node scripts/build-qiraat.mjs path/to/qiraat.json.gz path/to/book-99.json [path/to/book-453.json]')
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
      if (w.e || w.c) continue // c: the rest of the word before it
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
  const modernWords = (v.i || v.u || []).map(norm)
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
  // "_" stands between two places of one word (e.g. "التوراة _ بالتوراة" in 3:93): the first of them
  if (String(ayahWord || '').includes('_')) {
    const firstPart = String(ayahWord).split('_')[0].trim()
    if (firstPart) {
      const sub = locateWord(s, a, firstPart)
      if (sub[0] > 0) return sub
    }
  }
  const k = `${s}:${a}`
  const ws = pageWords.get(k) || []
  const sv = (surahVerses.get(s) || []).find(x => x.a === a)
  const mws = sv?.modernWords || []
  const needle = norm(ayahWord).split(' ').filter(Boolean)
  if (!needle.length) return [0, 0]

  const tryExact = arr => {
    for (let i = 0; i <= arr.length - needle.length; i++) {
      let ok = true
      for (let j = 0; j < needle.length; j++) {
        if (arr[i + j] !== needle[j]) { ok = false; break }
      }
      if (ok) return [i + 1, needle.length]
    }
    return null
  }

  const needleSkels = needle.map(skel)
  const needleJoinedSkel = skel(needle.join(''))

  const trySkeleton = arr => {
    const arrSkels = arr.map(skel)
    // 1. Exact per-word skeleton match
    for (let i = 0; i <= arrSkels.length - needleSkels.length; i++) {
      let ok = true
      for (let j = 0; j < needleSkels.length; j++) {
        if (arrSkels[i + j] !== needleSkels[j]) { ok = false; break }
      }
      if (ok) return [i + 1, needleSkels.length]
    }
    // 2. Joined skeleton window match (handles يا أيها <-> يايها, أن لا <-> ألا)
    if (needleJoinedSkel.length >= 2) {
      const minW = Math.max(1, needle.length - 1)
      const maxW = Math.min(arr.length, needle.length + 1)
      for (let w = minW; w <= maxW; w++) {
        for (let i = 0; i <= arrSkels.length - w; i++) {
          const joined = arrSkels.slice(i, i + w).join('')
          if (joined === needleJoinedSkel) return [i + 1, w]
        }
      }
    }
    // 3. Best fuzzy skeleton window within the same verse
    if (needleJoinedSkel.length >= 2) {
      const minW = Math.max(1, needle.length - 1)
      const maxW = Math.min(arr.length, needle.length + 1)
      const maxDist = Math.max(1, Math.floor(needleJoinedSkel.length * 0.28))
      let best = null
      let bestDist = Infinity
      for (let w = minW; w <= maxW; w++) {
        for (let i = 0; i <= arrSkels.length - w; i++) {
          const joined = arrSkels.slice(i, i + w).join('')
          if (!joined) continue
          const d = levenshtein(joined, needleJoinedSkel)
          if (d <= maxDist && d < bestDist) {
            bestDist = d
            best = [i + 1, w]
          }
        }
      }
      if (best) return best
    }
    return null
  }

  // Prefer ws (pages.json) so pos aligns 1:1 with runtime w.p; fall back to mws (clamped to ws.length)
  const hit = tryExact(ws) || tryExact(mws) || trySkeleton(ws) || trySkeleton(mws)
  if (hit) {
    if (ws.length && hit[0] > ws.length) return [ws.length, 1]
    return hit
  }

  // 5. A word the mushaf's data keeps in one with the next («إِلْ يَاسِينَ», 37:130)
  if (needle.length === 1) {
    const i = ws.findIndex(t => t.includes(' ') && t.split(' ').includes(needle[0]))
    if (i >= 0) return [i + 1, 1]
  }

  // 6. Cross-verse (وصل بين آيتين) matching:
  //    e.g. "عِوَجاً قَيِّماً" (end of s:a-1 + start of s:a) or "الرَّحِيمِ مَالِكِ" (end of s:a + start of s:a+1)
  if (needle.length >= 2 && ws.length) {
    const prevWs = pageWords.get(`${s}:${a - 1}`) || []
    const nextWs = pageWords.get(`${s}:${a + 1}`) || []
    const wsSkels = ws.map(skel)
    const prevSkels = prevWs.map(skel)
    const nextSkels = nextWs.map(skel)

    // Case A: prefix of needle ends s:a-1, suffix of needle starts s:a (supports joined Uthmani tokens like يا أبت <-> يأبت)
    for (let split = 1; split < needle.length; split++) {
      const pre = needleSkels.slice(0, split)
      const suf = needleSkels.slice(split)
      const preJoined = pre.join('')
      const sufJoined = suf.join('')
      let preOk = false
      for (let pw = 1; pw <= Math.min(pre.length, prevSkels.length); pw++) {
        const tail = prevSkels.slice(prevSkels.length - pw).join('')
        if (tail === preJoined || levenshtein(tail, preJoined) <= 1) { preOk = true; break }
      }
      if (!preOk) continue
      for (let sw = 1; sw <= Math.min(suf.length, wsSkels.length); sw++) {
        const head = wsSkels.slice(0, sw).join('')
        if (head === sufJoined || levenshtein(head, sufJoined) <= 1) return [1, sw]
      }
    }

    // Case B: prefix of needle ends s:a, suffix of needle starts s:a+1 (or "بسم الله" of next surah)
    for (let split = 1; split < needle.length; split++) {
      const pre = needleSkels.slice(0, split)
      const suf = needleSkels.slice(split)
      const preJoined = pre.join('')
      const sufJoined = suf.join('')
      let preW = 0
      for (let pw = 1; pw <= Math.min(pre.length, wsSkels.length); pw++) {
        const tail = wsSkels.slice(wsSkels.length - pw).join('')
        if (tail === preJoined || levenshtein(tail, preJoined) <= 1) { preW = pw; break }
      }
      if (!preW) continue
      const sufIsBasmala = suf[0] === skel('بسم')
      let sufW = 0
      if (!sufIsBasmala) {
        for (let sw = 1; sw <= Math.min(suf.length, nextSkels.length); sw++) {
          const head = nextSkels.slice(0, sw).join('')
          if (head === sufJoined || levenshtein(head, sufJoined) <= 1) { sufW = sw; break }
        }
      }
      if (sufIsBasmala || sufW > 0) return [ws.length - preW + 1, preW, sufW]
    }
  }

  // 7. Single-word substring fallback (only after cross-verse check, so "الرحيم مالك" doesn't swallow "مالك")
  for (const arr of [ws, mws]) {
    for (let i = 0; i < arr.length; i++) {
      if (needle[0].length >= 3 && arr[i].length >= 3) {
        if (arr[i].includes(needle[0]) || needle[0].includes(arr[i])) {
          return [Math.min(i + 1, ws.length || i + 1), Math.min(needle.length, arr.length - i)]
        }
      }
    }
  }

  return [0, 0]
}

// Whether the verse has these very words, however they are spelled. locateWord also takes words that are only alike
// («شهداء إلا أنفسهم» of 24:6 for «شهداء فاجلدوهم» of 24:4), so this is asked first.
function hasWords(s, a, ayahWord) {
  const joined = t => skel(norm(t)).replace(/ /g, '')
  const w = joined(String(ayahWord || ''))
  const v = (surahVerses.get(s) || []).find(x => x.a === a)
  return !!v && w.length >= 3 && [v.modern, v.uthmani].some(t => joined(t).includes(w))
}

// Verify whether an unmatched (pos === 0) entry actually belongs to s:a (or adjacent boundary)
// vs. being a confirmed corrupted/mis-tagged row in upstream qiraat.json.gz (e.g. Fatiha/Baqarah rows pasted onto 101:6, 102:3, 37:134).
function belongsToVerseNeighborhood(s, a, ayahWord) {
  const nSkels = norm(ayahWord).split(' ').map(skel).filter(w => w.length >= 2)
  if (!nSkels.length) return false
  const bag = new Set()
  for (const aa of [a - 1, a, a + 1]) {
    for (const w of pageWords.get(`${s}:${aa}`) || []) bag.add(skel(w))
    const sv = (surahVerses.get(s) || []).find(x => x.a === aa)
    for (const w of sv?.modernWords || []) bag.add(skel(w))
  }
  for (const nw of nSkels) {
    if (bag.has(nw)) return true
    for (const bw of bag) {
      if (nw.length >= 3 && bw.length >= 3 && (bw.includes(nw) || nw.includes(bw) || levenshtein(nw, bw) <= 1)) {
        return true
      }
    }
  }
  return false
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
let droppedCorrupted = 0
let facesWithoutAudio = 0 // no rawi of the face is unique to it, so no recording can be trusted to match it
let relocatedNeighbor = 0
// every row that was dropped or moved to a neighbouring verse goes to scripts/qiraat-review.json for a human to check
const reviewDropped = []
const reviewRelocated = []

for (const item of qRaw.data) {
  for (const qw of item.qiraat || []) {
    let targetS = item.surah
    let targetA = item.ayah
    let [pos, len, nextSpan] = locateWord(targetS, targetA, qw.ayah_word)
    const faceTextsOf = () => (qw.qiraat || []).map(f => String(f.qiraa_text || '').trim()).filter(Boolean)
    // a row the source files under a verse beside its own
    if (pos > 0 && !hasWords(targetS, targetA, qw.ayah_word)) {
      const home = [1, -1, 2, -2].map(d => item.ayah + d).find(a => hasWords(targetS, a, qw.ayah_word))
      if (home) {
        targetA = home
        ;[pos, len, nextSpan] = locateWord(targetS, targetA, qw.ayah_word)
        relocatedNeighbor++
      } else if (norm(qw.ayah_word) === 'الم' && skel((surahVerses.get(targetS) || []).find(x => x.a === targetA)?.modernWords[0] || '') !== skel('الم')) {
        droppedCorrupted++ // «الم» of the surahs that begin with it, filed under other verses too
        reviewDropped.push({ at: `${item.surah}:${item.ayah}`, word: String(qw.ayah_word || '').trim(), faces: faceTextsOf() })
        continue
      }
    }
    // If not in s:a, check adjacent ayah (handles Kufi vs Madani 1-ayah numbering offset in upstream dump)
    if (pos === 0) {
      const nextHit = locateWord(targetS, targetA + 1, qw.ayah_word)
      if (nextHit[0] > 0) {
        targetA = targetA + 1
        ;[pos, len, nextSpan] = nextHit
        relocatedNeighbor++
      } else if (targetA > 1) {
        const prevHit = locateWord(targetS, targetA - 1, qw.ayah_word)
        if (prevHit[0] > 0) {
          targetA = targetA - 1
          ;[pos, len, nextSpan] = prevHit
          relocatedNeighbor++
        }
      }
    }
    if (targetA !== item.ayah) {
      reviewRelocated.push({ from: `${item.surah}:${item.ayah}`, to: `${targetS}:${targetA}`, word: String(qw.ayah_word || '').trim(), faces: faceTextsOf() })
    }
    if (pos === 0 && !belongsToVerseNeighborhood(targetS, targetA, qw.ayah_word)) {
      droppedCorrupted++
      reviewDropped.push({ at: `${item.surah}:${item.ayah}`, word: String(qw.ayah_word || '').trim(), faces: faceTextsOf() })
      continue
    }
    totalWords++
    if (pos > 0) matchedWords++
    // Each rawi's audio is his whole verse from one recorded mushaf, which follows one طريق only. A rawi listed
    // under two faces of this word (two طرق, e.g. صلة الميم and إسكانها for قالون) plays the same file for both,
    // so it can match only one of them: a face plays audio only from a rawi who is in no other face of the word.
    const rawiFaces = new Map()
    for (const f of qw.qiraat || []) for (const rw of f.rewayat || []) if (rw.rawi) rawiFaces.set(rw.rawi.id, (rawiFaces.get(rw.rawi.id) || 0) + 1)
    const faces = []
    for (const f of qw.qiraat || []) {
      const rIds = []
      let audio = ''
      let audioRawi = -1
      for (const rw of f.rewayat || []) {
        if (rw.rawi) rIds.push(getRawiIdx(rw.rawi))
        if (!audio && rw.audio && rw.rawi && rawiFaces.get(rw.rawi.id) === 1) {
          audio = rw.audio.startsWith(AUDIO_PREFIX) ? rw.audio.slice(AUDIO_PREFIX.length) : rw.audio
          audioRawi = getRawiIdx(rw.rawi)
        }
      }
      const text = String(f.qiraa_text || '').trim()
      if (!audio) facesWithoutAudio++
      // [text, rawis, audio (the verse, read by audioRawi's mushaf), audioRawi]
      if (text) faces.push(audio ? [text, rIds, audio, audioRawi] : [text, rIds])
    }
    if (faces.length) {
      const wText = String(qw.ayah_word || '').trim()
      const k = `${targetS}:${targetA}`
      if (!vMap[k]) vMap[k] = { w: [] }
      vMap[k].w.push([pos, len, wText, faces])
      // If cross-verse (Case B: end of s:a + start of s:a+1, e.g. "الرحيم مالك" 1:3 -> 1:4),
      // also attach to the start word(s) of s:a+1 so both verses are underlined and link to s:a+1's Tawjih!
      if (nextSpan && nextSpan > 0) {
        const kNext = `${targetS}:${targetA + 1}`
        if (!vMap[kNext]) vMap[kNext] = { w: [] }
        if (!vMap[kNext].w.some(e => e[0] === 1 && e[2] === wText)) {
          vMap[kNext].w.push([1, nextSpan, wText, faces])
        }
      }
    }
  }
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
// Classical book aliases (including exact titles and typos in book-99.json)
const EXTRA_SURAH_NAMES = {
  'فاتحه الكتاب': 1, 'الفاتحه': 1, 'ام القران': 1,
  'ال عمران': 3, 'براءه': 9, 'بني اسرائيل': 17, 'سبحان': 17,
  'المومنين': 23, 'مومنين': 23, 'المنافقين': 63,
  'المومن': 40, 'حم المومن': 40, 'حم المومن او سوره غافر': 40,
  'حم السجده': 41, 'حم السجده او فصلت': 41,
  'حم عسق الشوري': 42, 'حم عسق': 42,
  'القتال': 47, 'حجرات': 49, 'الرحمن عز وجل': 55,
  'النساء القصوي وهي سوره الطلاق': 65, 'النساء القصوي': 65,
  'ن': 68, 'الدهر': 76,
  'عم': 78, 'عم يتساءلون النبا': 78, 'عم يتساءلون': 78,
  'الانقطار': 82, 'انقطار': 82,
  'المطففين': 83,
  'انشقت الانشقاق': 84, 'انشقت': 84,
  'القيمه البينه': 98, 'القيمه': 98,
  'تبت': 111, 'تبت المسد': 111, 'المسد': 111, 'اللهب': 111,
  'الاخلاص': 112, 'قل هو الله احد': 112,
}
for (const [alias, id] of Object.entries(EXTRA_SURAH_NAMES)) surahNameToId.set(alias, id)

function detectSurahHeading(name) {
  // Strip any trailing {verse snippet} so "- سورة المؤمنين {والذين...}" is still detected
  const head = String(name || '').split('{')[0].trim()
  if (!head) return 0
  const cleaned = norm(head)
    .replace(/^سوره\s+/, '')
    .replace(/\s+(عليه|عليها)\s+السلام$/g, '')
    .replace(/\s+صلي\s+الله\s+عليه\s+وسلم$/g, '')
    .replace(/\s+عز\s+وجل$/g, '')
    .trim()
  if (!cleaned) return 0
  if (surahNameToId.has(cleaned)) return surahNameToId.get(cleaned)
  if (cleaned.startsWith('ال') && surahNameToId.has(cleaned.slice(2))) return surahNameToId.get(cleaned.slice(2))
  // Check if any token pair/word matches a known surah after "سورة"
  if (/^-\s*سورة|^سورة/.test(head)) {
    for (const part of cleaned.split(' ')) {
      if (part.length >= 3 && surahNameToId.has(part)) return surahNameToId.get(part)
    }
  }
  return 0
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

const tawjihVerses = new Set()
const attachTawjih = (k, html) => {
  const ti = addTawjih(html)
  if (!vMap[k]) vMap[k] = { w: [] }
  vMap[k].t = vMap[k].t || []
  if (!vMap[k].t.includes(ti)) vMap[k].t.push(ti)
  tawjihVerses.add(k)
}

// The book is filed by page: a page begins with the end of what the page before it says, and a verse quoted at the foot
// of a page has its commentary on the next one. So it is read as one text, cut at the headings of its surahs, and in each
// surah at the verses its table of contents (the chapters' names) lists, in their order.
const bare = x => x.replace(/[\u064B-\u065F\u0670]/g, '')
const bookText = (book.contents || []).map(c => cleanHtml(c.text)).filter(Boolean)
  .reduce((all, page) => all + (/^<span class="tafsir-q">|^[٠-٩]+ - |^سورة ن /.test(bare(page)) ? '<br />' : ' ') + page, '')
const surahTexts = new Map() // surah -> its part of the book
{
  const heads = []
  for (const line of bookText.matchAll(/(?<=^\s*|<br \/>)(?:(?!<br \/>)[\s\S])+/g)) {
    const t = bare(line[0].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    if (!/^(?:[٠-٩]+ - )?سورة /.test(t) || !(/^[٠-٩]/.test(t) || !heads.length || /^سورة ن /.test(t))) continue
    const id = detectSurahHeading(t.replace(/^[٠-٩]+ - /, '').split('﴿')[0])
    if (!id) throw new Error(`book-99: no surah known by the heading «${t.slice(0, 60)}»`)
    if (heads.length && id <= heads.at(-1).id) throw new Error(`book-99: surah ${id} after ${heads.at(-1).id}`)
    heads.push({ id, at: line.index })
  }
  heads.forEach((h, i) => surahTexts.set(h.id, bookText.slice(h.at, heads[i + 1]?.at)))
  // An-Nisa has no heading: it begins at the first quotation that is of it and not of the surah before
  const has = (s, q) => surahVerses.get(s).some(v => skel(v.modern).includes(skel(q)))
  const three = surahTexts.get(3)
  const first = [...three.matchAll(/<br \/>\s*<span class="tafsir-q">([^<]+)<\/span>/g)].find(m => skel(norm(m[1])).length >= 8 && has(4, norm(m[1])) && !has(3, norm(m[1])))
  if (!first) throw new Error('book-99: where An-Nisa begins was not found')
  surahTexts.set(3, three.slice(0, first.index))
  surahTexts.set(4, three.slice(first.index))
}
// the verses the table of contents lists, by surah
const listed = new Map()
{
  let cur = 0
  for (const ch of book.chapters || []) {
    const name = String(ch.name || '').trim()
    cur = (/أسورة/.test(name) ? 0 : detectSurahHeading(name)) || cur
    // a surah the names leave out (62 and 63, 86 and 87 share a page) is found by its heading in the text
    if (cur) listed.set(cur, [...(listed.get(cur) || []), ...[...name.matchAll(/\{([^}]+)\}/g)].map(m => m[1])])
  }
}

// The verses a quotation is of: the one whose number the book gives after it, else the first that has it from where the
// book has come to; and those beside it, when the quotation runs over them
const versesOfQuote = (surahId, quote, numbers, last) => {
  const svs = surahVerses.get(surahId) || []
  const q = norm(quote), qs = q.split(' ').map(skel).filter(w => w.length >= 2)
  if (q.length < 2) return []
  const sks = v => v.modernWords.map(skel).filter(w => w.length >= 2)
  const run = v => { // the longest run of the quotation's words that the verse has
    const ws = sks(v)
    let best = 0
    for (let i = 0; i < qs.length; i++) for (let j = 0; j < ws.length; j++) {
      let n = 0
      while (i + n < qs.length && ws[j + n] === qs[i + n]) n++
      if (n > best) best = n
    }
    return best
  }
  const score = v => qs.length ? qs.filter(w => sks(v).includes(w)).length / qs.length : 0
  const pick = list => list.find(v => numbers.includes(v.a)) || list.find(v => v.a >= last) || list[0]
  let main = pick(svs.filter(v => ` ${v.modern} `.includes(` ${q} `))) || pick(svs.filter(v => v.modern.includes(q) || v.uthmani.includes(q)))
    || (skel(q).length >= 4 && pick(svs.filter(v => skel(v.modern).includes(skel(q)))))
  if (!main) main = svs.find(v => numbers.includes(v.a) && skel(q).length >= 2 && skel(v.modern).replace(/ /g, '').includes(skel(q).replace(/ /g, '')))
  // «يا ويلتى» is one word in the mushaf, and its last letter another
  if (!main && q.length >= 6) main = svs.find(v => numbers.includes(v.a) && skel(v.modern).replace(/ /g, '').includes(skel(q).replace(/ /g, '').slice(0, -1)))
  if (!main) {
    const top = Math.max(0, ...svs.map(score))
    main = top >= 0.5 ? pick(svs.filter(v => score(v) === top)) : svs.find(v => numbers.includes(v.a) && score(v) > 0)
  }
  if (!main) return []
  const beside = svs.filter(v => v !== main && Math.abs(v.a - main.a) <= 3 && (run(v) >= 4 || run(v) === sks(v).length && run(v) >= 2) && !` ${main.modern} `.includes(` ${q} `))
  // «٧١ و ٧٣», «٢٠ - ١٧»: every one of them that has words of the quotation
  const said = numbers.length > 1 ? svs.filter(v => v.a >= Math.min(...numbers) && v.a <= Math.max(...numbers) && Math.max(...numbers) - Math.min(...numbers) <= 6 && run(v) >= 2) : []
  return [...new Set([main.a, ...beside.map(v => v.a), ...said.map(v => v.a)])]
}

let matchedChapters = 0
let totalNonEmptyChapters = 0
for (const [surahId, text] of surahTexts) {
  const spans = [...text.matchAll(/<span class="tafsir-q">([^<]+)<\/span>\s*([٠-٩]+(?:\s*(?:و|-|،)\s*[٠-٩]+)*)?/g)].map(m => ({
    at: m.index, end: m.index + m[0].length, quote: m[1], key: norm(m[1]), numbers: (arDigits(m[2] || '').match(/\d+/g) || []).map(Number),
    first: /(?:^|<br \/>)\s*$/.test(text.slice(0, m.index)),
  }))
  // a quotation brought as a proof, not as the verse being explained
  const proof = s => /(?:قول|قال|نحو|مثل|تعالى|وجل|حجت|كما|عليهم|إلا)[^\s<]*(?:\s+(?:قبل|بعد|هذه|ذلك|عز|جل|أيضا)[^\s<]*)*\s*$/.test(bare(text.slice(Math.max(0, s.at - 40), s.at)))
  const heads = []
  let from = 0
  for (const name of listed.get(surahId === 4 ? 3 : surahId) || []) {
    const key = norm(name)
    let i = spans.findIndex((s, j) => j >= from && s.key === key && !proof(s))
    if (i < 0) i = spans.findIndex((s, j) => j >= from && s.key.length > 8 && (s.key.startsWith(key) || key.startsWith(s.key)))
    if (i < 0) { if (surahId !== 3 && surahId !== 4) console.log(`  [not found] ${surahId} ${name}`); continue }
    heads.push(spans[i])
    from = i + 1
  }
  // and those the names leave out: the first of a surah; a quotation that begins a line, when the line ends after it (and
  // after others beside it) or goes on with who read it so («قرأ نافع …»); and one inside a line with its number, when what
  // follows is «قرأ …» and it is not brought as a proof («وحجتهم قوله ﴿…﴾ ٢٨»)
  const opens = (s, i) => {
    let j = i
    while (spans[j + 1] && !text.slice(spans[j].end, spans[j + 1].at).trim()) j++
    const after = bare(text.slice(spans[j].end, spans[j].end + 60))
    if (!s.first) return s.numbers.length > 0 && !proof(s) && /^[\s٠-٩.،-]*(?:[ء-ي](?=[\s<])\s*)?(?:<br \/>\s*)?(?:و?قر[أا]|قد ذكر)/.test(after)
    return (/^\s*(?:<br \/>|$)/.test(after) || /^[\s٠-٩.،-]*(?:[ء-ي] )?(?:<br \/>\s*)?و?(?:قر[أا]|روي|روى|قد ذكر)/.test(after))
  }
  spans.forEach((s, i) => { if (!heads.includes(s) && (i === 0 || opens(s, i))) heads.push(s) })
  heads.sort((a, b) => a.at - b.at)
  // and one inside a line, whose verse stands in its place between the two around it («﴿وإذا لا يلبثون …﴾ قرأ نافع»)
  for (const s of spans) {
    if (heads.includes(s) || proof(s) || s.key.split(' ').length < 4 || !/^\s*(?:<br \/>\s*)?قر[أا]/.test(bare(text.slice(s.end, s.end + 40)))) continue
    const verseOf = h => h && versesOfQuote(surahId, h.quote, h.numbers, 1)[0]
    const [prev, next] = [heads.filter(h => h.at < s.at).at(-1), heads.find(h => h.at > s.at)].map(verseOf)
    const v = verseOf(s)
    if (v && prev && v > prev && v < (next || 999)) { heads.push(s); heads.sort((a, b) => a.at - b.at) }
  }

  // a quotation with nothing said of it goes with the one after it
  let group = [], start = 0, last = 1
  heads.forEach((h, i) => {
    if (!group.length) start = h.at
    group.push(h)
    const end = heads[i + 1]?.at ?? text.length
    const said = norm(text.slice(h.end, end).replace(/<span class="tafsir-q">[^<]*<\/span>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/[^\u0621-\u064A]/g, '')
    if (said.length < 12 && i + 1 < heads.length) return
    const html = text.slice(start, end).replace(/^(?:<br \/>\s*)+|(?:\s*<br \/>)+\s*$/g, '').trim()
    const numbers = group.flatMap(g => g.numbers)
    totalNonEmptyChapters++
    const found = new Set()
    for (const g of group) for (const a of versesOfQuote(surahId, g.quote, g.numbers.length ? g.numbers : numbers, last)) found.add(a)
    if (found.size) { matchedChapters++; last = Math.min(...found) } else console.log(`  [no verse] ${surahId} ${group.map(g => g.quote).join(' ')}`)
    for (const a of found) attachTawjih(`${surahId}:${a}`, closeStrong(html))
    group = []
  })
}

// ---- 3. Parse book-453.json (شرح طيبة النشر — أبو القاسم النويري ت 857هـ) ----
// Strictly strips all editor additions (مقدمات التحقيق, foot-notes divs, _________ footnote tails, (١) footnote markers)
// while preserving [...] manuscript variants from Al-Nuwayri's own text.
function cleanNuwayri(html) {
  if (!html) return ''
  let s = String(html).replace(/\r/g, '')
  // 1. Strip editor footnote blocks (<div class="foot-notes">...</div> and any unclosed tail)
  s = s.replace(/<div[^>]*class=["'][^"']*foot-notes[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, '')
  s = s.replace(/<div[^>]*class=["'][^"']*foot-notes[^"']*["'][^>]*>[\s\S]*$/gi, '')
  // 2. Strip everything after the horizontal underscore footnote separator (____+)
  const uIdx = s.search(/_{4,}/)
  if (uIdx >= 0) s = s.slice(0, uIdx)
  // 3. Strip editor page/part markers and red page-number spans
  s = s.replace(/<span[^>]*class=["'][^"']*text-danger[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, '')
  s = s.replace(/^\s*الجزء\s+(?:الأول|الثاني|الثالث|الرابع)\s*/g, '')
  // 4. Convert poem tables into clean semantic poem lines
  s = s.replace(/<table[^>]*class=["'][^"']*poem[^"']*["'][^>]*>([\s\S]*?)<\/table>/gi, (_, inner) => {
    const rows = [...inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(r => {
      const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => c[1].replace(/<[^>]+>/g, '').trim()).filter(Boolean)
      return cells.join('  ···  ')
    }).filter(Boolean)
    return rows.length ? `<div class="poem">${rows.join('<br />')}</div>` : ''
  })
  // 5. Remove Arabic/Western parenthesized footnote markers like (١), (١٢), (3) — keep [...] untouched!
  s = s.replace(/\s*\(\s*[٠-٩0-9]+\s*\)/g, '')
  // 6. Sanitize HTML tags
  s = s
    .replace(/\n/g, ' ')
    .replace(/<span[^>]*class=["'][^"']*book-ayah[^"']*["'][^>]*>/gi, '<span class="tafsir-q">')
    .replace(/<(?!\/?(?:br|strong|b|span|p|div|h3)\b)[^>]*>/gi, '')
    .replace(/<span(?! class="tafsir-q")[^>]*>/gi, '<span>')
    .replace(/<div(?! class="poem")[^>]*>/gi, '<div>')
    .replace(/<p[^>]*>/gi, '<p>')
    .replace(/<h3[^>]*>/gi, '<h3>')
    .replace(/(<br\s*\/?>\s*){3,}/gi, '<br /><br />')
    .replace(/\s{2,}/g, ' ')
    .replace(/^(?:<br\s*\/?>\s*)+|(?:<br\s*\/?>\s*)+$/gi, '')
    .trim()
  return closeStrong(s)
}

const USUL_SLUGS = {
  360327: 'muqaddimah',
  360345: 'mutawatir',
  360346: 'shawadh',
  360347: 'salah-biha',
  360407: 'makharij',
  360451: 'istiadha',
  360462: 'basmalah',
  360470: 'fatiha-usul',
  360492: 'idgham-kabir',
  360530: 'ha-kinayah',
  360543: 'madd',
  360563: 'hamzatayn-1',
  360583: 'hamzatayn-2',
  360589: 'hamz-mufrad',
  360616: 'naql',
  360626: 'sakt',
  360633: 'waqf-hamza',
  360657: 'idgham-saghir',
  360673: 'huruf-qarubat',
  360682: 'nun-sakinah',
  360689: 'imalah',
  360742: 'imalah-ha',
  360743: 'raa',
  360744: 'lam',
  360745: 'waqf-awakhir',
  360746: 'waqf-marsum',
  360747: 'yaat-idafah',
  360748: 'yaat-zawaid',
  360749: 'ifrad-jam',
  360865: 'takbir',
}

const nuwayriTexts = []
const nuwayriIdx = new Map()
const addNuwayri = html => {
  if (nuwayriIdx.has(html)) return nuwayriIdx.get(html)
  const i = nuwayriTexts.length
  nuwayriTexts.push(html)
  nuwayriIdx.set(html, i)
  return i
}
const nuwayriVerses = new Set()
const attachNuwayri = (surahId, ayahNum, html) => {
  const svs = surahVerses.get(surahId) || []
  if (ayahNum < 1 || ayahNum > svs.length) return false
  const ni = addNuwayri(html)
  const k = `${surahId}:${ayahNum}`
  if (!vMap[k]) vMap[k] = { w: [] }
  vMap[k].n = vMap[k].n || []
  if (!vMap[k].n.includes(ni)) vMap[k].n.push(ni)
  nuwayriVerses.add(k)
  return true
}

const usulChapters = []
let nuwayriFarshSectionsTotal = 0
let nuwayriFarshSectionsMatched = 0
const reviewNuwayriUnplaced = [] // Farsh sections that name no verse with a reading in it

if (nuwayriPath && fs.existsSync(nuwayriPath)) {
  const book453 = JSON.parse(fs.readFileSync(nuwayriPath, 'utf8'))
  const byChap453 = new Map()
  for (const c of book453.contents || []) {
    const cleaned = cleanNuwayri(c.text)
    if (!cleaned) continue
    const arr = byChap453.get(c.chapter_id) || []
    arr.push(cleaned)
    byChap453.set(c.chapter_id, arr)
  }

  // Helper to collect all descendant chapter entries (skipping مقدمات التحقيق 360310 completely)
  const collectSections = (ch, out = []) => {
    const blocks = byChap453.get(ch.id) || []
    if (blocks.length) {
      out.push({ title: String(ch.name || '').trim(), html: blocks.join('<br /><br />') })
    }
    for (const child of ch.children || []) collectSections(child, out)
    return out
  }

  // A. Extract all Usul chapters -> backend/app/data/usul.json
  for (const ch of book453.chapters || []) {
    if (ch.id === 360310 || ch.id === 360750) continue // skip مقدمات التحقيق & باب فرش الحروف
    const slug = USUL_SLUGS[ch.id] || `ch-${ch.id}`
    const sections = collectSections(ch, [])
    if (!sections.length) continue
    const firstPlain = sections[0].html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    usulChapters.push({
      id: slug,
      bookChapterId: ch.id,
      title: String(ch.name || '').trim(),
      summary: firstPlain.slice(0, 140) + (firstPlain.length > 140 ? '…' : ''),
      sections,
    })
  }

  // Helper: map any surah name (from [Surah: Ayah] or chapter title) -> surahId
  const resolveSurahName = raw => {
    const id = detectSurahHeading(raw)
    if (id) return id
    const n = norm(raw).replace(/^سوره\s+/, '').trim()
    if (surahNameToId.has(n)) return surahNameToId.get(n)
    if (n.startsWith('ال') && surahNameToId.has(n.slice(2))) return surahNameToId.get(n.slice(2))
    return 0
  }

  // B. The Farsh: Al-Fatiha (360470), then باب فرش الحروف (360750 for Al-Baqarah, its children for surahs 3..114)
  // The pages of the print don't end where a surah ends, and each page is filed whole under one surah: the end of a
  // surah's last text stood under the next one, and the short surahs under the first of their page. So the pages are
  // read as one text, and a surah begins at its own heading in it («سورة النمل مكية …»).
  const HEADING_ALSO = { 70: ['سال'], 83: ['التطفيف'] }
  const surahsInText = text => {
    const starts = [{ surah: 2, at: 0 }]
    let next = 3
    for (const line of text.matchAll(/(?<=^|<br \/>)(?:(?!<br \/>)[\s\S])+/g)) {
      const t = norm(line[0].replace(/<[^>]+>/g, ' ').replace(/[[\]«»]/g, ' ')).replace(/\s+/g, ' ').trim()
      if (next > 114 || !/^(?:و?من )?سوره /.test(t)) continue
      const names = [...surahNameToId].filter(([, id]) => id === next).map(([n]) => n).concat(HEADING_ALSO[next] || [])
      if (names.some(n => ` ${t.slice(0, 90)} `.includes(` ${n} `))) starts.push({ surah: next++, at: line.index })
    }
    if (next !== 115) throw new Error(`book-453: no heading found for surah ${next}`)
    return starts.map((s, i) => ({ surah: s.surah, html: text.slice(s.at, starts[i + 1]?.at) }))
  }

  // Which verse is a number of the book of? «[النور: ٣٣]» says it; «[الآية: ٣٣]» and «[٣٣]» are of the surah named
  // just before («بالأحزاب [الآية: ٣٣]», «وفى الأنعام [١٤٠]»), else of the surah the text is in. A number that does not
  // name its surah counts only where the word before it has a reading in that verse, as the surah may be named further off.
  const THIS_SURAH = /^(?:الايه|ايه|الايتان|الايتين|الايات)$/
  const surahNamedLast = words => {
    for (let k = Math.min(3, words.length); k > 0; k--) {
      const t = words.slice(-k).join(' ')
      const plainName = t.replace(/^(?:و?في|و?من|اول|اخر|سوره) /, '').replace(/^و(?=ال)/, '')
      const id = surahNameToId.get(plainName) || (t.startsWith('و') && surahNameToId.get(t.slice(1)))
      if (id) return { id, sure: plainName !== t && !t.startsWith('و') }
      const b = t.match(/^و?ب(.{2,})$/)
      const bid = b && (surahNameToId.get(b[1]) || surahNameToId.get('ال' + b[1]))
      if (bid) return { id: bid, sure: true }
    }
    return null
  }
  const hasReading = (surahId, a, words) => (vMap[`${surahId}:${a}`]?.w || []).some(w =>
    [w[2], ...w[3].flatMap(f => [...f[0].matchAll(/\(([^)]+)\)/g)].map(m => m[1]))].some(c => norm(c).split(' ').some(y =>
      words.some(b => {
        if (y.length >= 2 && (y === b || y === b.slice(1) || b === y.slice(1))) return true
        const [p, q] = [skel(y), skel(b)]
        return p.length >= 3 && q.length >= 3 && (p === q || p.endsWith(q) || q.endsWith(p))
      }))))
  const inVerse = (surahId, a, word) => surahVerses.get(surahId)?.find(v => v.a === a)?.modernWords.some(y => y === word || (skel(word).length >= 2 && skel(y) === skel(word)))
  // the words quoted before a number: the last three, or as many as run on in that verse («وما كنت متخذ المضلين عضدا
  // [٥١]») and the one before them, which may be written as another reading has it
  const quoteBefore = (surahId, a, words) => {
    let n = 0
    while (n < words.length && inVerse(surahId, a, words[words.length - 1 - n])) n++
    return words.slice(-Math.max(3, n + 1))
  }
  const versesOfText = (html, surahId, from = 0) => {
    const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    const own = new Set(), others = new Set(), quoted = new Set()
    for (const m of plain.matchAll(/\[(?:([^\]\[:٠-٩0-9]{1,30}):)?\s*([٠-٩0-9]+(?:\s*[-–،,و\s]+\s*[٠-٩0-9]+)*)\s*\]/g)) {
      if (m.index < from) continue
      const before = norm(plain.slice(Math.max(0, m.index - 70), m.index).replace(/^[\s\S]*[٠-٩]\s*\]/, ' ').replace(/^\S+/, ' ')).split(' ').filter(Boolean)
      const label = m[1] ? norm(m[1]) : ''
      let named = label && !THIS_SURAH.test(label) ? resolveSurahName(m[1]) : 0
      if (label && !THIS_SURAH.test(label) && !named) continue
      if (before.at(-1) === 'هنا' && !named) { named = surahId; before.pop() }
      const last = named ? null : surahNamedLast(before)
      for (const part of arDigits(m[2]).split(/[،,و]+/)) {
        const [lo, hi = lo] = part.split(/[-–]/).map(x => Number(x.trim()))
        for (let a = lo; a <= (hi - lo <= 5 ? hi : lo); a++) {
          const here = !named && !last?.sure && hasReading(surahId, a, quoteBefore(surahId, a, before))
          const s = named || (here ? surahId : last?.id) || surahId
          if (!(a >= 1 && a <= (surahVerses.get(s)?.length || 0))) continue
          if (s === surahId ? named || here || (last && hasReading(s, a, before.slice(-9))) : hasReading(s, a, before.slice(named ? -4 : -9)) || (named && before.slice(-1).some(w => skel(w).length >= 4 && inVerse(s, a, w)))) (s === surahId ? own : others).add(`${s}:${a}`)
          else if (s === surahId && !from && before.slice(-3).some(b => skel(b).length >= 2 && inVerse(s, a, b))) quoted.add(`${s}:${a}`)
        }
      }
    }
    // «خطوات حيث وقع», «لا خوف عليهم حيث وقع»: the words wherever they come in the surah
    for (const m of plain.slice(from).matchAll(/(\S+) (\S+) (?:حيث|كيف) (?:وقع|أتى|جاء)/g)) {
      const [p, w] = [skel(norm(m[1])), skel(norm(m[2]))]
      if (w.length < 3) continue
      const at = (surahVerses.get(surahId) || []).map(v => ({ a: v.a, ws: v.modernWords.map(skel) })).filter(v => v.ws.includes(w))
      const both = at.filter(v => v.ws.some((x, i) => x === w && v.ws[i - 1] === p))
      for (const v of both.length ? both : at) if (hasReading(surahId, v.a, [norm(m[2])])) own.add(`${surahId}:${v.a}`)
    }
    // a text that names no verse of its own surah is about the others it names (the rules gathered in Al-Baqarah), or on a
    // word our list of readings does not have (113:4)
    return [...(own.size ? own : quoted.size ? quoted : others)]
  }

  // The verses of a surah with a reading in one of these words, for what the book says with no number. The word is the
  // verse's own, or as another reading has it («(سِرَاط) بالسين», «السراط (بالسين)», «عليهُمْ»), and not of the verse after
  // it («الرحيم مالك» read as one)
  const spelt = reading => reading.startsWith('(') ? [...reading.matchAll(/\(([^)]+)\)/g)].map(m => m[1]) : [reading.split('(')[0]].filter(t => t.trim().split(/\s+/).length <= 2)
  const versesByWords = (surahId, words) => (surahVerses.get(surahId) || []).map(v => v.a)
    .filter(a => words.some(w => skel(w).length >= 3 && (vMap[`${surahId}:${a}`]?.w || []).some(x =>
      [...(inVerse(surahId, a, w) ? [x[2]] : []), ...(inVerse(surahId, a + 1, w) ? [] : x[3].flatMap(f => spelt(f[0])))]
        .some(c => norm(c).split(' ').some(y => y === w || skel(y) === skel(w))))))
    .map(a => `${surahId}:${a}`)
  const wordsOf = t => norm(t.replace(/<[^>]+>/g, ' ').replace(/\([^)]*\)|[[\]«»،.:؛]/g, ' ')).split(' ').filter(Boolean)
  const versesWithoutNumber = (sec, surahId, opening, previous) => {
    const plain = sec.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    // «تتمة: تقدم كفوا»; an opening that names no reading (where the surah came down, its count of verses) is on the
    // surah itself, and stands at its first verse
    if (opening) {
      const found = versesByWords(surahId, [...plain.matchAll(/تقدم ([^\s.<]+)/g)].flatMap(m => wordsOf(m[1])))
      return found.length ? found : [`${surahId}:1`]
    }
    // «ميم الجمع»: the words of the surah that end in it and have a reading
    if (/ميم الجمع/.test(plain)) return versesByWords(surahId, surahVerses.get(surahId).flatMap(v => v.modernWords.filter(w => /(?:هم|كم)$/.test(w))))
    // «قرأ ذو راء (رغد) آخر المتلو»: the end of the poem verse before it, and of its last word
    if (/المتلو/.test(plain) && previous) {
      const poem = wordsOf(previous.replace(/<[^>]+>/g, ' ').split(/ش\s*:/)[0])
      for (let i = poem.length - 1; i >= 0; i--) {
        const found = versesByWords(surahId, [poem[i]])
        if (found.length) return found
      }
    }
    return []
  }

  // Each poem verse («ص:») and its commentary is a text
  const processFarshSurah = (surahId, html) => {
    const parts = []
    for (const p of html.split(/(?=<strong>\s*ص:\s*<\/strong>)/g).map(x => x.trim()).filter(x => x.length >= 30)) {
      // the poem alone, its commentary being with the poem verse after it
      const poemOnly = parts.length && /^<strong>\s*ص:/.test(parts.at(-1)) && parts.at(-1).length < 400 && !/ش:|أى:/.test(parts.at(-1))
      if (poemOnly) parts.push(`${parts.pop()}<br />${p}`)
      else parts.push(p)
    }
    for (const [i, sec] of parts.entries()) {
      // what stands before the first poem verse of a surah: where it came down and how many verses it has, and only
      // then, if at all, words on its readings
      const opening = !/^<strong>\s*ص:/.test(sec)
      const from = opening ? sec.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').search(/تتمة|تقدم|ص\s*[:.]|قرأ|من الزوائد|من ياءات/) : 0
      nuwayriFarshSectionsTotal++
      let verses = from < 0 ? [] : versesOfText(sec, surahId, from)
      // the texts of Al-Fatiha name its words («عليهم», «السراط») with no number
      if (surahId === 1 && !opening) verses = [...new Set([...verses, ...versesByWords(1, wordsOf(sec))])]
      if (!verses.length) verses = versesWithoutNumber(sec, surahId, opening, parts[i - 1])
      if (verses.length) {
        nuwayriFarshSectionsMatched++
        for (const k of verses) attachNuwayri(...k.split(':').map(Number), sec)
      } else {
        reviewNuwayriUnplaced.push({ surah: surahId, text: sec.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400) })
      }
    }
  }

  const fatihaCh = (book453.chapters || []).find(c => c.id === 360470)
  if (fatihaCh) processFarshSurah(1, collectSections(fatihaCh, []).map(s => s.html).join('<br /><br />'))

  const farshRoot = (book453.chapters || []).find(c => c.id === 360750)
  if (farshRoot) for (const { surah, html } of surahsInText(collectSections(farshRoot, []).map(s => s.html).join('<br /><br />'))) processFarshSurah(surah, html)
}

// ---- 4. No automatic Usul links ----
// The books' Usul chapters state each rule once and don't list the words it covers, so a word is never linked
// to one here: a link would be our guess from the face text, not something the book says. The chapters are
// shown as they are on the Usul page.

// ---- 5. Which words each tawjih text is about ----
// The books are attached per verse. For each text, list the indexes of the verse's words it names (by the word
// itself or one of its readings), so the app shows it as that word's tawjih only when the text really names it.
function mentionedWords(html, words) {
  // A text opens by quoting its verse(s), so only look where a word is actually discussed:
  // the words right after «قرأ» (who read it how), and the words right before a verse reference like «[٤]».
  const plain = html.replace(/<[^>]+>/g, ' ').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '').replace(/\s+/g, ' ')
  const spots = []
  // …up to where the author starts quoting another verse as evidence («وفي التنزيل يصدر الناس»)
  const cite = /وفي التنزيل|قال الله|قوله تعالى|كقوله|ومنه قوله|ومثله/
  for (const m of plain.matchAll(/قر[أاءإ]/g)) {
    const spot = plain.slice(m.index, m.index + 120)
    const c = spot.slice(3).search(cite)
    spots.push(c >= 0 ? spot.slice(0, c + 3) : spot)
  }
  for (const m of plain.matchAll(/\[[^\]]{0,20}[0-9٠-٩]+\]/g)) spots.push(plain.slice(Math.max(0, m.index - 45), m.index))
  const zone = skel(spots.join(' '))
  const hit = []
  words.forEach((w, i) => {
    const cands = [w[2], ...w[3].flatMap(f => [...f[0].matchAll(/\(([^)]+)\)/g)].map(m => m[1]))]
    const parts = cands.flatMap(c => norm(c).split(' ').map(skel)).filter(x => x.length >= 3)
    if (parts.some(x => zone.includes(x))) hit.push(i)
  })
  return hit
}
let textsNamingWord = 0
let textsTotal = 0
for (const entry of Object.values(vMap)) {
  if (!entry.w?.length) continue
  if (entry.t?.length) entry.tm = entry.t.map(ti => mentionedWords(tawjihTexts[ti], entry.w))
  if (entry.n?.length) entry.nm = entry.n.map(ni => mentionedWords(nuwayriTexts[ni], entry.w))
  for (const m of [...(entry.tm || []), ...(entry.nm || [])]) { textsTotal++; if (m.length) textsNamingWord++ }
}

const SOURCES = [
  {
    id: 99,
    name: 'حجة القراءات',
    author: 'أبو زرعة عبد الرحمن بن محمد بن زنجلة (ت نحو 403هـ)',
    edition: 'تحقيق سعيد الأفغاني — مؤسسة الرسالة',
  },
  ...(nuwayriPath ? [{
    id: 453,
    name: 'شرح طيبة النشر في القراءات العشر',
    author: 'أبو القاسم محمد بن محمد بن محمد النويري (ت 857هـ)',
    edition: 'دار الكتب العلمية 1423هـ — متن النويري فقط (حُذفت مقدمات التحقيق وهوامش المحقق بالكامل)',
  }] : []),
]

fillRawis(vMap, rawis)
const outPath = path.join(root, 'backend/app/data/qiraat.json')
fs.writeFileSync(
  outPath,
  JSON.stringify({
    source: 'الموسوعة القرآنية (quranpedia.net)',
    quranpedia_dump_version: '2026-12-12',
    tawjihBook: 'حجة القراءات — أبو زرعة ابن زنجلة',
    nuwayriBook: 'شرح طيبة النشر — أبو القاسم النويري (ت 857هـ)',
    sources: SOURCES,
    audioBase: AUDIO_PREFIX,
    rawis,
    tawjih: tawjihTexts,
    nuwayri: nuwayriTexts,
    v: vMap,
  }),
  'utf8',
)

if (usulChapters.length) {
  const usulOutPath = path.join(root, 'backend/app/data/usul.json')
  fs.writeFileSync(
    usulOutPath,
    JSON.stringify({
      quranpedia_dump_version: '2026-12-12',
      source: SOURCES[SOURCES.length - 1],
      chapters: usulChapters,
    }),
    'utf8',
  )
  const usulKB = Math.round(fs.statSync(usulOutPath).size / 1024)
  console.log(`Built ${usulOutPath} (${usulKB} KB, ${usulChapters.length} Usul chapters)`)
}

// Coverage summary: before (Ibn Zanjala only) vs after (Ibn Zanjala + Al-Nuwayri), including Abu Ja'far / Ya'qub / Khalaf
const THREE_IMAMS_RE = /أبو جعفر|يعقوب|خلف العاشر|ابن وردان|ابن جماز|رويس|روح|إسحاق|إدريس/
const qiraatKeys = Object.keys(vMap).filter(k => vMap[k].w?.length)
const beforeTawjih = qiraatKeys.filter(k => vMap[k].t?.length).length
const afterTawjih = qiraatKeys.filter(k => vMap[k].t?.length || vMap[k].n?.length).length
const threeKeys = qiraatKeys.filter(k =>
  vMap[k].w.some(w => w[3].some(f => f[1].some(rid => THREE_IMAMS_RE.test((rawis[rid] || []).join(' ')))))
)
const threeBefore = threeKeys.filter(k => vMap[k].t?.length).length
const threeAfter = threeKeys.filter(k => vMap[k].t?.length || vMap[k].n?.length).length

fs.writeFileSync(path.join(root, 'scripts/qiraat-review.json'),
  JSON.stringify({ note: 'Rows the build dropped (word not found in its verse or the next/previous one) or moved to a neighbouring verse. Check each by hand; put real fixes in the script.', dropped: reviewDropped, relocated: reviewRelocated, nuwayriUnplaced: reviewNuwayriUnplaced }, null, 1))
console.log(`Review list: ${reviewDropped.length} dropped, ${reviewRelocated.length} relocated, ${reviewNuwayriUnplaced.length} Nuwayri sections unplaced -> scripts/qiraat-review.json`)
console.log(`Faces without audio (every rawi also in another face): ${facesWithoutAudio}`)
console.log(`Tawjih texts that name one of their verse's words: ${textsNamingWord}/${textsTotal}`)
const sizeKB = Math.round(fs.statSync(outPath).size / 1024)
console.log(`Built ${outPath} (${sizeKB} KB)`)
console.log(`Rawis: ${rawis.length}`)
console.log(`Dropped corrupted upstream rows (not in verse neighborhood): ${droppedCorrupted}`)
console.log(`Qiraat words matched to exact position: ${matchedWords}/${totalWords} (${((matchedWords / totalWords) * 100).toFixed(2)}%)`)
console.log(`Hujjat al-Qira'at non-empty chapters matched: ${matchedChapters}/${totalNonEmptyChapters} (${((matchedChapters / totalNonEmptyChapters) * 100).toFixed(2)}%), unique verses: ${tawjihVerses.size}`)
console.log(`Nuwayri Farsh sections matched: ${nuwayriFarshSectionsMatched}/${nuwayriFarshSectionsTotal} (${nuwayriFarshSectionsTotal ? ((nuwayriFarshSectionsMatched / nuwayriFarshSectionsTotal) * 100).toFixed(1) : 0}%), unique verses: ${nuwayriVerses.size}`)
console.log(`Coverage on Qira'at verses (${qiraatKeys.length} total): BEFORE=${beforeTawjih} (${((beforeTawjih / qiraatKeys.length) * 100).toFixed(1)}%) -> AFTER=${afterTawjih} (${((afterTawjih / qiraatKeys.length) * 100).toFixed(1)}%)`)
console.log(`Abu Ja'far / Ya'qub / Khalaf verses (${threeKeys.length} total): BEFORE=${threeBefore} (${((threeBefore / threeKeys.length) * 100).toFixed(1)}%) -> AFTER=${threeAfter} (${((threeAfter / threeKeys.length) * 100).toFixed(1)}%)`)
