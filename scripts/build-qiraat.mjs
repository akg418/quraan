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
    // 4. Single-word substring fallback
    for (let i = 0; i < arr.length; i++) {
      if (needle[0].length >= 3 && arr[i].length >= 3) {
        if (arr[i].includes(needle[0]) || needle[0].includes(arr[i])) {
          return [i + 1, Math.min(needle.length, arr.length - i)]
        }
      }
    }
    return null
  }

  // Prefer ws (pages.json) so pos aligns 1:1 with runtime w.p; fall back to mws (clamped to ws.length)
  const hit = tryExact(ws) || tryExact(mws) || trySkeleton(ws) || trySkeleton(mws)
  if (hit) {
    if (ws.length && hit[0] > ws.length) return [ws.length, 1]
    return hit
  }

  // 5. Handle "_" multi-spot notation (e.g. "التوراة _ بالتوراة" in 3:93)
  if (String(ayahWord || '').includes('_')) {
    const firstPart = String(ayahWord).split('_')[0].trim()
    if (firstPart) {
      const sub = locateWord(s, a, firstPart)
      if (sub[0] > 0) return sub
    }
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
      let sufOk = sufIsBasmala
      if (!sufOk) {
        for (let sw = 1; sw <= Math.min(suf.length, nextSkels.length); sw++) {
          const head = nextSkels.slice(0, sw).join('')
          if (head === sufJoined || levenshtein(head, sufJoined) <= 1) { sufOk = true; break }
        }
      }
      if (sufOk) return [ws.length - preW + 1, preW]
    }
  }

  return [0, 0]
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
let relocatedNeighbor = 0

for (const item of qRaw.data) {
  for (const qw of item.qiraat || []) {
    let targetS = item.surah
    let targetA = item.ayah
    let [pos, len] = locateWord(targetS, targetA, qw.ayah_word)
    // If not in s:a, check adjacent ayah (handles Kufi vs Madani 1-ayah numbering offset in upstream dump)
    if (pos === 0) {
      const nextHit = locateWord(targetS, targetA + 1, qw.ayah_word)
      if (nextHit[0] > 0) {
        targetA = targetA + 1
        ;[pos, len] = nextHit
        relocatedNeighbor++
      } else if (targetA > 1) {
        const prevHit = locateWord(targetS, targetA - 1, qw.ayah_word)
        if (prevHit[0] > 0) {
          targetA = targetA - 1
          ;[pos, len] = prevHit
          relocatedNeighbor++
        }
      }
    }
    if (pos === 0 && !belongsToVerseNeighborhood(targetS, targetA, qw.ayah_word)) {
      droppedCorrupted++
      continue
    }
    totalWords++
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
    if (faces.length) {
      const k = `${targetS}:${targetA}`
      if (!vMap[k]) vMap[k] = { w: [] }
      vMap[k].w.push([pos, len, String(qw.ayah_word || '').trim(), faces])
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
  'المومنين': 23, 'مومنين': 23,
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
  if (q.length < 3) return []

  // Exact substring match first
  for (const v of svs) {
    if (v.modern.includes(q) || v.uthmani.includes(q)) return [v.a]
  }

  // Consonant-skeleton substring match (handles Uthmani vs Imla'i in book text)
  const qSkel = skel(q)
  if (qSkel.length >= 4) {
    for (const v of svs) {
      if (skel(v.modern).includes(qSkel)) return [v.a]
    }
  }

  // Token overlap match (using consonant skeletons, >= 55% of snippet words matching)
  const qWords = q.split(' ').map(skel).filter(w => w.length >= 2)
  if (!qWords.length) return []
  let bestA = 0
  let bestScore = 0
  for (const v of svs) {
    const vSet = new Set(v.modernWords.map(skel))
    let hit = 0
    for (const w of qWords) if (vSet.has(w)) hit++
    const score = hit / qWords.length
    if (score > bestScore && score >= 0.55) {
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

const attachTawjih = (surahId, ayahNum, html) => {
  const svs = surahVerses.get(surahId) || []
  if (ayahNum < 1 || ayahNum > svs.length) return false
  const ti = addTawjih(html)
  const k = `${surahId}:${ayahNum}`
  if (!vMap[k]) vMap[k] = { w: [] }
  vMap[k].t = vMap[k].t || []
  if (!vMap[k].t.includes(ti)) vMap[k].t.push(ti)
  tawjihVerses.add(k)
  return true
}

// Manual overrides for the 3 chapters whose heading/page boundary crosses a surah or Uthmani split
const overridesPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tawjih-overrides.json')
const overrides = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, 'utf8')) : {}

// Split a multi-verse chapter HTML into per-verse sections at <span class="tafsir-q">...</span> markers
// that start a new verse discussion (followed by an explicit ayah number or at a paragraph break).
function splitChapterByVerse(curSurah, fullHtml, headingAyahs) {
  const spanRe = /<span class="tafsir-q">([^<]+)<\/span>(?:\s*([٠-٩0-9]+))?/g
  const anchors = []
  for (const m of fullHtml.matchAll(spanRe)) {
    const qText = m[1]
    const explicitNum = m[2] ? Number(arDigits(m[2])) : 0
    const idx = m.index ?? 0
    // Determine which verse of curSurah this span belongs to
    let ayah = 0
    const hits = matchAyahsInSurah(curSurah, qText)
    if (hits.length) {
      ayah = hits[0]
    } else if (explicitNum >= 1 && explicitNum <= (surahVerses.get(curSurah)?.length || 0)) {
      const sv = (surahVerses.get(curSurah) || []).find(v => v.a === explicitNum)
      const qSkelWords = norm(qText).split(' ').map(skel).filter(w => w.length >= 2)
      if (sv && qSkelWords.length) {
        const vSet = new Set(sv.modernWords.map(skel))
        if (qSkelWords.some(w => vSet.has(w))) ayah = explicitNum
      }
    }
    if (!ayah) continue

    // Check if this span is a section header (has explicit ayah number, or sits at start / right after <br />)
    const before = fullHtml.slice(Math.max(0, idx - 32), idx)
    const isHeader = !!explicitNum || idx < 25 || /<br\s*\/?>\s*$/.test(before)
    if (isHeader) {
      // Avoid duplicate consecutive anchors for the same verse
      if (!anchors.length || anchors[anchors.length - 1].ayah !== ayah) {
        anchors.push({ ayah, idx })
      }
    }
  }

  // If 2+ distinct verse headers exist inside this chapter, slice cleanly per verse
  const distinctAnchors = new Set(anchors.map(a => a.ayah))
  if (distinctAnchors.size >= 2) {
    const segments = []
    for (let i = 0; i < anchors.length; i++) {
      const start = anchors[i].idx
      const end = i + 1 < anchors.length ? anchors[i + 1].idx : fullHtml.length
      const slice = fullHtml.slice(start, end).replace(/^(?:<br\s*\/?>\s*)+|(?:<br\s*\/?>\s*)+$/g, '').trim()
      if (slice.length >= 25) segments.push({ ayah: anchors[i].ayah, html: slice })
    }
    if (segments.length) return segments
  }

  // Fallback: single-verse chapter (or no clean split headers) — attach to heading/span verses
  const all = new Set(headingAyahs)
  for (const a of anchors) all.add(a.ayah)
  return [...all].map(ayah => ({ ayah, html: fullHtml }))
}

let curSurah = 0
let matchedChapters = 0
let totalNonEmptyChapters = 0
const tawjihVerses = new Set()

for (const ch of book.chapters || []) {
  const name = String(ch.name || '').trim()
  const detected = detectSurahHeading(name)
  if (detected) curSurah = detected

  const chunks = chapContent.get(ch.id) || []
  if (!chunks.length || !curSurah) continue
  totalNonEmptyChapters++

  const fullHtml = chunks.join('<br /><br />')

  // 0. Explicit manual overrides (for the 3 cross-surah/Uthmani edge chapters)
  const ov = overrides[String(ch.id)]
  if (Array.isArray(ov) && ov.length) {
    let ok = false
    for (const ref of ov) {
      const [sStr, aStr] = String(ref).split(':')
      if (attachTawjih(Number(sStr), Number(aStr), fullHtml)) ok = true
    }
    if (ok) { matchedChapters++; continue }
  }

  const braced = [...name.matchAll(/\{([^}]+)\}/g)].map(m => m[1])
  const snippets = braced.length ? braced : (detected ? [] : [name])

  const headingAyahs = new Set()

  // 1. Match verse snippets from heading against curSurah
  for (const sn of snippets) {
    for (const a of matchAyahsInSurah(curSurah, sn)) headingAyahs.add(a)
  }

  // 2. If heading didn't match curSurah, check curSurah + 1 (handles omitted surah headings like Surah 4)
  if (headingAyahs.size === 0 && snippets.length && !detected && curSurah < 114) {
    for (const sn of snippets) {
      for (const a of matchAyahsInSurah(curSurah + 1, sn)) headingAyahs.add(a)
    }
    if (headingAyahs.size > 0) curSurah = curSurah + 1
  }

  // 3. Split multi-verse chapters cleanly per verse so each verse gets its own Tawjih
  const segments = splitChapterByVerse(curSurah, fullHtml, headingAyahs)
  if (segments.length > 0) {
    matchedChapters++
    for (const seg of segments) attachTawjih(curSurah, seg.ayah, seg.html)
  } else {
    console.log(`  [unmatched chapter] id=${ch.id} curSurah=${curSurah} name=${name}`)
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
console.log(`Dropped corrupted upstream rows (not in verse neighborhood): ${droppedCorrupted}`)
console.log(`Qiraat words matched to exact position: ${matchedWords}/${totalWords} (${((matchedWords / totalWords) * 100).toFixed(2)}%)`)
console.log(`Hujjat al-Qira'at non-empty chapters matched: ${matchedChapters}/${totalNonEmptyChapters} (${((matchedChapters / totalNonEmptyChapters) * 100).toFixed(2)}%), unique verses with tawjih: ${tawjihVerses.size}`)
