import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Surah, Word } from '../api'
import { TOTAL_PAGES, toArabicDigits, cachedPage, fetchPage, layoutOf, versePage, type Layout } from '../api'
import { useBack } from '../back'
import { closeTafsir, fetchTafsir, openTafsir, useTafsir } from '../meanings'
import type { VRef } from '../player'
import { getPlayer, pauseRecitation, setRepeat, skip, toggle, usePlayer, verseProgress } from '../player'
import { SURAH_FONT, fontFamily, glowLook, loadPageFont, tajweedPalette, surahGlyph, usePageFont, useSurahFont } from '../qcf'
import { retryDelay } from '../retry'
import { useSettings } from '../settings'
import { SvgIcon } from './Icons'
import { AyahMark } from './MushafPage'
import Seek from './Seek'
import { STAND_IN } from '../standIn'
import { Sheet } from './Sheet'

type Text = { key: string; page: number; words: Word[] }
const keyOf = (v: VRef, layout: string) => `${layout}:${v.s}:${v.a}`

// The words of a verse as the open mushaf prints them, and the page whose font draws them. The basmala recited before
// a surah (verse 0) is the first verse of the first page, without its number.
async function verseText(v: VRef, layout: Layout): Promise<Text> {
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

// what a verse means, from al-Muyassar: null while it loads, '' for the basmala before a surah
const MUYASSAR = 16
function useMuyassar({ s, a }: VRef, verses: number, on: boolean): string | null {
  const [got, setGot] = useState({ key: '', html: '' })
  const key = `${s}:${a}`
  useEffect(() => {
    if (!on || a < 1) return
    let live = true, timer = 0, tries = 0
    const load = () => fetchTafsir(MUYASSAR, s, a).then(t => {
      if (live) setGot({ key, html: t.html })
      if (a < verses) fetchTafsir(MUYASSAR, s, a + 1).catch(() => {}) // ready before its verse is
    }).catch(() => { if (live) timer = window.setTimeout(load, retryDelay(tries++)) })
    load()
    return () => { live = false; clearTimeout(timer) }
  }, [key, s, a, verses, on])
  return a < 1 ? '' : got.key === key ? got.html : null
}
const TAFSIR_KEY = 'listen.tafsir' // under the verse unless it was switched off

// The verse, as large as the room allows. One too long for that at a readable size scrolls, led by the recited word.
// under: what stands below it, which gets the room it leaves, and no less than a third of the screen
function Verse({ text: asked, under }: { text: Text; under?: ReactNode }) {
  const p = usePlayer()
  const settings = useSettings()
  const state = usePageFont(settings.mushaf, asked.page)
  // its font can't be had now: the verse in the 1441 print (standIn.ts), or as plain text
  const lost = state === 'absent' && settings.mushaf !== STAND_IN
  const [other, setOther] = useState<{ key: string; text?: Text } | null>(null)
  useEffect(() => {
    if (!lost) return
    let live = true
    const key = asked.key, [s, a] = key.split(':').slice(1).map(Number)
    const none = setTimeout(() => { if (live) setOther(o => (o?.key === key ? o : { key })) }, 3000)
    verseText({ s, a }, layoutOf(STAND_IN)).then(async text => { await loadPageFont(STAND_IN, text.page); return { key, text } }).catch(() => ({ key })).then(o => { if (live) setOther(o) })
    return () => { live = false; clearTimeout(none) }
  }, [lost, asked])
  const stand = lost && other?.key === asked.key ? other : null
  const ready = lost ? !!stand : state !== 'waiting', text = stand?.text ?? asked
  const mushaf = stand?.text ? STAND_IN : state === 'absent' ? undefined : settings.mushaf
  const font = mushaf && fontFamily(mushaf, text.page)
  const space = useRef<HTMLDivElement>(null), room = useRef<HTMLDivElement>(null), par = useRef<HTMLParagraphElement>(null)
  const shared = !!under
  const touched = useRef(0) // when the listener last scrolled by hand

  useLayoutEffect(() => {
    const all = space.current, box = room.current, el = par.current
    if (!all || !box || !el || !ready) return
    const fit = () => {
      const w = all.clientWidth, h = all.clientHeight * (shared ? 0.62 : 1)
      let lo = Math.round(Math.min(34, Math.max(22, w * 0.068))), hi = Math.round(Math.min(60, Math.max(lo, w * 0.105)))
      const fits = (n: number) => { el.style.fontSize = `${n}px`; return el.offsetHeight <= h && el.scrollWidth <= w }
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1 }
      el.style.fontSize = `${lo}px`
      // whole lines only: none is cut at the edge
      const line = lineOf(el)
      box.style.height = el.offsetHeight > h ? `${Math.max(1, Math.floor(h / line)) * line}px` : shared ? `${el.offsetHeight}px` : '100%'
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(all)
    return () => o.disconnect()
  }, [ready, mushaf, text, shared])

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
    <div ref={space} className="flex min-h-0 flex-1 flex-col justify-center">
    <div ref={room} onWheel={touch} onTouchMove={touch} className="listen-room flex h-full shrink-0 overflow-y-auto overscroll-contain [scrollbar-width:none]">
      {ready && (
        <p ref={par} className={`listen-verse reflow-p w-full ${font ? 'is-print' : ''}`}>
          {text.words.map((w, i) => {
            if (w.e) return <span key={i}><AyahMark n={w.t} v="" dim={false} glyph={font ? w.g : undefined} font={font} palette={font && mushaf && tajweedPalette(mushaf, font, settings.theme)} /></span>
            const now = p.wordSync && p.curWord !== null && w.p === p.curWord
            const word = font ? w.g : w.t
            // the tajweed font keeps its own colours, so its word is told by a soft band
            const style: React.CSSProperties & Record<string, string | undefined> = { fontFamily: font }
            if (font && mushaf === 'v4') { style.fontPalette = tajweedPalette(mushaf, font, settings.theme); if (now) Object.assign(style, glowLook(font, text.page)) }
            return <span key={i}><span className={`q-word relative ${now ? `q-recite-word ${mushaf === 'v4' ? 'q-now' : ''}` : ''}`} style={style}>{word}<span className="q-glow" aria-hidden><span>{word}</span></span></span> </span>
          })}
        </p>
      )}
    </div>
    {ready && under}
    </div>
  )
}

const DROP = 90 // px pulled down before letting go closes it
const REPEATS = [1, 2, 3, 5, 10]
const SWIPE = 56 // px to a side that turn to another verse
const EDGE = 24 // px at the sides left to the phone's own back swipe
const LEAVE = 220 // ms it takes to go
const GROW = 420 // ms until the bar has become the screen and what is on it has shown
const STILL = 4500 // ms without a touch before the controls leave the verse alone on the screen

// The player's small bar as it is on the screen now, which this screen grows from and shrinks back to; null when it is
// not there (the player's panel is open beside the page), or when the reader asked for less motion.
function barNow() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  const bar = document.querySelector<HTMLElement>('[data-player] .glass-pill')
  const button = bar?.querySelector('button')
  const r = bar?.getBoundingClientRect()
  return button && r && r.height && r.top < innerHeight ? { r, button: button.getBoundingClientRect() } : null
}

// The recitation filling the screen: the verse being recited alone, in the open mushaf's own letters, and the few
// controls listening needs, which go while nobody touches it. Opened from the player; closing it returns to the page.
export default function Listening({ surahs, reciter, reciters, settings, onSettled, tafsir, play, prev, next, onClose }: { surahs: Surah[]; reciter?: string; reciters: (back: () => void) => ReactNode; settings: (close: () => void) => ReactNode; onSettled: () => void; tafsir: boolean; play: ReactNode; prev: ReactNode; next: ReactNode; onClose: () => void }) {
  const p = usePlayer()
  const at = p.cur ?? p.from
  const surah = surahs[at.s - 1]
  const text = useVerseText(at, surah?.versesCount ?? 0)
  const [first] = useState(`:${at.s}:${at.a}`) // the verse it opened with stands in its place from the start
  const thuluth = useSurahFont()
  const box = useRef<HTMLDivElement>(null)
  const from = useRef<{ x: number; y: number; long: boolean } | null>(null)
  const [leaving, setLeaving] = useState(false)
  // small: cut to the bar's own place and shape; grows: opened from the bar; growing: until it has filled the screen
  const [grows] = useState(() => !!barNow())
  const [small, setSmall] = useState(grows)
  const [growing, setGrowing] = useState(grows)
  const spot = useRef<HTMLSpanElement>(null) // the play button's place here
  const start = useRef(0)
  const measure = useCallback(() => {
    const el = box.current, b = barNow(), at = spot.current
    if (!el || !b || !at) return false
    // its own place on the screen, without the move it may be in the middle of
    const to = { left: 0, top: 0, width: at.offsetWidth, height: at.offsetHeight }
    for (let e: HTMLElement | null = at; e && e !== el; e = e.offsetParent as HTMLElement | null) { to.left += e.offsetLeft; to.top += e.offsetTop }
    const { r, button } = b
    const set = (k: string, v: number) => el.style.setProperty(k, `${v}px`)
    set('--bar-t', r.top); set('--bar-r', innerWidth - r.right); set('--bar-b', innerHeight - r.bottom); set('--bar-l', r.left); set('--bar-round', r.height / 2)
    set('--play-x', button.left + button.width / 2 - to.left - to.width / 2)
    set('--play-y', button.top + button.height / 2 - to.top - to.height / 2)
    el.style.setProperty('--play-s', String(button.width / to.width))
    return true
  }, [])
  useLayoutEffect(() => {
    if (!grows) return
    measure()
    let t = 0
    // it grows once its first drawing, the heavy one, is over: until then the bar is still there
    start.current = requestAnimationFrame(() => { start.current = requestAnimationFrame(() => {
      setSmall(false)
      t = window.setTimeout(() => setGrowing(false), GROW)
    }) })
    return () => { cancelAnimationFrame(start.current); clearTimeout(t) }
  }, [grows, measure])
  const close = useCallback(() => { cancelAnimationFrame(start.current); if (grows && measure()) setSmall(true); setLeaving(true) }, [grows, measure])
  const done = useRef(onClose)
  useEffect(() => { done.current = onClose })
  useBack(!leaving, close)
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => done.current(), LEAVE)
    return () => clearTimeout(t)
  }, [leaving])
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => {
    if (leaving || small) return
    document.documentElement.classList.add('is-listening')
    return () => document.documentElement.classList.remove('is-listening')
  }, [leaving, small])
  const [over, setOver] = useState<'reciters' | 'settings' | null>(null) // a sheet on this screen
  const [still, setStill] = useState(false)
  const timer = useRef(0)
  const woke = useRef(false) // the tap that brings the controls back does nothing else
  const rests = p.playing && !p.loading && !p.error && !over
  const wait = useCallback(() => {
    clearTimeout(timer.current)
    setStill(false)
    if (rests) timer.current = window.setTimeout(() => setStill(true), STILL)
  }, [rests])
  useEffect(() => { wait(); return () => clearTimeout(timer.current) }, [wait])
  const alone = still && rests
  const fades = `transition-opacity ${alone ? 'pointer-events-none opacity-0 duration-700' : 'duration-200'}`
  // the tafsir of this verse, over the screen: the recitation waits for it, then goes on from where it was
  const { open: explained, over: above } = useTafsir()
  const reading = explained && above
  const waits = useRef(false)
  const [meant, setMeant] = useState(() => { try { return localStorage.getItem(TAFSIR_KEY) !== '0' } catch { return true } })
  const showMeant = () => { try { localStorage.setItem(TAFSIR_KEY, meant ? '0' : '1') } catch { /* blocked */ } setMeant(!meant) }
  const meaning = useMuyassar(at, surah?.versesCount ?? 0, tafsir && meant)
  const explain = () => { waits.current = p.playing; pauseRecitation(); openTafsir(at.s, Math.max(1, at.a), 'tafsir', true) }
  useEffect(() => {
    if (reading) return
    if (waits.current) { waits.current = false; if (!getPlayer().playing) toggle() }
    box.current?.focus({ preventScroll: true })
  }, [reading])
  const corner = 'grid size-11 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink'

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="شاشة الاستماع" tabIndex={-1} className={`listen fixed inset-0 z-[60] flex touch-pan-y flex-col overscroll-none outline-none ${grows ? 'is-grown' : ''} ${growing ? 'is-growing' : ''} ${small ? 'is-small' : ''} ${leaving ? 'is-leaving' : ''} ${alone ? 'cursor-none' : ''}`}
      onPointerMove={wait} onFocus={wait}
      onPointerDownCapture={e => { woke.current = alone && e.pointerType !== 'mouse'; wait() }}
      onClickCapture={e => { if (woke.current) { woke.current = false; e.preventDefault(); e.stopPropagation() } }}
      onKeyDown={e => {
        wait()
        if (over && e.key === 'Escape') return // the sheet's own
        e.stopPropagation() // the arrows would turn the page under it
        if (over) return
        if (reading) { if (e.key === 'Escape') closeTafsir(); return }
        if (e.key === 'Escape') close()
        else if (e.key === 'ArrowLeft') skip(1)
        else if (e.key === 'ArrowRight') skip(-1)
        else if (e.key === ' ' && !(e.target as Element).closest('button')) { e.preventDefault(); toggle() }
      }}
      onTouchStart={e => {
        if ((e.target as Element).closest('[data-sheet]')) return
        const long = (e.target as Element).closest('.listen-room, .listen-tafsir')
        const t = e.touches[0]
        from.current = e.touches.length > 1 || t.clientX < EDGE || t.clientX > innerWidth - EDGE ? null : { x: t.clientX, y: t.clientY, long: !!long && long.scrollHeight > long.clientHeight + 4 }
      }}
      onTouchEnd={e => {
        const a = from.current
        from.current = null
        if (!a) return
        const x = e.changedTouches[0].clientX - a.x, y = e.changedTouches[0].clientY - a.y
        if (!a.long && y > DROP && Math.abs(x) < y) close()
        // the next verse lies to the left, like the next page: it is pulled in to the right
        else if (Math.abs(x) > SWIPE && Math.abs(x) > Math.abs(y) * 2) skip(x > 0 ? 1 : -1)
      }}>
      <header className="relative shrink-0 px-16 pt-3 pb-2 text-center">
        <button onClick={close} aria-label="ارجع إلى المصحف" title="ارجع إلى المصحف" className={`absolute top-2.5 left-3 ${corner} ${fades}`}>
          <SvgIcon d="M20 10h-6V4M14 10l6.500-6.500M4 14h6v6M10 14l-6.500 6.500" className="size-5" />
        </button>
        {tafsir && (
          <button onClick={showMeant} aria-pressed={meant} aria-label="التفسير الميسّر تحت الآية" title="التفسير الميسّر تحت الآية" className={`absolute top-2.5 right-3 ${corner} ${meant ? 'bg-accent-soft !text-accent' : ''} ${fades}`}>
            <SvgIcon d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5c-3.5-.5-6.500 0-8.500 1.500zM12 6.500v13" className="size-5" />
          </button>
        )}
        <h2 className="flex h-11 items-center justify-center text-lg" aria-label={`سورة ${surah?.name ?? ''}`}>
          {thuluth ? <span dir="ltr" className="text-[2rem] leading-none" style={{ fontFamily: SURAH_FONT }} aria-hidden>{surahGlyph(at.s)}</span> : `سورة ${surah?.name ?? ''}`}
        </h2>
        {p.error && <p className="q-trunc text-[13px] text-[#e0626f]" role="alert">{p.error}</p>}
        <button onClick={() => setOver('reciters')} aria-haspopup="dialog" aria-label={`القارئ: ${reciter ?? ''}. تغيير القارئ`} title="تغيير القارئ"
          className="relative mx-auto flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-[13px] text-muted transition before:absolute before:inset-x-0 before:-inset-y-1.5 hover:bg-accent-soft hover:text-ink">
          <span className="min-w-0 q-trunc">{reciter}</span><SvgIcon d="M6 9l6 6 6-6" className={`size-3 shrink-0 ${fades}`} />
        </button>
      </header>
      <div className={`listen-body ${text?.key.endsWith(first) ? 'is-first' : ''} mx-auto flex min-h-0 w-full max-w-[60rem] flex-1 flex-col px-6 py-2 sm:px-12`}>
        {text ? <Verse key={text.key} text={text} under={tafsir && meant && meaning !== '' && (
          <div className="listen-tafsir" onWheel={wait}>
            {meaning && <div role="button" tabIndex={0} onClick={explain} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); explain() } }} aria-haspopup="dialog" title="التفسير الميسّر، اضغط لبقية التفاسير" className="fade-in cursor-pointer" dangerouslySetInnerHTML={{ __html: meaning }} />}
          </div>
        )} />
          : <span role="status" aria-label="جارٍ تحميل الآية" className="listen-wait m-auto size-7 animate-spin rounded-full border-2 border-accent/25 border-t-accent" />}
      </div>
      <footer className={`mx-auto w-full max-w-[26rem] shrink-0 px-8 pt-3 pb-5 ${fades}`}>
        <Seek surahs={surahs} className="mb-3" />
        <div className="flex items-center justify-between">
          <button onClick={() => setRepeat(REPEATS[(REPEATS.indexOf(p.repeat) + 1) % REPEATS.length])} aria-label={`تكرار الآية: ${p.repeat > 1 ? `${toArabicDigits(p.repeat)} مرات` : 'مرة واحدة'}`} title="تكرار الآية" className={`relative -mr-2 ${corner} ${p.repeat > 1 ? '!text-accent' : ''}`}>
            <SvgIcon d="M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3" className="size-5" />
            {p.repeat > 1 && <span className="absolute top-0 left-0.5 text-[11px] leading-none font-semibold" aria-hidden>{toArabicDigits(p.repeat)}</span>}
          </button>
          {prev}<span ref={spot} className="listen-play grid shrink-0">{play}</span>{next}
          <button onClick={() => setOver('settings')} aria-haspopup="dialog" aria-label="إعدادات المشغّل" title="إعدادات المشغّل" className={`-ml-2 ${corner}`}>
            <SvgIcon d="M4 7h9M18 7h2M4 17h2M11 17h9M15.500 4.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM8.500 14.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z" className="size-5" />
          </button>
        </div>
      </footer>
      {over && <Sheet name={over === 'reciters' ? 'تغيير القارئ' : 'إعدادات المشغّل'} onClose={() => { setOver(null); onSettled() }}>{over === 'reciters' ? reciters : settings}</Sheet>}
    </div>
  )
}
