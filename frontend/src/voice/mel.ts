// Log-mel features as the speech model was trained on (NeMo: 16 kHz, 25 ms windows every 10 ms, 80 bands, each band
// normalised over the clip). `bank` is the model's own 80 x 257 filterbank (fb.bin).
const N = 512
const WIN = Float64Array.from({ length: N }, (_, i) => (i < 56 || i >= 456 ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - 56)) / 399)))
const COS = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
const SIN = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N))

function fft(re: Float64Array, im: Float64Array) {
  for (let i = 1, j = 0; i < N; i++) {
    let b = N >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) { const r = re[i], m = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = r; im[j] = m }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, s = N / len
    for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) {
      const c = COS[k * s], d = -SIN[k * s], a = re[i + k + h], e = im[i + k + h]
      const r = a * c - e * d, q = a * d + e * c
      re[i + k + h] = re[i + k] - r; im[i + k + h] = im[i + k] - q
      re[i + k] += r; im[i + k] += q
    }
  }
}

export function features(wave: Float32Array, bank: Float32Array): { data: Float32Array; frames: number; length: number } {
  const length = Math.floor(wave.length / 160), frames = length + 1
  const data = new Float32Array(80 * frames), re = new Float64Array(N), im = new Float64Array(N), power = new Float64Array(257)
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N; i++) {
      const k = t * 160 - 256 + i
      re[i] = k < 0 || k >= wave.length ? 0 : (wave[k] - (k ? 0.97 * wave[k - 1] : 0)) * WIN[i]
      im[i] = 0
    }
    fft(re, im)
    for (let k = 0; k < 257; k++) power[k] = re[k] * re[k] + im[k] * im[k]
    for (let m = 0; m < 80; m++) {
      let s = 0
      for (let k = 0; k < 257; k++) { const w = bank[m * 257 + k]; if (w) s += w * power[k] }
      data[m * frames + t] = Math.log(s + 2 ** -24)
    }
  }
  for (let m = 0; m < 80; m++) {
    let mean = 0, dev = 0
    for (let t = 0; t < length; t++) mean += data[m * frames + t]
    mean /= length
    for (let t = 0; t < length; t++) dev += (data[m * frames + t] - mean) ** 2
    dev = Math.sqrt(dev / Math.max(1, length - 1)) + 1e-5
    for (let t = 0; t < frames; t++) data[m * frames + t] = t < length ? (data[m * frames + t] - mean) / dev : 0
  }
  return { data, frames, length }
}

// the model's letters, by output number; the number after the last is "nothing new"
export const LETTERS = [...' ءأؤإئابةتثجحخدذرزسشصضطظعغـفقكلمنهوىيًٌٍَُِّْٰٓٔٱۣۜ۟۠ۢۥۦ۪ۭۧۨ۫۬'].sort()

// best letter of each output frame, repeats and blanks dropped; a frame is 40 ms
export function decode(out: Float32Array, frames: number): { c: string; t: number }[] {
  const size = LETTERS.length + 1, text: { c: string; t: number }[] = []
  let last = -1
  for (let t = 0; t < frames; t++) {
    let best = 0
    for (let v = 1; v < size; v++) if (out[t * size + v] > out[t * size + best]) best = v
    if (best !== last && best < LETTERS.length) text.push({ c: LETTERS[best], t: t * 0.04 })
    last = best
  }
  return text
}
