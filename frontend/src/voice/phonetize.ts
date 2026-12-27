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
const SMALL_HIGH_NOON = '\u06E8' // نُـۨجِى
const SAKTAH = '\u06DC' // a stop without a breath: «مَنْ ۜ رَاقٍ» keeps its nun
const SMALL_HIGH_YAA = '\u06E7' // the yaa left out of the writing: إِبْرَٰهِـۧمَ, ٱلنَّبِيِّـۧنَ

// Convert a model phoneme symbol into the folded consonant used by backend /api/voice/find
export function phonemeToFold(c: string): string {
  if (c === 'ء' || c === 'ا' || c === 'ٲ') return 'ا'
  if (c === 'ۥ') return 'و'
  if (c === 'ۦ') return 'ي'
  if (c === 'ں' || c === '۾') return 'ن'
  if (CONSONANTS.has(c)) return c
  return ''
}

export type MaddRule = 'natural' | 'munfasil' | 'muttasil' | 'lazim' | 'arid' | 'leen'
export type UnitKind = 'madd' | 'qalqalah' | 'ikhfa' | 'ikhfa_shafawi' | 'iqlab' | 'ghunnah' | 'idgham_ghunnah' | 'idgham' | 'shadda'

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
const INSTEAD_AR: Record<number, string> = { 2: 'حركتين', 4: 'أربع حركات', 6: 'ست حركات' } // after «بدل»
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
  saktah: boolean
}
const letter = (base: string): Seg => ({
  base, vowel: '', tanween: '', shadda: false, sukun: false, maddah: false,
  dagger: false, silentBoth: false, silentWasl: false, smallWaw: false, smallYaa: false, saktah: false,
})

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
    // Five words are written as no other in the mushaf. «إِنَّآ» 108:1, «ٱلسَّمَآءُ» 82:1 and «سَآئِلٌۢ» 70:1 have the alif and its
    // madd sign as one character
    if (c === 'آ' && segs.length) { sawTatweel = false; segs.push({ ...letter('ا'), maddah: true }); continue }
    // «فَٱدَّٰرَْٰٔتُمْ» 2:72 has its hamza over a dagger alif, which only carries it and is not said
    if (c === '\u0654' && !sawTatweel && segs.at(-1)?.dagger) { segs.at(-1)!.dagger = false; segs.push(letter('ء')); continue }
    if (isBaseChar(c)) {
      sawTatweel = false
      segs.push(letter(c))
      continue
    }
    // Uthmani hamza on a tatweel seat (e.g. أَنۢبِـُٔونِى, ٱلْـَٔاخِرَةِ, شَيْـًۭٔا) is its own consonant ء
    if ((c === '\u0654' || c === '\u0655') && (sawTatweel || !segs.length)) {
      sawTatweel = false
      segs.push(letter('ء'))
      continue
    }
    if (c === SMALL_HIGH_YAA || c === SMALL_HIGH_NOON) { sawTatweel = false; segs.push(letter(c === SMALL_HIGH_YAA ? 'ي' : 'ن')); continue }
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
    // the small meems (ۢ ۭ) are passed over: with a tanween this mushaf writes them for every rule but izhar, so the
    // letter that follows is what tells iqlab from ikhfa and idgham
  }
  // «اَنَّا» 80:25 has the hamza of its first alif left out: an alif with a vowel of its own is one
  for (const s of segs) if (s.base === 'ا' && s.vowel) s.base = 'أ'
  if (segs.length && raw.trimEnd().endsWith(SAKTAH)) segs.at(-1)!.saktah = true
  return segs
}

function normConsonant(base: string): string {
  if (base === 'أ' || base === 'إ' || base === 'آ' || base === 'ؤ' || base === 'ئ') return 'ء'
  if (base === 'ة') return 'ت'
  if (base === 'ى') return 'ي'
  return base
}

// Determine the next spoken consonant across word boundaries (for noon/meem/madd rules)
type FlatLetter = { seg: Seg; word: number; idx: number; isLastInWord: boolean; isFirstInWord: boolean }

const bare = (s: Seg) => !s.vowel && !s.sukun && !s.shadda
// A letter written with no mark at all before one with a shadda is not said: the lam of «ٱلشَّمْس», «قُل رَّبِّ», «قَد تَّبَيَّنَ»
function merges(flat: FlatLetter[], i: number): boolean {
  const s = flat[i].seg, next = flat[i + 1]?.seg
  // «عَصَوا۟ وَّكَانُوا۟»: past the silent alif, a waw joins the waw after it
  if (s.base === 'و' && bare(s) && !s.dagger && flat[i + 1]?.seg.silentBoth && flat[i + 2]?.seg.base === 'و' && flat[i + 2].seg.shadda && flat[i - 1]?.seg.vowel === FATHA) return true
  return bare(s) && !!next?.shadda && !s.dagger && !s.maddah && !s.silentBoth && CONSONANTS.has(s.base) && !'نموي'.includes(s.base)
}
// Hamzat wasl comes next, past the silent alif of «قَالُوا۟»: the long vowel before it is not said
function beforeWasl(flat: FlatLetter[], i: number): boolean {
  let k = i + 1
  while (flat[k]?.seg.silentBoth) k++
  return flat[k]?.seg.base === 'ٱ'
}
// «ٱمْشُوا۟», «ٱسْم», «ٱبْن»…: they open with a kasra though the third letter has a damma, which is not its own
const WASL_KASRA = /^ٱ(?:مش|قض|بن|ئت|مض|سم|مر|ثن)/

// The «يا» of calling and the «ها» of pointing are words of their own, though written joined to the next: «يَـٰٓأَيُّهَا» and
// «هَـٰٓؤُلَآءِ» open with a munfasil, which may be held 2 (monfasel_tanbih_regs in obadx/quran-transcript)
const CALLING = /^(?:۞ ?)?[وفأ]?َ?[يه]َـ?ٰٓ/

function nextSoundLetter(flat: FlatLetter[], from: number): { c: string; shadda: boolean; sameWord: boolean; isWasl: boolean } | null {
  const curWord = flat[from].word
  for (let i = from + 1; i < flat.length; i++) {
    const f = flat[i], s = f.seg
    if (s.silentBoth) continue
    if (s.base === 'ٱ') {
      // Hamzat wasl is skipped in connected speech; look at the letter after it
      continue
    }
    if (merges(flat, i)) continue
    if (s.base === 'ا' || (s.base === 'ى' && bare(s))) return { c: 'ا', shadda: false, sameWord: f.word === curWord, isWasl: false }
    const c = normConsonant(s.base)
    if (CONSONANTS.has(c)) return { c, shadda: s.shadda, sameWord: f.word === curWord, isWasl: flat[from + 1]?.seg.base === 'ٱ' }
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

  const emitNoonSakinah = (w: number, next: ReturnType<typeof nextSoundLetter>): boolean => {
    // Returns true if the next consonant is consumed/handled via idgham (so we record the idgham unit on next)
    if (!next) { emit(w, 'ن'); return false }
    if (next.isWasl) { emit(w, 'نِ'); return false } // خَيْرًا ٱلْوَصِيَّةُ: khayrani l-waṣiyyah
    if (next.c === 'ب') {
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
    let before = i - 1
    while (flat[before]?.word === w && flat[before].seg.silentBoth) before--
    const prev = flat[before]?.word === w ? flat[before].seg : null
    const nextInWord = i + 1 < flat.length && flat[i + 1].word === w ? flat[i + 1].seg : null
    const isFinalWord = w === words.length - 1
    const pauseHere = endOfBreath && isFinalWord && isLastInWord
    // the tanween of «رَقِيبًا» and «هُدًى» when stopped on: its nun goes and the alif is said
    const pauseAlif = endOfBreath && isFinalWord && seg.tanween === 'f' && i + 2 === flat.length && !!nextInWord && 'اى'.includes(nextInWord.base)
    // stopped on, a long vowel with only one letter after it may be held 2, 4 or 6
    const rest = endOfBreath && isFinalWord ? flat.slice(i + 1).filter(f => !f.seg.silentBoth) : []
    const held = rest.length === 1 && rest[0].seg.base !== 'ا' && !(rest[0].seg.base === 'ى' && bare(rest[0].seg))
    // how long a vowel with a madd sign is: by what follows it. Stopped on, «بِهِۦٓ» and «ٱلدُّنْيَآ» have nothing after them
    const ruleOf = (maddah: boolean): MaddRule => {
      const nxt = nextSoundLetter(flat, i)
      if (maddah && nxt) return !nxt.sameWord || (nxt.c === 'ء' && idx <= 1 && CALLING.test(words[w])) ? 'munfasil' : nxt.c === 'ء' ? 'muttasil' : 'lazim'
      return held ? 'arid' : 'natural'
    }

    if (seg.silentBoth) continue
    if (seg.silentWasl && !pauseHere) continue

    // Hamzat wasl (ٱ)
    if (seg.base === 'ٱ') {
      if (startOfBreath && w === 0 && idx === 0) {
        // Voiced at start of breath: "ٱل..." takes fatha; verbs take kasra or damma
        const after = flat[i + 2]?.word === w ? flat[i + 2].seg : null
        const isArticle = nextInWord?.base === 'ل' && !(nextInWord.sukun && !!after && SUN.has(normConsonant(after.base))) // ٱلْتَقَى is a verb
        const third = nextInWord?.shadda ? nextInWord : after // ٱتُّبِعُوا۟: the doubled letter is the second and the third
        const v = isArticle ? FATHA : third?.vowel === DAMMA && !WASL_KASRA.test(words[w].replace(/[^ء-غف-يٱ]/g, '')) ? DAMMA : KASRA
        emit(w, 'ء' + v)
      }
      continue
    }

    if (!pauseHere && merges(flat, i)) continue

    // Special Uthmani "وٰ" / "ىٰ" (e.g. ٱلصَّلَوٰةَ, هُدًى, عَلَىٰ): silent seat carrying dagger alif
    if ((seg.base === 'و' || seg.base === 'ى') && seg.dagger && !seg.vowel && !seg.shadda) {
      if (pauseHere || !beforeWasl(flat, i)) emitMadd(w, 'ا', ruleOf(seg.maddah))
      continue
    }

    // Pure alif or alif maqsurah (ا / ى) without hamza/vowel: madd or silent
    // Note: Uthmani uses dotless ى for BOTH alif maqsurah (after fatha: عَلَىٰ) and yaa madd (after kasra: فِى, أَنۢبِـُٔونِى)
    if ((seg.base === 'ا' || (seg.base === 'ى' && prev?.vowel !== KASRA)) && !seg.vowel && !seg.shadda && !seg.sukun) {
      // Alif after tanween fathah (e.g. مَثَلًۭا) is silent in wasl, pronounced as 2-count alif in waqf
      if (prev?.tanween === 'f') {
        if (endOfBreath && isFinalWord) emitMadd(w, 'ا', 'natural')
        continue
      }
      // Dropped before hamzat wasl in connected speech (فِى ٱلْأَرْضِ, عَلَى ٱللَّهِ)
      if (!pauseHere && beforeWasl(flat, i)) continue
      if (prev?.vowel === FATHA || seg.maddah || seg.dagger) emitMadd(w, 'ا', ruleOf(seg.maddah))
      continue
    }

    // Madd waw (و without vowel/shadda after damma) or madd yaa (ي without vowel/shadda after kasra)
    if (seg.base === 'و' && !seg.vowel && !seg.shadda && !seg.sukun && prev?.vowel === DAMMA) {
      if (!pauseHere && beforeWasl(flat, i)) continue
      emitMadd(w, 'ۥ', ruleOf(seg.maddah))
      continue
    }
    if ((seg.base === 'ي' || seg.base === 'ى') && !seg.vowel && !seg.shadda && !seg.sukun && prev?.vowel === KASRA) {
      if (!pauseHere && beforeWasl(flat, i)) continue
      emitMadd(w, 'ۦ', ruleOf(seg.maddah))
      continue
    }

    // Stopped on, the yaa of «نَسِىَ» and the waw of «هُوَ» lengthen the vowel before them
    if (pauseHere && !seg.shadda && !seg.sukun && ((normConsonant(seg.base) === 'ي' && prev?.vowel === KASRA) || (seg.base === 'و' && prev?.vowel === DAMMA))) {
      emitMadd(w, seg.base === 'و' ? 'ۥ' : 'ۦ', 'natural')
      continue
    }

    // «قُرَيْشٍ», «خَوْفٍ» stopped on: مد اللين, any length of which is right
    if (held && seg.sukun && prev?.vowel === FATHA && 'ويى'.includes(seg.base)) { emit(w, normConsonant(seg.base).repeat(4)); continue }

    // Consonant
    let c = normConsonant(seg.base)
    if (seg.base === 'ة' && pauseHere) c = 'ه'

    // Special case: "ٱللَّهِ" / "لِلَّهِ" has unwritten dagger alif after shadda lam
    // (not «لَّهُۥ» or «كُلَّهُۥ», which have one lam, nor «ٱللَّهْوِ» and «ٱللَّهَبِ»)
    const isAllahLam = c === 'ل' && seg.shadda && prev?.base === 'ل' && nextInWord?.base === 'ه' && !nextInWord.sukun
      && (flat[i + 1].isLastInWord || (flat[i + 2].seg.base === 'م' && flat[i + 2].seg.shadda))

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
      if (seg.dagger) emitMadd(w, 'ا', ruleOf(seg.maddah))
      if (!pauseHere && seg.smallWaw) emitMadd(w, 'ۥ', ruleOf(seg.maddah))
      continue
    }

    // Unvoweled/sakinah noon (not shadda, not end-of-breath pause): apply noon sakinah rules
    if (c === 'ن' && !seg.vowel && !seg.shadda && !pauseHere) {
      const nxt = seg.saktah ? null : nextSoundLetter(flat, i)
      const merged = emitNoonSakinah(w, nxt)
      if (merged) pendingIdgham = { fromWord: w, ghunnah: !!nxt && IDGHAM_GHUNNAH.has(nxt.c) }
      continue
    }

    // Unvoweled/sakinah meem before ب (ikhfa shafawi) or م (idgham shafawi)
    if (c === 'م' && !seg.vowel && !seg.shadda && !pauseHere) {
      const nxt = nextSoundLetter(flat, i)
      if (nxt?.c === 'ب') {
        const s = ph.length
        emit(w, '۾۾۾')
        units.push({ s, e: ph.length, kind: 'ikhfa_shafawi', word: w, golden: 3, allowed: [2, 3, 4], char: '۾' })
        continue
      }
      if (nxt?.c === 'م') {
        pendingIdgham = { fromWord: w, ghunnah: true }
        continue
      }
    }

    // Shadda on consonant. The one a verse opens with («مَّا يَوَدُّ») joins it to the verse before: begun with, it is not said
    if (seg.shadda && !(startOfBreath && i === 0)) {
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
      emitMadd(w, 'ا', nxt?.sameWord && (nxt.shadda || seg.maddah) ? 'lazim' : 'natural')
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
      if (isAllahLam) emitMadd(w, 'ا', ruleOf(false))
    } else if (seg.tanween === 'f' && seg.base !== 'ة') {
      emit(w, FATHA)
      if (!nextInWord) emitMadd(w, 'ا', 'natural')
    }

    // Dagger alif on consonant (e.g. ذَٰلِكَ, رَحْمَـٰنِ)
    if (seg.dagger) {
      if (pauseHere || !beforeWasl(flat, i)) emitMadd(w, 'ا', ruleOf(seg.maddah))
    }

    // Small waw / small yaa (silah: بِهِۦ, لَهُۥ)
    if (!pauseHere && seg.smallWaw) emitMadd(w, 'ۥ', ruleOf(seg.maddah))
    if (!pauseHere && seg.smallYaa) emitMadd(w, 'ۦ', ruleOf(seg.maddah))

    // Tanween noon sound in connected speech (not paused)
    if (!pauseHere && !pauseAlif && seg.tanween) {
      // Skip following silent alif of tanween fathah when looking for next letter
      const lookIdx = nextInWord && (nextInWord.base === 'ا' || nextInWord.base === 'ى') && !nextInWord.vowel ? i + 1 : i
      const nxt = nextSoundLetter(flat, lookIdx)
      const merged = emitNoonSakinah(w, nxt)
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

// the run of c in heard[a..b), grown over its neighbours
function runOf(heard: string, a: number, b: number, c: string): { n: number; s: number; e: number } {
  let k = -1
  for (let i = a; i < b; i++) if (heard[i] === c) { k = i; break }
  if (k < 0) return { n: 0, s: a, e: a }
  let s = k, e = k
  while (s > 0 && heard[s - 1] === c) s--
  while (e < heard.length && heard[e] === c) e++
  return { n: e - s, s, e }
}

// Where the reciter took a breath. Each word is judged by how it is said there: stopped on, «ٱلْعَـٰلَمِينَ» may be held 4
// or 6 and a tanween goes; begun with, a hamzat wasl is said.
export type Around = { prev?: string; word: string; next?: string }
type Said = { ref: PhonetizedRef; at: number; stopAfter: boolean }

function join(parts: PhonetizedRef[]): PhonetizedRef {
  const out: PhonetizedRef = { words: [], phonemes: '', spans: [], units: [] }
  for (const p of parts) {
    const o = out.phonemes.length, w = out.words.length
    out.words.push(...p.words)
    out.spans.push(...p.spans.map(([a, b]): [number, number] => [a + o, b + o]))
    out.units.push(...p.units.map(u => ({ ...u, s: u.s + o, e: u.e + o, word: u.word + w })))
    out.phonemes += p.phonemes
  }
  return out
}

// The ways the word may have been said between its neighbours: on with them, or with a stop before or after it
function waysOf({ prev, word, next }: Around, quiet: boolean): Said[] {
  const ways: Said[] = []
  for (const before of prev ? [false, true] : [true]) for (const after of next && !quiet ? [false, true] : [true]) {
    const breaths: string[][] = [[]]
    if (prev) breaths[0].push(prev)
    if (prev && before) breaths.push([])
    breaths.at(-1)!.push(word)
    if (next && !quiet) { if (after) breaths.push([]); breaths.at(-1)!.push(next) }
    const ref = join(breaths.map((b, k) => phonetizeWords(b, { startOfBreath: k > 0 || !prev, endOfBreath: k < breaths.length - 1 || quiet })))
    ways.push({ ref, at: prev ? 1 : 0, stopAfter: after })
  }
  return ways
}

const costOf = (ops: Op[]) => ops.reduce((s, o) => s + (o.tag === 'eq' ? 0 : Math.max(o.i2 - o.i1, o.j2 - o.j1)), 0)

// Words read in a way the marks can't tell, or in more than one: imalah, ishmam, tashil, and «فَٱدَّٰرَْٰٔتُمْ», «ءَاتَىٰنِۦَ»
// Also those that the model's own phonetizer (obadx/quran-transcript, moshaf_attributes.py) takes in two ways for Hafs:
// «ءَآلذَّكَرَيْنِ» with a long madd or a light hamza (tasheel_or_madd), «ضَعْفٍ» in 30:54 with a damma (harakat_daaf), a sad or a sin in
// «يَبْصُۜطُ», «بَصْۜطَةًۭ», «ٱلْمُصَۣيْطِرُونَ», «بِمُصَيْطِرٍ» (yabsut, bastah, almusaytirun, bimusaytir), and «نَخْلُقكُّم» (idgham_nakhluqkum)
const APART = /[\u06EA-\u06EC]|\u0652\u0670|\u06E6\u064E|^\u0621\u064E\u0627\u0653\u0644|\u0636\u064E\u0639\u0652\u0641(?!.* )|\u0635[\u064E-\u0652]?[\u06DC\u06E3]|\u0645\u064F\u0635\u064E\u064A\u0652\u0637\u0650\u0631|\u0646\u064E\u062E\u0652\u0644\u064F\u0642\u0643/

// The model writes a long vowel with 4 symbols at most, so a madd of 6 looks like one of 4: it is told by how long it
// lasts, against the reciter's own natural madds. The short vowel before it is
// timed with it, so a full 6 measures about 5 and a 4 about 3.5.
const LAZIM_LEAST = 4.2
export class Pace {
  private natural: number[] = [] // seconds each natural madd of this recitation lasted
  add(d: number) { if (d > 0.08 && d < 2) { this.natural.push(d); if (this.natural.length > 40) this.natural.shift() } }
  // for a first glance, which must not count the same madds again and again
  copy(): Pace { const p = new Pace(); p.natural = [...this.natural]; return p }
  private here: number[] = [] // those of the phrase being judged: two of them tell its pace better than all before it
  phrase(ds: number[]) { this.here = ds.filter(d => d > 0.08 && d < 2); this.here.forEach(d => this.add(d)) }
  counts(d: number): number | null { // null: too little heard yet to tell
    const of = this.here.length >= 2 ? this.here : this.natural
    if (of.length < 2 || (of === this.natural && of.length < 3)) return null
    const s = [...of].sort((a, b) => a - b)
    return (2 * d) / s[s.length >> 1]
  }
}
// A letter with a shadda, from the vowel before it to the one after, takes about as long as a natural madd (2 counts);
// a single letter about half of that. The model may write a long one once
const DOUBLE_LEAST = 1.5, DOUBLE_SEC = 0.45 // the seconds: until the reciter's pace is known
// from the short vowel before heard[s..e) to the sound after it
const lasts = (syms: RawSymbol[], s: number, e: number) => (e < syms.length ? syms[e].t - syms[s > 0 && HARAKAT.has(syms[s - 1].c) ? s - 1 : s].t : 0)

// the sounds due in every way they may be said, and which of them are the word's own
export function soundsDue(around: Around, quiet: boolean): { phonemes: string; start: number; end: number }[] {
  if (APART.test(around.word)) return []
  return waysOf(around, quiet).map(({ ref, at }) => ({ phonemes: ref.phonemes, start: ref.spans[at][0], end: ref.spans[at][1] }))
}

// Checks one word for its vowels and tajweed, against what was heard from the word before it to the one after.
// quiet: the reciter has stopped on it. A remark is made only on what the model is sure of, and only when it holds for
// every way of saying the word that fits what was heard equally well: better say nothing than correct one who is right.
function checkPronunciation(around: Around, heard: RawSymbol[], quiet: boolean, pace: Pace, clear: boolean): Remark | null {
  if (!heard.length || APART.test(around.word)) return null
  const script = heard.map(x => x.c).join('')
  const ways = waysOf(around, quiet).map(w => { const ops = opcodes(w.ref.phonemes, script); return { ...w, ops, cost: costOf(ops) } })
  const least = Math.min(...ways.map(w => w.cost))
  const fits = ways.filter(w => w.cost === least)
  // too far from every way of saying it: the ear is at fault, or it is other words
  if (least > 0.4 * fits[0].ref.phonemes.length) return null
  let first: Remark | null = null
  for (const w of fits) {
    const r = judge(w.ref, w.at, w.ops, heard, script, pace, w.stopAfter, around.prev || clear ? 0 : ONSET)
    if (!r || (first && r.rule !== first.rule)) return null
    first ??= r
  }
  return first
}

// The same for every word of a phrase heard whole, from one silence to the next: it is laid along what the words should
// sound like, and each is judged between the words around it.
// clear: silence was heard before it, so the first sounds are judged too
export function checkPhrase(words: string[], heard: RawSymbol[], pace: Pace, clear = false): (Remark | null)[] {
  if (!words.length || !heard.length) return words.map(() => null)
  const ref = phonetizeWords(words, { startOfBreath: true, endOfBreath: true }), ops = opcodes(ref.phonemes, heard.map(x => x.c).join(''))
  if (costOf(ops) > 0.4 * ref.phonemes.length) return words.map(() => null) // other words than these, or a poor sound
  const script = heard.map(x => x.c).join(''), b = boundaries(ref.phonemes, script, ops), last = ops.at(-1)
  // the reciter's pace: how long the natural madds are, but for the last word, whose madd may be drawn out
  pace.phrase(ref.units.filter(u => u.rule === 'natural' && u.word < words.length - 1).flatMap(u => {
    const { n, s, e } = runOf(script, Math.max(0, b[u.s] - 1), Math.min(script.length, b[u.e] + 1), u.char)
    return n >= 1 && n <= 3 ? [lasts(heard, s, e)] : []
  }))
  const more = !!last && last.tag === 'ins' && last.j2 - last.j1 > 3 // a word was begun after them: the last one is not stopped on
  return words.map((word, i) => {
    const stop = i === words.length - 1
    if (stop && more) return null
    return checkPronunciation({ prev: words[i - 1], word, next: words[i + 1] }, heard.slice(i ? b[ref.spans[i - 1][0]] : 0, stop ? heard.length : b[ref.spans[i + 1][1]]), stop, pace, clear)
  })
}

const ONSET = 3 // the first sounds of what was kept may be cut: not judged
const MIN_PROB = 0.45, MIN_PROB_CLEAR = 0.72 // the second is asked of what would be a clear mistake

function judge(ref: PhonetizedRef, at: number, ops: Op[], syms: RawSymbol[], heard: string, pace: Pace, stopAfter: boolean, onset: number): Remark | null {
  const b = boundaries(ref.phonemes, heard, ops)
  const [ws, we] = ref.spans[at]
  if (we <= ws) return null
  const unsure = (hs: number, he: number, thr = MIN_PROB) => {
    const lo = Math.max(0, hs - 1), hi = Math.min(syms.length, he + 1)
    if (lo >= hi) return true
    for (let i = lo; i < hi; i++) if (syms[i].p < thr) return true
    return false
  }

  // clear vowel swaps come first
  for (const op of ops) {
    if (op.tag !== 'rep' || op.i1 < onset || op.i1 < ws || op.i2 >= we) continue // not the last vowel: it may be a stop
    const exp = ref.phonemes.slice(op.i1, op.i2), got = heard.slice(op.j1, op.j2)
    if (exp.length === 1 && got.length === 1 && HARAKAT.has(exp) && HARAKAT.has(got) && !unsure(op.j1, op.j2, MIN_PROB_CLEAR))
      return { kind: 'tashkeel', rule: 'vowel', msg: `الحركة: ${VOWEL_AR[got]} بدل ${VOWEL_AR[exp]}` }
  }

  let found: Remark | null = null
  const say = (rule: string, msg: string) => { found ??= { kind: 'tajweed', rule, msg } }
  for (const u of ref.units) {
    if (u.word !== at || u.s < onset) continue
    const hs = b[u.s], he = b[u.e]
    if (hs < onset) continue // the start of the word was cut from what was kept
    const near = (c: string) => runOf(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), c)
    if (u.kind === 'madd' && u.rule) {
      if (ops.some(o => o.tag === 'del' && o.i1 <= u.s - 2 && o.i2 >= u.s - 1)) continue // nor was the letter it is on: the word was cut
      const { n, s, e } = near(u.char)
      if (n && e >= heard.length && u.e < ref.phonemes.length) continue // what comes after it was not heard: «فَذُو» of «فَذُوقُوا۟»
      const long = n ? lasts(syms, s, e) : 0
      if (unsure(hs, he)) continue
      const meta = MADD_META[u.rule]
      // another long vowel in its place was not left out: it is misheard
      if (n === 0 && [...heard.slice(hs, he)].some(c => LONG.has(c))) continue
      // on the last word of a breath, another letter in its place: they went on, «وَلَا ٱلضَّآلِّينَ», and it is not said long
      if (n === 0 && stopAfter && u.e >= we && /[^\u064E-\u0650]/.test(heard.slice(hs))) continue
      if (n === 0) { if (!unsure(hs, he, MIN_PROB_CLEAR)) say(u.rule, `${meta.ar}: المد محذوف`); continue }
      if (u.rule === 'lazim') {
        const c = n < 3 ? n : pace.counts(long)
        if (c !== null && c < LAZIM_LEAST) say(u.rule, `${meta.ar}: أقصر من ست حركات`)
        continue
      }
      const best = u.allowed.reduce((m, x) => (Math.abs(x - n) < Math.abs(m - n) ? x : m), u.allowed[0])
      if (Math.abs(n - best) > 1) say(u.rule, `${meta.ar}: ${COUNT_AR[n] ?? `${n} حركات`} بدل ${INSTEAD_AR[u.allowed.includes(u.golden) ? u.golden : best]}`)
      continue
    }
    if (unsure(hs, he)) continue
    // «مِن رَّبِّهِمْ» with its nun said: one more nun there than there should be
    if ((u.kind === 'idgham' || u.kind === 'idgham_ghunnah') && u.char !== 'ن') {
      // where the nun would be, not another letter misheard as one: «لَيَالٍۢ» with its lam written nun
      const at = ops.flatMap(o => o.tag === 'ins' && o.i1 >= u.s - 1 && o.i1 < u.e || o.tag === 'rep' && o.i1 < u.e && o.i2 > u.s ? [...Array(o.j2 - o.j1)].map((_, k) => o.j1 + k) : [])
      if (at.some(j => heard[j] === 'ن' && syms[j].p >= MIN_PROB_CLEAR)) { say('idgham', `إدغام: أظهرتَ النون، والصواب إدغامها في «${u.char}»`); continue }
    }
    const around = heard.slice(Math.max(0, hs - 1), he + 1)
    if (u.kind === 'ikhfa') {
      if (!around.includes('ں') && heard.slice(hs, he + 1).includes('ن')) say('ikhfa', 'إخفاء: أظهرتَ النون، والصواب إخفاؤها مع الغنة')
      else if (near('ں').n === 1 && !/[نم۾]/.test(around) && !((pace.counts(lasts(syms, near('ں').s, near('ں').e)) ?? 2) >= DOUBLE_LEAST)) say('ikhfa', 'إخفاء: الغنة قصيرة')
    } else if (u.kind === 'iqlab') {
      if (!around.includes('۾') && around.includes('ن')) say('iqlab', 'إقلاب: أظهرتَ النون، والصواب قلبها ميمًا مخفاة مع الغنة')
    } else if (u.kind === 'qalqalah') {
      // the bounce is at times written as a short vowel: «قَبَلَهُ»
      if (!around.includes('ڇ') && !unsure(hs, he, MIN_PROB_CLEAR) && !ops.some(o => o.tag === 'rep' && o.i1 <= u.s && o.i2 > u.s && HARAKAT.has(heard[hs]))) say('qalqalah', `القلقلة غير ظاهرة على «${ref.phonemes[u.s - 1] ?? ''}»`)
    } else if (u.kind === 'ghunnah' || u.kind === 'idgham_ghunnah') {
      // the waw or yaa of an idgham, held, is at times written as a long vowel: «أَتْرَابًا وَكَأْسًا»
      const { n, e } = near(u.char), as = u.char === 'و' ? 'ۥ' : u.char === 'ي' ? 'ۦ' : ''
      // nor is one short that is written with the other nasal too: «ننممن»
      const other = u.char === 'ن' ? 'م' : u.char === 'م' ? 'ن' : ''
      if (ops.some(o => o.tag === 'rep' && o.i1 < u.e && o.i2 > u.s)) continue // another letter in place of a part of it is a mishearing
      if (n > 0 && as !== heard[e] && (!other || !around.includes(other)) && n <= u.golden - 2) say(u.kind, u.kind === 'ghunnah' ? 'الغنة ناقصة: أطِل الغنة حركتين' : 'إدغام بغنة: الغنة ناقصة')
    } else if (u.kind === 'shadda') {
      if (stopAfter && u.e >= we - 1) continue // «بِرَبِّ» stopped on: hardly told from a single letter
      // another letter in place of one of the two is a mishearing, not a shadda left out
      const other = ops.some(o => o.tag === 'rep' && o.i1 < u.e && o.i2 > u.s)
      const { n, s, e } = near(u.char)
      if (e >= heard.length && u.e < ref.phonemes.length) continue // what comes after it was not heard
      // a madd held six for the shadda after it: it was said, «ٱلصَّآخَّةُ»
      if (ref.units.some(m => m.rule === 'lazim' && m.e === u.s && runOf(heard, b[m.s], b[m.e], m.char).n > 3)) continue
      const time = s > 0 && e < syms.length ? syms[e].t - syms[s - 1].t : 0, held = pace.counts(time)
      const long = held === null ? time > DOUBLE_SEC : held >= DOUBLE_LEAST
      if (n === 1 && !long && !other && !unsure(hs, he, MIN_PROB_CLEAR)) say('shadda', `الشدة على «${u.char}» غير ظاهرة`)
    }
  }
  // a vowel lengthened where nothing lengthens it
  if (!found) for (const op of ops) {
    if (op.tag !== 'ins' || op.i1 < onset || op.i1 <= ws || op.i1 >= we || op.j2 - op.j1 < 2) continue
    const got = heard.slice(op.j1, op.j2)
    if ([...got].every(c => LONG.has(c)) && !ref.units.some(u => u.kind === 'madd' && u.s <= op.i1 && u.e >= op.i1 && [...got].every(c => c === u.char)) && !unsure(op.j1, op.j2)) say('added', 'مد زائد في غير موضعه')
  }
  return found
}
