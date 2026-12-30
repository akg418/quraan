// Listening: takes the microphone's audio, has the latest stretch of it turned into Quran phonetic symbols by
// a streaming model (or HisnLabs Tajweed v2 alone, where it can't be had), finds which verse is being recited, follows it word by word, and checks tashkeel & tajweed.
import { against, otherWord, type Other } from './letters.ts'
import { LEAD_SEC, type DecodeOut, type RawSymbol } from './mel.ts'
import { Pace, checkPhrase, soundsDue, phonemeToFold, phonetizeWords, type Remark } from './phonetize.ts'
import { Tracker, fit, places, type Expected, type Heard, type Mistake, type Step } from './track.ts'

export type Hit = { s: number; a: number; p: number; page: number; score: number }
export type Start = Omit<Hit, 'score'> & { off: number } // off: how many letters disagree
export type Deps = {
  read: (wave: Float32Array) => Promise<DecodeOut> // speech to Quran phonetic symbols
  find: (letters: string) => Promise<Hit[]>
  begins: (letters: string) => Promise<Start[]> // the places these letters may begin at, best first
  words: (s: number, a: number) => Promise<Expected[]> // from this verse on
  live?: LiveDeps // absent: the sound is read again at every look
  near?: () => Promise<Expected[]> // the words of the page that is open: what is recited is likely there
}
// The streaming model, which reads the sound as it comes in. Only what is to be heard again goes to `read`.
export type LiveDeps = {
  push: (wave: Float32Array) => void
  cut: () => void // what is pushed next does not follow on from what was
  frames: (now: number) => number // how many it gives for the sound up to this time
  read: (from: number, now: number) => Promise<{ raw: RawSymbol[]; odds: Sound | null } | null>
}
export type Event =
  | { type: 'found'; at: Expected }
  | { type: 'lost' } // the place found was a wrong guess: looking again
  | { type: 'back'; at: Expected } // the reciter went back to repeat from here
  | { type: 'unsure' } // not the words due, and no verse either
  | { type: 'choose'; hits: Start[] } // several verses begin this way
  | { type: 'done'; words: Expected[]; next: Expected | null }
  | { type: 'right'; words: Expected[] } // said plainly, or nothing wrong found in them: the page may show them. A mistake told later covers them again
  | { type: 'mistake'; at: Expected; kind: Mistake['kind'] | 'verse' | Remark['kind']; msg?: string; heard?: Hit; again?: boolean } // msg: what is wrong in its vowels or tajweed. again: gone on past it, or the verse not begun again
  | { type: 'finished' }

const RATE = 16000, FRAME = 1600
const PAST = 30 // the most the model takes: seconds of sound kept after they are read: a breath is heard whole at its end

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

// The same for a word with one other letter, and with more, in each of the times it is heard. Right words of five reciters
// came to 8.9 and 12.1.
const LETTER = 10, LETTERS = 14
const SPEEDS = [1.03, 1.07, 0.94] // none as it was heard at first: that would only say the same again
const HELD = 0.6 // seconds of voice past the last sound written
const UNSURE = 2 // seconds after a word is said that it is taken for right, if it could not be judged by then
const PLAIN = 0.8 // a word this like its text is shown at once: if its vowels or tajweed are then found wrong it is covered again
const SLOW = 0.6 // seconds a look takes on a device that can't keep up: it is given less to do
const BEHIND = 3, BEHIND_LIVE = 8 // seconds of sound that may be left waiting while a word is heard again
const CLEAR = 0.45 // how sure of a letter the model must be for it to count against a word stopped at
const DOUBT = 10 // how much likelier (natural log) what the model wrote must be than the text for it to be a mistake
type Said = { i: number; from: number; before?: number } // when a word began, and the one before it in the same breath
type Slip = { i: number; remark?: Remark } // the word to stop at, and what is wrong in its vowels or tajweed when its letters are right
export type Sound = { lp: Float32Array; at: number[] } // at: the time of each frame

export class Listener {
  private odds: Sound | null = null // of the last look
  private recent: Said[] = [] // the words said since the last breath
  private sure = new Map<number, number>() // the best each word was heard
  private plain = new Set<number>() // words heard once with every letter they should have
  private doubt = new Map<number, number>() // words with another letter in them, and in how many looks running
  tracker: Tracker | null = null
  checkTajweed = true // check tashkeel & tajweed rules on confirmed words
  private wave = new Float32Array(0) // the stretch being looked at
  private past = { wave: new Float32Array(0), levels: [] as number[] } // the seconds before it, for a word that has to be heard again
  private start = 0 // its time since listening began, in seconds
  private fresh = 0 // samples since the last look
  private levels: number[] = [] // loudness of each 0.1 s of the stretch
  private lately: number[] = [] // the same of the last 10 s, to tell a voice from the silence of this room
  private settled = false // already looked at since the last sound
  private raw: RawSymbol[] = [] // the last phonetic symbols heard, with timestamps & probabilities
  private more: Promise<void> | null = null
  // a place found from a few words may be the wrong one: at the first disagreement it is looked for again, once
  private trusted = true
  private said = 0
  private foundAt = ''
  private epoch = 0 // bumped when the place is set from outside: what was being read then is dropped
  private held = false
  private pace = new Pace()
  private glanced = new Set<number>() // words whose vowels and tajweed a look has had whole
  private fine = new Set<number>() // and those it found nothing wrong in
  private unshown = new Map<number, number>() // words said and not yet told to be right, and when they were said
  private late: (Required<Slip> & { at: number }) | null = null // something short in the word paused at: told if they go on, not if they say it again
  private passed = new Set<number>() // words whose vowels and tajweed are not looked at again: heard closely and right, or let pass by the reader
  private breath = 0 // when the breath being read began
  private half = false // the last look ended inside a word
  private gap: { at: number; inWord: boolean; word?: number; stand?: ReturnType<Tracker['save']> } = { at: -1, inWord: false } // the last silence met: a voice may sink inside a word, as in «بِأَصْحَـٰبِ»
  private end = 0 // when the sound of the last look ended: more comes in while the model reads it
  private voiced = false // the voice was still going on there
  private took = 0 // seconds the last looks took to be read
  private get slow() { return this.took > SLOW }
  private get behind() { return this.now - this.end > (this.deps.live ? BEHIND_LIVE : this.slow ? 1 : BEHIND) }
  private phrase = Infinity // the end of the breath being judged, when the next one has begun
  private readTo = 0 // everything before this was looked at with the reciter silent
  private deps: Deps
  private tell: (e: Event) => void
  constructor(deps: Deps, tell: (e: Event) => void) { this.deps = deps; this.tell = tell }

  push(chunk: Float32Array) {
    if (this.held) return
    this.deps.live?.push(chunk)
    const w = new Float32Array(this.wave.length + chunk.length)
    w.set(this.wave); w.set(chunk, this.wave.length)
    this.wave = w
    this.fresh += chunk.length
    while ((this.levels.length + 1) * FRAME <= w.length) {
      let s = 0
      for (let i = this.levels.length * FRAME, e = i + FRAME; i < e; i++) s += w[i] * w[i]
      const l = Math.sqrt(s / FRAME)
      this.levels.push(l)
      this.lately.push(l)
      if (this.lately.length > 100) this.lately.shift()
    }
    // Measured from the quietest moments, and never far up the voice itself: a low voice that hardly pauses is not silence
    const sorted = [...this.lately].sort((a, b) => a - b), at = (p: number) => sorted[Math.floor((sorted.length - 1) * p)] ?? 0
    const floor = Math.min(0.02, at(0.04))
    this.edge = Math.max(0.003, Math.min(floor * 2.5, Math.max(at(0.9) * 0.2, floor * 1.5)))
  }
  private edge = 0.01 // louder than this is a voice
  private loud = (l: number) => l > this.edge
  get speaking() { return this.levels.slice(-4).some(this.loud) }
  // often, so that the page keeps up with the voice: where a look takes longer than this the next begins as it ends
  get ready() { return this.deps.live ? this.deps.live.frames(this.now) > this.lookedAt : this.fresh >= RATE * 0.35 }
  private lookedAt = 0 // the frames there were at the last look

  // stop taking anything in (the microphone is closed, or a test is between two questions); the place is kept
  hold(on: boolean) {
    if (on && this.tracker) this.show(this.tracker, () => true)
    this.held = on
    this.deps.live?.cut()
    this.epoch++
    this.start = this.now
    this.wave = new Float32Array(0)
    this.past = { wave: new Float32Array(0), levels: [] }
    this.levels = []
    this.fresh = 0
    this.settled = false
  }

  private keepFrom(seconds: number) {
    const cut = Math.min(this.wave.length, Math.max(0, Math.round(((seconds - this.start) * RATE) / FRAME) * FRAME))
    if (!cut) return
    const wave = new Float32Array(this.past.wave.length + cut), from = Math.max(0, Math.floor(wave.length / FRAME) - PAST * 10)
    wave.set(this.past.wave); wave.set(this.wave.subarray(0, cut), this.past.wave.length)
    this.past = { wave: wave.slice(from * FRAME), levels: [...this.past.levels, ...this.levels.slice(0, cut / FRAME)].slice(from) }
    this.wave = this.wave.slice(cut)
    this.levels = this.levels.slice(cut / FRAME)
    this.start += cut / RATE
  }
  // the sound kept, up to the end of the last look, and the time it begins at
  private kept() {
    const n = this.past.wave.length, size = Math.max(0, Math.round((this.end - this.start) * RATE)), wave = new Float32Array(n + Math.min(this.wave.length, size))
    wave.set(this.past.wave); wave.set(this.wave.subarray(0, size), n)
    return { wave, first: this.start - n / RATE, on: [...this.past.levels, ...this.levels].slice(0, Math.floor(wave.length / FRAME)).map(this.loud) }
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
    this.passed.clear()
    this.forget()
    if (!keepAudio) this.keepFrom(this.now - 0.3)
    this.tell({ type: 'found', at: words[i] })
  }
  private forget() { this.plain.clear(); this.fine.clear(); this.unshown.clear(); this.doubt.clear(); this.sure.clear(); this.glanced.clear(); this.late = null; this.recent = [] }
  restart() { this.epoch++; this.held = false; this.tracker = null; this.unshown.clear(); this.foundAt = ''; this.keepFrom(this.now) }
  skip() { this.epoch++; if (this.tracker?.wrong) this.passed.add(this.tracker.wrong.i); this.tracker?.skip(); this.keepFrom(this.now - 0.3) }

  private async extend() {
    const t = this.tracker!
    if (t.cur < t.words.length - 60) return
    const last = t.words.at(-1)!
    if (last.s === 114 && last.a === 6) return
    // fetched well before they are needed: a slow connection must not hold the following up
    this.more ??= this.deps.words(last.s, last.a).then(more => { t.words.push(...more.slice(more.findIndex(w => w.s === last.s && w.a === last.a && w.p === last.p) + 1)) })
      .catch(() => {}).finally(() => { this.more = null })
    if (t.cur >= t.words.length - 20) await this.more
  }

  // the symbols in this sound, which began at start, and how likely each was all along it. slower: it is played so much slower
  private async hear(wave: Float32Array, on: boolean[], start: number, slower = 1): Promise<{ raw: RawSymbol[]; odds: Sound | null } | null> {
    if (this.deps.live && slower === 1) return this.deps.live.read(start, start + wave.length / RATE)
    // long silences confuse the model: only 0.3 s of them is kept on each side of speech
    const kept: number[] = []
    for (let i = 0, last = -9; i < on.length; i++) {
      if (on[i]) last = i
      if (i - last <= 3 || on.slice(i, i + 4).includes(true)) kept.push(i)
    }
    const speech = new Float32Array(kept.length * FRAME)
    kept.forEach((f, k) => speech.set(wave.subarray(f * FRAME, (f + 1) * FRAME), k * FRAME))
    if (speech.length < RATE * 0.4) return null
    let said = speech
    if (slower !== 1) {
      said = new Float32Array(Math.floor(speech.length * slower))
      for (let k = 0; k < said.length; k++) { const x = k / slower, f = Math.floor(x); said[k] = speech[f] * (1 - x + f) + (speech[f + 1] ?? 0) * (x - f) }
    }
    const asked = this.now, { symbols, odds } = await this.deps.read(said)
    if (this.deps.live) this.took = this.took * 0.6 + (this.now - asked) * 0.4 // following costs little: only this tells a slow device
    const when = (slow: number) => { const t = slow / slower, idx = Math.max(0, Math.min(kept.length - 1, Math.floor(t * 10))); return start + kept[idx] / 10 + (t - idx / 10) }
    return { raw: symbols.map(x => ({ c: x.c, p: x.p, t: when(x.t) })), odds: odds ? { lp: odds.lp, at: Array.from({ length: odds.frames }, (_, f) => when((f + 0.5) * odds.step - LEAD_SEC)) } : null }
  }
  // The word a breath begins with is heard without the ones before it, and often badly: before stopping the reciter at it,
  // it is heard again along with them. What was heard, if there is then nothing wrong with it and the word itself is plain:
  // one left out must not be made up from the ends of those around it.
  private async again(t: Tracker, quiet: boolean, i: number): Promise<{ heard: Heard[]; r: Step } | null> {
    const { wave, first, on } = this.kept()
    const skip = Math.max(0, Math.round((t.saidTo - 2 - first) * 10))
    const got = await this.hear(wave.subarray(skip * FRAME), on.slice(skip), first + skip / 10)
    if (!got) return null
    const { raw, odds } = got
    const heard = foldHeard(raw), stop = t.save()
    t.undo()
    const r = t.step(heard, quiet)
    if (r.mistake || r.away || t.cur <= i || (r.like?.get(i) ?? 0) < 0.8) { t.load(stop); return null }
    this.raw = raw
    this.odds = odds
    return { heard, r }
  }

  // Before a mistake is told, the text itself is weighed against the sound. The model writes one letter for each sound, and
  // one or two of them wrong can look like another word; if the text is nearly as likely as what was written, it was said.
  private asWritten(t: Tracker, r: Step, quiet: boolean): { heard: Heard[]; r: Step } | null {
    const near = this.likely(t, r, r.mistake!.i)
    if (!near) return null
    const stop = t.save(), heard = foldHeard([...this.raw.filter(x => x.t < near.from), ...near.said])
    t.undo()
    const again = t.step(heard, quiet)
    if (again.mistake || again.away || t.cur <= r.mistake!.i) { t.load(stop); return null }
    return { heard, r: again }
  }
  // the text from this word on, and the time of each of its symbols, if it is nearly as likely as what was written
  private likely(t: Tracker, r: Step, i: number): { from: number; said: RawSymbol[] } | null {
    const o = this.odds
    if (!o) return null
    let s = i
    while (s > 0 && s > i - 2 && r.at.has(s - 1)) s--
    const from = s < i ? r.at.get(s)![0] - 0.05 : (this.raw[0]?.t ?? 0) - 0.1, last = this.raw.at(-1)
    const a = o.at.findIndex(x => x >= from), z = last ? o.at.findIndex(x => x >= last.t + 0.4) : 0, end = z < 0 ? o.at.length : z
    if (a < 0 || end - a < 4) return null
    const size = o.lp.length / o.at.length, lp = o.lp.subarray(a * size, end * size), wrote = this.raw.filter(x => x.t >= from).map(x => x.c).join('')
    let best: ReturnType<typeof against> = null
    for (let k = i; k <= Math.min(i + 5, t.words.length - 1); k++) { // said to here and stopped, or on past it
      const due = phonetizeWords(t.words.slice(s, k + 1).map(w => w.t), { startOfBreath: !s, endOfBreath: k < i + 5 })
      const x = against(lp, end - a, wrote, due.phonemes, due.spans[i - s][1])
      if (x && (!best || x.over < best.over)) best = x
    }
    if (!best || best.over > DOUBT) return null
    return { from, said: best.at.map(x => ({ c: x.c, p: 1, t: o.at[a + x.frame] })) }
  }

  async look() {
    this.fresh = 0
    if (this.deps.live) this.lookedAt = this.deps.live.frames(this.now)
    const epoch = this.epoch
    const loud = this.levels.map(this.loud), lastSound = loud.lastIndexOf(true)
    if (lastSound < 0) { this.keepFrom(this.now - 0.5); return }
    const quiet = this.levels.length - 1 - lastSound >= 4 // 0.4 s of silence settles the phrase
    if (quiet && this.settled) return
    this.settled = quiet
    // the less sound in a look the sooner it ends: following needs only the last words, finding the place needs more
    const limit = this.tracker ? (this.slow ? 3.5 : 5.5) : 10
    // but what came in while the last one was being weighed has not been looked at yet, and is not thrown away. Nor is the
    // word due, drawn out or read while the model was slow: cut at its beginning it would be taken for another.
    const due = this.tracker && !this.tracker.waiting ? Math.max(this.tracker.saidTo - 1, this.now - (this.slow ? 6 : 8)) : Infinity
    if (this.wave.length > limit * RATE) this.keepFrom(Math.min(this.now - limit, Math.max(this.now - 10, this.end - 1), due))
    this.end = this.now
    this.voiced = this.levels.slice(-3).some(this.loud)
    const start = this.start, on = this.levels.map(this.loud), got = await this.hear(this.wave, on, start)
    if (epoch === this.epoch && !this.deps.live) this.took = this.took * 0.6 + (this.now - this.end) * 0.4
    if (!got || epoch !== this.epoch) return
    const raw = this.raw = got.raw
    this.odds = got.odds
    if (!this.tracker) { await this.search(foldHeard(raw), quiet); return }
    // Each breath is read by itself: after one, a reciter often goes back a few words, and the same words twice in a row
    // would look like words added or left out.
    let sound = on.indexOf(true)
    for (let i = sound, still = 0; i < on.length; i++) { if (on[i]) { if (still >= 4) sound = i; still = 0 } else still++ }
    const breath = start + sound / 10 - 0.05, now = start + on.length / 10
    let paused = on.indexOf(true) < sound
    if (paused && this.readTo < breath) {
      const t = this.tracker
      this.readTo = this.phrase = breath
      this.raw = raw.filter(x => x.t >= this.breath && x.t < breath)
      await this.follow(foldHeard(this.raw), true)
      if (epoch !== this.epoch || this.tracker !== t || t.waiting) return
    }
    if (paused && Math.abs(this.gap.at - breath) > 0.06) this.gap = { at: breath, inWord: this.half, word: this.tracker.cur, stand: this.tracker.save() }
    const { inWord, word = -1, stand } = this.gap
    if (inWord && paused && stand && !this.tracker.waiting) {
      const all = foldHeard(raw), since = all.filter(h => h.t >= breath)
      if (this.tracker.restarts(word, all.filter(h => h.t > stand.saidTo + 0.01 && h.t < breath), since)) {
        // the two pieces may have passed for the word already
        this.gap.inWord = false
        if (this.tracker.cur > word) this.tracker.load(stand)
        this.recent = this.recent.filter(x => x.i < word)
      }
    }
    if (this.gap.inWord) paused = false
    this.breath = paused ? breath : Math.max(this.breath, start)
    this.raw = raw.filter(x => x.t >= this.breath)
    this.phrase = Infinity
    await this.follow(foldHeard(this.raw), quiet)
    if (epoch !== this.epoch) return
    if (quiet) this.readTo = now
    // the breath before is done with: less sound, a quicker look
    if (paused && this.tracker && this.trusted) this.keepFrom(breath - 0.25)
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
    const found = await this.deps.begins(letters)
    if (epoch !== this.epoch) return
    // reciters begin at the head of a verse more often than inside one
    const off = (h: Start) => h.off + (h.p === 1 ? 0 : 0.5)
    const hits = found.sort((a, b) => off(a) - off(b)), best = hits[0]
    if (!best || best.off > 0.2 * letters.length) return
    // how much worse the next place must fit: more when little was heard, or was not heard well
    const clear = (letters.length < 12 ? 1.6 : 1) + 0.35 * best.off
    const rivals = hits.filter(h => h === best || (off(h) < off(best) + clear && !(h.s === best.s && h.a === best.a && Math.abs(h.p - best.p) <= 2)))
    if (rivals.length === 1) { await this.settle(best, heard, quiet); return }
    if (quiet && heard.length >= 12) this.tell({ type: 'choose', hits: rivals.slice(0, 5) })
  }
  private async settle(at: { s: number; a: number; p: number }, heard: Heard[], quiet: boolean) {
    await this.goTo(at, true)
    if (this.tracker) await this.follow(heard, quiet)
  }

  // the verse these letters are from, when that is clearly not where the reciter should be
  private async elsewhere(letters: string, t: Tracker, cur: number): Promise<Hit | null> {
    letters = letters.slice(-60)
    if (letters.length < 8) return null
    const hits = await this.deps.find(letters).catch(() => []), best = hits[0] // no connection: the slip is told all the same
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
      const epoch = this.epoch, best = (await this.deps.find(heard.slice(0, head + 16).map(h => h.c).join('')).catch(() => []))[0]
      if (epoch !== this.epoch) return true
      const i = best && best.score >= 0.8 ? t.words.findIndex(w => w.s === best.s && w.a === best.a) : -2
      if (i === -2 || (i >= 0 && i <= t.cur)) return false
      await this.goTo(best, true)
    } else { this.tracker = null; this.tell({ type: 'lost' }) }
    this.settled = false
    return true
  }

  private soundsSince(time: number) { return this.raw.filter(x => x.t >= time - 0.01).length }
  // how many symbols the word is written with before the next one
  private length(t: Tracker, i: number) { return phonetizeWords(t.words.slice(i, i + 2).map(w => w.t)).spans[0][1] }
  private lettersAfter(time: number) { return foldHeard(this.raw).filter(h => h.t > time + 0.01) }

  // The word among the last ones that was said with other letters, or -1. Each is weighed in every look that has it whole:
  // heard right once, it was said right.
  private async misread(t: Tracker, r: Step, quiet: boolean): Promise<number> {
    const o = this.odds, raw = this.raw, cur = t.cur, epoch = this.epoch
    // the voice has gone on well past what the model wrote: a long vowel is still being held, and the word is not over
    const held = !quiet && this.voiced && this.end - (raw.at(-1)?.t ?? this.end) > HELD
    for (const [i, like] of r.like ?? []) this.sure.set(i, Math.max(like, this.sure.get(i) ?? 0))
    for (const { i, from: began } of this.recent) {
      if (!o || held || this.plain.has(i)) continue
      const here = r.at.get(i), before = r.at.get(i - 1), after = r.at.get(i + 1), like = (k: number) => r.like?.get(k) ?? 0
      if (!after && !(here && quiet && this.lettersAfter(here[1]).length <= 2)) continue
      // its last letters may pass for the next word's: the alif of «أَنۢبَآءِ», held, for that of «ٱلْغَيْبِ»
      if (!quiet && here && this.soundsSince(here[0]) < this.length(t, i)) continue
      const word = (k: number) => t.words[k]?.t
      if (!before && (!here || this.breath <= this.start || began < this.breath - 0.1)) continue // what is looked at may begin inside a word: left for review
      const from = before ? before[0] - 0.05 : -1
      const due = soundsDue({ prev: before && word(i - 1), word: word(i), next: after && word(i + 1) }, !after)
      const found = this.weigh(raw, o, from, due)
      if (found === undefined) continue
      if (!found) { this.plain.add(i); continue }
      // it may also be no more than a likeness, with the words around it somewhere else
      const placed = !before ? like(i) >= 0.5 : found.changed > 1 ? like(i - 1) >= 0.7 : (this.sure.get(i - 1) ?? 0) >= 0.6
      const limit = found.changed > 1 ? LETTERS : LETTER
      if (!placed || found.over <= limit) { this.doubt.delete(i); continue }
      const looks = (this.doubt.get(i) ?? 0) + 1
      this.doubt.set(i, looks)
      if (looks < 2 && !(after ? like(i + 1) >= 0.6 : before)) continue
      const other = await this.heardSo(before ? before[0] : this.breath, before ? from : this.breath - 0.05, due)
      if (epoch !== this.epoch || this.tracker !== t || t.cur !== cur) return -1
      if (other) return i
      this.plain.add(i)
    }
    return -1
  }
  // The model was made to hear a phrase whole, with silence on both sides, and a look is a piece cut out of one: good enough to
  // follow by, but a word drawn out, or the last of a verse, may leave it before it can be judged. So when the reciter takes
  // a breath, it is heard whole: those words are weighed once more, and the vowels and tajweed of all in it are looked at.
  // The first with other letters, or with a slip in them, or null.
  private async review(t: Tracker): Promise<Slip | null> {
    // the look may hold the next breath too: its words wait for its own end
    // and of those said long ago, in a recitation with hardly a pause, the sound is no longer kept
    const over = this.phrase, { wave, first, on } = this.kept(), oldest = first > 0 && on.slice(0, 3).includes(true) ? first + 2 : 0 // kept from a silence on: nothing of them was cut
    const all = this.recent.filter(x => x.from > oldest && x.from < over), left = all.filter(x => !this.plain.has(x.i)), epoch = this.epoch, cur = t.cur
    const said = new Map(this.recent.map(x => [x.i, x]))
    this.recent = this.recent.filter(x => x.from >= over)
    if (!(this.checkTajweed ? all : left).length || this.behind) return null
    const frame = (s: number) => Math.min(on.length - 1, Math.max(0, Math.round((s - first) * 10)))
    // the phrase: from the silence before the first of them to the one after the last
    let a = frame(Math.min(...all.map(x => x.from))), z = frame(Math.max(...all.map(x => x.from)))
    while (a > 0 && on.slice(Math.max(0, a - 4), a).includes(true)) a--
    while (z < Math.min(on.length, frame(over) + 1) && on.slice(z, z + 4).includes(true)) z++
    // a short stop between two verses ends a phrase too: together they may be longer than the model takes
    const parts: { words: Said[]; a: number; z: number }[] = [{ words: [], a, z }]
    all.forEach((x, k) => {
      if (k && t.words[x.i].a !== t.words[all[k - 1].i].a) {
        const f = frame(x.from)
        let q = f
        while (q > f - 6 && q > 0 && (on[q] || on[q - 1])) q--
        if (q > f - 6 && q > parts.at(-1)!.a) { parts.at(-1)!.z = q - 1; parts.push({ words: [], a: q + 1, z }) }
      }
      parts.at(-1)!.words.push(x)
    })
    const gone = () => epoch !== this.epoch || this.tracker !== t || t.cur !== cur
    for (const part of parts) {
      const mine = part.words.filter(x => left.includes(x)), starts = first + part.a / 10, ends = first + part.z / 10
      if (!mine.length && !this.checkTajweed) continue
      const skip = Math.max(0, part.a - 3, frame((part.words[0].before ?? part.words[0].from) - 2)), stop = Math.min(on.length, part.z + 3)
      const got = await this.hear(wave.subarray(skip * FRAME, stop * FRAME), on.slice(skip, stop), first + skip / 10)
      if (gone()) return null
      if (!got?.odds || !got.raw.length) continue
      for (const { i, from: began, before: known } of mine) {
        const before = known ?? said.get(i - 1)?.from, next = said.get(i + 1), joined = before !== undefined && before >= starts - 0.2
        if (joined ? (this.sure.get(i - 1) ?? 0) < 0.6 : began - starts > 0.5) continue // where it began is not known well enough
        const word = (k: number) => t.words[k].t, after = !!next && next.from < ends + 1 // a short stop may be none: «وَلَلْـَٔاخِرَةُ خَيْرٌ» is still said with its ta
        const due = soundsDue({ prev: joined ? word(i - 1) : undefined, word: word(i), next: after ? word(i + 1) : undefined }, !after)
        const from = joined ? before - 0.05 : starts - 0.05, found = this.weigh(got.raw, got.odds, from, due)
        if (!found || found.over <= (found.changed > 1 ? LETTERS : LETTER)) continue
        const other = await this.heardSo(joined ? before : starts, from, due, ends + 0.3)
        if (gone()) return null
        if (other) return { i }
      }
      if (!this.checkTajweed) continue
      const clear = part.a >= 2 && !on[part.a - 1] && !on[part.a - 2] // silence was kept before it: its first sounds are whole
      const ours = (raw: RawSymbol[]) => {
        const found = this.remarks(t, part.words, raw.filter(x => x.t < ends + 0.3), starts, clear)
        // stopped inside the next word, so not on this one; or inside a verse, with the long vowel it ends in not yet said: broken off
        const last = t.cur - 1, w = t.words[last], next = t.words[t.cur]
        if (this.half || (found.get(last)?.rule === 'natural' && next?.s === w?.s && next?.a === w?.a)) found.delete(last)
        return found
      }
      // the reciter is stopped only when one more hearing says the same, a little slower or a little faster: what the model names wrong once it
      // seldom does again. The second is needed only for what the first did not say
      const doubted = ours(got.raw), sure = new Map<number, Remark>()
      for (const slower of [SPEEDS[0], SPEEDS[2]]) {
        if (!doubted.size || this.behind) break
        const again = await this.hear(wave.subarray(skip * FRAME, stop * FRAME), on.slice(skip, stop), first + skip / 10, slower)
        if (gone()) return null
        const then = again ? ours(again.raw) : null
        for (const [i, r] of doubted) if (then?.get(i)?.rule === r.rule) { sure.set(i, r); doubted.delete(i) }
      }
      // A word paused at inside a verse with a sound in it cut short may be broken off: what comes next tells
      const end = t.cur - 1, short = sure.get(end), next = t.words[t.cur]
      if (short && ['ghunnah', 'idgham_ghunnah', 'shadda', 'qalqalah'].includes(short.rule) && next?.s === t.words[end].s && next.a === t.words[end].a) {
        this.late = { i: end, remark: short, at: this.end }
        sure.delete(end)
      }
      if (sure.size) { const i = Math.min(...sure.keys()); return { i, remark: sure.get(i)! } }
    }
    return null
  }
  // The same while they go on, so that a slip in the vowels or tajweed is told a word later and not at the end of the breath. What
  // this look heard is only a first glance: it is a piece cut out of a phrase. A word it doubts is heard again from the
  // beginning of the breath, and the reciter is stopped when two hearings of three say the same.
  private async slipped(t: Tracker): Promise<Slip | null> {
    const words = this.recent.filter(x => x.from >= this.breath - 0.1)
    // a word's last sounds hang on the next one, which may pass for said on its first letter, or on the last of this one: as many
    // sounds must have been heard since it began as it has, and some more
    const after = (i: number) => {
      const said = words.find(x => x.i === i)
      return !!said && words.some(x => x.i === i + 1) && this.soundsSince(said.from) >= this.length(t, i) + 5
    }
    const open = (found: Map<number, Remark>) => [...found].filter(([i]) => after(i)).sort((a, b) => a[0] - b[0])[0]
    const found = words.length > 1 ? this.remarks(t, words, this.raw, this.breath, false, this.pace.copy()) : new Map<number, Remark>(), doubt = open(found)
    for (const { i } of words.slice(1)) if (after(i)) this.glanced.add(i)
    for (const { i } of words) if (after(i) && !found.has(i)) this.fine.add(i)
    if (!doubt || this.behind) return null
    const [i, remark] = doubt, epoch = this.epoch, cur = t.cur, { wave, first, on } = this.kept()
    const frame = (s: number) => Math.min(on.length - 1, Math.max(0, Math.round((s - first) * 10)))
    // in a breath too long for the model, from a few words before it
    const k = this.recent.findIndex(x => x.i === i)
    let from = k, a = frame(this.recent[k].from)
    while (a > 0 && on.slice(Math.max(0, a - 4), a).includes(true) && on.length - a < 200) a--
    while (from > 0 && this.recent[from - 1].from >= first + a / 10 - 0.1) from--
    const whole = a < 4 || !on.slice(a - 4, a).includes(true), said = this.recent.slice(from), starts = first + a / 10, skip = Math.max(0, a - (whole ? 3 : 0))
    let agreed = 0, heard = 0
    for (const slower of [1, SPEEDS[0], SPEEDS[2]]) {
      if (this.behind) return null
      const got = await this.hear(wave.subarray(skip * FRAME), on.slice(skip), starts - (a - skip) / 10, slower)
      if (epoch !== this.epoch || this.tracker !== t || t.cur !== cur) return null
      heard++
      if (got && this.remarks(t, said, got.raw, starts, whole && a >= 2, this.pace.copy()).get(i)?.rule === remark.rule) agreed++
      if (agreed === 2) return { i, remark }
      if (heard - agreed === 2) break
    }
    this.passed.add(i)
    return null
  }
  // the vowels and tajweed of a breath's words: each run of them, for a reciter may go back to repeat some
  private remarks(t: Tracker, all: Said[], raw: RawSymbol[], starts: number, clear: boolean, pace = this.pace) {
    const out = new Map<number, Remark>()
    for (let a = 0, z = 1; a < all.length; a = z++) {
      while (z < all.length && all[z].i === all[z - 1].i + 1) z++
      const hole = z < all.length && all[z].i > all[z - 1].i // a word between them was too faint to be placed: they did not stop before it
      const run = all.slice(a, z), from = a || run[0].from - starts > 0.5 ? run[0].from - 0.05 : -Infinity, // words before them were judged already
        to = z < all.length ? all[z].from - 0.05 : Infinity
      const found = checkPhrase(run.map(x => t.words[x.i].t), raw.filter(x => x.t >= from && x.t < to), pace, clear && from === -Infinity)
      found.forEach((remark, k) => { if (remark && !(hole && k === run.length - 1) && !this.passed.has(run[k].i)) out.set(run[k].i, remark) })
    }
    return out
  }
  // A letter the model names wrong it seldom names wrong again when the same sound is a little slower or faster, or begins
  // elsewhere; one that was said is there each time. So a word is heard three times more before the reciter is stopped at it.
  private heardSo(at: number, from: number, due: ReturnType<typeof soundsDue>, to = Infinity): Promise<boolean> {
    return this.eachTime(at, to, (raw, odds) => {
      const found = this.weigh(raw, odds, from, due)
      return found === undefined ? undefined : !!found && found.over > (found.changed > 1 ? LETTERS : LETTER)
    })
  }
  // wrong: whether it is in this hearing too; undefined: nothing can be told from this one, for or against
  private async eachTime(at: number, to: number, wrong: (raw: RawSymbol[], odds: Sound) => boolean | undefined): Promise<boolean> {
    const { wave, first, on } = this.kept()
    // with what was said before it, in the breath before too: a word cut off from it is heard badly, and each time alike
    const near = Math.max(0, Math.round((at - 2 - first) * 10)), stop = Math.min(on.length, Math.round((to - first) * 10))
    // and at last in its whole breath, as the model was made to hear: cut at one place, a letter may be named wrong each time
    let whole = Math.max(0, Math.min(on.length - 1, Math.round((at - first) * 10)))
    while (whole > 0 && on.slice(Math.max(0, whole - 4), whole).includes(true)) whole--
    let agreed = 0
    for (const slower of [...SPEEDS, 1]) {
      const last = slower === 1, skip = last ? Math.max(0, whole - 3) : near
      if (last && Math.abs(skip - near) < 3) break
      if (this.behind) return false // too slow a phone for it: falling behind the voice loses more
      const got = await this.hear(wave.subarray(skip * FRAME, stop * FRAME), on.slice(skip, stop), first + skip / 10, slower)
      if (!got?.odds || !got.raw.length) return false
      const found = wrong(got.raw, got.odds)
      if (found === undefined) continue
      if (!found) return false
      if (!last) agreed++
    }
    return agreed >= SPEEDS.length - 1
  }
  // The word due was come to by reading: the one before it is plain in the same breath and, near a verse's beginning, all of them. What is
  // said once a verse is over, «آمين» or a takbir, may pass for the first words of the next, or be heard while a word is still due.
  private led(t: Tracker, r: Step): boolean {
    const p = t.words[t.cur]?.p ?? 0
    if (p < 2) return false
    for (let i = t.cur - 1; i >= t.cur - (p < 4 ? p - 1 : 1); i--) if ((r.like?.get(i) ?? 0) < 0.8) return false
    return true
  }
  // Another word said, and a stop at it: nothing after it shows it, and the reciter would hear of it only once they had gone on, at
  // a verse's end in the next one. It is weighed against the text and heard again as any other before they are stopped.
  private async strayed(t: Tracker, r: Step, heard: Heard[]): Promise<boolean> {
    const plain = (raw: RawSymbol[]) => foldHeard(raw.filter(x => x.p >= CLEAR))
    if (!this.led(t, r) || !t.strayed(plain(this.raw)) || this.likely(t, r, t.cur)) return false
    const epoch = this.epoch, cur = t.cur, at = this.lettersAfter(t.saidTo)[0].t, same = () => epoch === this.epoch && this.tracker === t && t.cur === cur
    const off = await this.eachTime(at, this.phrase, raw => same() && t.strayed(plain(raw)))
    if (!off || !same()) return false
    if (!this.trusted && this.said < 8) {
      if (await this.misplaced(heard, t)) return false
      this.trusted = true
    }
    return same()
  }
  // The same for a word stopped at with other letters in it, near enough to its own to be left waiting for more: «أَحَبّ» for «أَحَد».
  // One broken off has fewer letters than it should, and nothing is told of it.
  private async halfSaid(t: Tracker, r: Step): Promise<boolean> {
    const i = t.cur, w = t.words[i], before = r.at.get(i - 1), epoch = this.epoch
    if (!w || w.optional || !this.odds || !before || !r.at.has(i) || !this.led(t, r)) return false
    const said = foldHeard(this.raw).filter(h => h.t >= r.at.get(i)![0] - 0.01).map(h => h.c).join('')
    if (said.length < w.f.length && w.f.startsWith(said)) return false
    const due = soundsDue({ prev: t.words[i - 1].t, word: w.t }, true), from = before[0] - 0.05, found = this.weigh(this.raw, this.odds, from, due)
    if (!found || found.over <= (found.changed > 1 ? LETTERS : LETTER)) return false
    return await this.heardSo(before[0], from, due, this.phrase) && epoch === this.epoch && this.tracker === t && t.cur === i
  }
  private stopAt(t: Tracker, { i, remark }: Slip) {
    const { kind } = t.refuse(i)
    this.showBefore(t, i)
    this.tell({ type: 'mistake', at: t.words[i], ...(remark ? { kind: remark.kind, msg: remark.msg } : { kind }) })
    this.forget()
    this.keepFrom(this.now - 0.2) // what follows is the correction
  }
  // what was said in the place of a word, against the nearest of the ways it may be said
  private weigh(raw: RawSymbol[], o: Sound, from: number, due: ReturnType<typeof soundsDue>): Other | null | undefined {
    const heard = raw.filter(x => x.t >= from)
    if (!heard.length) return undefined
    // what was heard after it, in another breath, is no part of these words
    const a = o.at.findIndex(x => x >= Math.max(from, raw[0].t - 0.1)), z = o.at.findIndex(x => x >= heard.at(-1)!.t + 0.4), end = z < 0 ? o.at.length : z
    if (a < 0 || end - a < 4) return undefined
    const size = o.lp.length / o.at.length, last = o.at[end - 1]
    const wrote = heard.filter(x => x.t <= last + 0.01).map(x => ({ c: x.c, frame: Math.max(0, o.at.findLastIndex(f => f <= x.t + 0.005) - a) }))
    let least: Other | undefined
    for (const d of due) {
      const x = otherWord(o.lp.subarray(a * size, end * size), end - a, d.phonemes, d.start, d.end, wrote)
      if (x === null) return null
      if (x && (!least || x.over < least.over)) least = x
    }
    return least
  }

  // The words said that may now be shown
  private show(t: Tracker, may: (i: number, said: number) => boolean) {
    const now = [...this.unshown].filter(([i, said]) => may(i, said)).map(([i]) => i)
    now.forEach(i => this.unshown.delete(i))
    if (now.length) this.tell({ type: 'right', words: now.map(i => t.words[i]) })
  }
  // stopped at a word: those before it were right, and it is not, nor is anything said after it shown
  private showBefore(t: Tracker, i: number) { this.show(t, k => k < i); this.unshown.clear() }

  private async follow(heard: Heard[], quiet: boolean) {
    const t = this.tracker!, epoch = this.epoch, stopped = t.waiting, was = t.cur
    await this.extend()
    if (epoch !== this.epoch) return
    const saidTo = t.saidTo, aside = t.aside(heard, this.breath > saidTo && this.gap.at > saidTo)
    if (aside) {
      this.raw = this.raw.filter(x => x.t < aside[0] || x.t >= aside[1])
      heard = foldHeard(this.raw)
    }
    let r = t.step(heard, quiet)
    if (r.mistake && !stopped && !r.done.length && saidTo > 0 && this.breath > saidTo - 0.1) {
      const better = await this.again(t, quiet, r.mistake.i)
      if (epoch !== this.epoch || this.tracker !== t) return
      if (better) ({ heard, r } = better)
    }
    if (r.mistake && !stopped) {
      const said = this.asWritten(t, r, quiet)
      if (said) ({ heard, r } = said)
    }
    this.half = !r.mistake && !r.away && r.at.has(t.cur)
    if ((r.mistake || r.away) && !this.trusted && this.said < 8) {
      if (await this.misplaced(heard, t)) return
      this.trusted = true
    }
    if (r.done.length) {
      const said = r.done.map(i => t.words[i]).filter(w => w.a > 0)
      this.said += said.length
      for (const i of r.done) if (t.words[i].a > 0) this.unshown.set(i, this.now)
      if (said.length) this.tell({ type: 'done', words: said, next: t.words[t.cur] ?? null })
      const whole = r.done.filter(i => t.words[i].a > 0 && !t.words[i].optional)
      this.recent = [...this.recent, ...whole.map(i => ({ i, from: r.at.get(i)?.[0] ?? 0, before: r.at.get(i - 1)?.[0] }))].slice(-60)
      if (epoch !== this.epoch) return
    }
    // words heard plainly are shown before anything is heard again: that takes a while on a phone
    if (!r.mistake && !r.away && !t.waiting) this.show(t, i => i !== this.late?.i && !this.doubt.has(i) && Math.max(this.sure.get(i) ?? 0, r.like?.get(i) ?? 0) >= PLAIN)
    let slip: Slip | null = null
    if (this.late && !r.mistake && !r.away && !t.waiting) {
      const { i, remark, at } = this.late, again = r.at.get(i)
      if (again && again[0] > at) { // said again: it is listened to afresh
        this.late = null
        this.recent = [...this.recent.filter(x => x.i < i), { i, from: again[0], before: r.at.get(i - 1)?.[0] }, ...this.recent.filter(x => x.i > i)]
      } else if (t.cur > i + 1) slip = { i, remark }
    }
    const letters = slip || r.mistake || t.waiting ? -1 : await this.misread(t, r, quiet)
    if (letters >= 0) slip = { i: letters }
    if (!slip && !r.mistake && !t.waiting && epoch === this.epoch && this.tracker === t) slip = quiet ? await this.review(t) : this.checkTajweed && !r.away && !this.slow ? await this.slipped(t) : null // too slow for both: at the end of the breath
    if (epoch !== this.epoch || this.tracker !== t) return
    if (quiet && !slip && !r.mistake && !r.away && !t.waiting && (await this.strayed(t, r, heard) || await this.halfSaid(t, r))) slip = { i: t.cur }
    if (epoch !== this.epoch || this.tracker !== t) return
    if (slip) { this.stopAt(t, slip); return }
    const judged = (i: number) => this.plain.has(i) && (!this.checkTajweed || this.fine.has(i) || this.passed.has(i))
    this.show(t, (i, said) => i < (r.mistake?.i ?? Infinity) && i !== this.late?.i && (quiet || judged(i) || (!this.doubt.has(i) && (this.sure.get(i) ?? 0) >= PLAIN) || this.now - said > UNSURE))
    // told once the last word too has been listened to: nothing is after it
    if (t.cur >= t.words.length && !t.waiting && (quiet || !r.done.length)) { this.tell({ type: 'finished' }); return }
    if (r.mistake || r.away) {
      const letters = r.away ?? heard.filter(h => h.t > t.saidTo + 0.01).map(h => h.c).join('')
      const edge = stopped ? t.cur : was // stopped, only a verse before this one is going back
      let hit = await this.elsewhere(letters, t, edge)
      if (epoch !== this.epoch) return
      const place = hit ? t.words.findIndex(w => w.s === hit!.s && w.a === hit!.a && w.p === hit!.p) : -1
      const beside = place >= 0 && Math.abs(place - (r.mistake?.i ?? was)) < 4 // it is where they should be, badly heard
      if (beside) hit = null
      // more letters than a word or two are not taken for one word said wrong
      if (quiet && !r.mistake && !hit && !beside && letters.length < 10 && await this.strayed(t, r, heard)) { this.stopAt(t, { i: t.cur }); return }
      if (epoch !== this.epoch || this.tracker !== t) return
      const back = hit && place < edge ? place : -1
      // going back over what was recited is how a slip is corrected: not a slip itself
      if (back >= 0 && (stopped || edge - back <= 40)) {
        t.rewind(back)
        this.show(t, () => true)
        this.forget()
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
        this.showBefore(t, t.words.indexOf(due))
        this.tell(hit ? { type: 'mistake', at: due, kind: 'verse', heard: hit } : { type: 'mistake', at: due, kind: r.mistake!.kind })
        this.forget()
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
    // and the word before one that was not yet heard with its own letters
    const open = this.recent.find(({ i }) => i >= t.cur - 3 && (!this.plain.has(i) || (this.checkTajweed && !this.slow && !this.glanced.has(i))) && r.at.has(i))?.i ?? Infinity
    const first = r.at.get(open - 1) ?? r.at.get(open)
    this.keepFrom(first ? Math.min(r.from, first[0] - 0.25) : r.from)
  }
}
