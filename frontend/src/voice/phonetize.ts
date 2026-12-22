// Hafs 'an 'Asim Quranic phonetizer and tajweed rule analyzer (TypeScript port of HisnLabs imam.py concepts).
// Turns Uthmani words into the 42-symbol Quran phonetic script emitted by HisnLabs Tajweed v2, tags every tajweed
// unit (madd, qalqalah, ikhfa, iqlab, idgham, ghunnah, shadda), and compares heard symbols against expected ones.

import type { RawSymbol } from './mel.ts'

export const LONG = new Set(['ا', 'ۥ', 'ۦ'])
export const HARAKAT = new Set(['َ', 'ُ', 'ِ'])
const QALQALAH = new Set(['ق', 'ط', 'ب', 'ج', 'د'])
const SUN = new Set(['ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن'])
const IKHFA = new Set(['ت', 'ث', 'ج', 'د', 'ذ', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ف', 'ق', 'ك'])
const IDGHAM_GHUNNAH = new Set(['ي', 'ن', 'م', 'و'])
const IDGHAM_NO_GHUNNAH = new Set(['ل', 'ر'])
const THROAT = new Set(['ء', 'ه', 'ع', 'ح', 'غ', 'خ'])
const CONSONANTS = new Set([...'ءبتثجحخدذرزسشصضطظعغفقكلمنهوي'])

const FATHA = '\u064E'
const DAMMA = '\u064F'
const KASRA = '\u0650'
const SHADDA = '\u0651'
const SUKUN_CHARS = new Set(['\u0652', '\u06E1']) // standard sukun & Uthmani khah-head sukun
const MADDAH = '\u0653'
const DAGGER = '\u0670'
const SILENT_BOTH = '\u06DF' // small high rounded zero (always silent: قَالُوا۟, أُو۟لَـٰٓئِكَ)
const SILENT_WASL = '\u06E0' // small high upright rectangular zero (silent in wasl: أَنَا۠)
const TANWEEN_F = new Set(['\u064B', '\u08F0'])
const TANWEEN_D = new Set(['\u064C', '\u08F1'])
const TANWEEN_K = new Set(['\u064D', '\u08F2'])
const SMALL_WAW = '\u06E5'
const SMALL_YAA = '\u06E6'
const SMALL_MEEM_HIGH = '\u06E2'
const SMALL_MEEM_LOW = '\u06ED'

// Convert a model phoneme symbol into the folded consonant used by backend /api/voice/find
export function phonemeToFold(c: string): string {
  if (c === 'ء' || c === 'ا' || c === 'ٲ') return 'ا'
  if (c === 'ۥ') return 'و'
  if (c === 'ۦ') return 'ي'
  if (c === 'ں' || c === '۾') return 'ن'
  if (CONSONANTS.has(c)) return c
  return ''
}

// Readable Arabic text (no phonetic control symbols) for showing "what was heard" in the UI
export function heardToArabic(syms: RawSymbol[]): string {
  let out = ''
  for (let i = 0; i < syms.length; i++) {
    const c = syms[i].c
    if (c === 'ڇ' || c === 'ـ' || c === '۪' || c === 'ۜ' || c === 'ؙ') continue
    if (c === 'ں') { if (!out.endsWith('ن')) out += 'ن'; continue }
    if (c === '۾') { if (!out.endsWith('م')) out += 'م'; continue }
    if (c === 'ا' || c === 'ٲ') { if (!out.endsWith('ا')) out += 'ا'; continue }
    if (c === 'ۥ') { if (!out.endsWith('و')) out += 'و'; continue }
    if (c === 'ۦ') { if (!out.endsWith('ي')) out += 'ي'; continue }
    if (HARAKAT.has(c)) continue
    if (c === 'ء') { out += 'أ'; continue }
    if (CONSONANTS.has(c)) {
      if (out.endsWith(c) && syms[i - 1]?.c === c) continue // collapse shadda/ghunnah repeats
      out += c
    }
  }
  return out
}

export type MaddRule = 'natural' | 'munfasil' | 'muttasil' | 'lazim' | 'arid' | 'leen'
export type UnitKind = 'madd' | 'qalqalah' | 'ikhfa' | 'iqlab' | 'ghunnah' | 'idgham_ghunnah' | 'idgham' | 'shadda'

export type TajweedUnit = {
  s: number // start in expected phonemes
  e: number // end (exclusive)
  kind: UnitKind
  word: number // index in words[]
  golden: number
  allowed: number[]
  rule?: MaddRule
  char: string
}

export type PhonetizedRef = {
  words: string[]
  phonemes: string
  spans: [number, number][]
  units: TajweedUnit[]
}

const MADD_META: Record<MaddRule, { allowed: number[]; ar: string }> = {
  natural: { allowed: [2], ar: 'المد الطبيعي' },
  munfasil: { allowed: [2, 4, 5], ar: 'المد المنفصل' },
  muttasil: { allowed: [4, 5, 6], ar: 'المد المتصل' },
  lazim: { allowed: [6], ar: 'المد اللازم' },
  arid: { allowed: [2, 4, 6], ar: 'المد العارض للسكون' },
  leen: { allowed: [2, 4, 6], ar: 'مد اللين' },
}

const COUNT_AR: Record<number, string> = { 0: 'بلا مد', 1: 'حركة واحدة', 2: 'حركتان', 3: 'ثلاث حركات', 4: 'أربع حركات', 5: 'خمس حركات', 6: 'ست حركات' }
const VOWEL_AR: Record<string, string> = { 'َ': 'فتحة', 'ُ': 'ضمة', 'ِ': 'كسرة' }

// Parse one Uthmani word into base letters with their attached diacritics
type Seg = {
  base: string
  vowel: string // '', 'َ', 'ُ', 'ِ'
  tanween: '' | 'f' | 'd' | 'k'
  shadda: boolean
  sukun: boolean
  maddah: boolean
  dagger: boolean
  silentBoth: boolean
  silentWasl: boolean
  smallWaw: boolean
  smallYaa: boolean
  iqlabMark: boolean
}

function isBaseChar(c: string): boolean {
  if (c === 'ٱ' || c === 'أ' || c === 'إ' || c === 'آ' || c === 'ؤ' || c === 'ئ' || c === 'ى' || c === 'ة' || c === 'ا') return true
  return CONSONANTS.has(c)
}

function parseWord(raw: string): Seg[] {
  // Strip waqf signs, rub/sajdah ornaments, tatweel (keeping dagger alif attached to previous base!)
  const segs: Seg[] = []
  let sawTatweel = false
  for (const c of raw) {
    if (c === 'ـ') { sawTatweel = true; continue }
    if (c === '۞' || c === '۩' || (c >= '\u06D6' && c <= '\u06DC') || c === '\u06DE' || c === '\u06E9' || c === ' ') { sawTatweel = false; continue }
    if (isBaseChar(c)) {
      sawTatweel = false
      segs.push({
        base: c, vowel: '', tanween: '', shadda: false, sukun: false, maddah: false,
        dagger: false, silentBoth: false, silentWasl: false, smallWaw: false, smallYaa: false, iqlabMark: false,
      })
      continue
    }
    // Uthmani hamza on a tatweel seat (e.g. أَنۢبِـُٔونِى, ٱلْـَٔاخِرَةِ, شَيْـًۭٔا) is its own consonant ء
    if ((c === '\u0654' || c === '\u0655') && (sawTatweel || !segs.length)) {
      sawTatweel = false
      segs.push({
        base: 'ء', vowel: '', tanween: '', shadda: false, sukun: false, maddah: false,
        dagger: false, silentBoth: false, silentWasl: false, smallWaw: false, smallYaa: false, iqlabMark: false,
      })
      continue
    }
    sawTatweel = false
    const last = segs.at(-1)
    if (!last) continue
    if (c === FATHA || c === DAMMA || c === KASRA) last.vowel = c
    else if (TANWEEN_F.has(c)) { last.vowel = FATHA; last.tanween = 'f' }
    else if (TANWEEN_D.has(c)) { last.vowel = DAMMA; last.tanween = 'd' }
    else if (TANWEEN_K.has(c)) { last.vowel = KASRA; last.tanween = 'k' }
    else if (c === SHADDA) last.shadda = true
    else if (SUKUN_CHARS.has(c)) last.sukun = true
    else if (c === MADDAH) last.maddah = true
    else if (c === DAGGER) last.dagger = true
    else if (c === SILENT_BOTH) last.silentBoth = true
    else if (c === SILENT_WASL) last.silentWasl = true
    else if (c === SMALL_WAW) last.smallWaw = true
    else if (c === SMALL_YAA) last.smallYaa = true
    else if (c === SMALL_MEEM_HIGH || c === SMALL_MEEM_LOW) last.iqlabMark = true
  }
  return segs
}

function normConsonant(base: string): string {
  if (base === 'أ' || base === 'إ' || base === 'آ' || base === 'ؤ' || base === 'ئ') return 'ء'
  if (base === 'ة') return 'ت'
  return base
}

// Determine the next spoken consonant across word boundaries (for noon/meem/madd rules)
type FlatLetter = { seg: Seg; word: number; idx: number; isLastInWord: boolean; isFirstInWord: boolean }

function nextSoundLetter(flat: FlatLetter[], from: number): { c: string; shadda: boolean; sameWord: boolean; isWasl: boolean } | null {
  const curWord = flat[from].word
  for (let i = from + 1; i < flat.length; i++) {
    const f = flat[i], s = f.seg
    if (s.silentBoth) continue
    if (s.base === 'ٱ') {
      // Hamzat wasl is skipped in connected speech; look at the letter after it
      continue
    }
    // Solar lam of "ال" is silent when followed by a shadda sun letter
    if (s.base === 'ل' && !s.vowel && !s.sukun && !s.shadda && f.idx <= 2 && flat[i + 1]?.word === f.word && flat[i + 1].seg.shadda && SUN.has(normConsonant(flat[i + 1].seg.base))) {
      continue
    }
    const c = normConsonant(s.base)
    if (CONSONANTS.has(c)) return { c, shadda: s.shadda, sameWord: f.word === curWord, isWasl: flat[from + 1]?.seg.base === 'ٱ' }
    if (s.base === 'ا' || s.base === 'ى') return { c: 'ا', shadda: false, sameWord: f.word === curWord, isWasl: false }
  }
  return null
}

// Convert Uthmani Hafs words into Quran phonetic script + tajweed unit spans.
export function phonetizeWords(words: string[], opts: { startOfBreath?: boolean; endOfBreath?: boolean } = {}): PhonetizedRef {
  const startOfBreath = opts.startOfBreath ?? false
  const endOfBreath = opts.endOfBreath ?? false
  const parsed = words.map(parseWord)
  const flat: FlatLetter[] = []
  parsed.forEach((segs, w) => {
    segs.forEach((seg, idx) => flat.push({ seg, word: w, idx, isFirstInWord: idx === 0, isLastInWord: idx === segs.length - 1 }))
  })

  let ph = ''
  const units: TajweedUnit[] = []
  const wordStart = new Array<number>(words.length).fill(-1)
  const wordEnd = new Array<number>(words.length).fill(-1)

  const emit = (w: number, text: string) => {
    if (!text) return
    if (wordStart[w] < 0) wordStart[w] = ph.length
    ph += text
    wordEnd[w] = ph.length
  }

  const emitMadd = (w: number, char: 'ا' | 'ۥ' | 'ۦ', rule: MaddRule) => {
    const golden = rule === 'natural' ? 2 : rule === 'lazim' ? 6 : 4
    const s = ph.length
    emit(w, char.repeat(golden))
    units.push({ s, e: ph.length, kind: 'madd', word: w, golden, allowed: MADD_META[rule].allowed, rule, char })
  }

  const emitNoonSakinah = (w: number, next: ReturnType<typeof nextSoundLetter>, iqlabHint: boolean): boolean => {
    // Returns true if the next consonant is consumed/handled via idgham (so we record the idgham unit on next)
    if (!next) { emit(w, 'ن'); return false }
    if (next.c === 'ب' || iqlabHint) {
      const s = ph.length
      emit(w, '۾۾۾')
      units.push({ s, e: ph.length, kind: 'iqlab', word: w, golden: 3, allowed: [2, 3, 4], char: '۾' })
      return false
    }
    if (IKHFA.has(next.c)) {
      const s = ph.length
      emit(w, 'ںںں')
      units.push({ s, e: ph.length, kind: 'ikhfa', word: w, golden: 3, allowed: [2, 3, 4], char: 'ں' })
      return false
    }
    if (!next.sameWord && IDGHAM_GHUNNAH.has(next.c)) {
      // Noon merges into next ي/ن/م/و (next letter will emit the 3x/4x ghunnah)
      return true
    }
    if (!next.sameWord && IDGHAM_NO_GHUNNAH.has(next.c)) {
      // Noon merges into next ل/ر (next letter will emit doubled consonant)
      return true
    }
    if (THROAT.has(next.c)) { emit(w, 'ن'); return false }
    emit(w, 'ن')
    return false
  }

  let pendingIdgham: { fromWord: number; ghunnah: boolean } | null = null

  for (let i = 0; i < flat.length; i++) {
    const { seg, word: w, idx, isFirstInWord, isLastInWord } = flat[i]
    const prev = i > 0 && flat[i - 1].word === w ? flat[i - 1].seg : null
    const nextInWord = i + 1 < flat.length && flat[i + 1].word === w ? flat[i + 1].seg : null
    const isFinalWord = w === words.length - 1
    const pauseHere = endOfBreath && isFinalWord && isLastInWord

    if (seg.silentBoth) continue
    if (seg.silentWasl && !pauseHere) continue

    // Hamzat wasl (ٱ)
    if (seg.base === 'ٱ') {
      if (startOfBreath && w === 0 && idx === 0) {
        // Voiced at start of breath: "ٱل..." takes fatha; verbs take kasra or damma
        const isArticle = nextInWord?.base === 'ل'
        const third = flat[i + 2]?.word === w ? flat[i + 2].seg : null
        const v = isArticle ? FATHA : third?.vowel === DAMMA ? DAMMA : KASRA
        emit(w, 'ء' + v)
      }
      continue
    }

    // Solar lam of ال (unvoweled lam followed by shadda sun letter in same word)
    if (seg.base === 'ل' && !seg.vowel && !seg.sukun && !seg.shadda && idx <= 2 && nextInWord?.shadda && SUN.has(normConsonant(nextInWord.base))) {
      continue
    }

    // Special Uthmani "وٰ" / "ىٰ" (e.g. ٱلصَّلَوٰةَ, هُدًى, عَلَىٰ): silent seat carrying dagger alif
    if ((seg.base === 'و' || seg.base === 'ى') && seg.dagger && !seg.vowel && !seg.shadda) {
      const nxt = nextSoundLetter(flat, i)
      const beforeWasl = flat[i + 1]?.seg.base === 'ٱ'
      if (!beforeWasl || pauseHere) {
        const rule: MaddRule = seg.maddah ? (nxt?.sameWord && nxt.shadda ? 'lazim' : nxt?.sameWord ? 'muttasil' : 'munfasil') : 'natural'
        emitMadd(w, 'ا', rule)
      }
      continue
    }

    // Pure alif or alif maqsurah (ا / ى) without hamza/vowel: madd or silent
    // Note: Uthmani uses dotless ى for BOTH alif maqsurah (after fatha: عَلَىٰ) and yaa madd (after kasra: فِى, أَنۢبِـُٔونِى)
    if ((seg.base === 'ا' || (seg.base === 'ى' && prev?.vowel !== KASRA)) && !seg.vowel && !seg.shadda && !seg.sukun) {
      // Alif after tanween fathah (e.g. مَثَلًۭا) is silent in wasl, pronounced as 2-count alif in waqf
      if (prev?.tanween === 'f') {
        if (pauseHere) emitMadd(w, 'ا', 'natural')
        continue
      }
      // Dropped before hamzat wasl in connected speech (فِى ٱلْأَرْضِ, عَلَى ٱللَّهِ)
      if (!pauseHere && flat[i + 1]?.seg.base === 'ٱ') continue
      if (prev?.vowel === FATHA || seg.maddah || seg.dagger) {
        const nxt = nextSoundLetter(flat, i)
        const rule: MaddRule = seg.maddah
          ? (nxt?.sameWord && nxt.shadda ? 'lazim' : nxt?.sameWord ? 'muttasil' : 'munfasil')
          : (pauseHere && nxt === null ? 'natural' : 'natural')
        // Check if followed by final paused consonant in same word -> arid madd
        const afterIsFinalPause = endOfBreath && isFinalWord && i + 1 === flat.length - 1
        emitMadd(w, 'ا', !seg.maddah && afterIsFinalPause ? 'arid' : rule)
      }
      continue
    }

    // Madd waw (و without vowel/shadda after damma) or madd yaa (ي without vowel/shadda after kasra)
    if (seg.base === 'و' && !seg.vowel && !seg.shadda && !seg.sukun && prev?.vowel === DAMMA) {
      if (!pauseHere && flat[i + 1]?.seg.base === 'ٱ') continue
      const nxt = nextSoundLetter(flat, i)
      const afterIsFinalPause = endOfBreath && isFinalWord && i + 1 === flat.length - 1
      const rule: MaddRule = seg.maddah
        ? (nxt?.sameWord && nxt.shadda ? 'lazim' : nxt?.sameWord ? 'muttasil' : 'munfasil')
        : (afterIsFinalPause ? 'arid' : 'natural')
      emitMadd(w, 'ۥ', rule)
      continue
    }
    if ((seg.base === 'ي' || seg.base === 'ى') && !seg.vowel && !seg.shadda && !seg.sukun && prev?.vowel === KASRA) {
      if (!pauseHere && flat[i + 1]?.seg.base === 'ٱ') continue
      const nxt = nextSoundLetter(flat, i)
      const afterIsFinalPause = endOfBreath && isFinalWord && i + 1 === flat.length - 1
      const rule: MaddRule = seg.maddah
        ? (nxt?.sameWord && nxt.shadda ? 'lazim' : nxt?.sameWord ? 'muttasil' : 'munfasil')
        : (afterIsFinalPause ? 'arid' : 'natural')
      emitMadd(w, 'ۦ', rule)
      continue
    }

    // Consonant
    let c = normConsonant(seg.base)
    if (seg.base === 'ة' && pauseHere) c = 'ه'

    // Special case: "ٱللَّهِ" / "لِلَّهِ" has unwritten dagger alif after shadda lam
    const isAllahLam = c === 'ل' && seg.shadda && nextInWord?.base === 'ه' && (i + 1 === flat.length - 1 || flat[i + 1].isLastInWord)

    // Handle pending idgham from previous word's noon/tanween
    if (pendingIdgham && isFirstInWord) {
      const idg = pendingIdgham
      pendingIdgham = null
      const s = ph.length
      if (idg.ghunnah) {
        const count = (c === 'ن' || c === 'م') ? 4 : 3
        emit(w, c.repeat(count))
        units.push({ s, e: ph.length, kind: 'idgham_ghunnah', word: idg.fromWord, golden: count, allowed: [count - 1, count, count + 1], char: c })
      } else {
        emit(w, c + c)
        units.push({ s, e: ph.length, kind: 'idgham', word: idg.fromWord, golden: 2, allowed: [2], char: c })
      }
      if (!pauseHere && seg.vowel) emit(w, seg.vowel)
      if (seg.dagger) emitMadd(w, 'ا', seg.maddah ? 'munfasil' : 'natural')
      continue
    }

    // Unvoweled/sakinah noon (not shadda, not end-of-breath pause): apply noon sakinah rules
    if (c === 'ن' && !seg.vowel && !seg.shadda && !pauseHere) {
      const nxt = nextSoundLetter(flat, i)
      const merged = emitNoonSakinah(w, nxt, seg.iqlabMark)
      if (merged) pendingIdgham = { fromWord: w, ghunnah: !!nxt && IDGHAM_GHUNNAH.has(nxt.c) }
      continue
    }

    // Unvoweled/sakinah meem before ب (ikhfa shafawi) or م (idgham shafawi)
    if (c === 'م' && !seg.vowel && !seg.shadda && !pauseHere) {
      const nxt = nextSoundLetter(flat, i)
      if (nxt?.c === 'ب') {
        const s = ph.length
        emit(w, '۾۾۾')
        units.push({ s, e: ph.length, kind: 'iqlab', word: w, golden: 3, allowed: [2, 3, 4], char: '۾' })
        continue
      }
      if (nxt?.c === 'م') {
        pendingIdgham = { fromWord: w, ghunnah: true }
        continue
      }
    }

    // Shadda on consonant
    if (seg.shadda) {
      const s = ph.length
      if (c === 'ن' || c === 'م') {
        emit(w, c.repeat(4))
        units.push({ s, e: ph.length, kind: 'ghunnah', word: w, golden: 4, allowed: [3, 4, 5], char: c })
      } else {
        emit(w, c + c)
        units.push({ s, e: ph.length, kind: 'shadda', word: w, golden: 2, allowed: [2], char: c })
      }
    } else {
      emit(w, c)
    }

    // آ (alif madda = ء + َ + اا)
    if (seg.base === 'آ') {
      emit(w, FATHA)
      const nxt = nextSoundLetter(flat, i)
      emitMadd(w, 'ا', nxt?.sameWord && nxt.shadda ? 'lazim' : 'natural')
      continue
    }

    // Qalqalah on quiescent ق ط ب ج د (either explicit sukun or paused at end of breath)
    const isQuiescent = (!seg.vowel && !seg.shadda && (seg.sukun || pauseHere)) || (pauseHere && !seg.shadda)
    if (QALQALAH.has(c) && isQuiescent && !seg.vowel) {
      const s = ph.length
      emit(w, 'ڇ')
      units.push({ s, e: ph.length, kind: 'qalqalah', word: w, golden: 1, allowed: [1], char: 'ڇ' })
    } else if (QALQALAH.has(c) && pauseHere && seg.vowel && seg.tanween !== 'f') {
      // Pausing on a voweled (or damma/kasra tanween) qalqalah letter drops its vowel and triggers qalqalah (e.g. أَحَدٌ → ءَحَدڇ)
      const s = ph.length
      emit(w, 'ڇ')
      units.push({ s, e: ph.length, kind: 'qalqalah', word: w, golden: 1, allowed: [1], char: 'ڇ' })
      continue
    }

    // Vowel (dropped on pause unless tanween fathah)
    if (!pauseHere) {
      if (seg.vowel) emit(w, seg.vowel)
      if (isAllahLam) emitMadd(w, 'ا', 'natural')
    } else if (seg.tanween === 'f' && seg.base !== 'ة') {
      emit(w, FATHA)
      if (!nextInWord) emitMadd(w, 'ا', 'natural')
    }

    // Dagger alif on consonant (e.g. ذَٰلِكَ, رَحْمَـٰنِ)
    if (seg.dagger) {
      const nxt = nextSoundLetter(flat, i)
      const rule: MaddRule = seg.maddah ? (nxt?.sameWord && nxt.shadda ? 'lazim' : nxt?.sameWord ? 'muttasil' : 'munfasil') : 'natural'
      emitMadd(w, 'ا', rule)
    }

    // Small waw / small yaa (silah: بِهِۦ, لَهُۥ)
    if (!pauseHere && seg.smallWaw) emitMadd(w, 'ۥ', seg.maddah ? 'munfasil' : 'natural')
    if (!pauseHere && seg.smallYaa) emitMadd(w, 'ۦ', seg.maddah ? 'munfasil' : 'natural')

    // Tanween noon sound in connected speech (not paused)
    if (!pauseHere && seg.tanween) {
      // Skip following silent alif of tanween fathah when looking for next letter
      const lookIdx = nextInWord?.base === 'ا' && !nextInWord.vowel ? i + 1 : i
      const nxt = nextSoundLetter(flat, lookIdx)
      const merged = emitNoonSakinah(w, nxt, seg.iqlabMark)
      if (merged) pendingIdgham = { fromWord: w, ghunnah: !!nxt && IDGHAM_GHUNNAH.has(nxt.c) }
    }
  }

  const spans: [number, number][] = words.map((_, w) => {
    if (wordStart[w] >= 0) return [wordStart[w], wordEnd[w]]
    const prevEnd = w > 0 ? wordEnd[w - 1] : 0
    return [prevEnd < 0 ? 0 : prevEnd, prevEnd < 0 ? 0 : prevEnd]
  })
  return { words, phonemes: ph, spans, units }
}

// ---- Tajweed & Tashkeel remark checker (ported from imam.py) ----
export type Remark = {
  kind: 'tashkeel' | 'tajweed'
  rule: string
  msg: string
}

type Op = { tag: 'eq' | 'rep' | 'del' | 'ins'; i1: number; i2: number; j1: number; j2: number }

function opcodes(a: string, b: string): Op[] {
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = 0; i <= n; i++) dp[i][0] = i
  for (let j = 0; j <= m; j++) dp[0][j] = j
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      const del = dp[i - 1][j] + 1
      const ins = dp[i][j - 1] + 1
      dp[i][j] = sub <= del && sub <= ins ? sub : del <= ins ? del : ins
    }
  }
  const steps: { tag: Op['tag']; i: number; j: number }[] = []
  let i = n, j = m
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      steps.push({ tag: a[i - 1] === b[j - 1] ? 'eq' : 'rep', i: i - 1, j: j - 1 })
      i--; j--
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      steps.push({ tag: 'del', i: i - 1, j })
      i--
    } else {
      steps.push({ tag: 'ins', i, j: j - 1 })
      j--
    }
  }
  steps.reverse()
  const ops: Op[] = []
  for (const s of steps) {
    const i2 = s.tag === 'ins' ? s.i : s.i + 1
    const j2 = s.tag === 'del' ? s.j : s.j + 1
    const last = ops.at(-1)
    if (last && last.tag === s.tag && last.i2 === s.i && last.j2 === s.j) { last.i2 = i2; last.j2 = j2 }
    else ops.push({ tag: s.tag, i1: s.i, i2, j1: s.j, j2 })
  }
  return ops
}

function boundaries(ref: string, heard: string, ops: Op[]): number[] {
  const b = new Array<number>(ref.length + 1).fill(0)
  for (const op of ops) {
    const di = op.i2 - op.i1, dj = op.j2 - op.j1
    for (let k = op.i1; k <= op.i2; k++) b[k] = op.j1 + (di > 0 ? Math.round(((k - op.i1) * dj) / di) : 0)
  }
  b[ref.length] = heard.length
  return b
}

function runOf(heard: string, a: number, b: number, c: string): number {
  let k = -1
  for (let i = a; i < b; i++) if (heard[i] === c) { k = i; break }
  if (k < 0) return 0
  let s = k, e = k
  while (s > 0 && heard[s - 1] === c) s--
  while (e < heard.length && heard[e] === c) e++
  return e - s
}

// Check confirmed word(s) for tashkeel (vowel) and tajweed mistakes, using model confidence thresholds from imam.py.
// Only flags high-confidence mistakes to avoid false alarms on correct recitation.
export function checkPronunciation(
  words: string[],
  heardSyms: RawSymbol[],
  targetWordIdx: number,
  opts: { startOfBreath?: boolean; endOfBreath?: boolean; minProb?: number; minProbJali?: number } = {},
): Remark | null {
  if (!words.length || !heardSyms.length) return null
  const minProb = opts.minProb ?? 0.45
  const minProbJali = opts.minProbJali ?? 0.72
  const ref = phonetizeWords(words, { startOfBreath: opts.startOfBreath, endOfBreath: opts.endOfBreath })
  const heard = heardSyms.map(x => x.c).join('')
  if (!ref.phonemes || !heard) return null

  const ops = opcodes(ref.phonemes, heard)
  const b = boundaries(ref.phonemes, heard, ops)
  const [ws, we] = ref.spans[targetWordIdx] ?? [0, 0]
  if (we <= ws) return null

  const unsure = (hs: number, he: number, thr = minProb) => {
    const lo = Math.max(0, hs - 1), hi = Math.min(heardSyms.length, he + 1)
    if (lo >= hi) return true
    for (let i = lo; i < hi; i++) if (heardSyms[i].p < thr) return true
    return false
  }

  // 1. Check clear vowel (tashkeel) swaps first — high priority & crystal clear
  for (const op of ops) {
    if (op.tag !== 'rep') continue
    if (op.i1 < ws || op.i2 > we) continue
    // Ignore the very last vowel of a word if it could be a valid breath pause (waqf)
    if (op.i2 === we) continue
    const exp = ref.phonemes.slice(op.i1, op.i2)
    const got = heard.slice(op.j1, op.j2)
    if (exp.length === 1 && got.length === 1 && HARAKAT.has(exp) && HARAKAT.has(got)) {
      if (unsure(op.j1, op.j2, minProbJali)) continue
      return {
        kind: 'tashkeel',
        rule: 'vowel',
        msg: `الحركة: ${VOWEL_AR[got]} بدل ${VOWEL_AR[exp]}`,
      }
    }
  }

  // 2. Check tagged tajweed units belonging to this word
  for (const u of ref.units) {
    if (u.word !== targetWordIdx) continue
    const hs = b[u.s], he = b[u.e]
    if (unsure(hs, he, minProb)) continue

    if (u.kind === 'madd' && u.rule) {
      const n = runOf(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char)
      const meta = MADD_META[u.rule]
      const near = u.allowed.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), u.allowed[0])
      if (n === 0 && u.rule !== 'leen') {
        if (!unsure(hs, he, minProbJali)) return { kind: 'tajweed', rule: u.rule, msg: `${meta.ar}: المد محذوف` }
      } else if (Math.abs(n - near) > 1) {
        const want = u.allowed.includes(u.golden) ? u.golden : near
        return { kind: 'tajweed', rule: u.rule, msg: `${meta.ar}: ${COUNT_AR[n] ?? `${n} حركات`} بدل ${COUNT_AR[want] ?? `${want} حركات`}` }
      }
    } else if (u.kind === 'ikhfa') {
      const n = runOf(heard, hs, Math.max(he, hs + 1), 'ں')
      if (n === 0 && heard.slice(hs, he + 1).includes('ن')) {
        return { kind: 'tajweed', rule: 'ikhfa', msg: 'إخفاء: أظهرتَ النون، والصواب إخفاؤها مع الغنة' }
      }
    } else if (u.kind === 'iqlab') {
      if (!heard.slice(Math.max(0, hs - 1), he + 1).includes('۾')) {
        return { kind: 'tajweed', rule: 'iqlab', msg: 'إقلاب: تُقلب النون ميمًا مخفاة مع الغنة' }
      }
    } else if (u.kind === 'qalqalah') {
      if (!heard.slice(Math.max(0, hs - 1), he + 1).includes('ڇ')) {
        const letter = u.s > 0 ? ref.phonemes[u.s - 1] : ''
        return { kind: 'tajweed', rule: 'qalqalah', msg: `القلقلة غير ظاهرة على «${letter}»` }
      }
    } else if (u.kind === 'ghunnah' || u.kind === 'idgham_ghunnah') {
      const n = runOf(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char)
      if (n > 0 && n <= u.golden - 2) {
        return { kind: 'tajweed', rule: u.kind, msg: u.kind === 'ghunnah' ? 'الغنة ناقصة: أطِل الغنة حركتين' : 'إدغام بغنة: الغنة ناقصة' }
      }
    } else if (u.kind === 'shadda') {
      const n = runOf(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char)
      if (n === 1 && !unsure(hs, he, minProbJali)) {
        return { kind: 'tajweed', rule: 'shadda', msg: `الشدة على «${u.char}» غير ظاهرة` }
      }
    }
  }
  return null
}
