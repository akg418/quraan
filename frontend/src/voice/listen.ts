// Listening: takes the microphone's audio, has the latest stretch of it turned into Quran phonetic symbols by
// HisnLabs Tajweed v2, finds which verse is being recited, follows it word by word, and checks tashkeel & tajweed.
import type { DecodeOut, RawSymbol } from './mel.ts'
import { checkPronunciation, heardToArabic, phonemeToFold, type Remark } from './phonetize.ts'
import { Tracker, fit, type Expected, type Heard, type Mistake } from './track.ts'

export type Hit = { s: number; a: number; p: number; page: number; score: number }
export type Deps = {
  read: (wave: Float32Array) => Promise<DecodeOut> // speech to Quran phonetic symbols
  find: (letters: string) => Promise<Hit[]>
  words: (s: number, a: number) => Promise<Expected[]> // from this verse on
}
export type Event =
  | { type: 'found'; at: Expected }
  | { type: 'heard'; text: string } // what is being said, while its place is not known
  | { type: 'lost' } // the place found was a wrong guess: looking again
  | { type: 'back'; at: Expected } // the reciter went back to repeat from here
  | { type: 'unsure' } // not the words due, and no verse either
  | { type: 'choose'; hits: Hit[] } // several verses begin this way
  | { type: 'done'; words: Expected[]; next: Expected | null; passed?: boolean }
  | { type: 'mistake'; at: Expected; kind: Mistake['kind'] | 'verse'; heard?: Hit }
  | { type: 'remark'; at: Expected; remark: Remark } // tashkeel or tajweed remark on a confirmed word
  | { type: 'finished' }

const RATE = 16000, FRAME = 1600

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
  private checked = new Set<string>() // avoid repeating a remark on the same word in one pass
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
  }
  private loud = (l: number) => l > Math.max(0.004, this.floor * 2.5)
  get speaking() { return this.levels.slice(-4).some(this.loud) }
  // 23 MB Tajweed v2 runs in ~30-80 ms, so looking every 0.35 s keeps tracking & mistake feedback snappy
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
    const words = await this.deps.words(from.s, from.a)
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
    this.checked.clear()
    if (!keepAudio) this.keepFrom(this.now - 0.3)
    this.tell({ type: 'found', at: words[i] })
  }
  restart() { this.epoch++; this.held = false; this.tracker = null; this.foundAt = ''; this.checked.clear(); this.keepFrom(this.now) }
  skip() { this.tracker?.skip(); this.keepFrom(this.now - 0.3) }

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
    // Shorter rolling window while following keeps inference super fast (~40 ms) without losing context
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
    const heard = foldHeard(raw)
    this.raw = raw
    if (this.tracker) await this.follow(heard, quiet)
    else await this.search(heard, quiet)
  }

  private showHeard(after = -1) {
    const text = heardToArabic(this.raw.filter(x => x.t > after)).trim()
    if (text.length > 4) this.tell({ type: 'heard', text })
  }

  private async search(heard: Heard[], quiet: boolean) {
    this.showHeard()
    if (heard.length < 10) return
    const epoch = this.epoch, found = await this.deps.find(heard.map(h => h.c).join(''))
    if (epoch !== this.epoch) return
    // reciters begin at the head of a verse more often than inside one
    const hits = found.map(h => ({ ...h, score: h.score + (h.p === 1 ? 0.04 : 0) })).sort((a, b) => b.score - a.score)
    const best = hits[0]
    if (!best || best.score < 0.7) return
    const rivals = hits.filter(h => h.score > best.score - Math.max(0.08, 2.5 / heard.length))
    if (rivals.length === 1) { await this.goTo(best, true); if (this.tracker) await this.follow(heard, quiet); return }
    if (quiet && heard.length >= 12) this.tell({ type: 'choose', hits: rivals })
  }

  // the verse these letters are from, when that is clearly not where the reciter should be
  private async elsewhere(letters: string, t: Tracker): Promise<Hit | null> {
    letters = letters.slice(-60)
    if (letters.length < 8) return null
    const hits = await this.deps.find(letters), best = hits[0]
    if (!best || best.score < (letters.length < 14 ? 0.88 : 0.75)) return null
    const here = fit(letters, t.words.slice(Math.max(0, t.cur - 12), t.cur + 12).map(w => w.f).join(''))
    if (here > best.score - 0.15 || (letters.length < 14 && here > 0.6)) return null
    // of verses alike, the one already recited is the likelier
    return hits.find(h => h.score > best.score - 0.05 && this.recited(h, t) >= 0) ?? best
  }
  // the place of a hit among the words already passed, or -1
  private recited(h: Hit, t: Tracker) { const i = t.words.findIndex(w => w.s === h.s && w.a === h.a && w.p === h.p); return i < t.cur ? i : -1 }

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

  private async follow(heard: Heard[], quiet: boolean) {
    const t = this.tracker!, epoch = this.epoch
    await this.extend()
    if (epoch !== this.epoch) return
    const r = t.step(heard, quiet)
    if ((r.mistake || r.away) && !this.trusted && this.said < 8) {
      if (await this.misplaced(heard, t)) return
      this.trusted = true
    }
    if (r.done.length) {
      const said = r.done.map(d => t.words[d.i]).filter(w => w.a > 0)
      this.said += said.length
      if (said.length) this.tell({ type: 'done', words: said, next: t.words[t.cur] ?? null, passed: r.passed })
      // Check tashkeel & tajweed on each confirmed non-optional word (using full raw phonetic symbols & probabilities)
      if (this.checkTajweed && !r.passed) {
        const lastDone = r.done.at(-1)!.i
        for (const d of r.done) {
          const w = t.words[d.i]
          if (!w || w.a <= 0 || w.optional) continue
          const wk = `${w.s}:${w.a}:${w.p}`
          if (this.checked.has(wk)) continue
          this.checked.add(wk)
          // Include neighboring word(s) so cross-word tajweed rules (ikhfa/iqlab/idgham/munfasil) evaluate properly
          const lo = Math.max(0, d.i - 1)
          const hi = Math.min(t.words.length - 1, d.i + 1)
          const ctxWords = t.words.slice(lo, hi + 1).map(x => x.t)
          const targetIdx = d.i - lo
          const padLo = d.firstT - 0.35
          const padHi = d.lastT + 0.35
          const sliceRaw = this.raw.filter(s => s.t >= padLo && s.t <= padHi)
          if (sliceRaw.length < 2) continue
          const remark = checkPronunciation(ctxWords, sliceRaw, targetIdx, {
            startOfBreath: d.i === 0 || (w.p === 1 && lo === d.i),
            endOfBreath: quiet && d.i === lastDone,
          })
          if (remark) {
            this.tell({ type: 'remark', at: w, remark })
            break // one clear remark at a time so the reciter isn't overwhelmed
          }
        }
      }
      if (t.cur >= t.words.length) this.tell({ type: 'finished' })
      if (epoch !== this.epoch) return
    }
    if (r.mistake || r.away) {
      const letters = r.away ?? heard.filter(h => h.t > t.saidTo + 0.01).map(h => h.c).join('')
      let hit = await this.elsewhere(letters, t)
      if (epoch !== this.epoch) return
      const place = hit ? t.words.findIndex(w => w.s === hit!.s && w.a === hit!.a && w.p === hit!.p) : -1
      const beside = place >= 0 && Math.abs(place - t.cur) < 4 // it is where they should be, badly heard
      if (beside) hit = null
      const back = hit && place < t.cur ? place : -1
      // going back over what was recited is how a slip is corrected: not a slip itself
      if (back >= 0 && (t.wrong || t.cur - back <= 40)) {
        t.rewind(back)
        this.checked.clear()
        this.settled = false
        this.tell({ type: 'back', at: t.words[back] })
        return
      }
      // one opening word of a verse, then another verse: that word was the other's too
      if (!r.mistake && hit && !t.wrong && t.words[t.cur]?.p === 2) t.cur--
      const due = t.words[r.mistake?.i ?? t.cur]
      if (r.mistake || (hit && due && !t.wrong)) {
        if (!r.mistake) t.stop()
        this.tell(hit ? { type: 'mistake', at: due, kind: 'verse', heard: hit } : { type: 'mistake', at: due, kind: r.mistake!.kind })
        this.keepFrom(this.now - 0.2) // what follows is the correction
        return
      }
      // not known yet: more of it may tell. Said to be unclear once there is enough of it, or they have paused
      this.showHeard(t.saidTo)
      if (r.foreign && !beside && (letters.length >= 18 || (quiet && letters.length >= 10))) this.tell({ type: 'unsure' })
      if (letters.length >= 36) this.keepFrom(this.now - 0.2)
      return
    }
    // until the place is certain keep what led to it, in case it has to be looked for again
    if (r.from !== null && (this.trusted || this.said >= 8)) this.keepFrom(r.from)
  }
}
