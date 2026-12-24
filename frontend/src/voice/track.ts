// Follows a reciter through the text. Each call gets the letters heard in the latest stretch of audio and lines them
// up with the words expected next: which were said, which were skipped or said differently, or that the reciter is
// somewhere else. It compares words only: their vowels and tajweed are looked at in phonetize.ts.
export type Expected = { s: number; a: number; p: number; page: number; t: string; f: string; optional?: boolean } // optional: never a mistake (a basmala between surahs, the opening letters)
export type Heard = { c: string; t: number } // a letter and when it was heard, in seconds
export type Mistake = { i: number; kind: 'skip' | 'word' | 'extra' }
export type Step = { like?: Map<number, number>;
  done: number[] // words just confirmed
  at: Map<number, [first: number, last: number]> // when the first and last letters of each word in this look were heard
  mistake: Mistake | null
  away: string | null // letters that don't belong here: the caller looks for their verse
  foreign?: boolean // and they are nothing like the words here
  from: number | null // audio before this time is no longer needed
}

const SOFT = new Set(['ا', 'و', 'ي', 'ه', 'ء']) // weak letters: long vowels, easily lost or added
const NEAR = ['سصزث', 'تطد', 'دض', 'ذظزض', 'هح', 'خح', 'قكغ', 'اع', 'نم', 'لن', 'رغ', 'بم'] // pairs a microphone, or the model, confuses
export const near = (a: string, b: string) => NEAR.some(g => g.includes(a) && g.includes(b))
const weight = (c: string) => (SOFT.has(c) ? 0.5 : 1)
const TANWEEN = /[\u064B-\u064D][^\u0621-\u063A\u0641-\u0648]*$|\u064B[اى]/
const SILENT = 0.1 // written and not said, before this next word
// how much each letter of a word says about it: the article opens too many words to count for much
function weights({ f, t }: Expected, next?: Expected): number[] {
  const g: number[] = [...f].map((c, i) => (i < 2 && f.length > 3 && t.startsWith('ٱل') ? 0.3 : weight(c)))
  const lam = f.indexOf('ال') + 1
  if ((lam === 1 || lam === 2) && /ٱل[ء-كم-ي](?:\u064E|\u064F|\u0650)?\u0651/.test(t)) g[lam] = SILENT // «ٱلسُّوٓءَ»
  if (/و\u0671?ا$/.test(f) && g.length > 2) g[g.length - 1] = SILENT // «قَالُوا۟»
  if (/ة|ًۭ?ى/.test(t.slice(-6)) && g.length > 1) g[g.length - 1] = SILENT // «ءَايَةً», «هُدًى»: said one way going on and another stopping
  if (next && /^ٱ/.test(next.t)) for (let i = g.length - 1; i > 0 && 'اوي'.includes(f[i]); i--) g[i] = SILENT // «تُؤْتُوا۟ ٱلسُّفَهَآءَ»
  if (next && g.length > 1 && /[بتثدذرطظقكلمن][\u06D6-\u06DB]*$/.test(t) && /^.[\u064B-\u0650]?\u0651/.test(next.t)) g[g.length - 1] = SILENT // «إِذ ذَّهَبَ»
  if (next && /ن[\u06D6-\u06DB]*$/.test(t) && /^[يو]/.test(next.t)) g[g.length - 1] = SILENT // «أَن يُحْمَدُوا۟»
  return g
}

type Cell = { v: number; from: 0 | 1 | 2 | 3 } // 0 start, 1 both, 2 heard only, 3 expected only
const BACK = 30, AHEAD = 16
const STRAY = 2.5 // so much must be heard, in weights of letters, for a word stopped at to be called another
const FOREIGN = 6 // this many letters that don't fit are worth looking up

// the share of the letters found, in order, at the best place inside the text
export function fit(q: string, text: string): number {
  let prev = new Array<number>(text.length + 1).fill(0)
  for (let i = 1; i <= q.length; i++) {
    const cur = [i]
    for (let j = 1; j <= text.length; j++) cur.push(Math.min(prev[j - 1] + (q[i - 1] === text[j - 1] ? 0 : 1), prev[j] + 1, cur[j - 1] + 1))
    prev = cur
  }
  return 1 - Math.min(...prev) / q.length
}

// where among these words the letters may begin, best first: only at the head of a word
export function places(q: string, words: Expected[]): { i: number; score: number }[] {
  const text = words.map(w => w.f).join('')
  let row: { d: number; i: number }[] = Array.from({ length: text.length + 1 }, () => ({ d: 99, i: -1 }))
  let at = 0
  words.forEach((w, i) => { if (w.f) row[at] = { d: 0, i }; at += w.f.length })
  for (const c of q) {
    const next = [{ d: row[0].d + 1, i: row[0].i }]
    for (let j = 1; j <= text.length; j++) {
      const a = row[j - 1].d + (c === text[j - 1] ? 0 : 1), b = row[j].d + 1, e = next[j - 1].d + 1, d = Math.min(a, b, e)
      next.push({ d, i: d === a ? row[j - 1].i : d === b ? row[j].i : next[j - 1].i })
    }
    row = next
  }
  const best = new Map<number, number>()
  for (const x of row) if (x.i >= 0 && x.d < (best.get(x.i) ?? 99)) best.set(x.i, x.d)
  return [...best].map(([i, d]) => ({ i, score: 1 - d / q.length })).sort((a, b) => b.score - a.score)
}

// the letters as they run on in speech: «مِّن نُّطْفَةٍۢ ثُمَّ» is heard «منطفتنثم»
const once = (s: string) => s.replace(/(.)\1+/gu, '$1')
const spoken = (ws: Expected[]) => once(ws.map(({ f, t }) => (/ة/.test(t.slice(-6)) ? f.slice(0, -1) + 'ت' : f) + (TANWEEN.test(t) && !/\u064B[اى]/.test(t) ? 'ن' : '')).join(''))
// how badly the letters fit a text from its beginning; whole: up to its end
function apart(q: string, text: string, whole = false): number {
  let prev = [0]
  for (const c of text) prev.push(prev.at(-1)! + weight(c))
  for (const a of q) {
    const cur = [prev[0] + weight(a)]
    for (let j = 1; j <= text.length; j++) {
      const b = text[j - 1]
      cur.push(Math.min(prev[j - 1] + (a === b ? 0 : near(a, b) ? 0.4 : 1), prev[j] + weight(a), cur[j - 1] + weight(b)))
    }
    prev = cur
  }
  return whole ? prev.at(-1)! : Math.min(...prev)
}
// what may be said between the words recited and is none of them, as it is heard: «آمين», a takbir, «صدق الله العظيم», the
// isti'adha, the basmala, and «بسم الله» alone. Of two that begin alike the longer is first
const ASIDE = ['امين', 'اللهاكبر', 'صدقللهلعظيم', 'اعوذبللهمنشيطانرجيم', 'بسمللهرحمنرحيم', 'بسملله'].map(once)

type Letter = { c: string; g: number; or?: string; more?: string } // or: said this way going on. more: what may be heard after it, not being a letter of its own
// how badly the end of what was heard fits these letters, up to each of them. It may begin at any of the first few.
// open: from and to which of them anything may have been said
function misfit(h: string, X: Letter[], first: number, open = [0, 0]): number[] {
  let row = new Array<number>(h.length + 1).fill(0)
  const out = [0]
  X.forEach((x, j) => {
    const free = j >= open[0] && j < open[1], cur: number[] = [], g = X[j - 1]?.c === x.c ? SILENT : x.g // «إِلَّآ أَسَـٰطِيرُ»: one alif is heard for the two
    for (let i = 0; i <= h.length; i++) {
      let v = Math.min(row[i] + (free ? 0 : g), j < first ? 0 : Infinity)
      if (i) {
        const a = h[i - 1]
        v = Math.min(v, row[i - 1] + (free || a === x.c || a === x.or ? 0 : near(a, x.c) ? 0.35 : SOFT.has(a) && SOFT.has(x.c) ? 0.4 : 1),
          cur[i - 1] + (free ? 0 : x.more?.includes(a) || a === x.c ? 0.1 : weight(a)))
      }
      cur.push(v)
    }
    row = cur
    out.push(row[h.length])
  })
  return out
}

// What was heard without the first of two like stretches that follow each other, the longest first. The second may be cut short
// by the end of what was heard. One that the text itself has twice is no sign of it.
function twice(H: Heard[], text: string): Heard[][] {
  const out: Heard[][] = []
  for (let len = Math.min(30, H.length - 4); len >= 4 && out.length < 6; len--) {
    for (let k = H.length - 4; k >= len && out.length < 6; k--) {
      const n = Math.min(len, H.length - k)
      let off = 0, same = n
      for (let i = 0; i < n && off <= 0.2 * n; i++) if (H[k + i].c !== H[k - len + i].c && !off++) same = i
      const said = once(H.slice(k, k + same).map(h => h.c).join(''))
      if (off <= 0.2 * n && same >= 4 && text.indexOf(said) === text.lastIndexOf(said)) { out.push([...H.slice(0, k - len), ...H.slice(k)]); k -= n }
    }
  }
  return out
}

export class Tracker {
  cur = 0 // the next word expected
  wrong: Mistake | null = null // where the reciter was stopped; cleared once that word is said
  saidTo = 0 // when the last confirmed word ended, in seconds
  private agreed = 0 // looks in a row with the same verdict
  private suspect = '' // a verdict is given quickly when strong, or when two looks in a row agree
  private known: number[][] = [] // the weights of each word's letters
  private lost = 0
  private strange = 0
  private redo = -1 // after a stop the verse is recited again from here, its first word; -1: under way
  private got = 0 // the word they had come to when they were stopped
  private loose: boolean // found by ear: the first word may be a little further on than where the match began
  private ends: number[] = [] // when each word was last heard to end
  private from: number // what comes before it was not recited
  words: Expected[]
  constructor(words: Expected[], cur = 0, loose = false) { this.words = words; this.from = this.cur = cur; this.loose = loose }

  // the reciter went back to this word
  rewind(i: number) { this.cur = this.from = i; this.wrong = null; this.redo = -1; this.loose = true; this.lost = 0; this.suspect = '' }
  // stopped at a word: nothing goes on until its verse is recited again from its first word
  private halt(m: Mistake): Mistake {
    const { s, a } = this.words[m.i]
    if (!this.waiting) this.got = this.cur
    let i = m.i
    while (i > 0 && this.words[i - 1].s === s && this.words[i - 1].a === a) i--
    this.cur = this.redo = i
    this.loose = false
    return (this.wrong = m)
  }
  // stopped, and the verse not begun again yet
  get waiting() { return !!this.wrong && this.redo >= 0 }
  // It was no mistake. They had gone on past it before they were stopped, and go on from there: loose
  skip() { this.redo = -1; if (this.wrong) { this.loose = true; this.cur = this.from = Math.max(this.got, this.wrong.i + (this.wrong.kind === 'extra' ? 0 : 1)); this.wrong = null } }

  private weightsOf(w: number) {
    if (this.known[w]) return this.known[w]
    const g = weights(this.words[w], this.words[w + 1])
    if (w + 1 < this.words.length) this.known[w] = g // more words may still come after the last
    return g
  }

  private letters(w: number): Letter[] {
    const { f, t } = this.words[w], g = this.weightsOf(w)
    return [...f].map((c, k) => {
      const last = k === f.length - 1, nun = last && (TANWEEN.test(t) || /\u064B[\u06D6-\u06ED]*[اى]/.test(t)) // «لَيًّۢا», «قَوْمًۭا»
      return { c, g: nun && c === 'ا' ? SILENT : g[k], more: nun ? 'نم' : last && /ۥ/.test(t.slice(-3)) ? 'و' : last && /ۦ/.test(t.slice(-3)) ? 'ي' : undefined, or: last && /ة/.test(t.slice(-6)) ? 'ت' : nun && c === 'ا' ? 'ن' : undefined }
    })
  }
  // A word left out, or another in its place, can pass for said on letters of the words beside it: «ءَامَنَ ٱلْكِتَـٰبِ» has the
  // lam of «أَهْلُ». Those are heard whole here, before and after it, and what the word costs is weighed by itself.
  // fresh: nothing was heard before it in this breath
  private false(h: string, w: number, fresh = false): Mistake | null {
    const near5 = this.words.slice(Math.max(0, w - 2), w + 3)
    if (w < 1 || w + 1 >= this.words.length || near5.some(x => x.optional || !x.f)) return null
    const lead = w > 1 && !fresh ? this.letters(w - 2) : [], before = fresh ? [] : [...lead, ...this.letters(w - 1)], first = lead.length, own = this.letters(w)
    const after = [...this.letters(w + 1), ...(w + 2 < this.words.length ? this.letters(w + 2) : [])]
    const a = before.length, b = a + own.length, all = own.reduce((s, x) => s + x.g, 0)
    let n = 0
    for (let g = 0; n < after.length && g < 2.4; n++) g += after[n].g // so much of what follows must have been heard
    const X = [...before, ...own, ...after]
    const rest = Math.min(...misfit(h, X, first, [a, b]).slice(b + n)), cost = Math.min(...misfit(h, X, first).slice(a)) - rest
    if (rest > 1 || cost < 0.9 || cost < 0.5 * all) return null
    const without = Math.min(...misfit(h, [...before, ...after], first).slice(a + n))
    if (cost < 1.5 && rest > (without - rest > 0.15 ? 0.3 : 0.5)) return null // a word this light only where the rest is heard well
    return { i: w, kind: without - rest <= 0.7 ? 'skip' : 'word' }
  }

  // Where in what was heard the reciter went back a few words, or began a broken-off word again, without a silence long
  // enough to tell: the letters from there on, or null. What came just before must be the beginning of the word due.
  private again(H: Heard[]): Heard[] | null {
    const k0 = H.findIndex(h => h.t > this.saidTo + 0.01)
    if (k0 < 0) return null
    const due = spoken(this.words.slice(this.cur, this.cur + 2)), from = Math.max(0, this.cur - 14)
    const texts = this.words.slice(from, this.cur + 1).map((_, i) => spoken(this.words.slice(from + i, from + i + 20)))
    let best: { k: number; score: number } | null = null
    for (let k = k0; k <= Math.min(H.length - 3, k0 + 10); k++) {
      const stray = once(H.slice(k0, k).map(h => h.c).join(''))
      if (stray.length > 1 && apart(stray, due) > 0.3 * stray.length) continue
      const q = once(H.slice(k, k + 40).map(h => h.c).join(''))
      texts.forEach((text, i) => {
        if (!this.words[from + i].f || (from + i === this.cur && !stray)) return
        const score = 1 - apart(q, text.slice(0, q.length + 12)) / q.length
        if (score >= (q.length < 5 ? 1 : q.length < 6 ? 0.9 : 0.8) && score > (best?.score ?? 0) + 0.001) best = { k, score }
      })
    }
    return best && H.slice((best as { k: number }).k)
  }

  // quiet: the reciter has paused, so the last word heard is whole
  step(heard: Heard[], quiet: boolean): Step {
    const before = this.before = this.save()
    const r = this.look(heard, quiet)
    if (!(r.mistake || r.away) || r.done.length || before.wrong) return r
    const after = this.save()
    this.load(before)
    // Of two phrases alike the further one may fit a little better: «يَخْرُجُوا۟ مِنْهَا فَإِن يَخْرُجُوا۟ مِنْهَا فَإِنَّا». If all that is new is just
    // what was due, there is no slip.
    const fresh = once(heard.filter(h => h.t > before.saidTo + 0.01).map(h => h.c).join(''))
    if (fresh.length >= 3 && spoken(this.words.slice(before.cur, before.cur + 3)).startsWith(fresh)) return { done: [], at: new Map(), mistake: null, away: null, from: null }
    // going back over what was said is not a slip: before stopping them, read what was heard as that
    const rest = this.again(heard)
    if (rest) {
      const b = this.look(rest, quiet)
      if (!b.mistake && !b.away) return b
    }
    // nor are words said twice over without a breath between
    for (const said of twice(heard, once(this.words.slice(Math.max(0, before.cur - BACK), before.cur + AHEAD).map(w => w.f).join('')))) {
      this.load(before)
      const b = this.look(said, quiet)
      if (!b.mistake && !b.away) return b
    }
    this.load(after)
    return r
  }
  // where the following stands, to come back to
  save() { const { cur, from, wrong, saidTo, redo, loose, suspect, agreed, lost, strange } = this; return { cur, from, wrong, saidTo, redo, loose, suspect, agreed, lost, strange } }
  load(at: ReturnType<Tracker['save']>) { Object.assign(this, at) }
  private before = this.save()
  undo() { this.load(this.before) } // as if the last look had not been
  private look(heard: Heard[], quiet: boolean): Step {
    const none: Step = { done: [], at: new Map(), mistake: null, away: null, from: null }
    const H = heard, n = H.length, was = this.cur, said = this.saidTo
    if (n < 2) return none
    const lo = Math.max(0, this.cur - BACK)
    const hi = Math.min(this.words.length, this.cur + AHEAD)
    const X: { c: string; w: number; first: boolean; g: number; nun?: boolean }[] = [] // nun: a tanween follows, whose nun is not among the letters
    for (let w = lo; w < hi; w++) { const g = this.weightsOf(w); [...this.words[w].f].forEach((c, k) => X.push({ c, w, first: k === 0, g: g[k] })); if (g.length) X.at(-1)!.nun = TANWEEN.test(this.words[w].t) }
    const m = X.length
    if (!m) return none
    // cost of beginning at each expected letter: free at the current word and the two before it (kept as context)
    const begin = X.map((x, j) => {
      if (!x.first) return -99
      const d = x.w - this.cur, { optional, p } = this.words[x.w]
      if (d > 0 && optional && p > 1) return -1 // a basmala is begun at its beginning: «ٱلرَّحْمَـٰنُ» alone is the verse
      if (d <= 0 && d >= -2) return 0.01 * d // the nearest of phrases alike
      if (d < 0) return -1 + 0.05 * d // and a phrase said before is not taken for the one just said
      if (this.loose && d <= 6) return 0
      let skipped = 0
      for (let k = j - 1; k >= 0 && X[k].w >= this.cur; k--) if (!this.words[X[k].w].optional) skipped += X[k].g
      return skipped ? -1.5 - 0.4 * skipped : 0
    })
    const D: Cell[][] = Array.from({ length: n + 1 }, () => [])
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      let best: Cell = { v: j < m ? begin[j] - 0.35 * i : -99, from: 0 } // letters before the beginning: noise, or words already passed
      if (i && j) {
        const a = H[i - 1].c, b = X[j - 1].c
        // what was already taken for the words before is not said again for one still due: «لَمْ يَلِدْ وَلَمْ يُـ» is not «وَلَمْ يُولَدْ وَلَمْ يَـ»
        const spent = X[j - 1].w >= was && H[i - 1].t < said - 0.15 && !this.waiting && !this.loose
        const s = a === b ? (spent ? 0 : 1.5 * X[j - 1].g) : near(a, b) ? -0.2 : -1.2
        const v = D[i - 1][j - 1].v + s
        if (v > best.v) best = { v, from: 1 }
      }
      if (i) { const v = D[i - 1][j].v - (j && X[j - 1].nun && 'نم'.includes(H[i - 1].c) ? 0.1 : SOFT.has(H[i - 1].c) ? 0.3 : 0.8); if (v > best.v) best = { v, from: 2 } }
      if (j) { const w = X[j - 1]; const v = D[i][j - 1].v - (this.words[w.w].optional || w.g === SILENT ? 0.05 : SOFT.has(w.c) ? 0.35 : 0.9); if (v > best.v) best = { v, from: 3 } }
      D[i][j] = best
    }
    let bi = 0, bj = 0, bv = -1e9
    for (let i = 0; i <= n; i++) for (let j = 1; j <= m; j++) { const v = D[i][j].v - 0.4 * (n - i); if (v > bv) { bv = v; bi = i; bj = j } }
    // walk back: what was matched of each word
    type W = { got: number; all: number; first: number; last: number; extra: number; end: boolean }
    const at = new Map<number, W>()
    const W = (w: number) => { let x = at.get(w); if (!x) at.set(w, x = { got: 0, all: this.weightsOf(w).reduce((s, g) => s + g, 0), first: -1, last: -1, extra: 0, end: false }); return x }
    let i = bi, j = bj, matched = 0
    while (D[i][j].from) {
      const f = D[i][j].from
      // letters between two words count as pushed in before the second
      if (f === 2) { if (j > 0 && i > 0) W((X[j]?.first && j < bj ? X[j] : X[j - 1]).w).extra += weight(H[i - 1].c); i--; continue }
      const x = X[j - 1], w = W(x.w)
      let k = j
      while (k < m && X[k].w === x.w && X[k].g === SILENT) k++
      if (k === m || X[k].w !== x.w) w.end = true
      if (f === 1) {
        const a = H[i - 1].c
        const g = a === x.c ? x.g : near(a, x.c) ? 0.6 * x.g : 0
        w.got += g; matched += g
        w.first = i - 1; if (w.last < 0) w.last = i - 1
        i--
      }
      j--
    }
    const start = j < m ? X[j].w : this.cur, end = X[bj - 1].w
    const sim = (w: number) => { const x = at.get(w); return x && x.all ? x.got / x.all : 0 }
    // a word being corrected is given the benefit of the doubt, or a misheard one would hold them for ever
    const heardWell = (w: number) => sim(w) >= (w === this.wrong?.i ? 0.4 : this.words[w].f.length > 3 ? 0.6 : 0.5)
    // «لَنَآ أَن نُّشْرِكَ»: a word that runs wholly into its neighbours can't be told to be missing
    const faint = (w: number) => this.weightsOf(w).reduce((s, g) => s + g, 0) < 0.7
    const good = (w: number) => heardWell(w) || (faint(w) && w < end && heardWell(w + 1))
    const total = H.slice(i).reduce((s, h) => s + weight(h.c), 0) // i: where the match begins; before it is what was said elsewhere
    const tail = H.slice(bi)

    // mostly letters that aren't from here
    const unlike = matched < 0.4 * total || matched < (i >= 8 ? 7 : 3)
    const out: Step = { ...none }
    // the sound taken for a word is not the one it was heard in before: «إِنَّهُمْ هُمُ» cut at its beginning gives one «هُمْ» for the other
    const moved = new Set([...at].filter(([w, x]) => x.last >= 0 && H[x.last].t > (this.ends[w] ?? Infinity) + 0.25).map(([w]) => w))
    for (const [w, x] of at) if (x.first >= 0) { out.at.set(w, [H[x.first].t, H[x.last].t]); this.ends[w] = H[x.last].t }
    out.like = new Map([...at.keys()].map(w => [w, sim(w)])) // how much of each word was heard
    if (unlike && n >= FOREIGN) { this.lost++; return this.lost >= 2 || quiet ? { ...none, away: H.map(h => h.c).join('') } : none }
    if (tail.length < FOREIGN) this.lost = 0

    // strong enough to judge what lies between
    let found: Mistake | null = null
    const proof = (w: number) => { let g = 0; for (let k = w + 1; k <= end; k++) if (good(k)) g += at.get(k)?.got ?? 0; return g } // how much was heard rightly after word w
    if (this.loose && start > this.cur && matched >= 3) this.cur = this.from = start
    // begun again, but for a first word lost to the breath before it
    if (this.waiting && start === this.cur + 1 && matched >= 4 && this.wrong!.i !== this.cur) { out.done.push(this.cur++); this.from = this.cur }
    if (start > this.cur) {
      for (let w = this.cur; w < start && !found; w++) if (!this.words[w].optional && matched >= 3.5) found = { i: w, kind: 'skip' }
      if (!found && matched >= 3.5) while (this.cur < start) out.done.push(this.cur++) // only optional words were passed
    }
    if (!found && start <= this.cur) {
      for (let w = this.cur; w <= end; w++) {
        const x = at.get(w), whole = !!x?.end && (w < end || quiet || sim(w) >= 0.72)
        if (this.words[w].optional && !good(w)) { if (w < end) { out.done.push(w); this.cur = w + 1 } continue }
        if (good(w) && (whole || (!x && w < end))) {
          // letters of another word pushed in before this one
          if (x && x.extra >= 3.5 && w > start) { if (proof(w) >= 2 || quiet) found = { i: w, kind: 'extra' }; break }
          out.done.push(w)
          this.cur = w + 1
          if (x && x.last >= 0) this.saidTo = H[x.last].t
          if (this.wrong && w >= this.wrong.i) this.wrong = null
          continue
        }
        if (this.loose && !good(w) && proof(w) >= 2.5) { this.cur = this.from = w + 1; continue } // it began after this word
        if (!good(w) && (proof(w) >= 2.2 || (quiet && w < end && proof(w) >= 1.2))) {
          found = { i: w, kind: !x || x.last < 0 || x.got + x.extra < 0.34 * x.all ? 'skip' : 'word' }
        }
        break
      }
    }
    if (tail.length >= FOREIGN && !found) { this.lost++; if (this.lost >= 2 || quiet) out.away = tail.map(h => h.c).join('') }
    // Chance likenesses can line foreign letters up with the words here, so those not yet confirmed are also weighed alone.
    const open = H.filter(h => h.t > this.saidTo + 0.01).map(h => h.c).join('').slice(-60)
    const like = open.length >= FOREIGN && !found ? fit(open, this.words.slice(lo, hi).map(w => w.f).join('')) : 1
    this.strange = like < 0.6 ? this.strange + 1 : 0
    if (this.strange >= 2 || (this.strange && quiet)) out.away ??= open
    out.foreign = like < 0.5
    if (!this.waiting && !this.loose && !out.away) {
      const h = H.map(x => x.c).join('')
      let passed: Mistake | null = null
      for (let w = Math.max(this.from + 1, this.cur - 3); w <= this.cur && !passed; w++) {
        const fresh = H[0].t > (this.ends[w - 1] ?? Infinity) + 0.25
        if ((fresh || !moved.has(w - 1) && good(w - 1) && at.get(w - 1)?.end && sim(w - 1) >= 0.6) && (!found || w < found.i)) passed = this.false(h, w, fresh)
      }
      if (passed) found = passed
    }
    // what was already taken for the words before it can't speak against the word due
    if (found && found.i >= was && H[n - 1].t <= said + 0.01) found = null
    const k = found ? `${found.i}:${found.kind}` : ''
    // Report immediately when strong evidence follows (e.g. next word clearly heard), or on quiet, or when 2 consecutive looks agree
    const clearEnough = found ? (proof(found.i) >= 4.2 || (found.kind === 'skip' && start > found.i && matched >= 4.5)) : false
    this.agreed = k && this.suspect === k ? this.agreed + 1 : 1
    // but where one letter is all that differs the model may have missed it: listen once more before stopping anyone
    const off = found?.kind === 'word' ? at.get(found.i)! : null, slight = !!off && off.all - off.got <= 1.55 && off.extra <= 1
    if (found && (quiet || (slight ? this.agreed >= 3 : clearEnough || this.agreed >= 2))) {
      // going on past the stop, or not from the verse's beginning: still stopped at the same word
      out.mistake = this.waiting && !out.done.length ? this.wrong : this.halt(found)
      out.done = out.done.filter(w => w < found.i)
    }
    this.suspect = k
    if (out.done.length && !out.mistake) this.redo = -1
    if (out.done.length) this.loose = false
    // keep the last two confirmed words for the next look: the model hears a word cut at its start badly
    const two = at.get(this.cur - 2), ctx = two && two.first >= 0 ? two : at.get(this.cur - 1)
    if (out.done.length && ctx && ctx.first >= 0) out.from = Math.max(0, H[ctx.first].t - 0.25)
    return out
  }

  // What was said that is none of the words here, if anything was: when it began, and when what follows it did. It may still be
  // under way. It is said once a verse is over, or inside one after a pause (paused). The words due come first, and after a pause
  // those they may be going back to: they may begin with the same letters.
  aside(heard: Heard[], paused: boolean): [from: number, to: number] | null {
    const head = this.words[this.cur]?.p === 1
    if (!this.words[this.cur] || (!head && !paused)) return null
    const H = heard.filter(h => h.t > this.saidTo + 0.01), size = (s: string) => [...s].reduce((n, c) => n + weight(c), 0)
    const verse = this.words.findIndex((w, i) => i >= this.cur && !w.optional)
    let k = 0
    for (let more = true; more && k < H.length;) {
      more = false
      const rest = H.slice(k), q = once(rest.map(h => h.c).join('')), due = Math.min(...(head ? [this.cur, verse] : Array.from({ length: Math.min(15, this.cur + 1) }, (_, i) => this.cur - i)).map(i => apart(q, spoken(this.words.slice(i, i + 12)))))
      for (const said of ASIDE) {
        const cost = apart(q, said)
        if (size(q) >= 2 && cost < due && cost <= 0.3 * size(q)) { k = H.length; break }
        // said whole, and something after it
        let best = { n: 0, cost: 0.3 * size(said) }
        for (let n = said.length - 1; n <= Math.min(rest.length - 1, said.length + 2); n++) {
          const c = apart(once(rest.slice(0, n).map(h => h.c).join('')), said, true)
          if (c < best.cost) best = { n, cost: c }
        }
        if (best.n && best.cost < due) { k += best.n; more = true; break }
      }
    }
    return k ? [H[0].t, H[k]?.t ?? Infinity] : null
  }

  // A silence met inside a word: either the voice sank in it, and what was heard since is the rest of it, or the word was
  // broken off, and they have begun again from it or from a word before.
  restarts(word: number, before: Heard[], since: Heard[]): boolean {
    const letters = (H: Heard[]) => H.map(h => h.c).join(''), q = once(letters(since)), size = [...q].reduce((n, c) => n + weight(c), 0)
    if (size < 2) return false
    const text = (i: number) => spoken(this.words.slice(i, i + 12)), on = apart(once(letters(before) + letters(since)), text(word))
    for (let i = Math.max(0, word - 14); i <= word; i++) { const cost = apart(q, text(i)); if (cost <= 0.3 * size && cost + 0.9 <= on) return true }
    return false
  }

  // The reciter has stopped, and what they said last is not the word due. Nothing was said after it to tell by, so it must be
  // plain: not that word broken off, nor something said before that they went back to. The first word of a verse is not
  // judged so: once a verse is over other things may be said, as «آمين».
  strayed(heard: Heard[]): boolean {
    const w = this.words[this.cur]
    if (!w?.f || w.p < 2 || w.optional || this.waiting || this.loose) return false
    const q = once(heard.filter(h => h.t > this.saidTo + 0.01).map(h => h.c).join('')), size = [...q].reduce((s, c) => s + weight(c), 0)
    if (size < STRAY || apart(q, spoken(this.words.slice(this.cur, this.cur + 3))) <= 0.5 * size) return false
    return fit(q, spoken(this.words.slice(Math.max(0, this.cur - 14), this.cur + 1))) < 0.8 && !this.again(heard)
  }

  // a word taken for said was not, by what the caller heard in it
  refuse(i: number): Mistake { return this.halt({ i, kind: 'word' }) }

  // the words heard belong elsewhere, or to nothing known: stop at the word that was due
  stop(kind: Mistake['kind'] = 'word'): Mistake | null {
    this.lost = 0
    if (this.waiting) return null
    return this.halt({ i: this.cur, kind })
  }
}
