import { toArabicDigits as ar } from './api'
import { loadLogoImage } from './logoImage'
import { countIn, dayWord, daysWord, pagesRun, pagesWord, type Part, type Row } from './plan'

// A plan on paper, to hang on the wall and follow with a pen, away from the phone: A4 sheets, each day an eight-pointed
// star (the ۞ of the mushaf's margins) to be coloured. Drawn as pictures, so that the same sheet is printed, sent and
// saved, in the app too, which can't print. White and thin of line: it takes little ink, and is as clear in black.
export type Paper = { rows: Row[]; title: string; parts: (r: Row) => Part[] }
export const PER_SHEET = 32
export const sheetsOf = (rows: Row[]) => Math.ceil(rows.length / PER_SHEET)

const W = 2000, H = 2828, MM = W / 210
const INK = '#1d1a16', SOFT = '#6b6254', GOLD = '#9e7528', PALE = '#d9c9a3'
const NAMES = '"Amiri Quran", serif', PLAIN = '"IBM Plex Sans Arabic", sans-serif'

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath()
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8, k = i % 2 ? r * 0.765 : r
    c.lineTo(x + k * Math.sin(a), y - k * Math.cos(a))
  }
  c.closePath()
}
// the text in this width: smaller if it must be, then cut
function fitted(c: CanvasRenderingContext2D, text: string, width: number, size: number, font: string, weight = 400) {
  const set = (s: number) => { c.font = `${weight} ${s}px ${font}` }
  set(size)
  const w = c.measureText(text).width
  if (w <= width) return text
  set(Math.max(size * 0.68, size * width / w))
  if (c.measureText(text).width <= width) return text
  const words = text.split(' ')
  while (words.length > 1 && c.measureText(`${words.join(' ')}…`).width > width) words.pop()
  return `${words.join(' ').replace(/[\s–،]+$/, '')}…`
}

function frame(c: CanvasRenderingContext2D) {
  const a = 9 * MM, b = 11 * MM
  c.strokeStyle = GOLD
  c.lineWidth = 0.55 * MM
  c.strokeRect(a, a, W - 2 * a, H - 2 * a)
  c.lineWidth = 0.2 * MM
  c.strokeRect(b, b, W - 2 * b, H - 2 * b)
  for (const x of [b, W - b]) for (const y of [b, H - b]) {
    star(c, x, y, 5.4 * MM)
    c.fillStyle = '#fff'
    c.fill()
    c.lineWidth = 0.45 * MM
    c.stroke()
    star(c, x, y, 2.6 * MM)
    c.fillStyle = GOLD
    c.fill()
  }
}
// the title's frame, pointed at its two ends as those over the surahs
function banner(c: CanvasRenderingContext2D, y: number, w: number, h: number) {
  const x = W / 2, p = h * 0.62
  for (const [d, line] of [[0, 0.5], [1.3 * MM, 0.2]]) {
    const r = x + w / 2 - d * 1.6, l = x - w / 2 + d * 1.6, t = y - h / 2 + d, u = y + h / 2 - d
    c.beginPath()
    c.moveTo(l + p, t)
    c.lineTo(r - p, t)
    c.quadraticCurveTo(r - p * 0.75, y - h * 0.08, r, y)
    c.quadraticCurveTo(r - p * 0.75, y + h * 0.08, r - p, u)
    c.lineTo(l + p, u)
    c.quadraticCurveTo(l + p * 0.75, y + h * 0.08, l, y)
    c.quadraticCurveTo(l + p * 0.75, y - h * 0.08, l + p, t)
    c.closePath()
    c.lineWidth = line * MM
    c.strokeStyle = GOLD
    c.stroke()
  }
}

function day(c: CanvasRenderingContext2D, r: Row, no: number, parts: Part[], right: number, y: number, width: number, h: number) {
  const u = Math.min(h, 12 * MM + h / 3) // in a tall row the two lines keep together, and the room goes around them
  const R = Math.min(u * 0.4, 8.5 * MM), x = right - R
  star(c, x, y, R)
  c.strokeStyle = GOLD
  c.lineWidth = 0.35 * MM
  if (r.done) { c.fillStyle = GOLD; c.fill() }
  c.stroke()
  c.textAlign = 'center'
  if (r.done) {
    c.beginPath()
    c.moveTo(x + R * 0.36, y - R * 0.26)
    c.lineTo(x - R * 0.1, y + R * 0.3)
    c.lineTo(x - R * 0.36, y + R * 0.02)
    c.strokeStyle = '#fff'
    c.lineWidth = R * 0.15
    c.lineCap = c.lineJoin = 'round'
    c.stroke()
    c.lineCap = 'butt'
    c.lineJoin = 'miter'
  } else {
    c.fillStyle = '#b59a5f' // light, for the pen over it
    c.font = `500 ${R * 0.62}px ${PLAIN}`
    c.fillText(ar(no), x, y + R * 0.05)
  }
  const at = right - 2 * R - 3 * MM, room = width - 2 * R - 3 * MM
  // the two lines stand clear of each other at the deepest letter a surah's name ends with, the meem of القلم
  c.textAlign = 'right'
  c.fillStyle = INK
  c.fillText(fitted(c, parts.map(p => p.names).join('، '), room, u * 0.345, NAMES), at, y - u * 0.21)
  const small = u * 0.235, date = `${dayWord(r.day)}  ·  `
  // the date gives way before the pages do
  c.font = `500 ${small}px ${PLAIN}`
  const pages = parts.map(pagesRun).join('، '), k = Math.min(1, room / (c.measureText(date).width + c.measureText(pages).width))
  c.font = `400 ${small * k}px ${PLAIN}`
  c.fillStyle = SOFT
  c.fillText(date, at, y + u * 0.3)
  const used = c.measureText(date).width
  c.font = `500 ${small * k}px ${PLAIN}`
  c.fillStyle = INK
  c.fillText(pages, at - used, y + u * 0.3)
}

// the letters it is written with, before anything is drawn
export const paperFonts = () => Promise.all([`400 40px ${NAMES}`, `400 40px ${PLAIN}`, `500 40px ${PLAIN}`].map(f => document.fonts.load(f, 'سورة ٠١٢ –'))).catch(() => {})

export async function drawSheet({ rows, title, parts }: Paper, n: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) throw new Error('no canvas')
  const logo = await loadLogoImage('#0c1b34', '#c8a24a').catch(() => null)
  c.fillStyle = '#fff'
  c.fillRect(0, 0, W, H)
  c.direction = 'rtl'
  c.textBaseline = 'middle'
  frame(c)
  if (logo) c.drawImage(logo, W / 2 - 11 * MM, 14 * MM, 22 * MM, 22 * MM)
  banner(c, 46 * MM, 118 * MM, 16 * MM)
  c.textAlign = 'center'
  c.fillStyle = INK
  c.font = `400 ${8.2 * MM}px ${NAMES}`
  c.fillText(title, W / 2, 45.4 * MM)
  c.fillStyle = SOFT
  c.font = `400 ${3.9 * MM}px ${PLAIN}`
  c.fillText(`${pagesWord(countIn(rows))}  ·  ${daysWord(rows.length)}  ·  من ${dayWord(rows[0].day)} إلى ${dayWord(rows.at(-1)!.day)}`, W / 2, 60 * MM)

  const mine = rows.slice(n * PER_SHEET, (n + 1) * PER_SHEET), many = rows.length > PER_SHEET
  const top = 67 * MM, bottom = 273 * MM, wide = rows.length <= 10
  const each = many ? PER_SHEET / 2 : wide ? rows.length : Math.ceil(rows.length / 2)
  const h = Math.min((bottom - top) / each, (wide ? 25 : 22) * MM)
  const start = top + (many ? 0 : (bottom - top - h * each) / 2)
  const width = wide ? 140 * MM : 83 * MM, right = wide ? (W + width) / 2 : W - 17 * MM
  mine.forEach((r, i) => {
    const col = Math.floor(i / each), line = i % each, x = right - col * (W - 34 * MM - width), y = start + h * (line + 0.5)
    if (line) {
      c.strokeStyle = PALE
      c.lineWidth = 0.2 * MM
      c.setLineDash([0.5 * MM, 1.2 * MM])
      c.beginPath()
      c.moveTo(x, y - h / 2)
      c.lineTo(x - width, y - h / 2)
      c.stroke()
      c.setLineDash([])
    }
    day(c, r, n * PER_SHEET + i + 1, parts(r), x, y, width, h)
  })
  c.textAlign = 'center'
  c.fillStyle = GOLD
  c.font = `400 ${3.7 * MM}px ${PLAIN}`
  const sheets = sheetsOf(rows)
  c.fillText(`لوّن نجمة كل يوم تتمّه، ثم علّم أيامك في التطبيق حين ترجع إليه${sheets > 1 ? `  ·  ورقة ${ar(n + 1)} من ${ar(sheets)}` : ''}`, W / 2, 279.5 * MM)
  return canvas
}
