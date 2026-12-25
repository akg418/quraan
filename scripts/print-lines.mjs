// Puts words on the line the printed page has them on, where quran.com's data has them on the line beside it
// (scripts/print-lines.json, "starts": [page, line, the text that line starts with]).
import { readFile } from 'node:fs/promises'
export const printLines = JSON.parse(await readFile(new URL('print-lines.json', import.meta.url), 'utf8'))

export function fixLines(pages, print) {
  for (const [page, line, t] of printLines.starts[print]) {
    const from = pages[page - 1].lines[line - 2].words, to = pages[page - 1].lines[line - 1].words, w = from.at(-1)
    if (to[0].t === t) continue
    if (w.t === t) to.unshift(from.pop())
    else if (to[1]?.t === t) from.push(to.shift())
    else if (w.t.endsWith(' ' + t) && [...w.g].length === 2) {
      // one word here, on two lines there: its second part goes on from it (c) and keeps its number
      const g = [...w.g]
      w.t = w.t.slice(0, -t.length - 1)
      w.g = g[0]
      to.unshift({ ...w, t, g: g[1], c: 1 })
    } else throw new Error(`${print} page ${page}: line ${line} can't start with ${t}`)
  }
  return pages
}
