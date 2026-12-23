// Whisper 80-bin log-mel features and CTC phoneme decoding for HisnLabs Tajweed v2
// (16 kHz mono, n_fft=400, hop=160, Slaney 80-mel filterbank, Whisper log10 normalization, 0.4 s silence padding).

export const RATE = 16000
export const LEAD_SEC = 0.4
export const LEAD = Math.round(RATE * LEAD_SEC) // 6400 samples: matches HisnLabs inference.py

const N_FFT = 400
const HALF = N_FFT / 2 // 200
const BINS = HALF + 1 // 201
const HOP = 160
const MELS = 80
const M = 1024 // Bluestein FFT size (>= 2*N_FFT - 1 = 799)

// Exact 42 phonemes from HisnLabs tajweed-v2/config.json (index 0 in CTC output is blank; 1..42 -> PHONEMES[i-1])
export const PHONEMES = [
  'ء', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
  'ا', 'ۦ', 'ۥ', 'َ', 'ُ', 'ِ', '۪', 'ـ', 'ٲ', 'ڇ', 'ں', '۾', 'ۜ', 'ؙ',
] as const

export type RawSymbol = { c: string; p: number; t: number }
export type DecodeOut = { symbols: RawSymbol[]; endT: number; odds?: Odds }
export type Odds = { lp: Float32Array; frames: number; step: number } // the log likelihood of each symbol in each frame, step seconds long

// Periodic Hann window of length 400 (matches torch.hann_window(400) / faster-whisper)
const WIN = Float64Array.from({ length: N_FFT }, (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / N_FFT)))

// Radix-2 Cooley-Tukey FFT of size M = 1024
const COS = Float64Array.from({ length: M / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / M))
const SIN = Float64Array.from({ length: M / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / M))

function fft(re: Float64Array, im: Float64Array, inv = false) {
  for (let i = 1, j = 0; i < M; i++) {
    let b = M >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp
      tmp = im[i]; im[i] = im[j]; im[j] = tmp
    }
  }
  const sign = inv ? 1 : -1
  for (let len = 2; len <= M; len <<= 1) {
    const h = len >> 1, s = M / len
    for (let i = 0; i < M; i += len) {
      for (let k = 0; k < h; k++) {
        const c = COS[k * s], d = sign * SIN[k * s]
        const a = re[i + k + h], e = im[i + k + h]
        const r = a * c - e * d, q = a * d + e * c
        re[i + k + h] = re[i + k] - r
        im[i + k + h] = im[i + k] - q
        re[i + k] += r
        im[i + k] += q
      }
    }
  }
  if (inv) for (let i = 0; i < M; i++) { re[i] /= M; im[i] /= M }
}

// Precomputed Bluestein chirp tables for exact 400-point DFT
const CHIRP_RE = new Float64Array(N_FFT)
const CHIRP_IM = new Float64Array(N_FFT)
const B_RE = new Float64Array(M)
const B_IM = new Float64Array(M)
for (let n = 0; n < N_FFT; n++) {
  const ang = (Math.PI * ((n * n) % (2 * N_FFT))) / N_FFT
  CHIRP_RE[n] = Math.cos(ang)
  CHIRP_IM[n] = -Math.sin(ang)
}
B_RE[0] = 1
B_IM[0] = 0
for (let n = 1; n < N_FFT; n++) {
  B_RE[n] = B_RE[M - n] = CHIRP_RE[n]
  B_IM[n] = B_IM[M - n] = -CHIRP_IM[n]
}
fft(B_RE, B_IM, false)

// Precomputed Slaney 80-mel filterbank (matches librosa.filters.mel(sr=16000, n_fft=400, n_mels=80))
type Band = { start: number; weights: Float64Array }
const BANDS: Band[] = (() => {
  const fSp = 200 / 3
  const minLogHz = 1000
  const minLogMel = minLogHz / fSp
  const logStep = Math.log(6.4) / 27
  const hzToMel = (f: number) => (f >= minLogHz ? minLogMel + Math.log(f / minLogHz) / logStep : f / fSp)
  const melToHz = (m: number) => (m >= minLogMel ? minLogHz * Math.exp(logStep * (m - minLogMel)) : fSp * m)

  const minMel = hzToMel(0), maxMel = hzToMel(RATE / 2)
  const pts = Float64Array.from({ length: MELS + 2 }, (_, i) => melToHz(minMel + ((maxMel - minMel) * i) / (MELS + 1)))
  const freqs = Float64Array.from({ length: BINS }, (_, k) => (k * RATE) / N_FFT)

  const bands: Band[] = []
  for (let m = 0; m < MELS; m++) {
    const f0 = pts[m], f1 = pts[m + 1], f2 = pts[m + 2]
    const enorm = 2 / (f2 - f0)
    let start = -1, end = -1
    const w = new Float64Array(BINS)
    for (let k = 0; k < BINS; k++) {
      const f = freqs[k]
      const v = Math.max(0, Math.min((f - f0) / (f1 - f0), (f2 - f) / (f2 - f1))) * enorm
      if (v > 0) {
        if (start < 0) start = k
        end = k + 1
        w[k] = v
      }
    }
    bands.push({ start: start < 0 ? 0 : start, weights: start < 0 ? new Float64Array(0) : w.slice(start, end) })
  }
  return bands
})()

// Reusable scratch buffers (safe: worker runs one inference at a time)
const aRe = new Float64Array(M)
const aIm = new Float64Array(M)
const power = new Float64Array(BINS), power2 = new Float64Array(BINS)
// past either end the sound is mirrored
const inside = (k: number, n: number) => (k < 0 ? Math.min(n - 1, -k) : k >= n ? Math.max(0, 2 * (n - 1) - k) : k)

export function features(wave: Float32Array): { data: Float32Array; frames: number; paddedLen: number } {
  const padded = new Float32Array(wave.length + LEAD * 2)
  padded.set(wave, LEAD)
  const paddedLen = padded.length
  const rawFrames = Math.floor(paddedLen / HOP)
  const frames = Math.min(3000, Math.floor(rawFrames / 2) * 2)
  const data = new Float32Array(MELS * frames)
  if (frames === 0) return { data, frames: 0, paddedLen }

  let maxVal = -Infinity
  // the sound is real, so each transform takes two frames, one in each part (their number is even)
  for (let t = 0; t < frames; t += 2) {
    aRe.fill(0)
    aIm.fill(0)
    const base = t * HOP - HALF
    for (let i = 0; i < N_FFT; i++) {
      const s = padded[inside(base + i, paddedLen)] * WIN[i], z = padded[inside(base + HOP + i, paddedLen)] * WIN[i]
      aRe[i] = s * CHIRP_RE[i] - z * CHIRP_IM[i]
      aIm[i] = s * CHIRP_IM[i] + z * CHIRP_RE[i]
    }
    fft(aRe, aIm, false)
    for (let i = 0; i < M; i++) {
      const r = aRe[i] * B_RE[i] - aIm[i] * B_IM[i]
      const q = aRe[i] * B_IM[i] + aIm[i] * B_RE[i]
      aRe[i] = r
      aIm[i] = q
    }
    fft(aRe, aIm, true)
    for (let k = 0; k < N_FFT; k++) {
      const r = aRe[k] * CHIRP_RE[k] - aIm[k] * CHIRP_IM[k]
      aIm[k] = aRe[k] * CHIRP_IM[k] + aIm[k] * CHIRP_RE[k]
      aRe[k] = r
    }
    for (let k = 0; k < BINS; k++) {
      const n = (N_FFT - k) % N_FFT, a = aRe[k] + aRe[n], b = aIm[k] - aIm[n], c = aIm[k] + aIm[n], d = aRe[n] - aRe[k]
      power[k] = (a * a + b * b) / 4
      power2[k] = (c * c + d * d) / 4
    }
    for (let m = 0; m < MELS; m++) {
      const b = BANDS[m]
      let sum = 0, sum2 = 0
      for (let i = 0; i < b.weights.length; i++) { sum += b.weights[i] * power[b.start + i]; sum2 += b.weights[i] * power2[b.start + i] }
      const lg = Math.log10(Math.max(sum, 1e-10)), lg2 = Math.log10(Math.max(sum2, 1e-10))
      data[m * frames + t] = lg
      data[m * frames + t + 1] = lg2
      maxVal = Math.max(maxVal, lg, lg2)
    }
  }

  const floor = maxVal - 8
  for (let i = 0; i < data.length; i++) {
    const v = data[i] < floor ? floor : data[i]
    data[i] = (v + 4) / 4
  }
  return { data, frames, paddedLen }
}

// CTC greedy decode matching HisnLabs inference.py (blank = 0, collapse repeats, per-symbol prob & timestamp).
export function decode(lp: Float32Array, frames: number, paddedLen: number): DecodeOut {
  const size = PHONEMES.length + 1 // 43
  const step = paddedLen / RATE / frames
  const symbols: RawSymbol[] = []
  let prev = 0
  let lastNonBlank = -1
  for (let t = 0; t < frames; t++) {
    const off = t * size
    let best = 0
    let bestVal = lp[off]
    for (let v = 1; v < size; v++) {
      const val = lp[off + v]
      if (val > bestVal) { best = v; bestVal = val }
    }
    if (best !== 0) lastNonBlank = t
    if (best !== prev && best !== 0) {
      symbols.push({
        c: PHONEMES[best - 1],
        p: Math.exp(bestVal),
        t: (t + 0.5) * step - LEAD_SEC,
      })
    }
    prev = best
  }
  const endT = lastNonBlank >= 0 ? (lastNonBlank + 1) * step - LEAD_SEC : 0
  return { symbols, endT, odds: { lp: lp.slice(0, frames * size), frames, step } }
}
