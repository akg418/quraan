// Two words quran.com's `text_uthmani` spells otherwise than the mushaf (its `text_qpc_hafs` and the glyphs are right):
// 11:13 has «افتراه» in today's spelling, and 80:25 has the hamza of «أنا» left out. Each takes the same word, in the
// same spelling and with the same stop sign, from another verse: the text is never typed by hand.
// "surah:verse:word" → where its right writing stands
const SAME_AS = { '11:13:3': '10:38:3', '80:25:1': '4:66:2' }

export function fixWords(pages) {
  const at = new Map(), count = {}
  for (const p of pages) for (const l of p.lines) for (const w of l.words ?? []) {
    if (w.e || w.c) continue
    const v = `${w.s}:${w.a}`
    count[v] = (count[v] ?? 0) + 1
    at.set(`${v}:${count[v]}`, w)
  }
  for (const [k, from] of Object.entries(SAME_AS)) at.get(k).t = at.get(from).t
  return pages
}
