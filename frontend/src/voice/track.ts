// Follows a reciter through the text. Each call gets the letters heard in the latest stretch of audio and lines them
// up with the words expected next: which were said, which were skipped or said differently, or that the reciter is
// somewhere else. It compares words only: their vowels and tajweed are looked at in phonetize.ts.
export type Expected = { s: number; a: number; p: number; page: number; t: string; f: string; optional?: boolean } // optional: never a mistake (a basmala between surahs, the opening letters)
export type Heard = { c: string; t: number } // a letter and when it was heard, in seconds
export type Mistake = { i: number; kind: 'skip' | 'word' | 'extra' }
export type Step = {
  done: number[] // words just confirmed
  at: Map<number, [first: number, last: number]> // when the first and last letters of each word in this look were heard
  mistake: Mistake | null
  away: string | null // letters that don't belong here: the caller looks for their verse
  foreign?: boolean // and they are nothing like the words here
  from: number | null // audio before this time is no longer needed
}

const SOFT = new Set(['ا', 'و', 'ي', 'ه', 'ء']) // weak letters: long vowels, easily lost or added
const NEAR = ['سصزث', 'تطد', 'دض', 'ذظزض', 'هح', 'خح', 'قكغ', 'اع', 'نم', 'لن'] // pairs a microphone confuses
const near = (a: string, b: string) => NEAR.some(g => g.includes(a) && g.includes(b))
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

export class Tracker {
  cur = 0 // the next word expected
  wrong: Mistake | null = null // where the reciter was stopped; cleared once that word is said
  saidTo = 0 // when the last confirmed word ended, in seconds
  private suspect = '' // a verdict is given quickly when strong, or when two looks in a row agree
  private known: number[][] = [] // the weights of each word's letters
  private lost = 0
  private strange = 0
  private redo = -1 // after a stop the verse is recited again from here, its first word; -1: under way
  private loose: boolean // found by ear: the first word may be a little further on than where the match began
  words: Expected[]
  constructor(words: Expected[], cur = 0, loose = false) { this.words = words; this.cur = cur; this.loose = loose }

  // the reciter went back to this word
  rewind(i: number) { this.cur = i; this.wrong = null; this.redo = -1; this.loose = true; this.lost = 0; this.suspect = '' }
  // stopped at a word: nothing goes on until its verse is recited again from its first word
  private halt(m: Mistake): Mistake {
    const { s, a } = this.words[m.i]
    let i = m.i
    while (i > 0 && this.words[i - 1].s === s && this.words[i - 1].a === a) i--
    this.cur = this.redo = i
    this.loose = false
    return (this.wrong = m)
  }
  // stopped, and the verse not begun again yet
  get waiting() { return !!this.wrong && this.redo >= 0 }
  skip() { this.redo = -1; if (this.wrong) { this.cur = this.wrong.i + (this.wrong.kind === 'extra' ? 0 : 1); this.wrong = null } }

  private weightsOf(w: number) {
    if (this.known[w]) return this.known[w]
    const g = weights(this.words[w], this.words[w + 1])
    if (w + 1 < this.words.length) this.known[w] = g // more words may still come after the last
    return g
  }

  // quiet: the reciter has paused, so the last word heard is whole
  step(heard: Heard[], quiet: boolean): Step {
    const none: Step = { done: [], at: new Map(), mistake: null, away: null, from: null }
    const H = heard, n = H.length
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
      if (d < 0) return -1 + 0.01 * d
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
        const s = a === b ? 1.5 * X[j - 1].g : near(a, b) ? -0.2 : -1.2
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
    for (const [w, x] of at) if (x.first >= 0) out.at.set(w, [H[x.first].t, H[x.last].t])
    if (unlike && n >= FOREIGN) { this.lost++; return this.lost >= 2 || quiet ? { ...none, away: H.map(h => h.c).join('') } : none }
    if (tail.length < FOREIGN) this.lost = 0

    // strong enough to judge what lies between
    let found: Mistake | null = null
    const proof = (w: number) => { let g = 0; for (let k = w + 1; k <= end; k++) if (good(k)) g += at.get(k)?.got ?? 0; return g } // how much was heard rightly after word w
    if (this.loose && start > this.cur && matched >= 3) this.cur = start
    // begun again, but for a first word lost to the breath before it
    if (this.waiting && start === this.cur + 1 && matched >= 4 && this.wrong!.i !== this.cur) out.done.push(this.cur++)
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
        if (this.loose && !good(w) && proof(w) >= 2.5) { this.cur = w + 1; continue } // it began after this word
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
    const k = found ? `${found.i}:${found.kind}` : ''
    // Report immediately when strong evidence follows (e.g. next word clearly heard), or on quiet, or when 2 consecutive looks agree
    const clearEnough = found ? (proof(found.i) >= 4.2 || (found.kind === 'skip' && start > found.i && matched >= 4.5)) : false
    if (found && (this.suspect === k || quiet || clearEnough)) {
      // going on past the stop, or not from the verse's beginning: still stopped at the same word
      out.mistake = this.waiting && !out.done.length ? this.wrong : this.halt(found)
    }
    this.suspect = k
    if (out.done.length && !out.mistake) this.redo = -1
    if (out.done.length) this.loose = false
    // keep the last two confirmed words for the next look: the model hears a word cut at its start badly
    const two = at.get(this.cur - 2), ctx = two && two.first >= 0 ? two : at.get(this.cur - 1)
    if (out.done.length && ctx && ctx.first >= 0) out.from = Math.max(0, H[ctx.first].t - 0.25)
    return out
  }

  // the words heard belong elsewhere, or to nothing known: stop at the word that was due
  stop(kind: Mistake['kind'] = 'word'): Mistake | null {
    this.lost = 0
    if (this.waiting) return null
    return this.halt({ i: this.cur, kind })
  }
}
