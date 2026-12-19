// The microphone as 16 kHz mono pieces of about a tenth of a second.
const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(Math.round(sampleRate / 10)); this.n = 0 }
  process([input]) {
    const x = input[0]
    if (x) for (const v of x) { this.b[this.n++] = v; if (this.n === this.b.length) { this.port.postMessage(this.b.slice()); this.n = 0 } }
    return true
  }
})`

// How strong the voice is now in each of five bands, low to high, 0 to 1 (for drawing).
let analyser: AnalyserNode | null = null
const bins = new Uint8Array(512)
const BANDS = [80, 300, 600, 1100, 1900, 3600] // Hz
export function micBands(): number[] {
  if (!analyser) return [0, 0, 0, 0, 0]
  analyser.getByteFrequencyData(bins)
  const hz = analyser.context.sampleRate / analyser.fftSize
  return BANDS.slice(1).map((to, i) => {
    const a = Math.floor(BANDS[i] / hz), b = Math.max(a + 1, Math.ceil(to / hz))
    let top = 0
    for (let k = a; k < b; k++) top = Math.max(top, bins[k])
    return top / 255
  })
}

export async function openMic(onAudio: (piece: Float32Array) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
  let ctx: AudioContext | null = null
  const close = () => { analyser = null; stream.getTracks().forEach(t => t.stop()); ctx?.close().catch(() => {}) }
  try {
    let source: MediaStreamAudioSourceNode
    try {
      ctx = new AudioContext({ sampleRate: 16000 }) // the browser converts
      source = ctx.createMediaStreamSource(stream)
    } catch { // Firefox won't join a microphone to another rate: convert here
      ctx?.close().catch(() => {})
      ctx = new AudioContext()
      source = ctx.createMediaStreamSource(stream)
    }
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
    const tap = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 0 })
    const step = ctx.sampleRate / 16000
    tap.port.onmessage = e => {
      const x = e.data as Float32Array
      if (step === 1) { onAudio(x); return }
      const out = new Float32Array(Math.floor(x.length / step))
      for (let i = 0; i < out.length; i++) {
        const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step))
        let s = 0
        for (let k = a; k < b; k++) s += x[k]
        out[i] = s / (b - a)
      }
      onAudio(out)
    }
    source.connect(tap)
    analyser = new AnalyserNode(ctx, { fftSize: ctx.sampleRate > 16000 ? 1024 : 512, smoothingTimeConstant: 0.6, minDecibels: -75, maxDecibels: -25 })
    source.connect(analyser)
    await ctx.resume()
    return close
  } catch (e) { close(); throw e }
}
