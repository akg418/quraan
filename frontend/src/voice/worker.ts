/// <reference lib="webworker" />
// The speech model, off the page's thread: downloaded once, kept in the browser, and run on the device.
import * as ort from 'onnxruntime-web/wasm'
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { decode, features, type DecodeOut } from './mel.ts'

// HisnLabs Tajweed v2 (int8 matmul ONNX, Apache-2.0, distilled from obadx/muaalem-model-v3_2 on Whisper-base Quran encoder), pinned to one revision
const MODEL = 'https://huggingface.co/quran-program/practice-listener-models/resolve/20da8c9e2699533e921eab14c43b8661be741116/tajweed-v2/model-int8-matmul.onnx'
const SHA256 = '7e87e867afff6561a4238df33b84ddc9a685c6265eb5e6294693ed97c20be459'
export const MODEL_SIZE = 25902589
const CACHE = 'voice-model-2'
const OLD_CACHE = 'voice-model-1' // the model before this one: deleted to free its space

export type ToWorker = { type: 'load'; threads: boolean } | { type: 'read'; id: number; wave: Float32Array }
export type FromWorker =
  | { type: 'progress'; got: number }
  | { type: 'opening' } // downloaded, now being opened on several threads
  | { type: 'stuck' } // its threads can't be started here
  | { type: 'ready' }
  | { type: 'failed'; why: string }
  | { type: 'heard'; id: number; out: DecodeOut }
  | { type: 'unread'; id: number }

const me = self as unknown as DedicatedWorkerGlobalScope
const tell = (m: FromWorker) => me.postMessage(m)
let session: ort.InferenceSession
const HAFS = new BigInt64Array([0n])

async function model(): Promise<ArrayBuffer> {
  caches.delete(OLD_CACHE).catch(() => {})
  const cache = await caches.open(CACHE)
  const kept = await cache.match(MODEL)
  if (kept) return kept.arrayBuffer()
  const r = await fetch(MODEL)
  if (!r.ok || !r.body) throw new Error(`download ${r.status}`)
  let got = 0, told = 0
  const counted = r.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(part, out) {
      got += part.length
      if (got - told > 250_000) { told = got; tell({ type: 'progress', got }) }
      out.enqueue(part)
    },
  }))
  await cache.put(MODEL, new Response(counted)) // straight to disk, not held in memory twice
  const bytes = await (await cache.match(MODEL))!.arrayBuffer()
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
  if (sum !== SHA256) { await cache.delete(MODEL); throw new Error('damaged download') }
  return bytes
}

async function load(threads: boolean) {
  // Threads need a page isolated from other sites (the headers in vercel.json); a browser that does not isolate it has one
  const n = threads && self.crossOriginIsolated ? Math.min(4, Math.max(1, navigator.hardwareConcurrency >> 1)) : 1
  ort.env.wasm.numThreads = n
  ort.env.wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl } // a file of its own for its threads: packed in with this one, they never start
  const bytes = await model()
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

me.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'load') load(m.threads).catch(err => tell({ type: 'failed', why: String(err?.message ?? err) }))
  else read(m.wave).then(out => tell({ type: 'heard', id: m.id, out }), () => tell({ type: 'unread', id: m.id }))
}
