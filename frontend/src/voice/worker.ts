/// <reference lib="webworker" />
// The speech models, off the page's thread: downloaded once, kept in the browser, and run on the device.
import * as ort from 'onnxruntime-web/wasm'
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { HOP, MELS, SPAN, frame } from './fbank.ts'
import { OUT, SHIFT, WINDOW } from './live.ts'
import { PHONEMES, decode, features, type DecodeOut } from './mel.ts'

// HisnLabs Tajweed v2 (int8 matmul ONNX, Apache-2.0, distilled from obadx/muaalem-model-v3_2 on Whisper-base Quran encoder), pinned to one revision
const MODEL = 'https://huggingface.co/quran-program/practice-listener-models/resolve/20da8c9e2699533e921eab14c43b8661be741116/tajweed-v2/model-int8-matmul.onnx'
const SHA256 = '7e87e867afff6561a4238df33b84ddc9a685c6265eb5e6294693ed97c20be459'
// Tilawa v1 lite (int8 ONNX, CC BY 4.0, tilawa.dev): a streaming zipformer that writes the same symbols. It reads each
// moment once, where the one above reads the last seconds again at every look: on a phone the words show far sooner, and
// it knows learners' voices better. The other stays, to hear a doubted word again. Served by the site itself: its own
// host lets no other site's page download it.
const LIVE = '/voice/tilawa-v1-lite-int8.onnx'
const LIVE_SHA256 = '4974de78d3c35d2542e7a24d99b747e1160d6e31e366fb68492b74a789890f1b'
const LIVE_TOKENS = 'ءبتثجحخدذرزسشصضطظعغفقكلمنهوياۦۥَُِ۪ـٲڇں۾ؙۜ' // its order, not quite the other's
const CACHE = 'voice-model-2'
const OLD_CACHE = 'voice-model-1' // the model before this one: deleted to free its space

export type ToWorker =
  | { type: 'load'; threads: boolean }
  | { type: 'read'; id: number; wave: Float32Array }
  | { type: 'loadLive' }
  | { type: 'begin'; run: number } // a new recitation for the streaming model
  | { type: 'more'; run: number; wave: Float32Array } // the sound that follows
  | { type: 'cut'; run: number } // what comes next does not follow on from what came before
export type FromWorker =
  | { type: 'progress'; got: number }
  | { type: 'opening' } // downloaded, now being opened on several threads
  | { type: 'stuck' } // its threads can't be started here
  | { type: 'ready' }
  | { type: 'failed'; why: string }
  | { type: 'heard'; id: number; out: DecodeOut }
  | { type: 'unread'; id: number }
  | { type: 'live'; ok: boolean } // the streaming model is open, or can't be had
  | { type: 'block'; run: number; lp: Float32Array }
  | { type: 'liveBroke'; run: number }

const me = self as unknown as DedicatedWorkerGlobalScope
const tell = (m: FromWorker) => me.postMessage(m)
let session: ort.InferenceSession
const HAFS = new BigInt64Array([0n])

async function model(url: string, sha: string): Promise<ArrayBuffer> {
  caches.delete(OLD_CACHE).catch(() => {})
  const cache = await caches.open(CACHE)
  const kept = await cache.match(url)
  if (kept) return kept.arrayBuffer()
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`download ${r.status}`)
  let got = 0, told = 0
  const counted = r.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(part, out) {
      got += part.length
      if (got - told > 250_000) { told = got; tell({ type: 'progress', got }) }
      out.enqueue(part)
    },
  }))
  await cache.put(url, new Response(counted)) // straight to disk, not held in memory twice
  const bytes = await (await cache.match(url))!.arrayBuffer()
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
  if (sum !== sha) { await cache.delete(url); throw new Error('damaged download') }
  return bytes
}

async function load(threads: boolean) {
  // Threads need a page isolated from other sites (the headers in vercel.json); a browser that does not isolate it has one
  const n = threads && self.crossOriginIsolated ? Math.min(4, Math.max(1, navigator.hardwareConcurrency >> 1)) : 1
  ort.env.wasm.numThreads = n
  ort.env.wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl } // a file of its own for its threads: packed in with this one, they never start
  const bytes = await model(MODEL, SHA256)
  if (n > 1) { // some browsers let no worker start another from a file, and the model would wait for its threads for ever
    tell({ type: 'opening' })
    const one = new Worker(mjsUrl, { type: 'module' })
    one.onerror = () => tell({ type: 'stuck' })
    setTimeout(() => one.terminate(), 5000)
  }
  session = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] })
  await read(new Float32Array(16000 * 2)) // the first run is the slowest: not left for the first words
  tell({ type: 'ready' })
}

async function read(wave: Float32Array): Promise<DecodeOut> {
  const f = features(wave)
  if (f.frames < 2) return { symbols: [], endT: 0 }
  const out = await session.run({
    mel: new ort.Tensor('float32', f.data, [1, 80, f.frames]),
    riwaya: new ort.Tensor('int64', HAFS, [1]),
  })
  const lp = out.logprobs
  return decode(lp.data as Float32Array, lp.dims[1], f.paddedLen)
}

// ---- the streaming model ----
let live: ort.InferenceSession | null = null, liveInput = '', liveOutput = ''
type States = Record<string, ort.Tensor>
const COLUMN = [0, ...PHONEMES.map(c => 1 + [...LIVE_TOKENS].indexOf(c))]
function silent(): States {
  const all: States = {}
  for (const x of live!.inputMetadata) {
    if (x.name === liveInput || !x.isTensor) continue
    const shape = x.shape as number[], n = shape.reduce((a, b) => a * b, 1)
    all[x.name] = x.type === 'int64' ? new ort.Tensor('int64', new BigInt64Array(n), shape) : new ort.Tensor('float32', new Float32Array(n), shape)
  }
  return all
}
async function loadLive() {
  if (live) return
  const s = await ort.InferenceSession.create(new Uint8Array(await model(LIVE, LIVE_SHA256)), { executionProviders: ['wasm'] })
  liveInput = s.inputNames.find(n => !s.outputNames.includes(`new_${n}`))!
  liveOutput = s.outputNames.find(n => !n.startsWith('new_'))!
  live = s
  await step(new Float32Array(WINDOW * MELS), silent()) // its first run is the slowest too
}
async function step(fbank: Float32Array, states: States): Promise<{ lp: Float32Array; states: States }> {
  const out = await live!.run({ ...states, [liveInput]: new ort.Tensor('float32', fbank, [1, WINDOW, MELS]) })
  const own = out[liveOutput].data as Float32Array, size = COLUMN.length, lp = new Float32Array(own.length)
  for (let t = 0; t < OUT; t++) for (let v = 0; v < size; v++) lp[t * size + v] = own[t * size + COLUMN[v]]
  return { lp, states: Object.fromEntries(Object.keys(states).map(n => [n, out[`new_${n}`] as ort.Tensor])) }
}
let run = 0, states: States = {}, sound = new Float32Array(0) // sound: what has not been read whole yet
let turn = Promise.resolve() // one piece after another: each step needs the states the one before it left
async function more(wave: Float32Array) {
  const w = new Float32Array(sound.length + wave.length)
  w.set(sound); w.set(wave, sound.length)
  sound = w
  while (sound.length >= (WINDOW - 1) * HOP + SPAN) {
    const fbank = new Float32Array(WINDOW * MELS)
    for (let i = 0; i < WINDOW; i++) frame(sound, i * HOP, fbank, i * MELS)
    sound = sound.slice(SHIFT * HOP)
    const got = await step(fbank, states)
    states = got.states
    me.postMessage({ type: 'block', run, lp: got.lp } satisfies FromWorker, [got.lp.buffer])
  }
}
function stream(m: Extract<ToWorker, { run: number }>) {
  if (m.type === 'begin') { run = m.run; states = silent(); sound = new Float32Array(0) }
  else if (m.run !== run) return
  else if (m.type === 'cut') { states = silent(); sound = new Float32Array(sound.length) } // silence in its place: the times stay true
  else return more(m.wave)
}

me.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'load') load(m.threads).catch(err => tell({ type: 'failed', why: String(err?.message ?? err) }))
  else if (m.type === 'loadLive') loadLive().then(() => tell({ type: 'live', ok: true }), () => { live = null; tell({ type: 'live', ok: false }) })
  else if (m.type !== 'read') turn = turn.then(() => stream(m)).catch(() => tell({ type: 'liveBroke', run: m.run }))
  else read(m.wave).then(out => tell({ type: 'heard', id: m.id, out }), () => tell({ type: 'unread', id: m.id }))
}
