// Was another word said, or another letter in it? The model names one letter for each sound, and in a right recitation that
// name is wrong in one word of every hundred or so. So what it wrote is not believed as it is: the text is weighed whole
// against the sound, and the same text with what was written in the place of the word; the word is wrong only if that is far
// likelier.
import { PHONEMES } from './mel.ts'

const SIZE = PHONEMES.length + 1 // 0 is the blank
const ID = new Map<string, number>(PHONEMES.map((c, i) => [c, i + 1]))
const CONSONANTS = [...'ءبتثجحخدذرزسشصضطظعغفقكلمنه'].map(c => ID.get(c)!)
const JIM = ID.get('ج')!, DAL = ID.get('د')!, LIKELY = -2 // natural log
const plus = (a: number, b: number) => (a === -Infinity ? b : b === -Infinity ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)))

// CTC over the text with a blank before, between and after its symbols: how likely it is, or its best path.
// With least the text may have been left off anywhere past its first least symbols: the likeliest such part counts.
// Loose, there may be other sound before and after it, taken as the model wrote it: the words around these are cut roughly.
const CUT = 3
type Walk = { path?: [first: number, last: number][]; least?: number; loose?: boolean }
function walk(lp: Float32Array, frames: number, y: number[], { path, least = y.length, loose }: Walk = {}): number {
  const L = y.length * 2 + 1, at = (i: number) => (i & 1 ? y[i >> 1] : 0), from: Int32Array[] = []
  const wrote = new Float64Array(frames + 1) // the likelihood of whatever the model wrote, up to each frame
  if (loose) for (let t = 0; t < frames; t++) {
    let best = -Infinity
    for (let c = 0; c < SIZE; c++) best = Math.max(best, lp[t * SIZE + c])
    wrote[t + 1] = wrote[t] + best
  }
  let row = new Float64Array(L).fill(-Infinity), most = -Infinity, stop = [frames - 1, L - 1]
  row[0] = lp[0]
  row[1] = lp[y[0]]
  const leave = (t: number) => {
    if (t < frames - 1 && !loose) return
    for (let i = L - 1; i >= Math.max(2, least * 2); i -= 2) {
      const v = plus(row[i], row[i - 1]) + (t < frames - 1 ? wrote[frames] - wrote[t + 1] - CUT : 0)
      if (v > most) { most = v; stop = [t, row[i] > row[i - 1] ? i : i - 1] }
    }
  }
  leave(0)
  for (let t = 1; t < frames; t++) {
    const next = new Float64Array(L).fill(-Infinity), came = new Int32Array(path ? L : 0)
    for (let i = 0; i < L; i++) {
      let v = row[i], k = i
      for (let b = 1; b <= 2 && b <= i; b++) {
        if (b === 2 && (!(i & 1) || at(i) === at(i - 2))) break
        if (!path) v = plus(v, row[i - b])
        else if (row[i - b] > v) { v = row[i - b]; k = i - b }
      }
      // a sound held or doubled is written more than once, with blanks between
      if (i & 1) {
        if (!path) v = plus(v, row[i + 1])
        else if (row[i + 1] > v) { v = row[i + 1]; k = i + 1 }
      }
      if (loose && i < 2 && wrote[t] - CUT > v) { v = wrote[t] - CUT; k = -1 }
      next[i] = v + lp[t * SIZE + at(i)]
      if (path) came[i] = k
    }
    row = next
    from.push(came)
    leave(t)
  }
  if (path) for (let [t, i] = stop; t >= 0 && i >= 0; t--) {
    if (i & 1) { const p = (path[i >> 1] ??= [t, t]); p[0] = t }
    if (t) i = from[t - 1][i]
  }
  return most
}
const symbols = (text: string) => {
  const y: number[] = [], at: number[] = [] // at: the symbol each character of the text belongs to
  for (const c of text) {
    const id = ID.get(c)
    if (id && id !== y.at(-1)) y.push(id)
    at.push(Math.max(0, y.length - 1))
  }
  return { y, at }
}

// The text against what the model wrote of the sound: how much likelier that is, and where the text's symbols would be.
// Only as much of the text as was said is taken, but no less than its first least characters.
export function against(lp: Float32Array, frames: number, wrote: string, text: string, least: number): { over: number; at: { c: string; frame: number }[] } | null {
  const w = symbols(wrote).y, { y, at } = symbols(text), need = (at[Math.min(least, at.length) - 1] ?? 0) + 1
  if (!w.length || !y.length || need * 1.2 > frames) return null
  const path: [number, number][] = [], over = walk(lp, frames, w) - walk(lp, frames, y, { least: need, loose: true })
  walk(lp, frames, y, { path, least: need, loose: true })
  return { over, at: path.map((p, i) => ({ c: PHONEMES[y[i] - 1], frame: p[0] })) }
}

// how many symbols must be put in, left out or changed to make one of the other
function differ(a: number[], b: number[]): number {
  let row = b.map((_, j) => j + 1)
  row.unshift(0)
  a.forEach((x, i) => {
    const next = [i + 1]
    b.forEach((z, j) => next.push(Math.min(row[j] + (x === z ? 0 : 1), row[j + 1] + 1, next[j] + 1)))
    row = next
  })
  return row[b.length]
}

// The word from start to end of the text against what the model wrote between the words around it: how much likelier that is,
// if it has other letters. Null if its letters are as they should be, undefined if that cannot be told. Its vowels are not
// for this to judge.
export type Other = { over: number; changed: number }
export function otherWord(lp: Float32Array, frames: number, text: string, start: number, end: number, wrote: { c: string; frame: number }[]): Other | null | undefined {
  const { y, at } = symbols(text), last = at[end - 1] // the word's own symbols
  let first = at[start]
  if (first === undefined || last === undefined || y.length * 1.2 > frames) return undefined
  // with no word before it, its first letter runs into sound that is not known
  if (!first) first = Math.min(last, y.findIndex(c => CONSONANTS.includes(c)) + 1)
  const letters = (z: number[]) => z.filter(c => CONSONANTS.includes(c))
  if (letters(symbols(wrote.map(x => x.c).join('')).y).join().startsWith(letters(y).join())) return null // all of it as it should be
  const path: [number, number][] = []
  walk(lp, frames, y, { path, loose: true, least: last + 1 }) // the word after may still be being said
  if (!path[first] || !path[last]) return undefined
  // with no word beside it, what lies beyond it is not its own
  const after = path[last + 1]?.[0] ?? path[last][1] + 3, before = path[first - 1]?.[1] ?? path[first][0] - 3
  const said = wrote.filter(x => x.frame > before && x.frame < after).map(x => ID.get(x.c)!)
  const single = (c: number, i: number, all: number[]) => c !== all[i - 1], due = letters(y.slice(first, last + 1))
  // A jim begins as a dal does, and the model may write it so, sure of itself, in the whole verse too: «يَرْجُونَ» by Alafasy, 78:27.
  // But where a jim was said it leaves the jim likely there, and where a dal was, hardly ever.
  const jim = (frame: number) => { for (let t = Math.max(0, frame - 5); t < Math.min(frames, frame + 8); t++) if (lp[t * SIZE + JIM] > LIKELY) return true; return false }
  const within = wrote.filter(x => x.frame > before && x.frame < after), sounds = within.map(x => (x.c === 'د' && jim(x.frame) ? -JIM : ID.get(x.c)!))
  const heard = sounds.filter(single).filter(c => c === -JIM || CONSONANTS.includes(c))
    .filter((c, i, all) => !(c === -JIM && all[i + 1] === JIM && due[i] === JIM)).map((c, i) => (c !== -JIM ? c : due[i] === JIM ? JIM : DAL))
  const changed = differ(heard, due)
  if (!changed) return null
  if (last === y.length - 1 && heard.length < due.length) return undefined // the voice sank inside the word: its end is still to come
  const z = [...y.slice(0, first), ...said].filter(single), least = z.length
  z.push(...y.slice(last + 1).filter((c, i, all) => c !== (i ? all[i - 1] : z.at(-1))))
  return z.length ? { over: walk(lp, frames, z, { loose: true, least }) - walk(lp, frames, y, { loose: true, least: last + 1 }), changed } : undefined
}
