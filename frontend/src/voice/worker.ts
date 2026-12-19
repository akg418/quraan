/// <reference lib="webworker" />
// The speech model, off the page's thread: downloaded once, kept in the browser, and run on the device.
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import bankUrl from './bank.bin?url'
import { decode, features } from './mel.ts'

// FastConformer fine-tuned on recitation (mrmuminov, from NVIDIA's Arabic model; CC BY 4.0), pinned to one revision
const MODEL = 'https://huggingface.co/mrmuminov/quran-fastconformer-ctc-ar/resolve/8610befc93003013c54570f3c0b5319111dc0d35/onnx/model_int8.onnx'
const SHA256 = 'acfecea696b8ab2e99cf40cd7463bc3a4e323a4771dd7e54db372d076d51a97c'
export const MODEL_SIZE = 173847393
const CACHE = 'voice-model-1'

export type ToWorker = { type: 'load' } | { type: 'read'; id: number; wave: Float32Array }
export type FromWorker =
  | { type: 'progress'; got: number }
  | { type: 'ready' }
  | { type: 'failed'; why: string }
  | { type: 'letters'; id: number; letters: { c: string; t: number }[] }
  | { type: 'unread'; id: number }

const me = self as unknown as DedicatedWorkerGlobalScope
const tell = (m: FromWorker) => me.postMessage(m)
let session: ort.InferenceSession, bank: Float32Array

async function model(): Promise<ArrayBuffer> {
  const cache = await caches.open(CACHE)
  const kept = await cache.match(MODEL)
  if (kept) return kept.arrayBuffer()
  const r = await fetch(MODEL)
  if (!r.ok || !r.body) throw new Error(`download ${r.status}`)
  let got = 0, told = 0
  const counted = r.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(part, out) {
      got += part.length
      if (got - told > 1e6) { told = got; tell({ type: 'progress', got }) }
      out.enqueue(part)
    },
  }))
  await cache.put(MODEL, new Response(counted)) // straight to disk, not held in memory twice
  const bytes = await (await cache.match(MODEL))!.arrayBuffer()
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
  if (sum !== SHA256) { await cache.delete(MODEL); throw new Error('damaged download') }
  return bytes
}

async function load() {
  ort.env.wasm.numThreads = 1 // threads need a page isolated from other sites, which would block the recitation audio
  ort.env.wasm.wasmPaths = { wasm: wasmUrl }
  const [bytes, b] = await Promise.all([model(), fetch(bankUrl).then(r => r.arrayBuffer())])
  bank = new Float32Array(b)
  session = await ort.InferenceSession.create(new Uint8Array(bytes))
  tell({ type: 'ready' })
}

async function read(wave: Float32Array) {
  const f = features(wave, bank)
  const out = await session.run({
    features: new ort.Tensor('float32', f.data, [1, 80, f.frames]),
    lengths: new ort.Tensor('int64', new BigInt64Array([BigInt(f.length)]), [1]),
  })
  return decode(out.log_probs.data as Float32Array, out.log_probs.dims[1])
}

me.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'load') load().catch(err => tell({ type: 'failed', why: String(err?.message ?? err) }))
  else read(m.wave).then(letters => tell({ type: 'letters', id: m.id, letters }), () => tell({ type: 'unread', id: m.id }))
}
