import { Fragment, memo, useLayoutEffect, useRef } from 'react'
import Waiting from './Waiting'
import type { PageData, Surah, VerseRef, Word } from '../api'
import { inRange, toArabicDigits } from '../api'
import { noteKey, useNotes } from '../notes'
import { useFind, wordKey } from '../find'
import { beforeFrom, useHifz } from '../hifz'
import { hasWordSync, usePlayerOn } from '../player'
import { useWrongWord } from '../voice/voice'
import { useSetting } from '../settings'
import type { MushafId } from '../settings'
import { SURAH_FONT, fontFamily, glowLook, isInked, tajweedPalette, surahGlyph, usePageFont, useSurahFont } from '../qcf'
import pageFit from '../pageFit.json'
import { prepare } from '../prepare'
import SurahFrame from './SurahFrame'
import { openSurahInfo } from '../surahInfo'
import Basmala, { BISMILLAH } from './Basmala'
import { useMarks, vkey } from '../marks'
import { usePick } from '../pick'
import type { Fasil } from '../marks'
import { useFeature } from '../features'
import { useVerseFocus } from '../verseFocus'
import { usePageMeanings } from '../meanings'
import { usePageQiraat, verseHasUnmatchedQiraat, wordHasQiraat } from '../qiraat'

const BASE_FONT = 5.15 // cqw
// How much of a line's height the letters of a print take at most. On a computer the page is as tall as the screen and its
// lines are close: 6% less there, or a tail touches the vowel under it (the same screens as --heavy-ink in index.css)
const slotFill = () => (matchMedia('(min-width: 640px) and (hover: hover) and (pointer: fine)').matches ? 0.564 : 0.6)

type Props = {
  page?: PageData
  surahs: Surah[]
  width: number
  height: number
  air?: number // px left empty above and below the text
  scope?: { first: VerseRef; last: VerseRef }
  zoom?: number
  autoHeight?: boolean // grow with content (scroll view at zoom > 100%)
  hl?: VerseRef | null // verse to highlight (opened from search)
}

type Block = { type: 'surah'; surah: number } | { type: 'bismillah'; surah: number } | { type: 'text'; words: Word[] }
// Merge consecutive mushaf lines into flowing paragraphs (used when text is enlarged).
function groupLines(page: PageData): Block[] {
  const out: Block[] = []
  for (const l of page.lines) {
    if (l.type === 'text') {
      const last = out[out.length - 1]
      if (last?.type === 'text') last.words = last.words.concat(l.words)
      else out.push({ type: 'text', words: [...l.words] })
    } else if (l.type === 'surah' || l.type === 'bismillah') out.push(l.type === 'surah' ? { type: 'surah', surah: l.surah } : { type: 'bismillah', surah: l.surah })
  }
  return out
}

export function pageSurahId(page?: PageData) {
  const l = page?.lines.find(l => l.type === 'text')
  return l && l.type === 'text' ? l.words[0].s : 1
}

// Verse-end marker. Clicking it opens the verse menu; badges show a note and the فواصل sitting on the verse.
// In a printed mushaf the marker is the font's own glyph.
type MarkProps = { n: string; dim: boolean; v: string; noted?: boolean; qiraaMark?: boolean; glyph?: string; font?: string; palette?: string; hc?: string; fasil?: string[]; focus?: string }
export function AyahMark({ n, dim, v, noted, qiraaMark, glyph, font, palette, hc, fasil, focus = '' }: MarkProps) {
  // a highlighted verse's marker is coloured with it
  const cls = `${hc ? 'q-hc' : ''} ${focus}`
  const badges = <>
    {noted && <span className="note-badge" aria-label="عليها ملاحظة" />}
    {qiraaMark && <span className="qiraa-badge" aria-label="في هذه الآية قراءة" title="في هذه الآية قراءة — اضغط على رقم الآية" />}
    {fasil?.map((c, i) => <span key={i} className="fasil-badge" style={{ background: c, right: `${-0.12 + i * 0.2}em` }} aria-hidden />)}
  </>
  if (glyph)
    return (
      <span data-w={`﴿${n}﴾`} data-mark={v} title="خيارات الآية" className={`q-mark q-gmark relative inline-block shrink-0 transition-opacity ${dim ? 'opacity-25' : ''} ${cls}`}
        style={{ fontFamily: font, fontPalette: palette, ...(hc ? { '--hc': hc } as React.CSSProperties : {}) }}>{glyph}{badges}</span>
    )
  return (
    <span data-w={`﴿${n}﴾`} data-mark={v} title="خيارات الآية" className={`q-mark relative inline-flex shrink-0 items-center justify-center transition-opacity ${dim ? 'opacity-25' : ''} ${cls}`} style={{ width: '1.15em', height: '1.15em', ...(hc ? { '--hc': hc } as React.CSSProperties : {}) }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" fill="none" aria-hidden>
        <g transform="rotate(45 50 50)" stroke="color-mix(in srgb, var(--ink) 75%, transparent)"><MarkWeave /></g>
        <g stroke="var(--accent)"><MarkWeave /></g>
      </svg>
      <span className="relative font-quran text-accent select-none" style={{ fontSize: '0.46em', ...AMIRI_CENTRE }}>{n}</span>
      {badges}
    </span>
  )
}

// at: where the frame stands.
// 'line': on a page of 15 lines, where the letters of the line above come down into the frame's (تَسْمَعُ over طه, the small meem over القلم) and the
// basmala under it leaves room. The frame stands low, a little into the basmala's line; over التوبة, which has no basmala, high.
// 'open': on the two short opening pages, whose lines are lower. The frame is as tall as on the other pages, in the empty
// space around its line, and moves nothing (its height is a part of .page-lines, which is `relative` for it)
function SurahHeader({ surah, dim, at }: { surah?: Surah; dim: boolean; at?: 'line' | 'open' }) {
  const style = at === 'line' ? { height: '93%', transform: `translateY(${surah?.id === 9 ? -9.7 : 14.5}%)` }
    : at === 'open' ? { height: 'max(1.41em, 6.33%)', transform: 'translateY(-6%)' } : { height: '94%' }
  return (
    <div className={at === 'line' ? 'w-full self-start' : at === 'open' ? 'absolute inset-x-[6%]' : 'w-full'} style={style}>
      <SurahFrame id={surah?.id} name={surah?.name ?? ''} dim={dim} onInfo={surah && (() => openSurahInfo(surah.id))} />
    </div>
  )
}

// the juz at the top of the page, in words: الجزء الخامس
// ordinal numbers in words, for the juz (1-30): الأول، الحادي عشر، الحادي والعشرون...
const UNITS = ['', 'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر']
const TENS = ['', '', 'العشرون', 'الثلاثون', 'الأربعون', 'الخمسون', 'الستون']
const ordinal = (n: number) => {
  if (n <= 10) return UNITS[n]
  const u = n % 10, t = Math.floor(n / 10)
  const unit = u === 1 ? 'الحادي' : UNITS[u]
  if (n < 20) return `${unit} عشر`
  return u ? `${unit} و${TENS[t]}` : TENS[t]
}
// where the page starts within its hizb, as a fraction in Arabic digits: "١/٤ الحزب ٥٣", "١/٢ الحزب ٥٣", "٣/٤ الحزب ٥٣"
const QUARTER = ['', '١/٤', '١/٢', '٣/٤']
const hizbLabel = (hizb: number, rub: number) => {
  const q = rub ? QUARTER[(rub - 1) % 4] : ''
  return `${q ? `${q} ` : ''}الحزب ${toArabicDigits(hizb)}`
}

// Amiri Quran's ascent is 1.82em, so at line-height 1 its glyphs sit low: this lifts digits and short words
// back to the centre of their box (measured from the font: 0.36-0.38em)
// the verse marker's square: a double frame whose lines break where the other square crosses them (a weave);
// drawn once upright in gold and once turned 45 degrees in the theme's line colour
const WEAVE = 'M20 20L52.39 20M64.69 20L80 20M80 20L80 52.39M80 64.69L80 80M80 80L47.61 80M35.31 80L20 80M20 80L20 47.61M20 35.31L20 20'
const WEAVE_IN = 'M25.5 25.5L57.89 25.5M70.19 25.5L74.5 25.5M74.5 25.5L74.5 57.89M74.5 70.19L74.5 74.5M74.5 74.5L42.11 74.5M29.81 74.5L25.5 74.5M25.5 74.5L25.5 42.11M25.5 29.81L25.5 25.5'
const MarkWeave = () => <><path d={WEAVE} strokeWidth="2.1" /><path d={WEAVE_IN} strokeWidth="1.5" /></>

// Lines of the v2 print whose letters touch, moved apart by a hair (em): page, then line from 0. On 541 the tail of
// «منافع» ran into the tanween of «قوي» under it; the lines around them have room.
const APART: Record<number, Record<number, number>> = { 541: { 2: -0.07, 3: 0.07 } }

const AMIRI_CENTRE: React.CSSProperties = { lineHeight: 1, transform: 'translateY(-0.37em)' }

const fitted = new Map<string, { size: number; loose: number[] }>()

// The room between the words of each line that has a colour on it, in em (--gap): a stroke reaches just over it, so it
// is one piece on a tight line and on a wide one. Like the size it depends only on the page's shape: measured once.
const gaps = new Map<string, Record<number, string>>()
const whole = new Set<string>() // those with every line measured
const measured = new WeakMap<HTMLElement, string>() // line → what its --gap was measured for
const gapOf = (line: HTMLElement, em: number) => {
  const ws = [...line.children] as HTMLElement[] // offsets, not rects: a turning page is tilted
  return `${Math.max(0, ...ws.slice(1).map((w, j) => ws[j].offsetLeft - w.offsetLeft - w.offsetWidth)) / em}em`
}
const emOf = (box: HTMLElement) => parseFloat(getComputedStyle(box).fontSize)
function setGaps(box: HTMLElement, key: string) {
  const sure = fitted.has(key), known = (sure && gaps.get(key)) || {}, em = { px: 0 }
  box.querySelectorAll<HTMLElement>('.q-line').forEach((el, i) => {
    if ((sure && measured.get(el) === key) || !el.querySelector(':scope > .q-from')) return
    known[i] ??= gapOf(el, em.px ||= emOf(box))
    el.style.setProperty('--gap', known[i])
    if (sure) measured.set(el, key); else measured.delete(el)
  })
  if (sure) gaps.set(key, known)
}
// As a finger comes down on the page, which is still as it was laid out: measured after the press, with the verse coloured
// and its menu there, they had the browser lay out the whole screen once more
function gapsAhead(box: HTMLElement | null, key: string) {
  if (!box || !fitted.has(key) || whole.has(key) || box.querySelector('.q-wait, .q-held')) return
  const em = emOf(box)
  gaps.set(key, Object.fromEntries([...box.querySelectorAll<HTMLElement>('.q-line')].map((el, i) => [i, gapOf(el, em)])))
  whole.add(key)
}

const spans = new WeakMap<PageData, { first: VerseRef; last: VerseRef }>()
function pageSpan(page?: PageData) {
  if (!page) return undefined
  let span = spans.get(page)
  if (!span) {
    const words = page.lines.flatMap(l => (l.type === 'text' ? l.words : []))
    if (!words.length) return undefined
    span = { first: words[0], last: words[words.length - 1] }
    spans.set(page, span)
  }
  return span
}

// A word's glyphs in the page font, with those that are not the word (a pause sign, the star of a quarter, the sign of a
// sajda or the line over it) in a span of their own: they keep the ink's colour when the word is coloured.
function glyphs(g: string, t: string): React.ReactNode {
  const all = [...g], from = t.startsWith('۞') ? 1 : 0
  let to = from // a space may stand between two glyphs, and is not one of them
  for (let left = t.split(' ').filter(x => /[\u0621-\u064A\u0671]/.test(x)).length; left > 0 && to < all.length; to++) if (all[to] !== ' ') left--
  if (!from && to >= all.length) return g
  const sign = (x: string[], star = '') => x.length > 0 && <span className={`q-sign ${star}`}>{x.join('')}</span>
  return <>{sign(all.slice(0, from), 'q-star')}{all.slice(from, to).join('')}{sign(all.slice(to))}</>
}
// The coloured words of the 1405H print whose glyph has the line of a sajda in it → where the letters end below it
const LINED: Record<string, string> = { '17:107:16': '1.145em', '17:107:17': '1.145em', '38:24:30': '1.09em', '38:24:31': '1.09em' }

// A word of the 1421H print whose font gives it less width than its drawing takes (وَقَالُوا۟, page 146): it ran out past the
// line's edge → the width it lacks
const NARROW: Record<string, string> = { '6:138:1': '0.35em' }

// How wide each page of a print is, and its lines set in the middle (scripts/build-page-fit.py); Amiri has the 1405 one's lines
const fitOf = (m: MushafId): { w: number[]; short: Record<string, number[]> } => pageFit[m === 'default' ? 'v1' : m]

// The size the print's lines are fitted to at 100 % (the fit in MushafPage), in cqw, for a page whose text is enlarged and
// has no lines to measure: the zoom is counted from the size the reader sees at 100 %. The numbers are the page's paddings.
function printSize(page: PageData, print: MushafId, glyph: boolean, width: number, height: number, air: number) {
  const short = page.number <= 2, base = BASE_FONT * (short ? 1.12 : 1)
  const slot = (((height * 0.948 - 2 * air) / width) * 100 - 16) / 15
  if (!glyph) return short ? base : Math.min(base, slot * 0.56)
  const w = fitOf(print).w[page.number - 1] / 1000
  const between = short ? 0.2 * (Math.max(...page.lines.map(l => (l.type === 'text' ? l.words.length : 1))) - 1) : 0
  return Math.min((short ? 75.5 : 85.8) / (w * 1.02 + between), short ? base : slot * slotFill())
}

function MushafPage({ page, surahs, width, height, air = 0, scope, zoom = 1, autoHeight, hl }: Props) {
  const linesRef = useRef<HTMLDivElement>(null)
  const isShort = !!page && page.number <= 2
  const reflow = zoom > 1.01 && !!page
  const print = useSetting(s => s.mushaf), look = useSetting(s => s.style)
  const theme = useSetting(s => (s.mushaf === 'v4' ? s.theme : 'light')) // in the code for the tajweed print alone: the rest takes its colours from the CSS
  const printed = print !== 'default' && !!page?.lines.some(l => l.type === 'text' && l.words[0]?.g)
  const fontState = usePageFont(printed ? print : 'default', page?.number)
  // a print whose font can't be had now: its lines, in Amiri
  const glyph = printed && fontState !== 'absent', fontReady = fontState === 'ready'
  const mushaf: MushafId = printed && !glyph ? 'default' : print
  const font = glyph && page ? fontFamily(mushaf, page.number) : undefined
  const thuluth = useSurahFont()

  const fitKey = `${look}:${mushaf === print ? print : `${print}-text`}:${page?.number}:${(width / height).toFixed(2)}:${air}`

  // Fit the 15 lines to the page width. Amiri: shrink if any line overflows. Printed mushaf glyphs: size
  // the font so the longest line spans the page, as in print (never taller than a line's slot).
  useLayoutEffect(() => {
    const box = linesRef.current
    if (!box || !page || reflow || (glyph && !fontReady)) return
    // a page off screen draws its lines ahead one by one, instead of all together in the frame it comes into view
    if (glyph && !isShort) prepare(box, `${mushaf}:${page.number}`)
    let cancelled = false
    const base = BASE_FONT * (isShort ? 1.12 : 1)
    // the fitted size, in container units, depends only on the page, the mushaf and the page's shape, so
    // it's measured once and reused: measuring forces a layout, which made scrolling stutter as pages mounted
    const key = fitKey
    const hit = fitted.get(key)
    // the few lines the print sets in the middle, with normal word gaps, instead of stretching them to the edges
    // (scripts/print-lines.json); Amiri has the lines of the 1405 print, or of the one it stands in for
    const short = fitOf(print).short[page.number] ?? []
    const loosen = (idx: number[]) => box.querySelectorAll<HTMLElement>('.q-line').forEach((el, i) => el.classList.toggle('loose', idx.includes(i)))
    if (hit) { box.style.fontSize = `${hit.size}cqw`; loosen(hit.loose); return }
    // printed mushafs: the width of the page's fullest line is known (scripts/build-page-fit.py), so the size is
    // worked out without drawing the words at a first size just to measure them
    const known = glyph ? fitOf(print) : undefined
    const line = box.querySelector<HTMLElement>('.q-line')
    if (known && line) {
      const cqw = width / 100
      // the two opening pages set their lines in the middle, 0.2em between the words (.q-line.centered)
      const between = isShort ? 0.2 * (Math.max(...page.lines.map(l => (l.type === 'text' ? l.words.length : 1))) - 1) : 0
      const px = Math.min(line.clientWidth / ((known.w[page.number - 1] / 1000) * 1.02 + between), isShort ? base * cqw : (box.clientHeight / 15) * slotFill())
      const fit = { size: px / cqw, loose: short }
      fitted.set(key, fit)
      box.style.fontSize = `${fit.size}cqw`
      loosen(fit.loose)
      return
    }
    const fit = () => {
      if (cancelled) return
      box.style.fontSize = `${base}cqw`
      const lines = box.querySelectorAll<HTMLElement>('.q-line')
      let ratio = glyph ? 0 : 1
      lines.forEach(el => {
        if (!glyph) { ratio = Math.max(ratio, el.scrollWidth / el.clientWidth); return }
        let w = 0
        for (const c of el.children) w += (c as HTMLElement).getBoundingClientRect().width
        ratio = Math.max(ratio, w / el.clientWidth)
      })
      let size = base
      if (glyph) {
        if (!ratio) return
        const basePx = parseFloat(getComputedStyle(box).fontSize)
        let px = basePx / (ratio * 1.02)
        if (isShort) px = Math.min(px, basePx)
        else px = Math.min(px, (box.clientHeight / 15) * slotFill())
        size = (base * px) / basePx
      } else {
        if (ratio > 1.001) size = base / (ratio * 1.01)
        if (!isShort) {
          const basePx = parseFloat(getComputedStyle(box).fontSize)
          const maxPx = (box.clientHeight / 15) * 0.56
          size = Math.min(size, (base * maxPx) / basePx)
        }
      }
      box.style.fontSize = `${size}cqw`
      loosen(short)
      if (document.fonts?.status !== 'loading') fitted.set(key, { size, loose: short }) // only once the real font measured it
    }
    fit()
    if (document.fonts?.status === 'loading') document.fonts.ready.then(() => { fit(); if (!cancelled) setGaps(box, fitKey) })
    return () => { cancelled = true }
  }, [page, width, height, air, isShort, reflow, glyph, fontReady, font, fitKey])
  // after the fit, and whenever a line may have got its first colour
  useLayoutEffect(() => { if (linesRef.current && page && !reflow && !(glyph && !fontReady)) setGaps(linesRef.current, fitKey) })

  const surah = page && surahs.find(s => s.id === pageSurahId(page))
  const out = (v: VerseRef) => !!scope && !inRange(v, scope)
  const isHl = (v: VerseRef) => !!hl && hl.s === v.s && hl.a === v.a
  // switched-off notes / marks stay saved but aren't drawn
  const feat = { marks: useFeature('marks'), notes: useFeature('notes'), qiraat: useFeature('qiraat'), gharib: useFeature('gharib'), sajda: useFeature('sajda') }
  const qiraat = usePageQiraat(page?.number, feat.qiraat)
  const gharib = usePageMeanings(page?.number, feat.gharib)
  const notes = useNotes()
  const noted = new Set(feat.notes ? notes.map(x => noteKey(x.s, x.a)) : [])
  const find = useFind()
  const hifz = useHifz()
  // the page's first and last verse: the player and the voice redraw this page only while their verse is on it
  const span = pageSpan(page)
  const onPage = (v: VerseRef) => !!span && inRange(v, span)
  const { cur: rec, curWord, wordSync, reciter } = usePlayerOn(onPage)
  const wrong = useWrongWord(onPage)
  const recite = (w: Word) => {
    if (wrong && w.s === wrong.s && w.a === wrong.a && w.p === wrong.p) return 'q-wrong' // stopped at while reciting by voice
    if (!rec || w.s !== rec.s || w.a !== rec.a) return ''
    if (curWord != null) return w.p === curWord ? 'q-now q-recite-word' : 'q-now'
    // word by word, the verse waits for its first word on the band alone: it would flash gold before it
    return wordSync && hasWordSync(reciter) ? 'q-now' : 'q-now q-recite'
  }
  // test mode: hidden unless uncovered; mistake marks show while testing
  const hz = (w: Word) => {
    if (!hifz.test) return ''
    const k = wordKey(w.s, w.a, w.p ?? 0)
    const m = hifz.marks[k]
    return `${hifz.revealed.has(k) || beforeFrom(w.s, w.a) ? '' : hifz.hint ? 'q-hidden q-hint' : 'q-hidden'} ${m ? (m.kind === 'mistake' ? 'q-err' : 'q-stuck') : ''}`
  }
  const marks = useMarks()
  // the verse under the mouse (its number) or open in the verse menu: shaded as a whole
  const vf = useVerseFocus(onPage)
  const pick = usePick()
  const focusOf = (w: Word) => { const k = `${w.s}:${w.a}`; return pick.sel.has(k) ? 'q-sel q-pick' : k === vf.sel ? 'q-sel' : k === vf.pin ? 'q-now' : k === vf.hov ? 'q-hov' : '' }
  const fasilOf = (w: Word) => { if (!feat.marks) return undefined; const f = marks.fawasil.filter(x => x.s === w.s && x.a === w.a).map(x => x.color); return f.length ? f : undefined }
  // a verse's colour: the last put on it, by a فاصل or by colouring it (the فاصل still shows as a ribbon over its number)
  const markColor = (w: Word) => {
    if (!feat.marks) return undefined
    const last = marks.fawasil.reduce<Fasil | undefined>((l, f) => (f.s === w.s && f.a === w.a && (!l || (f.at ?? 0) >= (l.at ?? 0)) ? f : l), undefined)
    const own = marks.hl[vkey(w.s, w.a)]
    return own && (!last || (own.at ?? 0) > (last.at ?? 0)) ? own.color : last?.color
  }
  const hcOf = (w: Word) => (pick.sel.has(vkey(w.s, w.a)) ? pick.color : markColor(w)) // a picked one is shaded as the others picked, whatever its colour
  // where a stroke of colour begins and ends on its line: verses of one colour side by side are one stroke
  const stroke = (w?: Word) => w && (hcOf(w) ?? (focusOf(w).startsWith('q-sel') ? 'sel' : undefined))
  const ends = (words: Word[], j: number) => {
    const c = stroke(words[j])
    return c ? `${stroke(words[j - 1]) === c ? '' : 'q-from'} ${stroke(words[j + 1]) === c ? '' : 'q-to'}` : ''
  }
  // one word: its glyph in the page font (printed mushaf) or its text; highlight colour as --hc
  const word = (w: Word, key: number, edge: string) => {
    const hc = hcOf(w)
    const cls = hz(w)
    const style: React.CSSProperties & Record<string, string | undefined> = {}
    if (font) {
      style.fontFamily = font
      if (mushaf === 'v4') style.fontPalette = cls.includes('q-hidden') && !isInked(font) ? `--${font}-h` : tajweedPalette(mushaf, font, theme)
    }
    if (hc) style['--hc'] = hc
    const hasQ = feat.qiraat && wordHasQiraat(qiraat, w.s, w.a, w.p)
    const hasG = !hifz.test && !!gharib?.has(`${w.s}:${w.a}:${w.p}`)
    const rc = recite(w)
    // the tajweed font draws its letters in its own colours: the glow's copy takes the see-through palette
    if (font && page && mushaf === 'v4' && rc.includes('q-now')) Object.assign(style, glowLook(font, page.number))
    const drawn = font && w.g ? glyphs(w.g, w.t) : w.t
    const text = isInked(font) && cls.includes('q-hidden') ? <span className="opacity-0">{drawn}</span> : drawn // its colours are the font's own: no CSS colour hides them
    // in this print the line over a verse of sajda is drawn in the word's own glyph
    const lined = hasG && mushaf === 'v1' && !w.c ? LINED[`${w.s}:${w.a}:${w.p}`] : undefined
    if (lined) style['--cut'] = lined
    if (font && mushaf === 'v2') style.paddingInlineStart = NARROW[`${w.s}:${w.a}:${w.p}`]
    return <span key={key} data-w={w.t} data-v={`${w.s}:${w.a}`} data-p={w.p} style={style}
      className={`q-word ${out(w) ? 'opacity-25' : ''} ${isHl(w) ? 'q-hl' : ''} ${hc ? 'q-hc' : ''} ${found(w)} ${cls} ${rc} ${focusOf(w)} ${edge} ${hasQ ? 'q-qiraa' : ''} ${hasG ? (mushaf === 'v4' ? 'q-gharib-v4' : 'q-gharib') : ''} ${lined ? 'q-lined' : ''} ${mushaf === 'v4' && w.s === 40 && w.a === 77 && w.p === 5 ? 'q-nowidth' : ''}`}>
      {text}
      {/* the word being recited glows from a copy of it laid over it: only that copy's opacity fades, which
          the GPU does alone, instead of the line being painted again on every frame of a fading text-shadow */}
      {rc.includes('q-now') && <span className="q-glow" aria-hidden><span>{text}</span></span>}
    </span>
  }
  const mark = (w: Word, key: number, edge: string) => <AyahMark key={key} n={w.t} palette={font && tajweedPalette(mushaf, font, theme)} dim={out(w)} v={`${w.s}:${w.a}`} noted={noted.has(noteKey(w.s, w.a))}
    qiraaMark={feat.qiraat && verseHasUnmatchedQiraat(qiraat, w.s, w.a)}
    glyph={font ? w.g : undefined} font={font} hc={hcOf(w)} fasil={fasilOf(w)} focus={`${focusOf(w)} ${edge} ${recite(w).includes('q-now') ? 'q-now' : ''}`} />
  const found = (w: Word) => find.keys.size === 0 ? '' : find.cur.has(wordKey(w.s, w.a, w.p ?? 0)) ? 'q-find-cur' : find.keys.has(wordKey(w.s, w.a, w.p ?? 0)) ? 'q-find' : ''

  return (
    <div data-pg={page?.number} data-style={look} data-print={print} className={`mushaf-page relative overflow-hidden rounded-[18px] ${glyph ? 'mushaf-print' : ''} ${autoHeight && reflow ? 'p-[3.2%]' : ''}`}
      style={{ width, height: autoHeight && reflow ? undefined : height, minHeight: autoHeight && reflow ? height : undefined }}>
      <div className={`${autoHeight && reflow ? 'relative min-h-full' : 'absolute inset-[2.6%]'} page-in flex flex-col rounded-[10px] px-[4.5%] pt-[1.8%] pb-[1.5%]`}
        style={air && !(autoHeight && reflow) ? { top: `calc(2.6% + ${air}px)`, bottom: `calc(2.6% + ${air}px)` } : undefined}>
        {/* the page's running heads: light and small, so they don't pull the eye from the text */}
        <div className={`${glyph ? 'mb-[2.2%]' : 'mb-[1.5%]'} page-heads flex items-center justify-between font-quran text-muted/90 select-none`} style={{ fontSize: '2.6cqw', lineHeight: 1.6 }}>
          <span>{!surah ? '' : look === 'rawda' && thuluth ? <span aria-label={`سورة ${surah.name}`} dir="ltr" style={{ fontFamily: SURAH_FONT, fontSize: '1.35em', lineHeight: 1, unicodeBidi: 'isolate' }}>{surahGlyph(surah.id)}</span> : `سورة ${surah.name}`}</span>
          {feat.sajda && page?.lines.some(l => l.type === 'text' && l.words.some(w => w.t.includes('۩'))) && <span className="text-accent">موضع سجدة</span>}
          <span>{page ? `الجزء ${ordinal(page.juz)}` : ''}</span>
        </div>

        {reflow && page && glyph && !fontReady ? <div className="flex-1"><Waiting className="absolute inset-x-[8%] top-1/2 z-10 -translate-y-1/2" /></div> : reflow && page ? (
          <div className={`reflow text-ink ${autoHeight ? 'flex-1' : 'scroll-inner min-h-0 flex-1 overflow-x-hidden overflow-y-auto' /* a letter past the edge would let it take the swipe that turns the page */} -mx-[3%] px-[1.5%]`}
            style={{ fontSize: `calc(${fitted.get(fitKey)?.size ?? printSize(page, print, glyph, width, height, air)}cqw * ${zoom})` }}>
            {/* scaled while two fingers size the text (pinch.ts) */}
            <div className="flow" data-zoom={zoom}>{groupLines(page).map((b, i) =>
              b.type === 'surah' ? (
                <div key={i} data-surah-head={b.surah} className="my-[0.35em] flex items-center" style={{ height: '1.5em', fontSize: `calc(1em * ${1 / Math.sqrt(zoom)} * var(--head, 1))` }}>
                  <SurahHeader surah={surahs.find(s => s.id === b.surah)} dim={out({ s: b.surah, a: 1 })} />
                </div>
              ) : b.type === 'bismillah' ? (
                <p key={i} className={`reflow-p text-center ${out({ s: b.surah, a: 1 }) ? 'opacity-30' : ''}`}>{glyph ? <Basmala mushaf={mushaf} /> : <span data-w={BISMILLAH}>{BISMILLAH}</span>}</p>
              ) : (
                <p key={i} className="reflow-p">
                  {b.words.map((w, j) => {
                    const n = b.words[j + 1]?.e ? b.words[j + 1] : undefined // the verse's number, if it comes next
                    if (w.e && j) return null // drawn with the word before it: a verse's number is never alone on a line
                    return <Fragment key={j}><span className={n && 'q-last'}>{(w.e ? mark : word)(w, j, ends(b.words, j))}{n && <> {mark(n, j + 1, ends(b.words, j + 1))}</>}</span>{' '}</Fragment>
                  })}
                </p>
              ),
            )}</div>
          </div>
        ) : (
        <div
          ref={linesRef}
          onPointerDown={() => { if (!glyph || fontReady) gapsAhead(linesRef.current, fitKey) }}
          data-hold={(glyph && !isShort) || undefined}
          className={`page-lines flex flex-1 flex-col text-ink ${isShort ? 'relative justify-center gap-[3.2%] px-[6%]' : 'justify-between'}`}
          style={{ fontSize: `${BASE_FONT}cqw` }}
        >
          {(!page || (glyph && !fontReady)) && <Waiting className="absolute inset-x-[8%] top-1/2 z-10 -translate-y-1/2" />}
          {(!page || (glyph && !fontReady)) &&
            Array.from({ length: 15 }, (_, i) => (
              <div key={i} className="h-[0.9em] w-full animate-pulse rounded bg-line/60" style={{ opacity: 0.4 + (i % 3) * 0.15 }} />
            ))}
          {page && (!glyph || fontReady) && page.lines.map((line, i) => {
            const apart = mushaf === 'v2' ? APART[page.number] : undefined
            const h = isShort ? undefined : `${100 / 15}%`
            if (line.type === 'surah')
              return (
                <div key={i} data-surah-head={line.surah} className="flex items-center" style={{ height: h ?? '1.5em' }}>
                  <SurahHeader surah={surahs.find(s => s.id === line.surah)} dim={out({ s: line.surah, a: 1 })} at={isShort ? 'open' : 'line'} />
                </div>
              )
            if (line.type === 'bismillah')
              return (
                // on the short opening pages lines take their natural height, and the bismillah, set in Amiri (whose
                // marks reach far above and below the line), would run into the verse under it: give it room
                <div key={i} className={`q-line centered ${out({ s: line.surah, a: 1 }) ? 'opacity-30' : ''}`} style={{ height: h ?? '2em' }}>
                  {glyph ? <Basmala mushaf={mushaf} /> : <span data-w={BISMILLAH}>{BISMILLAH}</span>}
                </div>
              )
            if (line.type === 'empty') return <div key={i} style={{ height: h }} />
            return (
              <div key={i} className={`q-line ${isShort ? 'centered' : ''}`} style={{ height: h, ...(apart?.[i] && { position: 'relative', top: `${apart[i]}em` }) }}>
                {line.words.map((w, j) => (w.e ? mark : word)(w, j, ends(line.words, j)))}
              </div>
            )
          })}
        </div>
        )}

        <div className="page-foot mt-[1.8%] flex items-center justify-center text-muted select-none" style={{ fontSize: '2.7cqw' }}>
          {page && (() => {
            const isRight = page.number % 2 === 1
            const shade = 'color-mix(in srgb, var(--accent) 26%, transparent)'
            return (
              <div
                className="foot-pill inline-flex items-center gap-[0.75em] border border-transparent px-[0.95em] py-[0.22em] font-quran"
                title={`صفحة ${toArabicDigits(page.number)} (${isRight ? 'يمنى' : 'يسرى'}) · ${hizbLabel(page.hizb, page.rub)}`}
                aria-label={`صفحة ${page.number} (${isRight ? 'يمنى' : 'يسرى'})، ${hizbLabel(page.hizb, page.rub)}`}
              >
                <span className="inline-flex items-center gap-[0.4em]">
                  <svg viewBox="0 0 52 34" className="shrink-0" style={{ width: '1.65em', height: '1.1em' }} fill="none" aria-hidden="true">
                    <path
                      d="M26 7C20 3.5 11 3.5 4 6.5V28C11 25.5 20 25.5 26 29Z"
                      fill={!isRight ? shade : 'none'}
                      stroke="currentColor"
                      strokeOpacity={!isRight ? '0.85' : '0.45'}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M26 7C32 3.5 41 3.5 48 6.5V28C41 25.5 32 25.5 26 29Z"
                      fill={isRight ? shade : 'none'}
                      stroke="currentColor"
                      strokeOpacity={isRight ? '0.85' : '0.45'}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="text-ink" style={{ fontSize: '1.15em', ...AMIRI_CENTRE }}>
                    {toArabicDigits(page.number)}
                  </span>
                </span>
                <span className="h-[0.95em] w-px bg-accent/30" aria-hidden="true" />
                <span className="text-muted" style={{ fontSize: '1.05em', ...AMIRI_CENTRE }}>
                  {hizbLabel(page.hizb, page.rub)}
                </span>
              </div>

            )
          })()}
        </div>
      </div>
    </div>
  )
}

// Shown in a spread where a page falls outside the current surah/juz/hizb.
export function CoverPage({ width, height, title, subtitle, end }: {
  width: number; height: number; title: string; subtitle: string; end?: boolean
}) {
  return (
    <div data-style={useSetting(s => s.style)} className="mushaf-page relative overflow-hidden rounded-[18px] select-none" style={{ width, height }}>
      <div className="absolute inset-[3.2%] flex flex-col items-center justify-center rounded-[10px] text-center">
        <svg viewBox="0 0 40 40" className="mb-[6%] w-[16%] text-accent/70" fill="none" stroke="currentColor" strokeWidth="1">
          <rect x="9" y="9" width="22" height="22" rx="1.5" /><rect x="9" y="9" width="22" height="22" rx="1.5" transform="rotate(45 20 20)" />
          <circle cx="20" cy="20" r="6" />
        </svg>
        {end ? (
          <span className="font-quran text-accent/80" style={{ fontSize: '6cqw' }}>صَدَقَ ٱللَّهُ ٱلْعَظِيمُ</span>
        ) : (
          <>
            <span className="font-quran text-ink" style={{ fontSize: '9cqw', lineHeight: 1.6 }}>{title}</span>
            <span className="mt-[2%] font-ui text-muted" style={{ fontSize: '3cqw' }}>{subtitle}</span>
          </>
        )}
        <div className="mt-[8%] h-px w-[40%] bg-gradient-to-l from-transparent via-accent/50 to-transparent" />
      </div>
    </div>
  )
}

// re-draws only when its own props or the stores it reads change, not whenever the reader around it does
export default memo(MushafPage)
