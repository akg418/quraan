// Listening: takes the microphone's audio, has the latest stretch of it turned into letters, finds which verse is
// being recited, then follows it. Knows nothing of the microphone, the model or the page, so it can be tested on files.
import { fold } from './fold.ts'
import { Tracker, type Expected, type Heard, type Mistake } from './track.ts'

export type Hit = { s: number; a: number; p: number; page: number; score: number }
export type Deps = {
  read: (wave: Float32Array) => Promise<{ c: string; t: number }[]> // speech to letters
  find: (letters: string) => Promise<Hit[]>
  words: (s: number, a: number) => Promise<Expected[]> // from this verse on
}
export type Event =
  | { type: 'found'; at: Expected }
  | { type: 'choose'; hits: Hit[] } // several verses begin this way
  | { type: 'done'; words: Expected[]; next: Expected | null }
  | { type: 'mistake'; at: Expected; kind: Mistake['kind'] | 'verse'; heard?: Hit }
  | { type: 'finished' }

const RATE = 16000, FRAME = 1600

// the letters heard, folded like the mushaf's words but each with its time
export function foldHeard(raw: { c: string; t: number }[]): Heard[] {
  const out: Heard[] = []
  raw.forEach((x, i) => {
    let c = x.c
    if ((c === 'و' || c === 'ى') && raw[i + 1]?.c === '\u0670') return
    c = fold(c)
    if (!c || (c === 'ا' && out.at(-1)?.c === 'ا')) return
    out.push({ c, t: x.t })
  })
  return out
}

export class Listener {
  tracker: Tracker | null = null
  private wave = new Float32Array(0) // the stretch being looked at
  private start = 0 // its time since listening began, in seconds
  private fresh = 0 // samples since the last look
  private levels: number[] = [] // loudness of each 0.1 s of the stretch
  private floor = 0.01
  private settled = false // already looked at since the last sound
  private more: Promise<void> | null = null
  // a place found from a few words may be the wrong one: at the first disagreement it is looked for again, once
  private trusted = true
  private said = 0
  private foundAt = ''
  private deps: Deps
  private tell: (e: Event) => void
  constructor(deps: Deps, tell: (e: Event) => void) { this.deps = deps; this.tell = tell }

  push(chunk: Float32Array) {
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
  get level() { return this.levels.at(-1) ?? 0 }
  get ready() { return this.fresh >= RATE * 0.7 }

  private keepFrom(seconds: number) {
    const cut = Math.min(this.wave.length, Math.max(0, Math.round(((seconds - this.start) * RATE) / FRAME) * FRAME))
    if (!cut) return
    this.wave = this.wave.slice(cut)
    this.levels = this.levels.slice(cut / FRAME)
    this.start += cut / RATE
  }
  private get now() { return this.start + this.wave.length / RATE }

  // start following from this word (chosen by the reader, or found)
  async goTo(hit: { s: number; a: number; p: number }, keepAudio = false) {
    const words = await this.deps.words(hit.s, hit.a)
    let i = Math.max(0, words.findIndex(w => w.s === hit.s && w.a === hit.a && w.p === hit.p))
    // a match that begins on a verse's last word is the verse after it
    if (keepAudio && hit.p > 1 && words[i + 1] && words[i + 1].a !== hit.a) { i++; while (words[i + 1] && words[i].a === 0) i++ }
    this.tracker = new Tracker(words, i, keepAudio)
    const place = `${words[i].s}:${words[i].a}`
    this.trusted = !keepAudio || place === this.foundAt
    this.foundAt = place
    this.said = 0
    if (!keepAudio) this.keepFrom(this.now - 0.3)
    this.tell({ type: 'found', at: words[i] })
  }
  restart() { this.tracker = null; this.foundAt = ''; this.keepFrom(this.now) }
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
    const loud = this.levels.map(this.loud), lastSound = loud.lastIndexOf(true)
    if (lastSound < 0) { this.keepFrom(this.now - 0.5); return }
    const quiet = this.levels.length - 1 - lastSound >= 6
    if (quiet && this.settled) return
    this.settled = quiet
    const limit = this.tracker ? 10 : 14
    if (this.wave.length > limit * RATE) this.keepFrom(this.now - limit)
    // long silences confuse the model: only 0.3 s of them is kept on each side of speech
    const start = this.start, kept: number[] = [], on = this.levels.map(this.loud)
    for (let i = 0, last = -9; i < on.length; i++) {
      if (on[i]) last = i
      if (i - last <= 3 || on.slice(i, i + 4).includes(true)) kept.push(i)
    }
    const speech = new Float32Array(kept.length * FRAME)
    kept.forEach((f, k) => speech.set(this.wave.subarray(f * FRAME, (f + 1) * FRAME), k * FRAME))
    if (speech.length < RATE * 0.5) return
    const heard = foldHeard(await this.deps.read(speech)).map(x => {
      const k = Math.min(kept.length - 1, Math.floor(x.t * 10))
      return { c: x.c, t: start + kept[k] / 10 + (x.t - k / 10) }
    })
    if (this.tracker) await this.follow(heard, quiet)
    else await this.search(heard, quiet)
  }

  private async search(heard: Heard[], quiet: boolean) {
    if (heard.length < 12) return
    const found = await this.deps.find(heard.map(h => h.c).join(''))
    // reciters begin at the head of a verse more often than inside one
    const hits = found.map(h => ({ ...h, score: h.score + (h.p === 1 ? 0.04 : 0) })).sort((a, b) => b.score - a.score)
    const best = hits[0]
    if (!best || best.score < 0.7) return
    const rivals = hits.filter(h => h.score > best.score - Math.max(0.08, 2.5 / heard.length))
    if (rivals.length === 1) { await this.goTo(best, true); await this.follow(heard, quiet); return }
    if (quiet && heard.length >= 14) this.tell({ type: 'choose', hits: rivals })
  }

  // the verse these letters are from, when that is clearly not where the reciter should be
  private async elsewhere(letters: string, t: Tracker): Promise<Hit | null> {
    if (letters.length < 12) return null
    const hits = await this.deps.find(letters), best = hits[0]
    const near = t.words.slice(Math.max(0, t.cur - 30), t.cur + 12)
    const here = (h: Hit) => near.some(w => w.s === h.s && w.a === h.a && Math.abs(w.p - h.p) <= 3)
    return best && best.score >= 0.75 && !hits.some(h => h.score > best.score - 0.1 && here(h)) ? best : null
  }

  private async follow(heard: Heard[], quiet: boolean) {
    const t = this.tracker!
    await this.extend()
    const r = t.step(heard, quiet)
    if ((r.mistake || r.away) && !this.trusted && this.said < 8) { this.tracker = null; this.settled = false; return }
    if (r.done.length) {
      const said = r.done.map(i => t.words[i]).filter(w => w.a > 0)
      this.said += said.length
      if (said.length) this.tell({ type: 'done', words: said, next: t.words[t.cur] ?? null })
      if (t.cur >= t.words.length) this.tell({ type: 'finished' })
    }
    if (r.mistake) {
      const heardHere = await this.elsewhere(heard.slice(-60).map(h => h.c).join(''), t)
      this.tell(heardHere ? { type: 'mistake', at: t.words[r.mistake.i], kind: 'verse', heard: heardHere } : { type: 'mistake', at: t.words[r.mistake.i], kind: r.mistake.kind })
      this.keepFrom(this.now - 0.2) // what follows is the correction
      return
    }
    if (r.away && !t.wrong) {
      const due = t.words[t.cur], best = await this.elsewhere(r.away, t)
      if (due && best) {
        t.stop()
        this.tell({ type: 'mistake', at: due, kind: 'verse', heard: best })
      }
      this.keepFrom(this.now - 0.2) // noise, or talk: nothing to judge
      return
    }
    // until the place is certain keep what led to it, in case it has to be looked for again
    if (r.from !== null && (this.trusted || this.said >= 8)) this.keepFrom(r.from)
  }
}
