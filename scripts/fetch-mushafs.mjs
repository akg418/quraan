// Downloads the page layouts of the King Fahd Complex (Madinah) mushaf prints from quran.com, with each
// word's glyph code in that print's per-page font (rendered with fonts from quran.com's CDN):
//   pages-v2.json — 1421/1422 print (QCF V2 glyphs; the colour-coded tajweed print, V4, has the same words)
//   lines-v4.json — the lines of the tajweed print, on the pages where they are not the 1421 one's
//   pages.json    — 1405 print (QCF V1 glyphs): the reader's default layout already follows its line
//                   breaks, so the glyphs are merged into it
// Same shape as pages.json plus `g` (glyph) on each word. Usage: node scripts/fetch-mushafs.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { fixLines } from './print-lines.mjs';
import { fixWords } from './text-fixes.mjs';
const API = 'https://api.qurancdn.com/api/qdc';
const out = new URL('../backend/app/data/', import.meta.url);

async function get(url, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r.json(); } catch {}
    await new Promise(r => setTimeout(r, 800 * (i + 1)));
  }
  throw new Error('failed ' + url);
}

const hasBismillah = s => s !== 1 && s !== 9;

async function build(mushaf, code) {
  const raw = new Array(604);
  let next = 1;
  const worker = async () => {
    while (next <= 604) {
      const p = next++;
      raw[p - 1] = await get(`${API}/verses/by_page/${p}?mushaf=${mushaf}&words=true&word_fields=${code},line_number,page_number,text_uthmani&per_page=50`);
    }
  };
  await Promise.all(Array.from({ length: 10 }, worker));
  return raw.map((d, i) => {
    const lineMap = new Map();
    for (const v of d.verses) {
      const [s, a] = v.verse_key.split(':').map(Number);
      for (const w of v.words) {
        if (w.page_number !== i + 1) continue;
        if (!lineMap.has(w.line_number)) lineMap.set(w.line_number, []);
        lineMap.get(w.line_number).push({ t: w.text_uthmani ?? w.text, g: w[code], e: w.char_type_name === 'end' ? 1 : 0, s, a });
      }
    }
    const nums = [...lineMap.keys()];
    const maxLine = Math.max(15, ...nums);
    const lines = [];
    let gap = [];
    const flushGap = (nextSurah, trailing) => {
      if (!gap.length) return;
      const k = gap.length;
      let fill;
      if (trailing) fill = k >= 2 && hasBismillah(nextSurah) ? ['surah', 'bismillah'] : ['surah'];
      else if (hasBismillah(nextSurah)) fill = k >= 2 ? ['surah', 'bismillah'] : ['bismillah'];
      else fill = ['surah'];
      for (let j = 0; j < k - fill.length; j++) lines.push({ type: 'empty' });
      for (const f of fill.slice(-k)) lines.push({ type: f, surah: nextSurah });
      gap = [];
    };
    const firstLine = Math.min(...nums);
    const isShortPage = i < 2;
    for (let ln = isShortPage ? firstLine - (i === 0 ? 1 : 2) : 1; ln <= maxLine; ln++) {
      const words = lineMap.get(ln);
      if (!words) { gap.push(ln); continue; }
      if (gap.length) flushGap(words[0].s, false);
      lines.push({ type: 'text', words });
    }
    if (gap.length && !isShortPage) {
      const nextPage = raw[i + 1];
      const ns = nextPage ? Number(nextPage.verses[0].verse_key.split(':')[0]) : null;
      if (ns) flushGap(ns, true);
    }
    const v0 = d.verses[0];
    return { number: i + 1, juz: v0.juz_number, hizb: v0.hizb_number, rub: v0.rub_el_hizb_number, lines };
  });
}

const v2 = fixWords(fixLines(await build(1, 'code_v2'), 'v2'));
await writeFile(new URL('pages-v2.json', out), JSON.stringify(v2));
console.log('pages-v2.json non-15-line pages', v2.filter(p => p.number > 2 && p.lines.length !== 15).map(p => p.number));

// a page's lines: how many words, 0 for a basmala, or minus a surah's number for its title (see pagesV4 in backend/app/app.go)
const shape = p => p.lines.map(l => (l.type === 'text' ? l.words.length : l.type === 'surah' ? -l.surah : 0));
const v4 = fixLines(await build(19, 'code_v2'), 'v4');
const own = v4.filter((p, i) => p.number > 2 && `${shape(p)}` !== `${shape(v2[i])}`);
await writeFile(new URL('lines-v4.json', out), `{\n${own.map(p => `"${p.number}":${JSON.stringify(shape(p))}`).join(',\n')}\n}\n`);
console.log('lines-v4.json: pages', own.length);

const v1 = fixLines(await build(2, 'code_v1'), 'v1');
const cur = JSON.parse(await readFile(new URL('pages.json', out), 'utf8'));
const words = p => p.lines.flatMap(l => l.words ?? []);
// where its lines break. v1 has had its lines put as they are printed (fixLines), pages.json as downloaded has not
const breaks = p => p.lines.filter(l => l.words).map(l => l.words.length).join();
const replaced = [];
cur.forEach((p, i) => {
  const a = words(p), b = words(v1[i]);
  if (breaks(p) === breaks(v1[i]) && a.every((w, j) => w.s === b[j].s && w.a === b[j].a && w.e === b[j].e)) a.forEach((w, j) => { w.g = b[j].g });
  else { cur[i] = v1[i]; replaced.push(i + 1) }
});
await writeFile(new URL('pages.json', out), JSON.stringify(fixWords(cur)));
console.log('pages.json: glyphs merged; pages taken whole from v1:', replaced);
