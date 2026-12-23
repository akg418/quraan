// Listening: takes the microphone's audio, has the latest stretch of it turned into Quran phonetic symbols by
// HisnLabs Tajweed v2, finds which verse is being recited, follows it word by word, and checks tashkeel & tajweed.
import type { DecodeOut, RawSymbol } from './mel.ts'
import { Pace, checkPronunciation, phonemeToFold, phonetizeWords, type Remark } from './phonetize.ts'
import { Tracker, fit, places, type Expected, type Heard, type Mistake, type Step } from './track.ts'

export type Hit = { s: number; a: number; p: number; page: number; score: number }
export type Deps = {
  read: (wave: Float32Array) => Promise<DecodeOut> // speech to Quran phonetic symbols
  find: (letters: string) => Promise<Hit[]>
  words: (s: number, a: number) => Promise<Expected[]> // from this verse on
  near?: () => Promise<Expected[]> // the words of the page that is open: what is recited is likely there
}
export type Event =
  | { type: 'found'; at: Expected }
  | { type: 'lost' } // the place found was a wrong guess: looking again
  | { type: 'back'; at: Expected } // the reciter went back to repeat from here
  | { type: 'unsure' } // not the words due, and no verse either
  | { type: 'choose'; hits: Hit[] } // several verses begin this way
  | { type: 'done'; words: Expected[]; next: Expected | null }
  | { type: 'saying'; at: Expected } // the word on the reciter's tongue: begun, not yet heard whole nor judged
  | { type: 'mistake'; at: Expected; kind: Mistake['kind'] | 'verse'; heard?: Hit; again?: boolean } // again: gone on past it, or the verse not begun again
  | { type: 'remark'; at: Expected; remark: Remark } // tashkeel or tajweed remark on a confirmed word
  | { type: 'finished' }

const RATE = 16000, FRAME = 1600
const LEAD = 1, LATE = 0.15 // the words the page may go on by itself past the last one heard, and the seconds it waits: early looks worse than late
const sounds = new Map<string, number>()
const soundsIn = ({ t }: Expected) => { // how long a word is, a long vowel counting for its length
  let n = sounds.get(t)
  if (n === undefined) sounds.set(t, n = Math.max(1, phonetizeWords([t]).phonemes.length))
  return n
}
const AHEAD = 0.35 // seconds of voice after a word's last sound by which the next has begun

// Fold the phonetic symbols emitted by Tajweed v2 into the consonant stream used for word alignment & /api/voice/find.
// Repeated identical symbols (madd counts اااا, shadda لل, ghunnah نننن) are collapsed to match folded mushaf words.
export function foldHeard(raw: RawSymbol[]): Heard[] {
  const out: Heard[] = []
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]
    // "ٱللَّهُ / لِلَّهِ" is spoken as للَاا(ا*)ه while Uthmani folds to الله / لله (two lams, no alif)
    if (x.c === 'ل' && raw[i + 1]?.c === 'ل' && raw[i + 2]?.c === 'َ' && raw[i + 3]?.c === 'ا') {
      let k = i + 3
      while (k < raw.length && raw[k].c === 'ا') k++
      if (raw[k]?.c === 'ه') {
        out.push({ c: 'ل', t: x.t }, { c: 'ل', t: raw[i + 1].t })
        i = k - 1
        continue
      }
    }
    const c = phonemeToFold(x.c)
    if (!c) continue
    // Collapse consecutive identical folded consonants emitted from repeated phoneme symbols (e.g. اااا, نننن, لل, ںںں)
    if (i > 0 && raw[i - 1].c === x.c) continue
    if (c === 'ا' && out.at(-1)?.c === 'ا') continue
    out.push({ c, t: x.t })
  }
  return out
}

export class Listener {
  tracker: Tracker | null = null
  checkTajweed = true // check tashkeel & tajweed rules on confirmed words
  private wave = new Float32Array(0) // the stretch being looked at
  private start = 0 // its time since listening began, in seconds
  private fresh = 0 // samples since the last look
  private levels: number[] = [] // loudness of each 0.1 s of the stretch
  private floor = 0.01
  private settled = false // already looked at since the last sound
  private raw: RawSymbol[] = [] // the last phonetic symbols heard, with timestamps & probabilities
  private more: Promise<void> | null = null
  // a place found from a few words may be the wrong one: at the first disagreement it is looked for again, once
  private trusted = true
  private said = 0
  private foundAt = ''
  private epoch = 0 // bumped when the place is set from outside: what was being read then is dropped
  private held = false
  private due: number[] = [] // words said whose vowels and tajweed are still to be looked at
  private pace = new Pace()
  private breath = 0 // when the breath being read began
  private half = false // the last look ended inside a word
  private gap = { at: -1, inWord: false } // the last silence met: a voice may sink inside a word, as in «بِأَصْحَـٰبِ»
  private heardAt: { i: number; t: number } | null = null // the last word heard to begin, and when
  private speeds: number[] = [] // seconds a sound took in the last words
  private timed = -1 // the words up to this one are in them
  private begun = -1 // the last word told as begun
  private readTo = 0 // everything before this was looked at with the reciter silent
  private deps: Deps
  private tell: (e: Event) => void
  constructor(deps: Deps, tell: (e: Event) => void) { this.deps = deps; this.tell = tell }

  push(chunk: Float32Array) {
    if (this.held) return
    const w = new Float32Array(this.wave.length + chunk.length)
    w.set(this.wave); w.set(chunk, this.wave.length)
    this.wave = w
    this.fresh += chunk.length
    while ((this.levels.length + 1) * FRAME <= w.length) {
      let s = 0
      for (let i = this.levels.length * FRAME, e = i + FRAME; i < e; i++) s += w[i] * w[i]
      const l = Math.sqrt(s / FRAME)
      this.floor = l < this.floor ? l * 0.5 + this.floor * 0.5 : Math.min(0.02, this.floor * 1.01)
      this.levels.push(l)
    }
    this.expect()
  }
  private loud = (l: number) => l > Math.max(0.004, this.floor * 2.5)
  get speaking() { return this.levels.slice(-4).some(this.loud) }
  // often, so that the page keeps up with the voice: where a look takes longer than this the next begins as it ends
  get ready() { return this.fresh >= RATE * 0.35 }

  // stop taking anything in (the microphone is closed, or a test is between two questions); the place is kept
  hold(on: boolean) {
    this.held = on
    this.epoch++
    this.start = this.now
    this.wave = new Float32Array(0)
    this.levels = []
    this.fresh = 0
    this.settled = false
  }

  private keepFrom(seconds: number) {
    const cut = Math.min(this.wave.length, Math.max(0, Math.round(((seconds - this.start) * RATE) / FRAME) * FRAME))
    if (!cut) return
    this.wave = this.wave.slice(cut)
    this.levels = this.levels.slice(cut / FRAME)
    this.start += cut / RATE
  }
  private get now() { return this.start + this.wave.length / RATE }

  // start following from this word (chosen by the reader, or found); from: an earlier verse they may say on the way to it
  async goTo(hit: { s: number; a: number; p: number }, keepAudio = false, from: { s: number; a: number } = hit) {
    const epoch = keepAudio ? this.epoch : ++this.epoch
    const words = await this.deps.words(from.s, Math.max(1, from.a))
    if (epoch !== this.epoch) return
    if (!keepAudio) this.held = false
    let i = Math.max(0, words.findIndex(w => w.s === hit.s && w.a === hit.a && w.p === hit.p))
    // a match that begins on a verse's last word is the verse after it
    if (keepAudio && hit.p > 1 && words[i + 1] && words[i + 1].a !== hit.a) { i++; while (words[i + 1] && words[i].a === 0) i++ }
    this.tracker = new Tracker(words, i, keepAudio)
    const place = `${words[i].s}:${words[i].a}`
    this.trusted = !keepAudio || place === this.foundAt
    this.foundAt = place
    this.said = 0
    this.forget()
    this.due = []
    if (!keepAudio) this.keepFrom(this.now - 0.3)
    this.tell({ type: 'found', at: words[i] })
  }
  private forget() { this.begun = this.timed = -1; this.heardAt = null }
  restart() { this.epoch++; this.held = false; this.tracker = null; this.foundAt = ''; this.due = []; this.keepFrom(this.now) }
  skip() { this.tracker?.skip(); this.due = []; this.keepFrom(this.now - 0.3) }

  private async extend() {
    const t = this.tracker!
    if (this.more || t.cur < t.words.length - 60) return
    const last = t.words.at(-1)!
    if (last.s === 114 && last.a === 6) return
    this.more = this.deps.words(last.s, last.a).then(more => { t.words.push(...more.slice(more.findIndex(w => w.s === last.s && w.a === last.a && w.p === last.p) + 1)) })
      .catch(() => {}).finally(() => { this.more = null })
    await this.more
  }

  async look() {
    this.fresh = 0
    const epoch = this.epoch
    const loud = this.levels.map(this.loud), lastSound = loud.lastIndexOf(true)
    if (lastSound < 0) { this.keepFrom(this.now - 0.5); return }
    const quiet = this.levels.length - 1 - lastSound >= 4 // 0.4 s of silence settles the phrase
    if (quiet && this.settled) return
    this.settled = quiet
    // the less sound in a look the sooner it ends: following needs only the last words, finding the place needs more
    const limit = this.tracker ? 5.5 : 10
    if (this.wave.length > limit * RATE) this.keepFrom(this.now - limit)
    // long silences confuse the model: only 0.3 s of them is kept on each side of speech
    const start = this.start, kept: number[] = [], on = this.levels.map(this.loud)
    for (let i = 0, last = -9; i < on.length; i++) {
      if (on[i]) last = i
      if (i - last <= 3 || on.slice(i, i + 4).includes(true)) kept.push(i)
    }
    const speech = new Float32Array(kept.length * FRAME)
    kept.forEach((f, k) => speech.set(this.wave.subarray(f * FRAME, (f + 1) * FRAME), k * FRAME))
    if (speech.length < RATE * 0.4) return
    const { symbols } = await this.deps.read(speech)
    if (epoch !== this.epoch) return
    const raw: RawSymbol[] = symbols.map(x => {
      const idx = Math.max(0, Math.min(kept.length - 1, Math.floor(x.t * 10)))
      return { c: x.c, p: x.p, t: start + kept[idx] / 10 + (x.t - idx / 10) }
    })
    this.raw = raw
    if (!this.tracker) { await this.search(foldHeard(raw), quiet); return }
    // Each breath is read by itself: after one, a reciter often goes back a few words, and the same words twice in a row
    // would look like words added or left out.
    let sound = on.indexOf(true)
    for (let i = sound, still = 0; i < on.length; i++) { if (on[i]) { if (still >= 4) sound = i; still = 0 } else still++ }
    const breath = start + sound / 10 - 0.05, now = start + on.length / 10
    let paused = on.indexOf(true) < sound
    if (paused && this.readTo < breath) {
      const t = this.tracker
      this.readTo = breath
      this.raw = raw.filter(x => x.t >= this.breath && x.t < breath)
      await this.follow(foldHeard(this.raw), true)
      if (epoch !== this.epoch || this.tracker !== t || t.waiting) return
    }
    if (paused && Math.abs(this.gap.at - breath) > 0.06) this.gap = { at: breath, inWord: this.half }
    if (this.gap.inWord) paused = false
    this.breath = paused ? breath : Math.max(this.breath, start)
    this.raw = raw.filter(x => x.t >= this.breath)
    await this.follow(foldHeard(this.raw), quiet)
    if (epoch !== this.epoch) return
    if (quiet) this.readTo = now
    // the breath before is done with: less sound, a quicker look
    if (paused && this.tracker && this.trusted && !this.due.length) this.keepFrom(breath - 0.25)
  }

  private async search(heard: Heard[], quiet: boolean) {
    const letters = heard.map(h => h.c).join(''), epoch = this.epoch
    if (letters.length < 6) return
    // the open page first: a few letters are enough to tell a place on it, and nothing is asked of the server
    const near = await this.deps.near?.().catch(() => []) ?? []
    if (epoch !== this.epoch) return
    if (near.length && letters.length <= 60) {
      const all = places(letters, near).filter(x => near[x.i].a > 0 || near[x.i].p === 1), first = all[0], w = first && near[first.i]
      const alone = first && !all.some(x => Math.abs(x.i - first.i) > 2 && x.score > first.score - Math.max(0.12, 1.5 / letters.length))
      if (alone && first.score >= 0.8 && letters.length >= (w.p === 1 ? 6 : 9)) { await this.settle(w, heard, quiet); return }
    }
    if (letters.length < 8) return
    const found = await this.deps.find(letters)
    if (epoch !== this.epoch) return
    // reciters begin at the head of a verse more often than inside one
    const hits = found.map(h => ({ ...h, score: h.score + (h.p === 1 ? 0.04 : 0) })).sort((a, b) => b.score - a.score)
    const best = hits[0]
    if (!best || best.score < 0.7) return
    const rivals = hits.filter(h => h.score > best.score - Math.max(0.08, 2.5 / heard.length))
    if (rivals.length === 1) { await this.settle(best, heard, quiet); return }
    if (quiet && heard.length >= 12) this.tell({ type: 'choose', hits: rivals })
  }
  private async settle(at: { s: number; a: number; p: number }, heard: Heard[], quiet: boolean) {
    await this.goTo(at, true)
    if (this.tracker) await this.follow(heard, quiet)
  }

  // the verse these letters are from, when that is clearly not where the reciter should be
  private async elsewhere(letters: string, t: Tracker, cur: number): Promise<Hit | null> {
    letters = letters.slice(-60)
    if (letters.length < 8) return null
    const hits = await this.deps.find(letters), best = hits[0]
    if (!best || best.score < (letters.length < 14 ? 0.88 : 0.75)) return null
    const here = fit(letters, t.words.slice(Math.max(0, cur - 12), cur + 12).map(w => w.f).join(''))
    if (here > best.score - 0.15 || (letters.length < 14 && here > 0.6)) return null
    // of verses alike, the one already recited is the likelier
    return hits.find(h => h.score > best.score - 0.05 && this.recited(h, t, cur) >= 0) ?? best
  }
  // the place of a hit among the words already passed, or -1
  private recited(h: Hit, t: Tracker, cur: number) { const i = t.words.findIndex(w => w.s === h.s && w.a === h.a && w.p === h.p); return i < cur ? i : -1 }

  // The place was guessed from a few words, and the next ones disagree. Either the guess was wrong (all that was said
  // fits another place: go there, or look again) or it was right and the reciter has slipped: false.
  private async misplaced(heard: Heard[], t: Tracker): Promise<boolean> {
    const head = heard.filter(h => h.t <= t.saidTo + 0.01).length
    if (head >= 8) {
      const epoch = this.epoch, best = (await this.deps.find(heard.slice(0, head + 16).map(h => h.c).join('')))[0]
      if (epoch !== this.epoch) return true
      const i = best && best.score >= 0.8 ? t.words.findIndex(w => w.s === best.s && w.a === best.a) : -2
      if (i === -2 || (i >= 0 && i <= t.cur)) return false
      await this.goTo(best, true)
    } else { this.tracker = null; this.tell({ type: 'lost' }) }
    this.settled = false
    return true
  }

  private lettersAfter(time: number) { return foldHeard(this.raw).filter(h => h.t > time + 0.01) }

  // The vowels and tajweed of the words said. A word is confirmed by its letters before its end is heard, so it waits here
  // until the one after it is confirmed too, or the reciter stops.
  private listenClosely(t: Tracker, r: Step, quiet: boolean) {
    const later: number[] = []
    let told = false
    for (const i of this.due) {
      const here = r.at.get(i), before = r.at.get(i - 1), after = i + 1 < t.cur ? r.at.get(i + 1) : undefined
      // the next word is whole once a letter of the one after it is heard
      if (!quiet && !(after && this.lettersAfter(after[1]).length)) { if (i >= t.cur - 2) later.push(i); continue }
      // a word at the edge of what is kept of the sound may be cut, and one stopped on is the last thing heard
      if (!here || (!before && this.breath <= this.start && here[0] - this.start < 0.4)) continue
      if (!after && (i + 1 < t.cur || this.lettersAfter(here[1]).length > 2)) continue
      // to the end of the next word: up to the first letter of the one after it
      const from = before ? before[0] - 0.05 : -1, to = after && !quiet ? this.lettersAfter(after[1])[0].t : Infinity
      const prev = before && t.words[i - 1], next = after && t.words[i + 1]
      const remark = checkPronunciation({ prev: prev && prev.t, word: t.words[i].t, next: next && next.t }, this.raw.filter(x => x.t >= from && x.t < to), !after, this.pace)
      if (remark && !told) { told = true; this.tell({ type: 'remark', at: t.words[i], remark }) } // one at a time
    }
    this.due = later
  }

  // The page lights a word as it begins, not once it is over. A look also ends some time after the sound it was given: if
  // the voice has gone on past the last word heard, the next one has begun by now, unless a pause may come between them.
  private ahead(t: Tracker, r: Step) {
    const w = t.words[t.cur], before = t.words[t.cur - 1]
    if (!w) return
    const runsOn = !!before && w.p > 1 && !/[ۖ-ۛ]/.test(before.t) && r.at.has(t.cur - 1)
    if (r.at.has(t.cur) || (runsOn && this.speaking && this.now - (this.raw.at(-1)?.t ?? this.now) > AHEAD)) this.reached(t, t.cur)
  }
  // What was heard is always a little behind the voice. Between looks the page goes on at the reciter's own speed: a word is
  // begun once the ones before it have had their time. Never over a place to pause, in silence, or far past what was heard.
  private expect() {
    const t = this.tracker, from = this.heardAt
    if (!t || t.waiting || !from || this.speeds.length < 4 || !this.levels.slice(-2).some(this.loud)) return
    const s = [...this.speeds].sort((a, b) => a - b), speed = s[s.length >> 1]
    for (let i = from.i, at = from.t; i < from.i + LEAD; i++) {
      const w = t.words[i], next = t.words[i + 1]
      at += soundsIn(w) * speed
      if (!next || next.p === 1 || /[ۖ-ۛ]/.test(w.t) || this.now < at + LATE) return
      this.reached(t, i + 1)
    }
  }
  private learn(t: Tracker, r: Step) {
    const last = Math.min(t.cur, ...(r.at.has(t.cur) ? [t.cur] : [t.cur - 1]))
    const here = r.at.get(last)
    if (here) this.heardAt = { i: last, t: here[0] }
    for (let i = last - 1; i > this.timed; i--) {
      const a = r.at.get(i), b = r.at.get(i + 1)
      if (!a || !b || t.words[i + 1].p === 1) continue
      const speed = (b[0] - a[0]) / soundsIn(t.words[i])
      if (speed > 0.03 && speed < 0.4) this.speeds.push(speed)
    }
    this.timed = Math.max(this.timed, last - 1)
    this.speeds = this.speeds.slice(-12)
  }
  private reached(t: Tracker, i: number) {
    if (i <= this.begun || t.words[i].a < 1) return
    this.begun = i
    this.tell({ type: 'saying', at: t.words[i] })
  }

  private async follow(heard: Heard[], quiet: boolean) {
    const t = this.tracker!, epoch = this.epoch, stopped = t.waiting, was = t.cur
    await this.extend()
    if (epoch !== this.epoch) return
    const r = t.step(heard, quiet)
    this.half = !r.mistake && !r.away && r.at.has(t.cur)
    if ((r.mistake || r.away) && !this.trusted && this.said < 8) {
      if (await this.misplaced(heard, t)) return
      this.trusted = true
    }
    if (r.done.length) {
      const said = r.done.map(i => t.words[i]).filter(w => w.a > 0)
      this.said += said.length
      if (said.length) this.tell({ type: 'done', words: said, next: t.words[t.cur] ?? null })
      this.due.push(...r.done.filter(i => t.words[i].a > 0 && !t.words[i].optional))
      if (t.cur >= t.words.length) this.tell({ type: 'finished' })
      if (epoch !== this.epoch) return
    }
    if (r.mistake || r.away || t.waiting) this.heardAt = null
    else { this.learn(t, r); this.ahead(t, r) }
    if (this.checkTajweed && !r.mistake) this.listenClosely(t, r, quiet)
    if (r.mistake || r.away) {
      const letters = r.away ?? heard.filter(h => h.t > t.saidTo + 0.01).map(h => h.c).join('')
      const edge = stopped ? t.cur : was // stopped, only a verse before this one is going back
      let hit = await this.elsewhere(letters, t, edge)
      if (epoch !== this.epoch) return
      const place = hit ? t.words.findIndex(w => w.s === hit!.s && w.a === hit!.a && w.p === hit!.p) : -1
      const beside = place >= 0 && Math.abs(place - (r.mistake?.i ?? was)) < 4 // it is where they should be, badly heard
      if (beside) hit = null
      const back = hit && place < edge ? place : -1
      // going back over what was recited is how a slip is corrected: not a slip itself
      if (back >= 0 && (stopped || edge - back <= 40)) {
        t.rewind(back)
        this.forget()
        this.due = []
        this.settled = false
        this.tell({ type: 'back', at: t.words[back] })
        return
      }
      // one opening word of a verse, then another verse: that word was the other's too
      if (!r.mistake && hit && !t.waiting && t.words[t.cur]?.p === 2) t.cur--
      const due = t.words[r.mistake?.i ?? t.cur]
      if (r.mistake || (hit && due && !t.waiting)) {
        if (stopped && t.waiting && r.mistake) { this.tell({ type: 'mistake', at: due, kind: r.mistake.kind, again: true }); return } // the verse may be beginning again in what is kept
        if (!r.mistake) t.stop()
        this.tell(hit ? { type: 'mistake', at: due, kind: 'verse', heard: hit } : { type: 'mistake', at: due, kind: r.mistake!.kind })
        this.forget()
        this.due = []
        this.keepFrom(this.now - 0.2) // what follows is the correction
        return
      }
      // not known yet: more of it may tell. Said to be unclear once there is enough of it, or they have paused
      if (r.foreign && !beside && (letters.length >= 18 || (quiet && letters.length >= 10))) this.tell({ type: 'unsure' })
      if (letters.length >= 36 && !stopped) this.keepFrom(this.now - 0.2)
      return
    }
    // until the place is certain keep what led to it, in case it has to be looked for again
    if (r.from === null || (!this.trusted && this.said < 8)) return
    const first = r.at.get(this.due[0] - 1) ?? r.at.get(this.due[0]) // and the word before one still to be looked at
    this.keepFrom(first ? Math.min(r.from, first[0] - 0.25) : r.from)
  }
}
