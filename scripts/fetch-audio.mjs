// Mirrors one reciter's verse-by-verse mp3s from everyayah.com into audio/<reciter>/sssaaa.mp3.
// Resumable: files already on disk are skipped. Usage: node scripts/fetch-audio.mjs [reciter]
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';

const reciter = process.argv[2] ?? 'Yasser_Ad-Dussary_128kbps';
const dir = new URL(`../audio/${reciter}/`, import.meta.url);
await mkdir(dir, { recursive: true });

const surahs = JSON.parse(await readFile(new URL('../backend/app/data/surahs.json', import.meta.url)));
const pad = n => String(n).padStart(3, '0');
const files = surahs.flatMap(s => Array.from({ length: s.versesCount }, (_, i) => `${pad(s.id)}${pad(i + 1)}.mp3`));

const exists = async f => { try { return (await stat(new URL(f, dir))).size > 0; } catch { return false; } };
async function download(f) {
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(`https://everyayah.com/data/${reciter}/${f}`);
      if (r.ok) {
        const tmp = new URL(f + '.part', dir);
        await writeFile(tmp, Buffer.from(await r.arrayBuffer()));
        return rename(tmp, new URL(f, dir));
      }
      if (r.status === 404) throw new Error('404');
    } catch (e) { if (e.message === '404') throw e; }
    await new Promise(r => setTimeout(r, 1000 * (i + 1)));
  }
  throw new Error('failed');
}

let next = 0, done = 0, skipped = 0;
const failed = [];
async function worker() {
  while (next < files.length) {
    const f = files[next++];
    if (await exists(f)) skipped++;
    else await download(f).catch(e => failed.push(`${f} (${e.message})`));
    if (++done % 200 === 0) console.log(`${done}/${files.length}`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
console.log(`${reciter}: ${files.length - failed.length}/${files.length} ok (${skipped} already had)`);
if (failed.length) { console.log('failed:', failed.join(', ')); process.exit(1); }
