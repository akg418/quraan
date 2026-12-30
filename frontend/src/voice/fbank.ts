// Kaldi log-mel features for the streaming model: 25 ms frames every 10 ms, povey window, 80 bands from 20 to 7600 Hz.
export const MELS = 80, SPAN = 400, HOP = 160
const N = 512
const mel = (hz: number) => 1127 * Math.log(1 + hz / 700)
const WIN = Float64Array.from({ length: SPAN }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SPAN - 1))) ** 0.85)
const LOW = mel(20), STEP = (mel(7600) - LOW) / (MELS + 1)
const BANDS = Array.from({ length: MELS }, (_, m) => {
  const from = LOW + m * STEP, bins: [bin: number, weight: number][] = []
  for (let k = 0; k < N / 2; k++) {
    const f = mel((k * 16000) / N), v = Math.min((f - from) / STEP, (from + 2 * STEP - f) / STEP)
    if (v > 0) bins.push([k, v])
  }
  return bins
})
const COS = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
const SIN = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N))
const re = new Float64Array(N), im = new Float64Array(N)

function fft() {
  for (let i = 1, j = 0; i < N; i++) {
    let b = N >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t } // im is all zeros here
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, s = N / len
    for (let k = 0; k < h; k++) {
      const c = COS[k * s], d = SIN[k * s]
      for (let i = k; i < N; i += len) {
        const a = re[i + h] * c - im[i + h] * d, b = re[i + h] * d + im[i + h] * c
        re[i + h] = re[i] - a
        im[i + h] = im[i] - b
        re[i] += a
        im[i] += b
      }
    }
  }
}

// the frame that begins at this sample, written into out
export function frame(x: Float32Array, at: number, out: Float32Array, to: number) {
  re.fill(0)
  im.fill(0)
  let mean = 0
  for (let i = 0; i < SPAN; i++) mean += x[at + i]
  mean /= SPAN
  for (let i = 0, before = x[at] - mean; i < SPAN; i++) {
    const v = x[at + i] - mean
    re[i] = (v - 0.97 * before) * WIN[i]
    before = v
  }
  fft()
  for (let m = 0; m < MELS; m++) {
    let e = 0
    for (const [k, w] of BANDS[m]) e += w * (re[k] ** 2 + im[k] ** 2)
    out[to + m] = Math.log(Math.max(e, 1.1920928955078125e-7))
  }
}
