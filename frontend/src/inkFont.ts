import { decompress } from 'brotli/decompress'

// The colours of a tajweed page font changed inside the font itself (qcf.ts says why). A woff2 is a list of its tables and
// then all of them pressed together: they are opened, the colours written over the font's own, and put back unpressed.

const CPAL = 35, GLYF = 10, LOCA = 11, OTHER = 63 // the known tables' numbers in a woff2
const HEAD = 48, STORED = 65536

// Brotli's own way of holding bytes as they are
function stored(data: Uint8Array) {
  const out = new Uint8Array(data.length + 3 * Math.ceil(data.length / STORED) + 1)
  let o = 0
  for (let i = 0; i < data.length; i += STORED) {
    const part = data.subarray(i, i + STORED), n = part.length - 1
    // the first block starts with one bit more: the size of the window
    const bits = i ? n << 3 | 1 << 19 : n << 4 | 1 << 20
    out.set([bits & 255, bits >> 8 & 255, bits >> 16], o)
    out.set(part, o + 3)
    o += 3 + part.length
  }
  out[o++] = 3 // the end
  return out.subarray(0, o)
}

// the palette the font is drawn with by itself (0) becomes the one of its own at `from`, with `colours` (#rrggbb or
// 'transparent', by their place in it) in place of its own
export function inkFont(file: ArrayBuffer, from: number, colours: Record<number, string>): ArrayBuffer {
  const src = new Uint8Array(file), head = new DataView(file)
  if (head.getUint32(0) !== 0x774f4632) throw new Error('not a woff2')
  let at = HEAD
  const size = () => { let n = 0, b; do { b = src[at++]; n = n * 128 + (b & 127) } while (b & 128); return n }
  let total = 0, cpal = -1
  for (let i = head.getUint16(12); i > 0; i--) {
    const flags = src[at++], tag = flags & 63, version = flags >> 6
    if (tag === OTHER) at += 4
    let length = size()
    if (tag === GLYF || tag === LOCA ? version !== 3 : version !== 0) length = size()
    if (tag === CPAL) cpal = total
    total += length
  }
  const tables = decompress(src.subarray(at, at + head.getUint32(20)), total)
  if (cpal < 0 || tables?.length !== total) throw new Error('no colours in this font')

  const t = new DataView(tables.buffer, tables.byteOffset, tables.byteLength)
  const entries = t.getUint16(cpal + 2), first = (p: number) => cpal + t.getUint32(cpal + 8) + 4 * t.getUint16(cpal + 12 + 2 * p)
  if (t.getUint16(cpal + 4) <= from || Object.keys(colours).some(i => +i >= entries)) throw new Error('other palettes than expected')
  tables.copyWithin(first(0), first(from), first(from) + 4 * entries)
  for (const [i, c] of Object.entries(colours)) {
    const n = parseInt(c.slice(1), 16)
    tables.set(c === 'transparent' ? [0, 0, 0, 0] : [n & 255, n >> 8 & 255, n >> 16, 255], first(0) + 4 * +i) // blue comes first
  }

  const data = stored(tables), out = new Uint8Array(at + data.length + 3 & ~3), o = new DataView(out.buffer)
  out.set(src.subarray(0, at))
  out.set(data, at)
  o.setUint32(8, out.length)
  o.setUint32(20, data.length)
  for (let i = 28; i < HEAD; i += 4) o.setUint32(i, 0) // no notes after the tables
  return out.buffer
}
