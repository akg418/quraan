// Build the table of the readings (who read what) in backend/app/data/qiraat.json from Quranpedia's qiraat.json.gz
// (القراءات المتواترة في كل آية — 10 Qira'at / 20 Rawis + audio). It writes the file anew, with no tawjih in it: run
// scripts/build-tawjih.py after it.
//
// Usage:
//   node scripts/build-qiraat.mjs path/to/qiraat.json.gz

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { fillRawis } from './qiraat-fill.mjs'
import { mendAudio, moveAudio, splitJoined } from './qiraat-wasl.mjs'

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


const [qiraatPath] = process.argv.slice(2)
if (!qiraatPath) {
  console.error('Usage: node scripts/build-qiraat.mjs path/to/qiraat.json.gz')
  process.exit(1)
}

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

// Also index modern-spelling normalized verse text per surah 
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

const vMap = {} // "s:a" -> { w: [...] }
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
    if (targetA !== item.ayah) moveAudio(faces, rawis, item.ayah, targetA)
    if (faces.length) {
      const wText = String(qw.ayah_word || '').trim()
      const k = `${targetS}:${targetA}`
      if (!vMap[k]) vMap[k] = { w: [] }
      vMap[k].w.push([pos, len, wText, faces])
      // If cross-verse (Case B: end of s:a + start of s:a+1, e.g. "الرحيم مالك" 1:3 -> 1:4),
      // also attach to the start word(s) of s:a+1 so both verses are underlined.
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

fillRawis(vMap, rawis)
mendAudio(vMap, rawis, JSON.parse(fs.readFileSync(path.join(root, 'scripts/qiraat-audio.json'), 'utf8')))
splitJoined(vMap, rawis)
const outPath = path.join(root, 'backend/app/data/qiraat.json')
fs.writeFileSync(
  outPath,
  JSON.stringify({
    source: 'الموسوعة القرآنية (quranpedia.net)',
    quranpedia_dump_version: '2026-12-12',
    audioBase: AUDIO_PREFIX,
    rawis,
    v: vMap,
  }),
  'utf8',
)
fs.writeFileSync(path.join(root, 'scripts/qiraat-review.json'),
  JSON.stringify({ note: 'Rows the build dropped (word not found in its verse or the next/previous one) or moved to a neighbouring verse. Check each by hand; put real fixes in the script.', dropped: reviewDropped, relocated: reviewRelocated }, null, 1), 'utf8')
console.log(`Built ${outPath}: ${rawis.length} rawis, ${matchedWords}/${totalWords} words matched to their place`)
console.log(`Review list: ${reviewDropped.length} dropped (${droppedCorrupted}), ${reviewRelocated.length} relocated (${relocatedNeighbor} moves) -> scripts/qiraat-review.json`)
console.log(`Faces without audio (every rawi also in another face): ${facesWithoutAudio}`)
console.log('Now run: python scripts/build-tawjih.py')
