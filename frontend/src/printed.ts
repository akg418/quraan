import { TOTAL_PAGES, fetchPage } from './api'
import { fontFamily, loadPageFont } from './qcf'

// Verses as the 1441 Madinah print writes them, for a picture of them (ShareVerseModal.tsx)
export type CardWord = { t: string; g?: string[] } // g: its glyphs in the page's font, one for each piece the print sets apart
export type CardVerse = { a: number; words: CardWord[]; font?: string; mark?: string } // mark: the glyph of its number

const PRINT = 'm1441', LAYOUT = 'v4' // that print's pages (layoutOf in api.ts)
const PATIENCE = 6000 // ms, then the card is written without the print

// near: the page of the first one in the open print; in this one it may be on the page beside it. A verse is never on two pages.
async function find(s: number, a: number, near: number): Promise<CardVerse & { page: number }> {
  for (const n of [near, near + 1, near - 1]) {
    if (n < 1 || n > TOTAL_PAGES) continue
    const words = (await fetchPage(n, LAYOUT)).lines.flatMap(l => (l.type === 'text' ? l.words.filter(w => w.s === s && w.a === a) : []))
    if (!words.length) continue
    const out = new Map<number, CardWord>() // a word that goes on in the next line is one word in two pieces
    for (const w of words) {
      if (w.e) continue
      if (!w.g || !w.p) throw new Error('no glyph')
      const had = out.get(w.p)
      if (had) { had.t += ` ${w.t}`; had.g!.push(w.g) } else out.set(w.p, { t: w.t, g: [w.g] })
    }
    return { a, page: n, words: [...out.values()], font: fontFamily(PRINT, n), mark: words.find(w => w.e)?.g }
  }
  throw new Error(`verse ${s}:${a}`)
}

export async function printedVerses(s: number, from: number, to: number, near: number): Promise<CardVerse[]> {
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error('late')), PATIENCE))
  const all = async () => {
    const out: Awaited<ReturnType<typeof find>>[] = []
    for (let a = from; a <= to; a++) out.push(await find(s, a, out.at(-1)?.page ?? near))
    await Promise.all([...new Set(out.map(v => v.page))].map(n => loadPageFont(PRINT, n)))
    return out
  }
  return Promise.race([all(), late])
}
