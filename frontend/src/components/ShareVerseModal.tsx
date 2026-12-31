import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { SURAHS, toArabicDigits, tied } from '../api'
import { LETTERS } from '../introArt'
import { MARKS } from '../logoMarks'
import { fetchTafsir } from '../meanings'
import { CloseButton, SvgIcon } from './Icons'
import { fetchLatest, updateLink } from '../app'
import { IN_OLD_APP, PASTE_KEY, PLATFORMS, appShares, copyImage, encodeCard, hasSystemSheet, openProgram, saveImage, shareInApp, shareOnSheet, type Card, type Platform } from '../shareImage'
import { leaves } from '../leaves'
import { afterPaint } from '../afterPaint'
import { printedVerses, type CardVerse, type CardWord } from '../printed'
import Switch from './Switch'
import { useBack } from '../back'

type ShareTarget = { s: number; a: number; page: number; surahName: string; text: string } | null
let target: ShareTarget = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
export const openShareVerse = (t: NonNullable<ShareTarget>) => { target = t; emit() }
const closeShare = () => { target = null; emit() }

const MAX_VERSES = 10 // on one card
// the words of a verse that may not be on the open page
const verseTexts = new Map<string, Promise<string>>()
function fetchText(s: number, a: number) {
  const k = `${s}:${a}`
  let p = verseTexts.get(k)
  if (!p) {
    p = fetch(`/api/verse?s=${s}&a=${a}`).then(r => { if (!r.ok) throw new Error('verse ' + k); return r.json() }).then(d => (d.verse.words as string[]).join(' '))
    p.catch(() => verseTexts.delete(k))
    verseTexts.set(k, p)
  }
  return p
}

type Aspect = 'square' | 'story'
type CardTheme = { id: string; name: string; bg: string; bg2: string; ink: string; muted: string; accent: string; border: string; logoInk: string; logoMark: string }

const CARD_THEMES: CardTheme[] = [
  { id: 'paper', name: 'مصحف', bg: '#f7f4ec', bg2: '#efe9da', ink: '#1d1a16', muted: '#6b6254', accent: '#9e7528', border: 'rgba(158,117,40,0.32)', logoInk: '#0c1b34', logoMark: '#c8a24a' },
  { id: 'dark', name: 'ليلي', bg: '#131519', bg2: '#1b1e24', ink: '#f2ede2', muted: '#9c9484', accent: '#d4af5a', border: 'rgba(212,175,90,0.34)', logoInk: '#e6c25e', logoMark: '#f5efe6' },
  { id: 'emerald', name: 'زمردي', bg: '#0e221e', bg2: '#15312b', ink: '#f4f0e6', muted: '#9cb3aa', accent: '#d6b25e', border: 'rgba(214,178,94,0.34)', logoInk: '#e6c25e', logoMark: '#f5efe6' },
]

const logoImgCache = new Map<string, Promise<HTMLImageElement>>()
function loadLogoImage(ink: string, mark: string): Promise<HTMLImageElement> {
  const key = `${ink}:${mark}`
  let p = logoImgCache.get(key)
  if (!p) {
    const marksSvg = MARKS.map(([d, t]) => `<path d="${d}" transform="${t}"/>`).join('')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="250 230 1500 1500"><path d="${LETTERS}" fill-rule="evenodd" fill="${ink}"/><g fill="${mark}">${marksSvg}</g></svg>`
    p = new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
      img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
      img.onerror = e => { URL.revokeObjectURL(url); reject(e) }
      img.src = url
    })
    p.catch(() => logoImgCache.delete(key))
    logoImgCache.set(key, p)
  }
  return p
}

function stripHtml(html: string): string {
  const d = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  return (d.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = tied(text).split(/[^\S\u00a0]+/).filter(Boolean) // a verse's number stays with its last word (\u00a0)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (ctx.measureText(next).width <= maxW || !cur) {
      cur = next
    } else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  return lines
}

// (a pause mark stands apart in the text: it goes with the word before it, the ۞ that opens a verse with the one after)
const wordsOf = (text: string): CardWord[] => (text.match(/(?:[^\p{L}\s]+\s+)?\S*\p{L}\S*(?:\s+[^\p{L}\s]+(?=\s|$))*/gu) ?? []).map(t => ({ t }))

// What is written of the verses, piece by piece: each in its page's font, or in Amiri where the print can't be had.
// tied: it stays on the line of the one before it
const AMIRI = '"Amiri Quran", serif'
// gap: from the one before it, in em
type Piece = { s: string; font: string; gap: number; print?: boolean; tied?: boolean; mark?: boolean }
function piecesOf(verses: CardVerse[], numbered: boolean): Piece[] {
  const out: Piece[] = [{ s: '﴿', font: AMIRI, gap: 0 }], print = !!verses[0].font
  const gap = print ? 0.15 : 0.292 // the print's glyphs have some room of their own at their sides; Amiri has its space
  for (const v of verses) {
    const font = v.font ? `"${v.font}"` : AMIRI
    for (const w of v.words) for (const s of w.g ?? [w.t]) out.push({ s, font, gap: out.length > 1 ? gap : print ? 0.22 : gap, print, tied: out.length === 1 })
    if (numbered) out.push({ s: v.mark ?? `\u06dd${toArabicDigits(v.a)}`, font, gap, print, tied: true, mark: print })
  }
  out.push({ s: '﴾', font: AMIRI, gap: print ? (numbered ? 0.22 : 0.08) : gap, tied: true })
  return out
}
type Size = { w: number; r: number } // em: its width, and where it is drawn from, to the right of its place
type Placed = { p: Piece; x: number; w: number }
// a few of the print's glyphs have far more room at a side than the others, seen as a hole between two words: no more than this
const SIDE = { left: 0.18, right: 0.02 }
const sized = new Map<string, Size>() // each measured once: the first time takes the browser a while
function sizeOf(ctx: CanvasRenderingContext2D, p: Piece): Size {
  const key = `${p.font}|${p.print && !p.mark ? 1 : 0}|${p.s}`
  let size = sized.get(key)
  if (!size) sized.set(key, size = measure(ctx, p))
  return size
}
function measure(ctx: CanvasRenderingContext2D, p: Piece): Size {
  ctx.textAlign = 'right'
  ctx.font = `400 100px ${p.font}`
  const m = ctx.measureText(p.s), w = m.width / 100
  if (!p.print || p.mark) return { w, r: 0 }
  const r = Math.max(0, -m.actualBoundingBoxRight / 100 - SIDE.right)
  return { w: w - r - Math.max(0, w - m.actualBoundingBoxLeft / 100 - SIDE.left), r }
}
const SLICE = 8 // ms of work between two frames
// The pieces' sizes a few a frame, so that a long verse doesn't hold the screen before its card is drawn
async function sizeAhead(ctx: CanvasRenderingContext2D, pieces: Piece[], live: () => boolean) {
  let end = performance.now() + SLICE
  for (const p of pieces) {
    if (!live()) return
    sizeOf(ctx, p)
    if (performance.now() > end) { await new Promise<void>(afterPaint); end = performance.now() + SLICE }
  }
}
// Lines of the pieces at this size, each piece with its place from the right
function layLines(pieces: Piece[], sizes: Size[], size: number, maxW: number) {
  const lines: { of: Placed[]; w: number }[] = []
  for (let i = 0; i < pieces.length;) {
    const group: Placed[] = []
    let w = 0
    do {
      if (group.length) w += pieces[i].gap * size
      group.push({ p: pieces[i], x: w - sizes[i].r * size, w: sizes[i].w * size })
      w += group.at(-1)!.w
    } while (++i < pieces.length && pieces[i].tied)
    const line = lines.at(-1), gap = group[0].p.gap * size
    if (line && line.w + gap + w <= maxW) {
      for (const g of group) line.of.push({ ...g, x: line.w + gap + g.x })
      line.w += gap + w
    } else lines.push({ of: group, w })
  }
  return lines
}

// made into a picture at once, so it is kept where that takes no copying back from the screen's memory
const penOf = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })
const RISE = 320 // ms, the sheet's way up: the card is drawn once it is there

// Drawn on a sheet of its own, a few words a frame, and laid on the card when it is whole.
// Tells whether everything found room on the card, or nothing if it is no longer wanted.
async function drawCard(
  canvas: HTMLCanvasElement,
  verses: CardVerse[],
  surahName: string,
  ref: string,
  many: boolean,
  tafsirText: string,
  aspect: Aspect,
  theme: CardTheme,
  logoImg: HTMLImageElement | null,
  scale: number, // the reader's own text size, over the size chosen for the length
  live: () => boolean,
): Promise<boolean | undefined> {
  const W = 1080
  const H = aspect === 'story' ? 1920 : 1080
  const sheet = document.createElement('canvas')
  sheet.width = W
  sheet.height = H
  const ctx = penOf(sheet)
  if (!ctx) return true
  let end = performance.now() + SLICE
  const breathe = async () => { if (performance.now() > end) { await new Promise<void>(afterPaint); end = performance.now() + SLICE } }

  // Clean soft radial gradient background (no frame)
  const grad = ctx.createRadialGradient(W / 2, H * 0.42, 80, W / 2, H / 2, Math.max(W, H) * 0.72)
  grad.addColorStop(0, theme.bg)
  grad.addColorStop(1, theme.bg2)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)

  const printed = !!verses[0].font
  const verseText = verses.map(v => v.words.map(w => w.t).join(' ')).join(' ')
  // App logo in the top-right corner (slightly more compact for long verses to maximize breathing room)
  const isLong = verseText.length > 180
  if (logoImg) {
    const logoSize = aspect === 'story' ? (isLong ? 124 : 150) : (isLong ? 104 : 132)
    ctx.drawImage(logoImg, W - (isLong ? 54 : 68) - logoSize, isLong ? 48 : 60, logoSize, logoSize)
  }
  await breathe()

  const maxW = isLong ? W - 136 : W - 180
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Choose verse font size adaptively based on verse length and aspect
  const pieces = piecesOf(verses, many)
  const sizes = pieces.map(p => sizeOf(ctx, p))
  const pitch = printed ? 1.9 : isLong || many ? 2.1 : 2.25 // of the size, from line to line
  let vSize = aspect === 'story' ? 66 : 58
  if (many) { /* as large as they fit, below */ }
  else if (verseText.length > 340) vSize = aspect === 'story' ? 42 : 34
  else if (verseText.length > 240) vSize = aspect === 'story' ? 48 : 38
  else if (verseText.length > 160) vSize = aspect === 'story' ? 54 : 44
  else if (verseText.length > 90) vSize = aspect === 'story' ? 60 : 50

  let vLines = layLines(pieces, sizes, vSize, maxW)
  // Shrink once more if lines would overflow card vertically
  const maxVerseLines = aspect === 'story' ? 16 : tafsirText ? 7 : 11
  // several verses fill the card between its logo and the same room below
  const room = H - (aspect === 'story' ? 400 : 360)
  const tooTall = () => (many ? vLines.length * vSize * pitch > room : vLines.length > maxVerseLines && vSize > 24)
  while (tooTall() && !(many && vSize <= 30)) {
    vSize -= many ? 2 : 3
    vLines = layLines(pieces, sizes, vSize, maxW)
  }
  if (scale !== 1) {
    vSize = Math.round(vSize * scale)
    vLines = layLines(pieces, sizes, vSize, maxW)
  }
  const vLineH = vSize * pitch

  // Optional tafsir lines
  let tLines: string[] = []
  const tSize = Math.round((aspect === 'story' ? 30 : 26) * (scale > 1 ? 1 : scale))
  const tLineH = tSize * 1.75
  if (tafsirText) {
    ctx.font = `400 ${tSize}px "IBM Plex Sans Arabic", sans-serif`
    tLines = wrapText(ctx, tafsirText, maxW - 20)
    const maxTLines = aspect === 'story' ? 8 : 4
    if (tLines.length > maxTLines) {
      tLines = tLines.slice(0, maxTLines)
      tLines[maxTLines - 1] = `${tLines[maxTLines - 1].replace(/\s+\S*$/, '')}…`
    }
  }

  const verseBlockH = vLines.length * vLineH
  const metaH = 56
  const tafsirBlockH = tLines.length ? 48 + tLines.length * tLineH : 0
  const totalH = verseBlockH + metaH + tafsirBlockH
  // everything between the logo and the same room below it, or the card is not made
  const top = aspect === 'story' ? 220 : 180
  let y = Math.max(top, (H - totalH) / 2) + vLineH * 0.45

  // Draw verse
  ctx.textAlign = 'right'
  for (const line of vLines) {
    for (const { p, x } of line.of) {
      await breathe()
      if (!live()) return
      const right = W / 2 + line.w / 2 - x
      ctx.font = `400 ${vSize}px ${p.font}`
      ctx.fillStyle = p.mark ? theme.accent : theme.ink
      ctx.textBaseline = p.print ? 'alphabetic' : 'middle'
      const at = p.print ? y + vSize * 0.3 : y
      ctx.fillText(p.s, right, at)
      if (p.print && !p.mark) ctx.fillText(p.s, right + vSize * 0.022, at) // as heavy as on the page (--heavy in index.css)
    }
    y += vLineH
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Surah & ayah reference
  y += 12
  ctx.fillStyle = theme.accent
  ctx.font = `500 32px "IBM Plex Sans Arabic", sans-serif`
  ctx.fillText(`سورة ${surahName}  ·  ${ref}`, W / 2, y)
  y += 44

  // Optional Al-Muyassar tafsir
  if (tLines.length) {
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(W / 2 - 120, y)
    ctx.lineTo(W / 2 + 120, y)
    ctx.stroke()
    y += 42

    ctx.fillStyle = theme.muted
    ctx.font = `400 ${tSize}px "IBM Plex Sans Arabic", sans-serif`
    for (const line of tLines) {
      ctx.fillText(line, W / 2, y)
      y += tLineH
    }
  }
  canvas.width = W
  canvas.height = H
  penOf(canvas)?.drawImage(sheet, 0, 0)
  return !(many && tooTall()) && (scale <= 1 || totalH <= H - top * 2 + 40) // a long verse at its own size is drawn as before
}

// unseen: the sheet alone, drawn once before it is first asked for (useRehearsal.ts)
const NONE: ShareTarget = { s: 2, a: 1, page: 2, surahName: '', text: '' }
export default function ShareVerseModal({ unseen = false }: { unseen?: boolean }) {
  const asked = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => target)
  const t = unseen ? NONE : asked
  const [aspect, setAspect] = useState<Aspect>('square')
  const [themeId, setThemeId] = useState<string>('paper')
  const [withTafsir, setWithTafsir] = useState(false)
  const [tafsir, setTafsir] = useState('')
  const [tafsirWait, setTafsirWait] = useState(false) // the card isn't complete until the tafsir is on it
  const [picking, setPicking] = useState(false) // the "share to" popup
  const [sending, setSending] = useState('') // the platform being opened
  const [web, setWeb] = useState<Platform | null>(null) // its site, offered beside its program
  const card = useRef<Promise<Card> | null>(null) // the picture of the card as drawn now
  const [range, setRange] = useState<{ from: number; to: number; open: boolean } | null>(null) // the words chosen, null for the whole verse; open: its other end is still to be pressed
  const [editOpen, setEditOpen] = useState(false)
  const [span, setSpan] = useState<{ t: ShareTarget; to: number } | null>(null) // the last verse on the card, when there is more than one
  const [got, setGot] = useState<{ t: ShareTarget; to: number; verses: CardVerse[] } | null>(null) // all their words, once here
  const [fits, setFits] = useState(true)
  const [scale, setScale] = useState(1) // the text's size on the card
  const [lost, setLost] = useState(false) // the other verses did not arrive
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const theme = CARD_THEMES.find(x => x.id === themeId) ?? CARD_THEMES[0]

  useEffect(() => {
    opened.current = performance.now()
    setRange(null)
    setLost(false)
    setEditOpen(!!t && t.text.length > 220)
  }, [t])

  const drawing = useRef<Promise<void>>(Promise.resolve()) // until the card is drawn as now chosen
  const opened = useRef(0)
  const getCard = async () => {
    for (let d; d !== drawing.current;) { d = drawing.current; await d }
    return (card.current ??= encodeCard(canvasRef.current!))
  }
  // the card holds the verse's own words, from one of them to another: they are chosen, never typed
  const words = got && got.t === t ? got.verses[0].words : wordsOf(t?.text ?? '')
  const part = !!range && (range.from > 0 || range.to < words.length - 1)
  const to = t && span?.t === t ? span.to : t?.a ?? 0
  const many = !!t && to > t.a
  const lastTo = t ? Math.min(SURAHS[t.s - 1]?.versesCount ?? t.a, t.a + MAX_VERSES - 1) : 0
  const ready = got?.t === t && got?.to === to
  const ref = !t ? '' : many ? (to === t.a + 1 ? `الآيتان ${toArabicDigits(t.a)} و${toArabicDigits(to)}` : `الآيات ${toArabicDigits(t.a)} – ${toArabicDigits(to)}`) : `${part ? 'من الآية' : 'آية'} ${toArabicDigits(t.a)}`
  const tafsirOn = withTafsir && !many // there is room for one verse's tafsir only
  const pick = (i: number) => setRange(r => (r?.open ? { from: Math.min(r.from, i), to: Math.max(r.from, i), open: false } : { from: i, to: i, open: true }))

  useEffect(() => {
    setTafsir('')
    setStatus('')
    setPicking(false)
    setTafsirWait(!!t && tafsirOn)
    if (!t || !tafsirOn) return
    let live = true
    fetchTafsir(16, t.s, t.a)
      .then(d => { if (live) setTafsir(stripHtml(d.html)) })
      .catch(() => { if (live) setStatus('تعذّر تحميل التفسير، فالبطاقة من دونه') })
      .finally(() => { if (live) setTafsirWait(false) })
    return () => { live = false }
  }, [t, tafsirOn])

  useEffect(() => {
    if (!t || unseen) return
    let live = true
    if (to > t.a) setLost(false)
    printedVerses(t.s, t.a, to, t.page)
      // its pages or their font can't be had now: in Amiri, which comes with the app
      .catch(() => Promise.all(Array.from({ length: to - t.a + 1 }, async (_, i): Promise<CardVerse> => ({ a: t.a + i, words: wordsOf(i ? await fetchText(t.s, t.a + i) : t.text) }))))
      .then(verses => { if (live) setGot({ t, to, verses }) })
      .catch(() => { if (live) { setSpan(null); setLost(true) } })
    return () => { live = false }
  }, [t, to, unseen])

  useEffect(() => {
    if (!t || !ready || !got || !canvasRef.current) return
    const verses = part && !many ? [{ ...got.verses[0], words: got.verses[0].words.slice(range.from, range.to + 1) }] : got.verses
    let live = true
    let timer = 0
    const render = async () => {
      const logoImg = await loadLogoImage(theme.logoInk, theme.logoMark).catch(() => null)
      const wait = opened.current + RISE - performance.now()
      if (wait > 0) await new Promise(f => setTimeout(f, wait))
      const ctx = canvasRef.current && penOf(canvasRef.current)
      if (ctx) await sizeAhead(ctx, piecesOf(verses, many), () => live)
      if (!live || !canvasRef.current) return
      const fit = await drawCard(canvasRef.current, verses, t.surahName, ref, many, tafsirOn ? tafsir : '', aspect, theme, logoImg, scale, () => live)
      if (!live || fit === undefined) return
      card.current = null
      clearTimeout(timer)
      timer = window.setTimeout(() => { getCard().catch(() => {}) }, 400) // ready before the share button is pressed
      setFits(fit)
    }
    card.current = null
    drawing.current = render()
    // its font may still be on its way: once more when it is here
    if (document.fonts?.status === 'loading') document.fonts.ready.then(() => { if (live) { sized.clear(); drawing.current = render() } }).catch(() => {})
    return () => { live = false; clearTimeout(timer) }
  }, [t, ready, got, part, range, ref, many, aspect, theme, tafsirOn, tafsir, scale])

  useEffect(() => {
    if (!t || unseen) return
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (picking) setPicking(false); else closeShare() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [t, picking, unseen])

  useBack(!!t && !unseen, closeShare)
  useBack(!!t && picking, () => setPicking(false))
  if (!t) return null

  const fileName = `quraan-${t.s}-${t.a}${many ? `-${to}` : ''}-${aspect}.png`
  const notYet = tafsirWait || !ready || !fits // never a card with words missing
  const step = (n: number) => setSpan({ t, to: Math.max(t.a, Math.min(lastTo, n)) })

  const run = async (fn: (c: Card) => string | Promise<string>) => {
    setBusy(true)
    setStatus('')
    setWeb(null)
    try {
      setStatus(await fn(await getCard()))
    } catch {
      setStatus('تعذّرت المشاركة، يمكنك تنزيل الصورة')
    } finally {
      setBusy(false)
      setSending('')
    }
  }

  const downloadPng = () => run(c => (saveImage(c, fileName) ? 'تم حفظ الصورة' : 'تعذّر حفظ الصورة'))

  // phone browsers go to the system's own list of apps; elsewhere the popup lists them
  const share = () => {
    setStatus('')
    setWeb(null)
    if (!hasSystemSheet()) { setPicking(true); return }
    getCard().then(c => shareOnSheet(c.blob, fileName)).catch(e => { if ((e as Error).name !== 'AbortError') setPicking(true) })
  }

  const shareTo = (pf: Platform | null) => {
    setSending(pf?.id ?? 'other')
    return run(async c => {
      if (appShares()) {
        if (!shareInApp(c, pf?.id ?? '')) return 'تعذّرت المشاركة، يمكنك تنزيل الصورة'
        // the other app can take a while to start: keep saying so until it covers this one
        await new Promise<void>(ok => {
          const end = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', end); removeEventListener('blur', end); ok() }
          const timer = setTimeout(end, 6000)
          document.addEventListener('visibilitychange', end)
          addEventListener('blur', end)
        })
        setPicking(false)
        return ''
      }
      const copied = await copyImage(c.blob)
      if (!pf) return copied ? `نُسخت الصورة، الصقها حيث تريد بـ ${PASTE_KEY}` : 'تعذّر النسخ، يمكنك تنزيل الصورة'
      if (!copied) saveImage(c, fileName)
      const ready = copied ? `نُسخت الصورة، الصقها في ${pf.name} بـ ${PASTE_KEY}` : `حُفظت الصورة، أرفقها في ${pf.name}`
      setWeb(pf) // the site stays one tap away, whether or not its program opened
      if (pf.app && await openProgram(pf.app)) return ready
      const w = window.open(pf.url, '_blank')
      if (w) w.opener = null
      return ready
    })
  }

  return (
    <div ref={leaves} className="fixed inset-0 z-[62] flex items-end justify-center sm:items-center sm:p-4"
      onPointerDown={e => { if (e.target === e.currentTarget) closeShare() }}>
      <div className="fade-in absolute inset-0 bg-black/45" onClick={closeShare} />
      <section role="dialog" aria-modal="true" aria-label={many ? 'مشاركة الآيات كصورة' : 'مشاركة الآية كصورة'}
        className="sheet-up relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-accent/35 bg-bg-2 shadow-2xl sm:max-h-[88dvh] sm:max-w-lg sm:rounded-3xl sm:border">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line/90 sm:hidden" aria-hidden="true" />

        <header className="flex items-center justify-between border-b border-line/70 px-5 pt-3.5 pb-3">
          <div className="flex items-center gap-2">
            <SvgIcon d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13" className="size-4 text-accent" />
            <h2 className="text-sm font-semibold">{many ? 'بطاقة مشاركة الآيات' : 'بطاقة مشاركة الآية'}</h2>
          </div>
          <CloseButton onClick={closeShare} className="-my-1 -ml-1" />
        </header>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {/* Live Canvas Preview */}
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              style={{ background: theme.bg, aspectRatio: aspect === 'story' ? '9 / 16' : '1' }} // the card's paper and shape until it is drawn
              className={`rounded-2xl border border-line/70 shadow-lg ${aspect === 'story' ? 'h-80 w-auto' : 'h-64 w-64 sm:h-72 sm:w-72'}`}
            />
          </div>

          {/* Controls */}
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Aspect */}
              <div className="inline-flex rounded-xl border border-line bg-bg p-0.5 text-xs">
                <button onClick={() => setAspect('square')} aria-pressed={aspect === 'square'}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${aspect === 'square' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  مربع (١:١)
                </button>
                <button onClick={() => setAspect('story')} aria-pressed={aspect === 'story'}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${aspect === 'story' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  ستوري (٩:١٦)
                </button>
              </div>

              {/* Card Themes */}
              <div className="flex items-center gap-1.5">
                {CARD_THEMES.map(ct => (
                  <button key={ct.id} onClick={() => setThemeId(ct.id)} aria-pressed={themeId === ct.id}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${themeId === ct.id ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                    {ct.name}
                  </button>
                ))}
              </div>
            </div>

            {lastTo > t.a && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-bg/50 py-1.5 pr-3.5 pl-1.5 text-xs">
                <span>{many ? <>من الآية {toArabicDigits(t.a)} إلى الآية</> : 'إضافة الآيات التالية'}</span>
                <div className="flex items-center gap-1">
                  <button onClick={() => step(to - 1)} disabled={!many} aria-label="آية أقل" className="grid size-9 place-items-center rounded-lg text-accent transition hover:bg-accent-soft disabled:opacity-30"><SvgIcon d="M5 12h14" className="size-4" /></button>
                  <span aria-live="polite" className="min-w-8 text-center text-sm font-medium tabular-nums">{toArabicDigits(to)}</span>
                  <button onClick={() => step(to + 1)} disabled={to >= lastTo || !fits} aria-label="آية أخرى" className="grid size-9 place-items-center rounded-lg text-accent transition hover:bg-accent-soft disabled:opacity-30"><SvgIcon d="M12 5v14M5 12h14" className="size-4" /></button>
                </div>
              </div>
            )}
            {lost && <p role="status" className="text-center text-xs text-accent">تعذّر تحميل بقية الآيات، حاول مرة أخرى</p>}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-bg/50 py-1.5 pr-3.5 pl-1.5 text-xs">
              <span>حجم الخط</span>
              <div className="flex items-center gap-1">
                <button onClick={() => setScale(x => Math.max(0.6, +(x - 0.1).toFixed(1)))} disabled={scale <= 0.6} aria-label="تصغير الخط" className="grid size-9 place-items-center rounded-lg text-accent transition hover:bg-accent-soft disabled:opacity-30"><span className="text-[13px] font-medium">أ−</span></button>
                <button onClick={() => setScale(1)} title="الحجم المناسب للآية" aria-live="polite" className="min-w-12 rounded-lg py-1 text-center text-sm font-medium tabular-nums transition hover:bg-accent-soft">{toArabicDigits(Math.round(scale * 100))}٪</button>
                <button onClick={() => setScale(x => Math.min(1.6, +(x + 0.1).toFixed(1)))} disabled={scale >= 1.6 || !fits} aria-label="تكبير الخط" className="grid size-9 place-items-center rounded-lg text-accent transition hover:bg-accent-soft disabled:opacity-30"><span className="text-base font-medium">أ+</span></button>
              </div>
            </div>
            {!fits && <p role="status" className="text-center text-xs text-accent">{many ? (aspect === 'square' ? 'لا تتسع البطاقة لهذه الآيات: صغّر الخط أو اختر «ستوري» أو قلّل عددها' : 'لا تتسع البطاقة لهذه الآيات: صغّر الخط أو قلّل عددها') : aspect === 'square' ? 'لا تتسع البطاقة بهذا الحجم: صغّر الخط أو اختر «ستوري»' : 'لا تتسع البطاقة بهذا الحجم: صغّر الخط'}</p>}

            {!many && <><button role="switch" aria-checked={withTafsir} onClick={() => setWithTafsir(x => !x)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-right text-xs transition ${withTafsir ? 'border-accent/45 bg-accent-soft/60' : 'border-line/80 bg-bg/50 hover:border-accent/35'}`}>
              <span className="flex items-center gap-2.5">
                <SvgIcon d="M4 5.5A1.5 1.5 0 015.5 4H10a2 2 0 012 2v13a1.5 1.5 0 00-1.5-1.5h-5A1.5 1.5 0 014 16V5.5zM20 5.5A1.5 1.5 0 0018.5 4H14a2 2 0 00-2 2v13a1.5 1.5 0 011.5-1.5h5A1.5 1.5 0 0020 16V5.5z" className={`size-4 ${withTafsir ? 'text-accent' : 'text-muted'}`} />
                <span><span className="block font-medium text-ink">التفسير الميسّر</span><span className="block text-[11px] text-muted">يُكتب أسفل الآية في البطاقة</span></span>
              </span>
              <Switch on={withTafsir} />
            </button>

            <div className="rounded-xl border border-line/80 bg-bg/50 px-3.5 py-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <button onClick={() => setEditOpen(o => !o)} className="font-medium text-ink transition hover:text-accent">
                  {editOpen ? 'إخفاء اختيار المقطع' : 'اختيار مقطع من الآية (للآيات الطويلة)'}
                </button>
                {part && (
                  <button onClick={() => setRange(null)} className="text-[11px] text-accent hover:underline">
                    استعادة النص كاملًا
                  </button>
                )}
              </div>
              {editOpen && (
                <>
                  <p className="mt-2 text-[11px] text-muted">{range?.open ? 'اضغط آخر كلمة في المقطع' : 'اضغط أول كلمة في المقطع ثم آخر كلمة'}</p>
                  <div className="scroll-thin mt-1 max-h-44 overflow-y-auto rounded-lg border border-line bg-bg px-2 py-1 font-quran text-lg leading-loose">
                    {words.map((w, i) => {
                      const on = !range || (i >= range.from && i <= range.to)
                      return <button key={i} onClick={() => pick(i)} aria-pressed={on} className={`rounded-md px-1 transition ${on ? 'text-ink' : 'text-muted/50'} ${range && on ? 'bg-accent-soft' : ''}`}>{w.t}</button>
                    })}
                  </div>
                </>
              )}
            </div></>}

            {status && !picking && <p className="text-center text-xs text-accent">{status}</p>}
          </div>
        </div>

        <footer className="flex items-center gap-2 border-t border-line/70 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {IN_OLD_APP ? (
            <button onClick={async () => { location.href = updateLink((await fetchLatest()) ?? { version: 0, name: '', message: '', url: '' }) }}
              className="flex-1 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-bg transition hover:opacity-90">حدّث التطبيق لمشاركة الصور وتنزيلها</button>
          ) : <>
            <button onClick={share} disabled={notYet}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-50">
              <SvgIcon d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13" className="size-4" />
              <span>مشاركة</span>
            </button>
            <button onClick={downloadPng} disabled={busy || notYet}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm text-ink transition hover:border-accent/50 hover:text-accent disabled:opacity-50">
              <SvgIcon d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" className="size-4" />
              <span>تنزيل</span>
            </button>
          </>}
        </footer>

        {picking && (
          <div ref={leaves} className="fade-in absolute inset-0 z-10 flex items-end bg-black/50" onClick={() => setPicking(false)}>
            <div role="dialog" aria-modal="true" aria-label="مشاركة عبر" onClick={e => e.stopPropagation()}
              className="sheet-up w-full rounded-t-3xl border-t border-accent/35 bg-bg-2 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold">مشاركة عبر</h3>
                <CloseButton onClick={() => setPicking(false)} label="إغلاق المشاركة" className="-my-1 -ml-1" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PLATFORMS.map(pf => (
                  <button key={pf.id} onClick={() => shareTo(pf)} disabled={busy} className="flex flex-col items-center gap-2 rounded-2xl py-3 text-xs transition hover:bg-accent-soft disabled:opacity-50">
                    <span className="grid size-11 place-items-center rounded-full bg-ink/[0.07]" style={{ color: pf.color }}>{sending === pf.id ? <span className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <SvgIcon d={pf.d} className="size-6" />}</span>{pf.name}
                  </button>
                ))}
                <button onClick={() => shareTo(null)} disabled={busy} className="flex flex-col items-center gap-2 rounded-2xl py-3 text-xs transition hover:bg-accent-soft disabled:opacity-50">
                  <span className="grid size-11 place-items-center rounded-full bg-ink/[0.07] text-accent"><SvgIcon d={appShares() ? 'M6 12h.01M12 12h.01M18 12h.01' : 'M8 8h11v13H8zM5 16V3h11'} strokeWidth={appShares() ? 3 : 1.75} className="size-6" /></span>
                  {appShares() ? 'تطبيق آخر' : 'نسخ الصورة'}
                </button>
              </div>
              <p role="status" className="mt-3 min-h-5 text-center text-xs leading-relaxed text-accent">{status || <span className="text-muted">{sending && sending !== 'other' ? `جارٍ فتح ${PLATFORMS.find(x => x.id === sending)?.name}…` : appShares() ? '' : 'تُنسخ الصورة ويُفتح التطبيق أو الموقع لتلصقها فيه'}</span>}
                {web && !sending && <a href={web.url} target="_blank" rel="noopener" className="ms-2 whitespace-nowrap underline">{web.name} على الويب</a>}</p>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
