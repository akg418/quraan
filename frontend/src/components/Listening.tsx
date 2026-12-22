import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Surah, Word } from '../api'
import { TOTAL_PAGES, cachedPage, fetchPage, layoutOf, versePage } from '../api'
import { useBack } from '../back'
import type { VRef } from '../player'
import { getPlayer, skip, toggle, usePlayer, verseProgress } from '../player'
import { SURAH_FONT, fontFamily, loadPageFont, surahGlyph, usePageFont, useSurahFont } from '../qcf'
import { retryDelay } from '../retry'
import { baseOf, useSettings } from '../settings'
import { SvgIcon } from './Icons'
import { AyahMark } from './MushafPage'
import Seek from './Seek'
import { Sheet } from './Sheet'

type Text = { key: string; page: number; words: Word[] }
const keyOf = (v: VRef, layout: string) => `${layout}:${v.s}:${v.a}`

// The words of a verse as the open mushaf prints them, and the page whose font draws them. The basmala recited before
// a surah (verse 0) is the first verse of the first page, without its number.
async function verseText(v: VRef, layout: 'v1' | 'v2'): Promise<Text> {
  const at = v.a < 1 ? { s: 1, a: 1 } : v
  const p = await versePage(at)
  // the two prints break a few pages at different verses
  for (const page of [p, p + 1, p - 1]) {
    if (page < 1 || page > TOTAL_PAGES) continue
    const lines = (cachedPage(page, layout) ?? await fetchPage(page, layout)).lines
    const words = lines.flatMap(l => (l.type === 'text' ? l.words : [])).filter(w => w.s === at.s && w.a === at.a && !(v.a < 1 && w.e))
    if (words.length) return { key: keyOf(v, layout), page, words }
  }
  throw new Error('no verse')
}

function useVerseText(v: VRef, count: number): Text | null {
  const mushaf = useSettings().mushaf, layout = layoutOf(mushaf)
  const [text, setText] = useState<Text | null>(null)
  const { s, a } = v
  useEffect(() => {
    let live = true, tries = 0, timer = 0
    const ask = () => {
      clearTimeout(timer)
      timer = 0
      verseText({ s, a }, layout).then(t => {
        if (!live) return
        setText(t)
        // the next verse is ready before its turn
        const next = a < count ? { s, a: a + 1 } : s < 114 ? { s: s + 1, a: 1 } : null
        if (next) verseText(next, layout).then(n => loadPageFont(mushaf, n.page)).catch(() => {})
      }, () => { if (live) timer = window.setTimeout(ask, retryDelay(tries++)) })
    }
    const online = () => { if (timer) { tries = 0; ask() } }
    ask()
    addEventListener('online', online)
    return () => { live = false; clearTimeout(timer); removeEventListener('online', online) }
  }, [s, a, layout, mushaf, count])
  return text?.key === keyOf(v, layout) ? text : null
}

// the height of a line as it came out: the marks of the mushaf's fonts make it taller than what was asked for
const lineOf = (el: HTMLElement) => el.offsetHeight / Math.max(1, new Set([...el.querySelectorAll<HTMLElement>('.q-word')].map(w => Math.round(w.getBoundingClientRect().top / 8))).size)

// The verse, as large as the room allows. One too long for that at a readable size scrolls, led by the recited word.
function Verse({ text }: { text: Text }) {
  const p = usePlayer()
  const settings = useSettings(), { mushaf } = settings
  const ready = usePageFont(mushaf, text.page)
  const font = mushaf === 'default' ? undefined : fontFamily(mushaf, text.page)
  const dark = baseOf(settings) === 'dark'
  const space = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null), par = useRef<HTMLParagraphElement>(null)
  const touched = useRef(0) // when the listener last scrolled by hand

  useLayoutEffect(() => {
    const all = space.current, box = room.current, el = par.current
    if (!all || !box || !el || !ready) return
    const fit = () => {
      const w = all.clientWidth, h = all.clientHeight
      let lo = Math.round(Math.min(34, Math.max(22, w * 0.068))), hi = Math.round(Math.min(60, Math.max(lo, w * 0.105)))
      const fits = (n: number) => { el.style.fontSize = `${n}px`; return el.offsetHeight <= h && el.scrollWidth <= w }
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1 }
      el.style.fontSize = `${lo}px`
      // whole lines only: none is cut at the edge
      const line = lineOf(el)
      box.style.height = el.offsetHeight > h ? `${Math.max(1, Math.floor(h / line)) * line}px` : '100%'
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(all)
    return () => o.disconnect()
  }, [ready, text])

  // the word is known for some reciters, else judged from how far the verse's audio is
  useEffect(() => {
    const t = setInterval(() => {
      const box = room.current
      if (!box || box.scrollHeight <= box.clientHeight + 4 || Date.now() - touched.current < 4000) return
      const words = [...box.querySelectorAll<HTMLElement>('.q-word')], part = verseProgress(), at = getPlayer().curWord
      const w = at !== null ? words[at - 1] : part !== null ? words[Math.min(words.length - 1, Math.floor(part * words.length))] : undefined
      if (!w) return
      const line = lineOf(par.current!), r = w.getBoundingClientRect()
      const row = Math.floor(((r.top + r.bottom) / 2 - par.current!.getBoundingClientRect().top) / line), first = Math.round(box.scrollTop / line), shown = Math.round(box.clientHeight / line)
      // past the last line but one, its line goes to the top
      if (row < first || row > first + Math.max(0, shown - 2)) box.scrollTo({ top: row * line, behavior: 'smooth' })
    }, 400)
    return () => clearInterval(t)
  }, [text])

  const touch = () => { touched.current = Date.now() }
  return (
    <div ref={space} className="min-h-0 flex-1">
    <div ref={room} onWheel={touch} onTouchMove={touch} className="listen-room flex h-full overflow-y-auto overscroll-contain [scrollbar-width:none]">
      {ready && (
        <p ref={par} className={`listen-verse reflow-p w-full ${font ? 'is-print' : ''}`}>
          {text.words.map((w, i) => {
            if (w.e) return <span key={i}><AyahMark n={w.t} v="" dim={false} glyph={font ? w.g : undefined} font={font} /></span>
            const now = p.wordSync && p.curWord !== null && w.p === p.curWord
            const word = font ? w.g : w.t
            // the tajweed font keeps its own colours, so its word is told by a soft band
            const style: React.CSSProperties & Record<string, string | undefined> = { fontFamily: font }
            if (font && mushaf === 'v4') { style.fontPalette = dark ? `--${font}-d` : undefined; style['--hp'] = `--${font}-h` }
            return <span key={i}><span className={`q-word relative ${now ? `q-recite-word ${mushaf === 'v4' ? 'q-now' : ''}` : ''}`} style={style}>{word}<span className="q-glow" aria-hidden><span>{word}</span></span></span> </span>
          })}
        </p>
      )}
    </div>
    </div>
  )
}

const DROP = 90 // px pulled down before letting go closes it
const LEAVE = 220 // ms it takes to go
const STILL = 4500 // ms without a touch before the controls leave the verse alone on the screen

// The recitation filling the screen: the verse being recited alone, in the open mushaf's own letters, and the few
// controls listening needs, which go while nobody touches it. Opened from the player; closing it returns to the page.
export default function Listening({ surahs, reciter, reciters, play, prev, next, onClose }: { surahs: Surah[]; reciter?: string; reciters: (back: () => void) => ReactNode; play: ReactNode; prev: ReactNode; next: ReactNode; onClose: () => void }) {
  const p = usePlayer()
  const at = p.cur ?? p.from
  const surah = surahs[at.s - 1]
  const text = useVerseText(at, surah?.versesCount ?? 0)
  const thuluth = useSurahFont()
  const box = useRef<HTMLDivElement>(null)
  const from = useRef<{ x: number; y: number } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const close = useCallback(() => setLeaving(true), [])
  const done = useRef(onClose)
  useEffect(() => { done.current = onClose })
  useBack(!leaving, close)
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => done.current(), LEAVE)
    return () => clearTimeout(t)
  }, [leaving])
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [])
  const [choosing, setChoosing] = useState(false) // another reciter
  const [still, setStill] = useState(false)
  const timer = useRef(0)
  const woke = useRef(false) // the tap that brings the controls back does nothing else
  const rests = p.playing && !p.loading && !p.error && !choosing
  const wait = useCallback(() => {
    clearTimeout(timer.current)
    setStill(false)
    if (rests) timer.current = window.setTimeout(() => setStill(true), STILL)
  }, [rests])
  useEffect(() => { wait(); return () => clearTimeout(timer.current) }, [wait])
  const alone = still && rests
  const fades = `transition-opacity ${alone ? 'pointer-events-none opacity-0 duration-700' : 'duration-200'}`

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="شاشة الاستماع" tabIndex={-1} className={`listen fixed inset-0 z-[60] flex flex-col outline-none ${leaving ? 'is-leaving' : ''} ${alone ? 'cursor-none' : ''}`}
      onPointerMove={wait} onFocus={wait}
      onPointerDownCapture={e => { woke.current = alone && e.pointerType !== 'mouse'; wait() }}
      onClickCapture={e => { if (woke.current) { woke.current = false; e.preventDefault(); e.stopPropagation() } }}
      onKeyDown={e => {
        wait()
        e.stopPropagation() // the arrows would turn the page under it
        if (e.key === 'Escape') close()
        else if (e.key === 'ArrowLeft') skip(1)
        else if (e.key === 'ArrowRight') skip(-1)
        else if (e.key === ' ' && !(e.target as Element).closest('button')) { e.preventDefault(); toggle() }
      }}
      onTouchStart={e => {
        if ((e.target as Element).closest('[data-sheet]')) return
        const long = (e.target as Element).closest('.listen-room')
        from.current = e.touches.length > 1 || (long && long.scrollHeight > long.clientHeight + 4) ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }
      }}
      onTouchEnd={e => {
        const a = from.current, b = e.changedTouches[0]
        from.current = null
        if (a && b.clientY - a.y > DROP && Math.abs(b.clientX - a.x) < b.clientY - a.y) close()
      }}>
      <header className="relative shrink-0 px-16 pt-3 pb-2 text-center">
        <button onClick={close} aria-label="ارجع إلى المصحف" title="ارجع إلى المصحف" className={`absolute top-2.5 left-3 grid size-11 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink ${fades}`}>
          <SvgIcon d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" className="size-5" />
        </button>
        <h2 className="flex h-11 items-center justify-center text-lg" aria-label={`سورة ${surah?.name ?? ''}`}>
          {thuluth ? <span dir="ltr" className="text-[2rem] leading-none" style={{ fontFamily: SURAH_FONT }} aria-hidden>{surahGlyph(at.s)}</span> : `سورة ${surah?.name ?? ''}`}
        </h2>
        {p.error && <p className="q-trunc text-[13px] text-[#e0626f]" role="alert">{p.error}</p>}
        <button onClick={() => setChoosing(true)} aria-haspopup="dialog" aria-label={`القارئ: ${reciter ?? ''}. تغيير القارئ`} title="تغيير القارئ"
          className="relative mx-auto flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-[13px] text-muted transition before:absolute before:inset-x-0 before:-inset-y-1.5 hover:bg-accent-soft hover:text-ink">
          <span className="min-w-0 q-trunc">{reciter}</span><SvgIcon d="M6 9l6 6 6-6" className="size-3 shrink-0" />
        </button>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-[60rem] flex-1 flex-col px-6 py-2 sm:px-12">
        {text ? <Verse key={text.key} text={text} />
          : <span role="status" aria-label="جارٍ تحميل الآية" className="listen-wait m-auto size-7 animate-spin rounded-full border-2 border-accent/25 border-t-accent" />}
      </div>
      <footer className={`mx-auto w-full max-w-[26rem] shrink-0 px-8 pt-3 pb-5 ${fades}`}>
        <Seek surahs={surahs} className="mb-3" />
        <div className="flex items-center justify-center gap-7">{prev}{play}{next}</div>
      </footer>
      {choosing && <Sheet name="تغيير القارئ" onClose={() => setChoosing(false)}>{reciters}</Sheet>}
    </div>
  )
}
