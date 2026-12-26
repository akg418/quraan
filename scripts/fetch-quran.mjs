// Downloads full Quran (Madani 15-line, 604 pages) from api.quran.com into backend/app/data
import { writeFile } from 'node:fs/promises';
import { fixWords } from './text-fixes.mjs';
const API = 'https://api.quran.com/api/v4';
const out = new URL('../backend/app/data/', import.meta.url);

async function get(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r.json(); } catch {}
    await new Promise(r => setTimeout(r, 700 * (i + 1)));
  }
  throw new Error('failed ' + url);
}

const { chapters } = await get(`${API}/chapters?language=ar`);
const surahs = chapters.map(c => ({
  id: c.id, name: c.name_arabic, nameSimple: c.name_simple, revelation: c.revelation_place,
  versesCount: c.verses_count, bismillahPre: c.bismillah_pre, startPage: c.pages[0], endPage: c.pages[1],
}));
await writeFile(new URL('surahs.json', out), JSON.stringify(surahs));

const raw = new Array(604);
const charTypes = new Set();
let next = 1;
async function worker() {
  while (next <= 604) {
    const p = next++;
    raw[p - 1] = await get(`${API}/verses/by_page/${p}?words=true&word_fields=text_uthmani,line_number&per_page=50`);
  }
}
await Promise.all(Array.from({ length: 10 }, worker));

const hasBismillah = s => s !== 1 && s !== 9;
const pages = raw.map((d, i) => {
  const lineMap = new Map();
  for (const v of d.verses) {
    const [s, a] = v.verse_key.split(':').map(Number);
    for (const w of v.words) {
      charTypes.add(w.char_type_name);
      if (!lineMap.has(w.line_number)) lineMap.set(w.line_number, []);
      lineMap.get(w.line_number).push({ t: w.text_uthmani, e: w.char_type_name === 'end' ? 1 : 0, s, a });
    }
  }
  const nums = [...lineMap.keys()];
  const maxLine = Math.max(15, ...nums);
  const lines = [];
  let gap = [];
  const flushGap = (nextSurah, trailing) => {
    if (!gap.length) return;
    const k = gap.length;
    let fill = [];
    if (trailing) fill = k >= 2 && hasBismillah(nextSurah) ? ['surah', 'bismillah'] : ['surah'];
    else if (hasBismillah(nextSurah)) fill = k >= 2 ? ['surah', 'bismillah'] : ['bismillah'];
    else fill = ['surah'];
    const pad = k - fill.length;
    for (let j = 0; j < pad; j++) lines.push({ type: 'empty' });
    for (const f of fill.slice(-k)) lines.push({ type: f, surah: nextSurah });
    gap = [];
  };
  const firstLine = Math.min(...nums);
  const isShortPage = i < 2; // Al-Fatiha & start of Al-Baqarah are centered
  for (let ln = isShortPage ? firstLine - (i === 0 ? 1 : 2) : 1; ln <= maxLine; ln++) {
    const words = lineMap.get(ln);
    if (!words) { gap.push(ln); continue; }
    const fw = words[0];
    if (gap.length) flushGap(fw.a === 1 ? fw.s : fw.s, false);
    lines.push({ type: 'text', words });
  }
  if (gap.length && !isShortPage) {
    const nextPage = raw[i + 1];
    const ns = nextPage ? Number(nextPage.verses[0].verse_key.split(':')[0]) : null;
    if (ns) flushGap(ns, true); else gap = [];
  }
  if (isShortPage) gap = [];
  const v0 = d.verses[0];
  return { number: i + 1, juz: v0.juz_number, hizb: v0.hizb_number, rub: v0.rub_el_hizb_number, lines };
});

await writeFile(new URL('pages.json', out), JSON.stringify(fixWords(pages)));
console.log('pages', pages.length, 'charTypes', [...charTypes]);
console.log('p1', JSON.stringify(pages[0].lines.map(l => l.type)));
console.log('p2', JSON.stringify(pages[1].lines.map(l => l.type)));
console.log('p50', JSON.stringify(pages[49].lines.map(l => l.type)));
console.log('p187', JSON.stringify(pages[186].lines.map(l => l.type)));
const odd = pages.filter(p => p.number > 2 && p.lines.length !== 15).map(p => p.number);
console.log('non-15-line pages', odd);
