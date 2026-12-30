// The voice as it is heard: the streaming model writes 8 frames for each 0.32 s of sound, once, and they are kept here for
// the listener to read. Its times are the listener's own: the sound it has taken in, without what came while it was held.
import { PHONEMES, RATE, type RawSymbol } from './mel.ts'
import type { Sound } from './listen.ts'

export const WINDOW = 45, SHIFT = 32 // frames of 10 ms the model reads at a time, and moves on by
export const OUT = 8, STEP = 0.04 // the frames it gives for them, and their length in seconds
const LAG = 0.1 // it names a sound this long after it was said
const KEPT = 200 // blocks: about a minute, more than the listener ever goes back
const SIZE = PHONEMES.length + 1

// how many blocks this much sound is enough for
export const blocks = (samples: number) => Math.max(0, Math.floor((Math.floor((samples - 400) / 160) + 1 - WINDOW) / SHIFT) + 1)

export class Live {
  private got: Float32Array[] = []
  private dropped = 0 // blocks no longer kept
  private waiting: { for: number; go: () => void }[] = []
  private over = false
  private get have() { return this.dropped + this.got.length }

  add(lp: Float32Array) {
    this.got.push(lp)
    if (this.got.length > KEPT) { this.got.shift(); this.dropped++ }
    this.wake()
  }
  end() { this.over = true; this.wake() }
  private wake() {
    const go = this.waiting.filter(w => this.over || w.for <= this.have)
    this.waiting = this.waiting.filter(w => !go.includes(w))
    go.forEach(w => w.go())
  }

  frames = (now: number) => OUT * blocks(Math.round(now * RATE))
  // what was heard between these times, when the model has read up to the second
  read = async (from: number, now: number): Promise<{ raw: RawSymbol[]; odds: Sound | null } | null> => {
    const end = this.frames(now)
    if (end / OUT > this.have && !this.over) await new Promise<void>(go => this.waiting.push({ for: end / OUT, go }))
    const a = Math.max(this.dropped * OUT, Math.ceil((from + LAG) / STEP))
    if (this.over || end - a < 2) return null
    const lp = new Float32Array((end - a) * SIZE)
    for (let f = a; f < end; f++) {
      const b = this.got[Math.floor(f / OUT) - this.dropped], k = (f % OUT) * SIZE
      lp.set(b.subarray(k, k + SIZE), (f - a) * SIZE)
    }
    const at = Array.from({ length: end - a }, (_, i) => (a + i + 0.5) * STEP - LAG), raw: RawSymbol[] = []
    for (let i = 0, before = 0; i < at.length; i++) {
      const o = i * SIZE
      let best = 0
      for (let v = 1; v < SIZE; v++) if (lp[o + v] > lp[o + best]) best = v
      if (best && best !== before) raw.push({ c: PHONEMES[best - 1], p: Math.exp(lp[o + best]), t: at[i] })
      before = best
    }
    return { raw, odds: { lp, at } }
  }
}
