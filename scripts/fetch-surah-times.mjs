// When each verse begins and ends in the whole-surah recordings of a reciter at mp3quran.net, with what the player needs
// to ask for a verse's part of the file: its size and the length of the tag before the sound.
// Usage: node scripts/fetch-surah-times.mjs   (Mustafa Ismail, murattal → frontend/src/ismailTimes.json)
import { readFile, writeFile } from 'node:fs/promises'
const READ = 125, BASE = 'https://cdn.mp3quran.net/audio/mustafa-ismail/r1/', OUT = '../frontend/src/ismailTimes.json'
const surahs = JSON.parse(await readFile(new URL('../backend/app/data/surahs.json', import.meta.url), 'utf8'))

async function ask(url, range) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: range ? { Range: `bytes=${range}` } : {}, signal: AbortSignal.timeout(20000) })
      if (r.ok) return r
      throw new Error(`${r.status} ${url}`)
    } catch (e) { if (i === 5) throw e; await new Promise(go => setTimeout(go, 700 * i)) }
  }
}
const bytes = async (url, a, b) => new Uint8Array(await (await ask(url, `${a}-${b}`)).arrayBuffer())
// The part of a verse is found by its time, so the sound must be 128 kbps from end to end: 44.1 kHz frames of 417 or 418 bytes
const steady = b => { for (let i = 0; i < 420; i++) if ([0, 1, 2].every((_, k) => frame(b, k ? next(b, k, i) : i))) return true; return false }
const frame = (b, i) => b[i] === 0xff && (b[i + 1] & 0xfe) === 0xfa && (b[i + 2] & 0xfc) === 0x90
const next = (b, k, i) => { for (; k; k--) i += 417 + ((b[i + 2] >> 1) & 1); return i }

// basmala: when the one before verse 1 ends (0: none)
const out = { size: [], head: [], basmala: [], times: [] }, queue = [...surahs]
await Promise.all(Array.from({ length: 10 }, async () => {
  for (let s; (s = queue.shift());) {
    const url = `${BASE}${String(s.id).padStart(3, '0')}.mp3`
    const r = await ask(url, '0-9'), h = new Uint8Array(await r.arrayBuffer()), size = Number(r.headers.get('content-range').split('/')[1])
    const head = String.fromCharCode(...h.slice(0, 3)) === 'ID3' ? 10 + ((h[6] << 21) | (h[7] << 14) | (h[8] << 7) | h[9]) : 0
    for (const at of [0, 0.1, 0.25, 0.5, 0.75, 0.9]) {
      const from = head + Math.floor((size - head - 5000) * at)
      if (!steady(await bytes(url, from, from + 3000))) throw new Error(`${s.id}: not 128 kbps at ${at}`)
    }
    const all = await (await ask(`https://mp3quran.net/api/v3/ayat_timing?surah=${s.id}&read=${READ}`)).json()
    const t = all.filter(x => x.ayah > 0), basmala = all.find(x => x.ayah === 0)?.end_time ?? 0
    if (basmala > t[0].start_time) throw new Error(`${s.id}: the basmala ends after verse 1 begins`)
    const ms = (size - head) / 16
    if (t.length !== s.versesCount) throw new Error(`${s.id}: ${t.length} verses of ${s.versesCount}`)
    t.forEach((x, i) => {
      if (x.ayah !== i + 1 || x.end_time <= x.start_time || (i && x.start_time < t[i - 1].end_time) || x.end_time > ms + 300) throw new Error(`${s.id}:${x.ayah}: ${x.start_time} to ${x.end_time} of ${ms}`)
    })
    out.size[s.id - 1] = size
    out.head[s.id - 1] = head
    out.basmala[s.id - 1] = basmala
    out.times[s.id - 1] = t.flatMap(x => [x.start_time, x.end_time])
  }
}))
await writeFile(new URL(OUT, import.meta.url), JSON.stringify(out))
console.log('surahs', out.times.length, 'verses', out.times.reduce((n, t) => n + t.length / 2, 0))
