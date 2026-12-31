import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Division, ScopeKind, Surah } from './api'
import type { Scope, VerseRef } from './api'
import { lazyPage } from './lazyPage'
import { HIZB, JUZ, SURAHS, TOTAL_PAGES, fetchHizb, fetchJuz, fetchSurahs, makeScope, pageOf, surahAtPage, toArabicDigits, versePage } from './api'
import Book from './components/Book'
import Home from './components/Home'
import Site from './components/Site'
const Search = lazyPage(() => import('./components/Search'))
import { playWord, preload } from './audio'
import Navigator, { NAV_OUT } from './components/Navigator'
import NoteEditor from './components/NoteEditor'
import FindBar from './components/FindBar'
const Similar = lazyPage(() => import('./components/Similar'))
const Hifz = lazyPage(() => import('./components/Hifz'))
const Recite = lazyPage(() => import('./components/Recite'))
const Contest = lazyPage(() => import('./components/Contest'))
const Downloads = lazyPage(() => import('./components/Downloads'))
const Prayer = lazyPage(() => import('./components/Prayer'))
const Readers = lazyPage(() => import('./components/Readers'))
import Features, { FeatureOff } from './components/Features'
const Admin = lazyPage(() => import('./components/Admin'), false)
import { getFeatures, useFeatures, verseMenuOn } from './features'
import { useMarks, vkey } from './marks'
import { hasSystemBars, onSystemBars, setImmersive } from './systemBars'
import { useWakeLock } from './wakelock'
import OfflineNotice from './components/OfflineNotice'
import HifzBar, { revealNext } from './components/HifzBar'
import { cycleMark, getHifz, reveal, setTest, useHifz } from './hifz'
import PlayerBar from './components/PlayerBar'
import PickBar from './components/PickBar'
import { extendPick, getPick, stopPick, usePick } from './pick'
import VerseMenu, { VerseMenuUnseen, VerseHint, openVerseMenu } from './components/VerseMenu'
import TafsirPanel from './components/TafsirPanel'
import { closeTafsir, openTafsir, openWordTip, setTafsirVerse, useTafsir } from './meanings'
import { closeSide, getPlayer, openPlayer, pauseRecitation, resumeRecitation, setFollow, setSurahs as setPlayerSurahs, stop as stopRecitation, upcoming, usePlayer, verseProgress } from './player'
import ScrollView, { type Jump, type Pos } from './components/ScrollView'
import WordMeaningTip from './components/WordMeaningTip'
import DisplaySettings, { DISPLAY_ICON, ZOOM_MAX, stepZoom } from './components/DisplaySettings'
import ThemesSheet from './components/ThemesSheet'
import ZoomNote from './components/ZoomNote'
import { canPinch, usePinch } from './pinch'
import { baseOf, toggleBase, useSetting } from './settings'
import ReaderChrome from './components/ReaderChrome'
import SurahInfoModal from './components/SurahInfoModal'
import MicroSession from './components/MicroSession'
import BackupSheet from './components/BackupSheet'
import ShareVerseModal from './components/ShareVerseModal'
import VoiceBar, { VoiceButton } from './components/VoiceBar'
import { getVoice, startVoice, stopVoice, useVoice } from './voice/voice'
import { PageMarkAsk, PageMarkButton, PageMarkFromAsk } from './components/PageMark'
import { getMarkFrom, setMarkFrom, useFromMark, usePageMarkMode } from './pageMark'
import QiraatModal from './components/QiraatModal'
import { openQiraat } from './qiraat'
import { closeSurahInfo, openSurahInfo, useSurahInfoShown } from './surahInfo'
import { recordPageRead } from './wird'
import { hapticConfirm, hapticTick } from './haptics'
import type { NavTab } from './components/Navigator'
import { replaceUrl } from './back'
import { useRehearsal } from './useRehearsal'
import { pressedByKey } from './keys'
import { whenStored } from './stored'

const DOCK_MIN = 340 // px, the narrowest the tafsir is beside the mushaf
const HEADER = 50
const FOOTER = 48
const BARS_REST = 30_000 // ms with no touch, and the bars a tap brought over the page go
// phones: tall enough for buttons a finger can't miss. They may stand over the page's first and last lines (the user's
// choice): they are away while it is read
const SLIM_HEADER = 54
const SLIM_FOOTER = 52
// in the Android app the phone's own bars stand beyond them
const APP_HEADER = 48
const APP_FOOTER = 46
// what our bars leave of the page's empty room to the phone's own (systemBars.ts): counted as when they were thinner, or
// the phone's bars would stay hidden on more phones, and ours go under them
const APP_ROOM = { top: 38, bottom: 44 }
const HIFZ_BAR = 100 // two rows of buttons and the space under them
const MAX: Record<ScopeKind, number> = { surah: 114, juz: 30, hizb: 60 }
type Mode = 'book' | 'scroll'
type Route = { kind: ScopeKind; id: number; page?: number; y?: number; v?: number } | null
export type Mark = { page: number; frac?: number; kind: ScopeKind; id: number }

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } },
}

const readMarks = (): Mark[] => {
  const v = store.get<unknown>('bookmarks', [])
  return (Array.isArray(v) ? v as (Mark | number)[] : []).map(b => (typeof b === 'number' ? { page: b, kind: 'surah' as const, id: 0 } : b)).filter(b => typeof b?.page === 'number')
}

function parseHash(): Route {
  const [path, query] = location.hash.split('?')
  const m = path.match(/^#\/(surah|juz|hizb)\/(\d+)(?:\/(\d+))?/)
  if (!m) return null
  const kind = m[1] as ScopeKind
  const id = parseInt(m[2], 10)
  if (id < 1 || id > MAX[kind]) return null
  const q = new URLSearchParams(query ?? '')
  const num = (k: string) => (q.get(k) ? parseFloat(q.get(k)!) : undefined)
  return { kind, id, page: m[3] ? parseInt(m[3], 10) : undefined, y: num('y'), v: num('v') }
}
const isHomeHash = () => location.hash.startsWith('#/home')
const isSearchHash = () => location.hash.startsWith('#/search')
const isSimilarHash = () => location.hash.startsWith('#/similar')
const isHifzHash = () => location.hash.startsWith('#/hifz')
const isReciteHash = () => location.hash.startsWith('#/recite')
const isContestHash = () => location.hash.startsWith('#/contest')
const isFeaturesHash = () => location.hash.startsWith('#/features')
const isDownloadsHash = () => location.hash.startsWith('#/downloads')
const isPrayerHash = () => location.hash.startsWith('#/prayer')
const isUsulHash = () => location.hash.startsWith('#/usul')
const isAdminHash = () => location.hash.startsWith('#/admin')
const isSpecialHash = () => isHomeHash() || isSearchHash() || isSimilarHash() || isHifzHash() || isReciteHash() || isContestHash() || isFeaturesHash() || isDownloadsHash() || isPrayerHash() || isUsulHash() || isAdminHash()

function defaultRoute(): NonNullable<Route> {
  const l = store.get<{ kind: ScopeKind; id: number; page: number; frac?: number } | null>('last', null)
  if (l && l.id >= 1 && l.id <= MAX[l.kind] && l.page >= 1 && l.page <= TOTAL_PAGES) {
    return { kind: l.kind, id: l.id, page: l.page, y: l.frac }
  }
  return { kind: 'surah', id: 1, page: 1 }
}
const resolveRoute = (): Route => parseHash() ?? (isSpecialHash() ? null : defaultRoute())

function useViewport() {
  const [v, setV] = useState(() => ({ w: window.innerWidth, h: window.innerHeight })) // asked once: reading them makes the browser lay the page out
  useEffect(() => {
    // rotating the phone: some browsers report the new size a moment after the event, so measure again
    let t = 0
    const on = () => { setV({ w: window.innerWidth, h: window.innerHeight }); clearTimeout(t); t = window.setTimeout(() => setV({ w: window.innerWidth, h: window.innerHeight }), 250) }
    window.addEventListener('resize', on)
    window.addEventListener('orientationchange', on)
    screen.orientation?.addEventListener?.('change', on)
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); screen.orientation?.removeEventListener?.('change', on); clearTimeout(t) }
  }, [])
  return v
}

// phone on its side: the bars would take a third of the height, so they float over the page instead
const isCompact = (w: number, h: number) => h < 520 && w > h
// phones (and short landscape screens): the page fills the screen and the bars float over it, hidden until a tap
const isOverlay = (w: number, h: number) => isCompact(w, h) || w < 640

// phones: empty space above and below the page's text, taken from the gaps between the lines. A line's font size comes
// from the page's width as long as the 15 lines have 1.56 widths of height (the widest printed font); a screen too
// short for that gives nothing up, so the text never shrinks for it
const airFor = (w: number, h: number) => Math.floor(Math.max(0, Math.min(h * 0.019, (h * 0.948 - w * 1.711) / 2)))

// phones: how far the ink of the first line is from the top of the screen, and of the last one from the bottom: the
// page's inset, that space, and the line of small heads (MushafPage)
const roomFor = (w: number, h: number) => Math.floor(h * 0.026 + airFor(w, h) + w * 0.066 + 8)

// the page's size depends on the screen alone: bars that come and go never change it, so a line stays where the eye left it
function layoutFor(mode: Mode, w: number, h: number) {
  if (mode === 'scroll') {
    const phone = w < 640 && !isCompact(w, h)
    const pageW = Math.floor(Math.min(phone ? w : w - 24, 720))
    const baseH = Math.floor(pageW / (w < 640 ? 0.6 : 0.68))
    // the scroll leaves 10px above a page: the same below it shows the whole page at once
    const air = phone && h > baseH ? airFor(w, h) : 0, gap = Math.min(10, air)
    return { spread: false, pageW, pageH: phone ? Math.max(baseH, h - gap * 2) : baseH, air: air - gap }
  }
  const RATIO = 0.66
  const compact = isCompact(w, h)
  const phone = w < 640 && !compact
  const between = h - HEADER - FOOTER - 14
  const availH = phone ? h : compact ? h - 16 : between
  const spread = compact ? w >= 700 && w / (h - 16) > 1.35 : w >= 1000 && w / between > 1.15
  let pageH = availH
  let pageW = pageH * RATIO
  const maxW = spread ? (w - 64) / 2 : phone ? w : w - 20
  if (pageW > maxW) { pageW = maxW; pageH = spread ? pageW / RATIO : availH }
  return { spread, pageW: Math.floor(pageW), pageH: Math.floor(pageH), air: phone ? airFor(w, h) : 0 }
}

// Copy selected Quran text as clean words (spans carry their text in data-w).
function useQuranCopy() {
  useEffect(() => {
    const on = (e: ClipboardEvent) => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed) return
      const nodes = [...document.querySelectorAll<HTMLElement>('[data-w]')].filter(n => sel.containsNode(n, true))
      if (!nodes.length) return
      e.clipboardData?.setData('text/plain', nodes.map(n => n.dataset.w).join(' '))
      e.preventDefault()
    }
    document.addEventListener('copy', on)
    return () => document.removeEventListener('copy', on)
  }, [])
}

const Icon = ({ d, className = 'size-5' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)

// a menu or a panel over the page; not one drawn unseen beforehand (useRehearsal.ts), which took a tap or a key as if it were open
const panelOpen = () => !!document.querySelector(':is([role="dialog"], [role="alertdialog"], [role="menu"], .verse-menu):not([data-unseen] *)')

export default function App() {
  const [route, setRoute] = useState<Route>(resolveRoute)
  const [searching, setSearching] = useState(isSearchHash)
  const [similar, setSimilar] = useState(isSimilarHash)
  const [hifzPage, setHifzPage] = useState(isHifzHash)
  const [recitePage, setRecitePage] = useState(isReciteHash)
  const [contestPage, setContestPage] = useState(isContestHash)
  const [features, setFeatures] = useState(isFeaturesHash)
  const [downloads, setDownloads] = useState(isDownloadsHash)
  const [prayerPage, setPrayerPage] = useState(isPrayerHash)
  const [usulPage, setUsulPage] = useState(isUsulHash)
  const [admin, setAdmin] = useState(isAdminHash)
  const [hl, setHl] = useState<VerseRef | null>(() => { const r = resolveRoute(); return r?.v ? { s: r.id, a: r.v } : null })
  // the verse a link or mark opened has its text tinted; removing a mark it had when it was opened (or moving one away)
  // ends that too, else the verse still looks marked. The count is taken when the verse is opened, so a colour added
  // afterwards and taken off again leaves the tint alone
  const marks = useMarks()
  const hlMarks = hl ? marks.fawasil.filter(f => f.s === hl.s && f.a === hl.a).length + (marks.hl[vkey(hl.s, hl.a)] ? 1 : 0) : 0
  const hlOpened = useRef({ hl, n: hlMarks })
  useEffect(() => {
    if (hlOpened.current.hl !== hl) hlOpened.current = { hl, n: hlMarks }
    else if (hlMarks < hlOpened.current.n) setHl(null)
  }, [hl, hlMarks])
  const [page, setPage] = useState<number>(() => resolveRoute()?.page ?? 0)
  const [jump, setJump] = useState<Jump>(() => { const r = resolveRoute(); return { page: r?.page ?? 0, smooth: false, n: 0, frac: r?.y, verse: r?.v ? { s: r.id, a: r.v } : undefined } })
  const theme = useSetting(baseOf)
  const feat = useFeatures()
  const [savedMode, setMode] = useState<Mode>(() => store.get('mode', isOverlay(window.innerWidth, window.innerHeight) ? 'book' : 'scroll')) // a phone opens as a book
  const mode: Mode = savedMode
  const [zoom, setSize] = useState<number>(() => Math.min(ZOOM_MAX, store.get('zoom', 1)))
  const lateZoom = useDeferredValue(zoom) // the panel answers at once, and the pages are laid out again after it
  // last sized by two fingers. z: what the open page was given at once; far: what the pages out of sight keep meanwhile
  const [pinched, setPinched] = useState<{ z: number; far: number; on: boolean } | null>(null)
  const textZoom = pinched && lateZoom !== zoom ? pinched.z : lateZoom
  const farZoom = pinched && (pinched.on || lateZoom !== zoom) ? pinched.far : lateZoom
  const setZoom = useCallback((z: number | ((z: number) => number)) => { setPinched(null); setSize(z) }, [])
  const [zoomOpen, setZoomOpen] = useState(false)
  const [themesOpen, setThemesOpen] = useState(false)
  const [navOpen, setNavOpen] = useState<NavTab | false>(false)
  // the side menu stays drawn a moment after it closes, to slide out
  const [navDrawn, setNavDrawn] = useState<NavTab | false>(false)
  if (navOpen && navDrawn !== navOpen) setNavDrawn(navOpen)
  useEffect(() => {
    if (navOpen || !navDrawn) return
    const t = setTimeout(() => setNavDrawn(false), NAV_OUT)
    return () => clearTimeout(t)
  }, [navOpen, navDrawn])
  const [findOpen, setFindOpen] = useState(false)
  const markMode = usePageMarkMode()
  const [markAsk, setMarkAsk] = useState<Mark | null>(null) // a new mark waiting for the one-page-or-several choice
  const fromMark = useFromMark()
  const [fromAsk, setFromAsk] = useState<Mark | null>(null) // reading from a saved mark: move it here, or add another?
  const cancelMark = useCallback(() => { setMarkAsk(null); setFromAsk(null) }, [])
  const surahInfo = useSurahInfoShown()
  const [microOpen, setMicroOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const [wirdToast, setWirdToast] = useState(false)
  const wirdToastTimer = useRef<number>(0)
  const showWirdToast = useCallback(() => {
    setWirdToast(true)
    clearTimeout(wirdToastTimer.current)
    wirdToastTimer.current = window.setTimeout(() => setWirdToast(false), 7500)
  }, [])
  useEffect(() => () => clearTimeout(wirdToastTimer.current), [])
  const [barsHiddenRaw, setBarsHidden] = useState(() => isOverlay(window.innerWidth, window.innerHeight))
  const tapRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const hifz = useHifz()
  const [surahs, setSurahs] = useState<Surah[]>(SURAHS)
  const player = usePlayer()
  const voice = useVoice()
  const voiceOn = !['off', 'notice', 'intro'].includes(voice.status)
  useEffect(() => setPlayerSurahs(surahs), [surahs])
  const [juz, setJuz] = useState<Division[]>(JUZ)
  const [hizb, setHizb] = useState<Division[]>(HIZB)
  const [bookmarks, setBookmarks] = useState<Mark[]>(readMarks)
  useEffect(() => whenStored(['bookmarks'], () => setBookmarks(readMarks())), [])
  const posRef = useRef<Pos | null>(null)
  const arrive = useRef(() => {}) // takes up the address at once, without waiting for its event
  const [last, setLast] = useState<{ kind: ScopeKind; id: number; page: number; frac?: number } | null>(() => store.get('last', null))
  const vp = useViewport()
  const tafsirState = useTafsir()
  // on a phone the side menu covers the screen, so every bar goes while it is open, ours and the phone's
  // (once it has slid in, below)
  const barsHidden = barsHiddenRaw && !!route && !zoomOpen && (!navOpen || isOverlay(vp.w, vp.h)) && !findOpen
  const overlay = isOverlay(vp.w, vp.h)
  const slim = vp.w < 640 // phone bars
  const short = vp.h < 700 ? 6 : 0 // a short screen has less empty room
  const inApp = slim && hasSystemBars()
  const HEAD = inApp ? APP_HEADER : slim ? SLIM_HEADER - short : HEADER, FOOT = inApp ? APP_FOOTER : slim ? SLIM_FOOTER - short : FOOTER
  const low = inApp ? 2 : slim ? 6 : 4 // px under the bars that float at the bottom
  // the page starts full screen where the bars float over it (a tap brings them back)
  useEffect(() => setBarsHidden(overlay), [overlay])
  // and closing the side menu goes back to the full-screen page, not to the bars it was opened from
  // The bars go after the menu has slid in: hiding them, ours and the phone's, during it made it stutter
  const menuOpen = !!navOpen
  useEffect(() => {
    if (!menuOpen || !overlay) return
    const t = setTimeout(() => setBarsHidden(true), 340)
    return () => { clearTimeout(t); setBarsHidden(true) }
  }, [menuOpen, overlay])
  // in the Android app the phone's own bars go with ours: hidden together, back together on a tap. The page keeps the
  // whole screen whatever is open: giving some of it back resizes the page, which was seen as it stretching and jumping.
  // Panels leave room for the phone's bars themselves (--sys-top / --sys-bottom)
  // The index and the other pages keep the whole screen too, clear of those bars by a margin of their own (index.css
  // .in-pages): with a screen of another size, going from one to the other stretched the page for a moment
  const immersive = overlay, paging = !route
  const room = slim ? roomFor(vp.w, vp.h) : Infinity
  const [asked, askBars] = useReducer((n: number) => n + 1, 0)
  useEffect(() => onSystemBars(askBars), [])
  useLayoutEffect(() => {
    if (paging) setImmersive(immersive, false)
    else setImmersive(immersive, barsHidden, { top: Math.max(0, room - APP_ROOM.top), bottom: Math.max(0, room - APP_ROOM.bottom) })
    document.documentElement.classList.toggle('in-pages', paging)
  }, [immersive, barsHidden, room, paging, asked])
  useEffect(() => () => setImmersive(false, false), [])
  // the page keeps its size whatever opens over it: a page that shrinks while being read is worse than a bar over its
  // end. They fold into a button in the corner instead (Fold.tsx). The open player stands on the memorization test's
  // buttons, and beside its folded one.
  const [testFolded, setTestFolded] = useState(false)
  const [playerFolded, setPlayerFolded] = useState(false)
  const [voiceFolded, setVoiceFolded] = useState(false)
  const testOn = hifz.test && !voiceOn && feat.hifzTest
  const picking = usePick().on
  const [pickBar, setPickBar] = useState(0) // the height of its bar
  // the test and the voice take the taps on the words: they end the picking
  useEffect(() => { if (picking && (hifz.test || voiceOn)) stopPick() }, [picking, hifz.test, voiceOn])
  const testBar = picking ? pickBar + low + 6 : !testOn ? 0 : testFolded ? (vp.w < 800 ? 54 : 0) : slim ? HIFZ_BAR : 66
  // once they are all folded the reader's bars go too, by themselves, and a tap on the page brings everything back.
  // On a touch screen where the bars have rows of their own (a tablet) only the footer fades.
  const floating = player.open || testOn || voiceOn || picking
  const resting = floating && !picking && (!player.open || playerFolded) && (!testOn || testFolded) && (!voiceOn || voiceFolded)
  const mouse = matchMedia('(hover: hover)').matches
  const quiet = resting && !overlay && !mouse
  const hidByRest = useRef(false)
  useEffect(() => {
    if (!resting || (!overlay && !mouse)) return
    let t = 0
    const hide = () => {
      if (mouse && document.querySelector('header:hover, footer:hover')) { t = window.setTimeout(hide, 1000); return }
      hidByRest.current = true
      setBarsHidden(true)
    }
    hide()
    return () => clearTimeout(t)
  }, [resting, overlay, mouse])
  useEffect(() => {
    if (floating || !hidByRest.current) return
    hidByRest.current = false
    if (!overlay) setBarsHidden(false)
  }, [floating, overlay])
  // where the bars float over the page, those a tap brought back go by themselves once the screen is left alone; not while
  // something is open over the page or verses are being picked, when a tap would not bring them back
  const barsUp = overlay && !!route && !barsHidden && !zoomOpen && !navOpen && !findOpen && !picking
  useEffect(() => {
    if (!barsUp) return
    let t = 0
    const wait = () => {
      clearTimeout(t)
      t = window.setTimeout(() => { if (panelOpen()) wait(); else setBarsHidden(true) }, BARS_REST)
    }
    wait()
    const touches = ['pointerdown', 'pointerup', 'touchend', 'wheel', 'keydown', 'focusin'] as const // focusin: a screen reader going over them
    touches.forEach(e => addEventListener(e, wait, { capture: true, passive: true }))
    return () => { clearTimeout(t); touches.forEach(e => removeEventListener(e, wait, true)) }
  }, [barsUp])
  const edge = vp.w < 380 ? 12 : 16 // clear of the screen's round corner, and of the page's last line
  const corner = !overlay ? 14 : barsHidden ? edge : 'calc(7px + var(--sys-bottom, 0px) + var(--gest))'
  const { spread, pageW, pageH, air } = layoutFor(mode, vp.w, vp.h)
  // wide screens: the tafsir stands beside the mushaf, which moves over and keeps its size. With no room for that the
  // tafsir opens over it, as on a phone
  const spare = vp.w - pageW * (spread ? 2 : 1) - 32
  const wide = !!route && vp.w >= 1000 && spare >= DOCK_MIN
  // the player's settings take the same place, one of the two at a time: the last one opened
  const playerSide = wide && player.open && player.sheet && feat.recitation
  const tafsirSide = wide && tafsirState.open && !tafsirState.over && feat.tafsir
  const dock = playerSide || tafsirSide ? Math.min(Math.max(DOCK_MIN, tafsirState.width), spare) : 0
  const mini = player.open && !playerSide // its small bar stands over the footer
  useLayoutEffect(() => { if (playerSide) closeTafsir() }, [playerSide])
  useLayoutEffect(() => { if (tafsirSide && getPlayer().sheet) closeSide() }, [tafsirSide])
  // the tafsir stands on the left, the player's settings on the right
  const dockL = playerSide ? 0 : dock, dockR = playerSide ? dock : 0
  const dockRef = useRef(0), rightRef = useRef(false)
  const tafsirRef = useRef(false)
  useLayoutEffect(() => {
    const was = dockRef.current, right = dock ? playerSide : rightRef.current
    dockRef.current = dock
    rightRef.current = right
    tafsirRef.current = tafsirSide
    document.documentElement.style.setProperty('--dock', `${dockL}px`)
    document.documentElement.style.setProperty('--dock-r', `${dockR}px`)
    if (!was === !dock || matchMedia('(prefers-reduced-motion: reduce)').matches) return // its edge is being dragged
    for (const el of document.querySelectorAll<HTMLElement>('[data-slide]'))
      el.animate([{ transform: `translateX(${(was - dock) * (right ? Number(el.dataset.slide) - 1 : Number(el.dataset.slide))}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2, .8, .2, 1)' })
  }, [dock, dockL, dockR, playerSide, tafsirSide])
  const tight = dock > 0 && spare - dock < 110 // the page arrows stand in the page's own margin
  useQuranCopy()

  useEffect(() => { fetchSurahs().then(setSurahs); fetchJuz().then(setJuz); fetchHizb().then(setHizb) }, [])

  useEffect(() => store.set('mode', savedMode), [savedMode])
  useEffect(() => store.set('zoom', zoom), [zoom])
  useEffect(() => { if (!feat.hifzTest && getHifz().test && getVoice().status === 'off') setTest(false) }, [feat.hifzTest])
  useEffect(() => { if (!feat.recitation && getPlayer().open) { stopRecitation(); openPlayer(false) } }, [feat.recitation])
  useEffect(() => { if (!feat.tafsir) closeTafsir() }, [feat.tafsir])
  useEffect(() => { if (!feat.find) setFindOpen(false) }, [feat.find])
  // other parts of the reader (the verse menu) open the quick-nav panel on a tab
  useEffect(() => {
    const on = (e: Event) => setNavOpen((e as CustomEvent<NavTab>).detail)
    addEventListener('open-navigator', on)
    return () => removeEventListener('open-navigator', on)
  }, [])

  // the opened surah/juz/hizb only decides where reading starts; pages flow across the whole mushaf
  const target = useMemo(() => (route ? makeScope(route.kind, route.id, surahs, juz, hizb) : null), [route, surahs, juz, hizb])
  const scope: Scope | null = useMemo(() => (target
    ? { ...target, start: 1, end: TOTAL_PAGES, first: { s: 1, a: 1 }, last: { s: 114, a: 6 } }
    : null), [target])

  const go = useCallback((p: number, smooth = false, at: { surah?: number; frac?: number; verse?: VerseRef } = {}) => {
    setPage(p)
    setJump(j => ({ page: p, smooth, n: j.n + 1, ...at }))
  }, [])

  // recitation: while "follow" is on in the player, the page keeps up with the verse being recited. Moving away by hand
  // until that verse is off screen switches it off, and the reader is left there; the button, play or skip switch it
  // on again. An open verse menu or modal isn't scrolled away.
  // at / user: when the page was last moved by us, and last touched by the reader
  const follow = useRef<{ at: number; user: number; seek: number; prev: VerseRef | null }>({ at: 0, user: 0, seek: 0, prev: null })
  const reading = useRef(!!route)
  reading.current = !!route
  // the open page or spread: in book view the neighbouring pages lie beside it, and don't count
  const openPages = useRef<number[]>([])
  openPages.current = spread ? [page % 2 === 0 ? page - 1 : page, page % 2 === 0 ? page : page + 1] : [page]
  const recitedWords = (v: VerseRef) => [...document.querySelectorAll<HTMLElement>(`.mushaf-page .q-word[data-v="${v.s}:${Math.max(1, v.a)}"]`)]
    .filter(w => mode === 'scroll' || openPages.current.includes(Number(w.closest<HTMLElement>('[data-pg]')?.dataset.pg)))
  const inSight = (v: VerseRef) => recitedWords(v).some(w => { const r = w.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth })
  // while verses are being picked the page is the reader's: a recitation doesn't turn it under their finger
  const busyElsewhere = () => !reading.current || getPick().on || panelOpen()
  // Put a verse in view. Scrolling: the whole of it, number included, between the top bar and the player; one too long
  // for that starts at the top, and `at` (the word being recited) then leads the way down it. Book: its page.
  const bring = (verse: VerseRef, at?: HTMLElement, always = false) => { // always: whether or not the player follows
    const fw = follow.current, v = { s: verse.s, a: Math.max(1, verse.a) } // the basmala before a surah: its first verse
    const words = recitedWords(v)
    const shown = words.filter(w => w.getBoundingClientRect().width > 0)
    if (shown.length && mode === 'scroll') {
      let box = shown[0].parentElement
      while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
      if (!box) return
      const parts = [...shown, ...document.querySelectorAll<HTMLElement>(`.mushaf-page [data-mark="${v.s}:${v.a}"]`)].map(w => w.getBoundingClientRect())
      const top = Math.min(...parts.map(r => r.top)), bottom = Math.max(...parts.map(r => r.bottom))
      // above the bar at the bottom, which grows with what it has to say
      const bar = document.querySelector('[data-voice-bar]')?.getBoundingClientRect().top ?? innerHeight
      const lo = HEADER + 12, hi = Math.max(lo + 80, Math.min(innerHeight - 110, bar - 14)), room = hi - lo
      if (bottom - top <= room) {
        if (top >= lo && bottom <= hi) return
        fw.at = Date.now()
        // a third of the spare room above it, so the end of the verse before stays readable
        box.scrollBy({ top: top - lo - (room - (bottom - top)) / 3, behavior: 'smooth' })
        return
      }
      const r = (at ?? shown[0]).getBoundingClientRect()
      if (r.top >= lo && r.bottom <= hi - room * (at ? 0.15 : 0.5)) return
      fw.at = Date.now()
      box.scrollBy({ top: r.top - lo - room * 0.12, behavior: 'smooth' })
      return
    }
    if (shown.some(w => { const r = w.getBoundingClientRect(); return r.left < innerWidth && r.right > 0 && r.top < innerHeight && r.bottom > 0 })) return
    fw.at = Date.now()
    const seek = getPlayer().seek
    versePage(v).then(p => {
      const now = getPlayer()
      if ((!now.follow && !always) || now.seek !== seek || busyElsewhere()) return
      fw.at = Date.now()
      go(p, true, { verse: v })
    }).catch(() => {})
  }
  useEffect(() => {
    const v = player.cur, fw = follow.current
    const asked = player.seek !== fw.seek, prev = fw.prev
    fw.seek = player.seek
    fw.prev = v
    if (!v || !getPlayer().follow || busyElsewhere()) return
    // the verse changed while the reader was still moving away from the last one
    if (!asked && prev && fw.user > fw.at && !inSight(prev) && !inSight(v)) { setFollow(false); return }
    if (asked || Date.now() - fw.at > 1000) bring(v) // else it was already brought in, just before it started
  }, [player.cur, player.seek, go, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  // in between: bring the next verse in just before it starts, and keep to the place inside a long one (the word is
  // known for some reciters, else judged from how far the verse's audio is)
  useEffect(() => {
    if (!player.playing || !player.follow) return
    const t = setInterval(() => {
      const p = getPlayer(), part = verseProgress(), fw = follow.current, next = upcoming()
      if (next && next.v.a > 0 && next.left < 6) versePage(next.v).catch(() => {})
      if (!p.cur || part === null || busyElsewhere() || Date.now() - fw.at < 1000) return
      if (fw.user > fw.at && (Date.now() - fw.user < 4000 || !inSight(p.cur))) return // the reader is moving it
      if (next && (next.v.s !== p.cur.s || next.v.a !== p.cur.a) && next.left < (mode === 'scroll' ? 0.8 : 0.3)) { bring(next.v); return }
      if (mode !== 'scroll' || p.cur.a < 1) return
      const words = recitedWords(p.cur)
      bring(p.cur, words.find(w => Number(w.dataset.p) === p.curWord) ?? words[Math.min(words.length - 1, Math.floor(part * words.length))])
    }, 100)
    return () => clearInterval(t)
  }, [player.playing, player.follow, mode, go]) // eslint-disable-line react-hooks/exhaustive-deps
  // reciting by voice: the page keeps to the word that is due, unless the reader has just moved it
  const due = voice.wrong?.at ?? voice.next
  useEffect(() => {
    if (!due || !reading.current) return
    const t = setTimeout(() => {
      if (Date.now() - follow.current.user < 3000 && inSight(due)) return
      bring(due, recitedWords(due).find(w => Number(w.dataset.p) === due.p), true)
    }, 80)
    return () => clearTimeout(t)
  }, [due?.s, due?.a, due?.p, mode, go]) // eslint-disable-line react-hooks/exhaustive-deps
  // the microphone never stays open once the reader is left, or a recitation is played
  useEffect(() => { if (!route && voice.status !== 'off') stopVoice() }, [route, voice.status])
  useEffect(() => { if (player.playing && voiceOn) stopVoice() }, [player.playing, voiceOn])
  useEffect(() => {
    if (!(player.open && player.follow) && !voiceOn) return
    const fw = follow.current
    let t = 0
    const look = () => {
      clearTimeout(t)
      t = window.setTimeout(() => {
        const v = getPlayer().cur
        if (!v || fw.user <= fw.at || busyElsewhere()) return
        if (!inSight(v)) setFollow(false)
      }, 350) // once the movement has settled
    }
    const touched = () => { fw.user = Date.now(); look() }
    const inputs = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
    inputs.forEach(e => addEventListener(e, touched, { capture: true, passive: true }))
    addEventListener('scroll', look, true)
    look() // the page was just changed
    return () => { clearTimeout(t); inputs.forEach(e => removeEventListener(e, touched, true)); removeEventListener('scroll', look, true) }
  }, [player.open, player.follow, page, route, mode, voiceOn])

  // opened without a page → start of the chosen surah/juz/hizb
  useEffect(() => {
    if (target && (page < 1 || page > TOTAL_PAGES)) go(target.start, false, { surah: target.kind === 'surah' ? target.id : undefined })
  }, [target, page, go])

  // which surah/juz/hizb the reader is in now (follows the visible page)
  const viewPage = spread ? Math.min(TOTAL_PAGES, (page % 2 === 0 ? page - 1 : page) + 1) : page
  // several surahs may begin on what is shown: the one that was opened stays the current one there, or "previous" would
  // open it and find itself at the last of them again
  const opened = route?.kind === 'surah' ? surahs[route.id - 1]?.startPage ?? 0 : 0
  const currentId = !route ? 0
    : route.kind === 'surah' ? (opened <= viewPage && opened > viewPage - (spread ? 2 : 1) ? route.id : surahAtPage(surahs, viewPage)?.id ?? route.id)
    : [...(route.kind === 'juz' ? juz : hizb)].reverse().find(d => d.startPage <= viewPage)?.number ?? route.id

  useEffect(() => {
    if (!route || page < 1 || page > TOTAL_PAGES) return
    const l = { kind: route.kind, id: currentId, page, frac: posRef.current?.page === page ? posRef.current.frac : undefined }
    store.set('last', l)
    setLast(l)
    replaceUrl(`#/${route.kind}/${currentId}/${page}`)
  }, [page, route, currentId])

  // Record the page, or the two that show side by side, in the daily wird once the reader stays there briefly
  useEffect(() => {
    if (!route || page < 1 || page > TOTAL_PAGES) return
    const first = spread && page % 2 === 0 ? page - 1 : page
    const t = setTimeout(() => { recordPageRead(first); if (spread) recordPageRead(first + 1) }, 3000)
    return () => clearTimeout(t)
  }, [route, page, spread])

  useEffect(() => {
    const change = () => {
      const r = resolveRoute()
      setSearching(isSearchHash())
      setSimilar(isSimilarHash())
      setHifzPage(isHifzHash())
      setRecitePage(isReciteHash())
      setContestPage(isContestHash())
      setFeatures(isFeaturesHash())
      setDownloads(isDownloadsHash())
      setPrayerPage(isPrayerHash())
      setUsulPage(isUsulHash())
      setAdmin(isAdminHash())
      setRoute(r)
      if (!r) setBarsHidden(isOverlay(window.innerWidth, window.innerHeight)) // as the page is to open again
      const v = r?.v ? { s: r.id, a: r.v } : null
      setHl(v)
      if (r) go(r.page ?? 0, false, { frac: r.y, verse: v ?? undefined })
    }
    arrive.current = change
    // Between the mushaf and the pages outside it the new one comes up softly; from one of those to another only what
    // is under the bar changes (Site.tsx). Not a view transition: taking its pictures of the two screens held the
    // phone for longer than drawing them.
    const on = () => {
      const was = !!document.querySelector('[data-site]:not([data-unseen] *)')
      if (was === !resolveRoute()) return change()
      flushSync(change)
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.getElementById('root')?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [go])

  const open = (kind: ScopeKind, id: number, p?: number, frac?: number) => {
    setBarsHidden(overlay)
    location.hash = `#/${kind}/${id}${p ? `/${p}` : ''}${p && frac != null ? `?y=${frac.toFixed(4)}` : ''}`
  }
  const openMark = (b: Mark) => {
    setMarkFrom(b.page)
    open(b.id ? b.kind : 'surah', b.id || (surahAtPage(surahs, b.page)?.id ?? 1), b.page, b.frac)
  }
  // from the side menu: the page it opens and the menu's closing are drawn once together, not one after the other
  const goHome = () => {
    setMarkFrom(0)
    // remember the exact scroll spot for "continue reading"
    if (route && posRef.current) { const l = { kind: route.kind, id: currentId, ...posRef.current }; store.set('last', l); setLast(l) }
    location.hash = '#/home'
    arrive.current()
  }
  const toggleTheme = toggleBase
  const switchMode = (m: Mode) => { if (m === mode) return; setMode(m); setJump(j => ({ page, smooth: false, n: j.n + 1 })) }

  const unitOf = (p: number) => (spread ? Math.floor((p - 1) / 2) : p - 1)
  const step = spread ? 2 : 1
  const atStart = !scope || unitOf(page) <= unitOf(scope.start)
  const onLast = !scope || unitOf(page) >= unitOf(scope.end) // after it comes al-Fatiha again (Book.tsx, ScrollView.tsx)
  const next = useCallback(() => { if (scope) { hapticTick(); go(onLast ? scope.start : Math.min(scope.end, page + step), true) } }, [onLast, scope, go, page, step])
  const prev = useCallback(() => { if (!atStart && scope) { hapticTick(); go(Math.max(scope.start, page - step), true) } }, [atStart, scope, go, page, step])

  // the book with a mouse wheel or two fingers on a trackpad: one move turns one page, however long it goes on by itself.
  // Large text scrolls inside its page first, and turns it only with a new move from its end.
  const main = useRef<HTMLElement>(null)
  usePinch(main, canPinch && !!route, zoom, textZoom, (z, on) => { setSize(z); setPinched(p => ({ z: on ? z : p?.z ?? textZoom, far: p?.on ? p.far : textZoom, on })) }, () => { tapRef.current = null })
  const turn = useRef({ next, prev })
  useEffect(() => { turn.current = { next, prev } }, [next, prev])
  const wheels = !!route && mode === 'book'
  useEffect(() => {
    const el = main.current
    if (!el || !wheels) return
    let last = 0, sum = 0, done = false, turned = 0
    const on = (e: WheelEvent) => {
      if (e.ctrlKey || panelOpen()) return
      const across = Math.abs(e.deltaX) > Math.abs(e.deltaY)
      const d = across ? -e.deltaX : e.deltaY // the next page lies to the left
      const now = e.timeStamp
      if (now - last > 180) { sum = 0; done = false }
      last = now
      const inner = across ? null : (e.target as Element).closest('.scroll-inner')
      if (inner && (d > 0 ? inner.scrollTop + inner.clientHeight < inner.scrollHeight - 2 : inner.scrollTop > 1)) { done = true; return }
      e.preventDefault()
      sum += d
      const notch = e.deltaMode !== 0 || Math.abs(d) >= 90 // a mouse wheel: each notch counts, but not faster than a page turns
      if (inner ? done : done && !(notch && now - turned > 380)) return
      if (!notch && Math.abs(sum) < 36) return
      done = true
      turned = now
      if (d > 0) turn.current.next()
      else turn.current.prev()
    }
    el.addEventListener('wheel', on, { passive: false })
    return () => el.removeEventListener('wheel', on)
  }, [wheels])

  const onMainPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) { tapRef.current = null; return }
    if (zoomOpen || navOpen || findOpen || (tafsirState.open && !dock) || panelOpen()) {
      tapRef.current = null
      return
    }
    tapRef.current = { x: e.clientX, y: e.clientY, t: Date.now() }
  }
  const onMainClick = (e: React.MouseEvent) => {
    const tap = tapRef.current
    tapRef.current = null
    if (!tap || e.defaultPrevented) return
    if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8 || Date.now() - tap.t > 400) return
    if (document.querySelector('.book.turning')) return
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && sel.toString().trim()) return
    const el = e.target as Element
    if (el.closest('button, a, input, textarea, select, [role="button"], .rail, [data-mark]')) return
    if (el.closest('.q-word[data-p]') && (getHifz().test || getFeatures().wordAudio)) return
    if (el.closest('.q-gharib, .q-gharib-v4, .q-qiraa')) return // it opens its card
    setBarsHidden(h => !h)
  }

  useEffect(() => {
    if (!route) return
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && getFeatures().find) { e.preventDefault(); setBarsHidden(false); setFindOpen(true); return } // our search, not the browser's
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) return
      if (panelOpen()) return // note editor / quick-nav panel / verse menu handle their own keys
      if (e.key === 'Escape' && getPick().on) { stopPick(); return }
      if (e.key === ' ' ? el.closest('aside button, .pick-bar button') || pressedByKey(el) : e.key.startsWith('Arrow') && el.closest('[role="slider"]')) return // theirs, in the panel beside the page
      if (getHifz().test && e.key === ' ') { e.preventDefault(); revealNext(); return }
      if (e.key === 'ArrowLeft' || (mode === 'book' && (e.key === 'PageDown' || e.key === ' '))) { e.preventDefault(); next() }
      if (e.key === 'ArrowRight' || (mode === 'book' && e.key === 'PageUp')) { e.preventDefault(); prev() }
      if (e.key === 'Escape') {
        // one layer at a time, and never out of the mushaf
        if (findOpen) setFindOpen(false)
        else if (document.querySelector('aside .pick')) return // the list in the panel goes back by itself
        else if (dockRef.current) { if (tafsirRef.current) closeTafsir(); else closeSide() }
        else if (barsHidden) setBarsHidden(false)
      }
    }
    // capture: runs while an open dialog is still in the page; after it, Esc would close the dialog and also leave the reader
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [next, prev, route, mode, findOpen, barsHidden])

  // tap a word → hear it recited (skipped when the click ends a text selection or a page drag)
  useEffect(() => {
    // the verse a word / marker belongs to, plus the page it is on
    const target = (el: HTMLElement) => {
      const [s, a] = (el.dataset.v ?? el.dataset.mark ?? '').split(':').map(Number)
      const page = Number((el.closest('[data-pg]') as HTMLElement | null)?.dataset.pg)
      return s && a && page ? { s, a, page } : null
    }
    // touch: browsers may hand a tap on a small verse number to a word beside it; go by where the finger landed
    let touch: { x: number; y: number } | null = null
    let from = { x: 0, y: 0 } // where the press began: a drag is no tap
    const markNear = (e: MouseEvent) => {
      const at = touch, page = (e.target as Element).closest?.('.mushaf-page')
      touch = null
      if (!at || !page) return null
      return [...page.querySelectorAll<HTMLElement>('[data-mark]')].find(m => {
        const r = m.getBoundingClientRect(), pad = 5
        return at.x >= r.left - pad && at.x <= r.right + pad && at.y >= r.top - pad && at.y <= r.bottom + pad
      }) ?? null
    }
    let pressed = false // a long-press just opened a note: swallow the click that follows
    let resumeAfter = false // a word interrupted the recitation
    const on = (e: MouseEvent) => {
      if (pressed) { pressed = false; e.preventDefault(); return }
      if (e.button !== 0 || e.defaultPrevented) return
      let mark = (e.target as Element).closest?.('[data-mark]') as HTMLElement | null
      if (!mark && (mark = markNear(e))) e.preventDefault()
      if (getPick().on) { // picking verses to colour: a tap on one is for that alone
        if (!(e.target as Element).closest?.('.mushaf-page')) return // a bar over the page, not the verse behind it
        // what is drawn under the finger comes first: the room around a number reaches over the next verse's first word
        const under = document.elementsFromPoint(e.clientX, e.clientY).filter((x): x is HTMLElement => x.matches('.q-word[data-v], [data-mark]'))
        const el = under.find(x => { const r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right }) ?? mark ?? under[0]
        const t = el && target(el)
        if (!t) return
        e.preventDefault()
        if (!document.querySelector('.book.turning') && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= 10) extendPick(t)
        return
      }
      // the room a verse number takes around it for the finger reaches over a short word beside it: a coloured word
      // pressed clear of the number itself is the one that was meant
      let under: HTMLElement | null = null
      if (mark) {
        const r = mark.getBoundingClientRect()
        if (e.clientX < r.left - 6 || e.clientX > r.right + 6) under = document.elementsFromPoint(e.clientX, e.clientY).find((x): x is HTMLElement => x.matches('.q-gharib, .q-gharib-v4')) ?? null
        if (under) mark = null
      }
      if (mark) { const t = target(mark); if (t && tafsirRef.current) setTafsirVerse(t.s, t.a) /* the tafsir is open beside the page: it moves to this verse */; else if (!verseMenuOn(getFeatures())) setNavOpen('features') /* nothing to offer yet: show the switches */; else if (t) { const r = mark.getBoundingClientRect(); openVerseMenu({ ...t, x: r.left + r.width / 2, y: r.top + r.height / 2 }) } return }
      const el = under ?? (e.target as Element).closest?.('.q-word[data-p]') as HTMLElement | null
      if (!el || document.querySelector('.book.turning')) return
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.toString().trim()) return
      const [s, a] = (el.dataset.v ?? '').split(':').map(Number)
      const p = Number(el.dataset.p)
      if (!(s && a && p)) return
      if (getHifz().test) { // memorization test: uncover a hidden word, or mark a visible one
        if (el.classList.contains('q-hidden')) reveal([`${s}:${a}:${p}`])
        else if (getVoice().status === 'off') { const t = target(el); if (t) cycleMark({ s, a, p, page: t.page, t: el.dataset.w ?? '' }) }
        return
      }
      const say = () => {
        // a recitation in progress pauses for the tapped word, then carries on
        if (getPlayer().playing) { resumeAfter = true; pauseRecitation() }
        return playWord(s, a, p, el, () => { if (resumeAfter) { resumeAfter = false; resumeRecitation() } })
      }
      // a coloured word is there for its meaning; it is heard, and its readings open, from the card
      if (getFeatures().gharib && openWordTip(el, say)) return
      // a word with readings opens them without saying it: the word recordings are Hafs only, so playing one
      // beside the other readings would pass Hafs off as theirs; each reading plays its own riwayah in the modal
      if (getFeatures().qiraat && el.classList.contains('q-qiraa')) {
        const t = target(el)
        if (t) openQiraat({ ...t, p })
        return
      }
      if (!getFeatures().wordAudio) return
      say().then(() => { if (document.querySelector(`.q-word[data-v="${s}:${a}"][data-p="${p + 1}"]`)) preload(s, a, p + 1) }) // likely tapped next
    }
    // hovering a word (or putting a finger on it) fetches its recording so the tap plays sooner
    const hover = (e: PointerEvent) => {
      if (!getFeatures().wordAudio || getHifz().test || getPick().on) return
      const el = (e.target as Element).closest?.('.q-word[data-p]') as HTMLElement | null
      if (!el) return
      const [s, a] = (el.dataset.v ?? '').split(':').map(Number)
      if (s && a) preload(s, a, Number(el.dataset.p))
    }
    // the verse's options next to an element (word, marker or selection box)
    const menuAt = (el: HTMLElement, r: DOMRect = el.getBoundingClientRect()) => {
      const t = target(el)
      if (t && !getHifz().test && verseMenuOn(getFeatures())) openVerseMenu({ ...t, x: r.left + r.width / 2, y: r.top + r.height / 2 })
    }
    // right-click a word, verse marker, or gap between words on a verse line → the verse's options
    const menu = (e: MouseEvent) => {
      if (getPick().on) return
      const base = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null
      let el = base?.closest?.('.q-word[data-v], [data-mark]') as HTMLElement | null
      if (!el) {
        const line = base?.closest?.('.q-line') ?? base?.closest?.('.mushaf-page')
        if (line) {
          let best: HTMLElement | null = null
          let bestDist = Infinity
          for (const w of line.querySelectorAll<HTMLElement>('.q-word[data-v], [data-mark]')) {
            const r = w.getBoundingClientRect()
            const dx = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0
            const dy = e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0
            const d = Math.hypot(dx, dy)
            if (d < bestDist) { bestDist = d; best = w }
          }
          if (best && bestDist <= 36) el = best
        }
      }
      if (!el || !target(el) || getHifz().test || !verseMenuOn(getFeatures()) || window.getSelection()?.toString().trim()) return // keep the native menu for copying a selection
      e.preventDefault()
      menuAt(el)
    }
    // selecting part of a verse (mouse drag, or the phone's selection handles) → that verse's options
    let selTimer = 0
    const selected = () => {
      clearTimeout(selTimer)
      selTimer = window.setTimeout(() => {
        const sel = window.getSelection()
        if (getPick().on || !sel || sel.isCollapsed || !sel.toString().trim() || document.querySelector('.verse-menu')) return
        const node = sel.anchorNode
        const el = (node instanceof Element ? node : node?.parentElement)?.closest?.('.q-word[data-v]') as HTMLElement | null
          ?? [...document.querySelectorAll<HTMLElement>('.mushaf-page .q-word[data-v]')].find(w => sel.containsNode(w, true)) ?? null
        if (el) menuAt(el, sel.getRangeAt(0).getBoundingClientRect())
      }, 450)
    }
    // touch: long-press a word → note (iOS has no contextmenu event)
    let timer = 0, start: { x: number; y: number } | null = null
    const down = (e: PointerEvent) => {
      from = { x: e.clientX, y: e.clientY }
      touch = e.pointerType === 'mouse' ? null : from
      up() // a second finger: they are sizing the text, not holding a word
      if (!e.isPrimary || e.pointerType === 'mouse' || getPick().on || getHifz().test) return // the hifz test has no menu to open
      const el = (e.target as Element).closest?.('.q-word[data-v]') as HTMLElement | null
      if (!el) return
      start = { x: e.clientX, y: e.clientY }
      timer = window.setTimeout(() => { if (target(el)) { pressed = true; menuAt(el) } }, 550)
    }
    const move = (e: PointerEvent) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) { clearTimeout(timer); start = null } }
    const up = () => { clearTimeout(timer); start = null }
    document.addEventListener('click', on, true)
    document.addEventListener('pointerover', hover)
    document.addEventListener('contextmenu', menu, true)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    document.addEventListener('selectionchange', selected)
    return () => {
      clearTimeout(selTimer); document.removeEventListener('selectionchange', selected)
      document.removeEventListener('click', on, true); document.removeEventListener('pointerover', hover)
      document.removeEventListener('contextmenu', menu, true); document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up)
    }
  }, [])

  const closeNav = useCallback(() => setNavOpen(false), [])
  // header tafsir: the panel opens on the first verse on screen
  const wordsHere = () => [...document.querySelectorAll<HTMLElement>('.mushaf-page .q-word[data-v]')].filter(w => { if (w.closest('.book [aria-hidden]')) return false; const r = w.getBoundingClientRect(); return r.width > 0 && r.top > HEADER && r.top < innerHeight - FOOTER })
  const openTafsirHere = () => {
    const [s, a] = (wordsHere()[0]?.dataset.v ?? `${curSurahId()}:1`).split(':').map(Number)
    openTafsir(s, a)
  }
  const curSurahId = () => surahAtPage(surahs, page)?.id ?? 1
  const closeDisplay = useCallback(() => setZoomOpen(false), [])
  const saveMarks = (nb: Mark[]) => { setBookmarks(nb); store.set('bookmarks', nb) }
  const unseen = useRehearsal(!!route && !!scope && !navOpen && !zoomOpen && !player.open && !voiceOn, 4)
  useWakeLock(contestPage || !!route && !admin && !downloads && !prayerPage && !usulPage && !features && !hifzPage && !recitePage && !similar && !searching)

  if (admin) return <Admin />
  // every page outside the reader stands in the same frame: only what is in it changes
  const inSite = (at: string, el: React.ReactNode) => <Site page={at} theme={theme} onToggleTheme={toggleTheme}>{el}</Site>
  const off = (id: Parameters<typeof FeatureOff>[0]['id'], name: string) => inSite(id, <FeatureOff id={id} name={name} />)
  if (downloads && !feat.downloads) return off('downloads', 'التنزيلات')
  if (hifzPage && !feat.hifzPage) return off('hifzPage', 'الحفظ والمراجعة')
  if (recitePage && !feat.recite) return off('recite', 'تسميع الآيات')
  if (contestPage && !feat.contest) return off('contest', 'مسابقة التسميع')
  if (prayerPage && !feat.prayer) return off('prayer', 'الصلاة والقبلة')
  if (similar && !feat.similar) return off('similar', 'المتشابهات')
  if (searching && !feat.search) return off('search', 'البحث')
  if (downloads)
    return inSite('downloads', <Downloads surahs={surahs} juz={juz} hizb={hizb} />)
  if (usulPage && !feat.qiraat) return off('qiraat', 'القراء العشرة')
  if (usulPage)
    return inSite('qiraat', <Readers onBackToMushaf={() => { location.hash = `#/surah/${surahAtPage(surahs, page)?.id ?? 1}/${page}` }} />)
  if (features)
    return inSite('features', <Features />)
  if (hifzPage)
    return inSite('hifzPage', <Hifz surahs={surahs} juz={juz}
      onOpenPage={(p, test) => { setTest(test && feat.hifzTest); location.hash = `#/surah/${surahAtPage(surahs, p)?.id ?? 1}/${p}` }}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />)

  if (recitePage)
    return inSite('recite', <Recite surahs={surahs} juz={juz} hizb={hizb}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />)

  if (contestPage) return inSite('contest', <Contest />)

  if (prayerPage) return inSite('prayer', <Prayer />)

  if (similar)
    return inSite('similar', <Similar surahs={surahs}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />)

  if (searching)
    return inSite('search', <Search surahs={surahs} juz={juz} hizb={hizb}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />)

  const home = () => inSite('home', <Home surahs={surahs} juz={juz} hizb={hizb} bookmarks={feat.bookmark ? bookmarks : []} showMarks={feat.bookmark} canSearch={feat.search} last={last} onOpen={(...a) => { setMarkFrom(0); open(...a) }} onOpenMark={openMark} onSearch={q => { location.hash = `#/search?tab=words${q ? `&q=${encodeURIComponent(q)}` : ''}` }}
      onOpenVerse={(s, a, p) => { setMarkFrom(0); location.hash = `#/surah/${s}/${p}?v=${a}` }} onRemoveBookmark={p => saveMarks(bookmarks.filter(b => b.page !== p))} />)
  if (!route) return home()

  const ready = !!scope && page >= 1 && page <= TOTAL_PAGES
  const displayPage = spread ? (page % 2 === 0 ? page - 1 : page) : page
  const curSurah = route.kind === 'surah' ? surahs[currentId - 1] : surahAtPage(surahs, viewPage)
  const curJuz = [...juz].reverse().find(j => j.startPage <= displayPage)
  const onScreen = (p: number) => p === displayPage || (spread && p === displayPage + 1)
  const marked = bookmarks.some(b => onScreen(b.page))
  const addMark = (m: Mark, keep: boolean) => saveMarks([...(keep ? bookmarks : []), m].sort((a, b) => a.page - b.page))
  // the mark reading started from moves to this page, or stays and this page gets a mark of its own
  const markFromHere = (m: Mark, how: 'move' | 'new') => {
    const from = getMarkFrom()
    saveMarks([...bookmarks.filter(b => how === 'new' || b.page !== from), m].sort((a, b) => a.page - b.page))
    setMarkFrom(m.page)
  }
  const toggleMark = () => {
    hapticConfirm()
    if (marked) return saveMarks(bookmarks.filter(b => !onScreen(b.page)))
    // in scroll mode the mark also keeps the exact spot on the page
    const frac = mode === 'scroll' && posRef.current?.page === displayPage ? posRef.current.frac : undefined
    const m: Mark = { page: displayPage, frac, kind: route.kind, id: currentId }
    // ask before the first replacement, and before dropping several saved pages at once
    if (bookmarks.length > 0 && (markMode === null || (markMode === 'one' && bookmarks.length > 1))) return setMarkAsk(m)
    const from = getMarkFrom()
    if (markMode === 'many' && bookmarks.some(b => b.page === from)) {
      if (fromMark === 'ask') return setFromAsk(m)
      return markFromHere(m, fromMark)
    }
    addMark(m, markMode === 'many')
  }

  const label = (kind: ScopeKind, id: number) =>
    kind === 'surah' ? surahs.find(s => s.id === id)?.name ?? '' : `${kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(id)}`
  const kindWord = route.kind === 'surah' ? 'السورة' : route.kind === 'juz' ? 'الجزء' : 'الحزب'
  const hasPrev = currentId > 1
  const hasNext = currentId < MAX[route.kind]

  // what stands on the bars is ink on the page: no frames, no shadows (index.css .ink); is-on = its panel is open
  const iconBtn = 'ink grid shrink-0 place-items-center rounded-full'
  const slimBtn = `${iconBtn} slim-hit size-11`
  const navBtn = `ink group flex items-center rounded-full text-sm disabled:invisible ${slim ? 'slim-hit h-10 min-w-12 max-w-[calc(50%-56px)] gap-1 px-2' : 'h-10 max-w-[calc(50%-64px)] gap-2.5 px-4'}`

  const menu = (tab: NavTab, leaving: boolean) => (
    <Navigator tab={tab} leaving={leaving} tabs={{ marks: feat.marks, notes: feat.notes, bookmark: feat.bookmark }}
      menu={{
        mode, onMode: switchMode, theme, onToggleTheme: toggleTheme,
        hifzTest: hifz.test, onToggleHifzTest: () => setTest(!hifz.test),
        tafsirOpen: tafsirState.open, onOpenTafsir: openTafsirHere,
        playerOpen: player.open, onTogglePlayer: () => openPlayer(!player.open),
        onOpenDisplay: () => setZoomOpen(true), onOpenThemes: () => setThemesOpen(true), onHome: goHome,
        onOpenSurahInfo: () => { if (curSurah) openSurahInfo(curSurah.id) },
        onOpenMicroSession: () => setMicroOpen(true),
        onArrive: () => arrive.current(),
        onOpenBackup: () => setBackupOpen(true),
        onVoice: startVoice,
        onWirdDone: showWirdToast,
      }}
      surahs={surahs} juz={juz} hizb={hizb} bookmarks={bookmarks}
      current={{ surah: curSurah?.id, juz: curJuz?.number, hizb: [...hizb].reverse().find(h => h.startPage <= displayPage)?.number }}
      onClose={closeNav}
      onSurah={id => { setNavOpen(false); open('surah', id) }}
      onJuz={n => { setNavOpen(false); open('juz', n) }}
      onHizb={n => { setNavOpen(false); open('hizb', n) }}
      onOpenBookmark={b => { setNavOpen(false); openMark(b) }}
      onRemoveBookmark={p => saveMarks(bookmarks.filter(b => b.page !== p))}
      onVerse={(s, a, p) => { setNavOpen(false); location.hash = `#/surah/${s}/${p}?v=${a}` }} />
  )

  return (
    <div className="flex h-full flex-col" style={{ paddingLeft: dockL, paddingRight: dockR }}>
      <ReaderChrome />
      <header
        data-close={inApp || undefined}
        aria-hidden={barsHidden || undefined}
        inert={barsHidden || undefined}
        className={`relative z-30 grid shrink-0 ${barsHidden ? 'is-away' : ''} bar-page grid-cols-[1fr_auto] items-center gap-1.5 px-2 select-none sm:px-6`} style={{ height: `calc(${HEAD}px + var(--sys-top, 0px))`, paddingTop: 'var(--sys-top, 0px)' }}>
        {slim ? (<>
          <div className="flex items-center gap-1.5">
            <button className={`${slimBtn} ${navOpen ? 'is-on' : ''}`}
              onClick={() => setNavOpen('menu')} aria-haspopup="dialog" aria-expanded={!!navOpen} aria-label="القائمة" title="القائمة">
              <Icon d="M4 6h16M4 12h16M10 18h10" className="size-[22px]" />
            </button>
            {feat.find && (
              <button className={`${slimBtn} ${findOpen ? 'is-on' : ''}`} onClick={() => setFindOpen(o => !o)} aria-label="بحث في المصحف" title="بحث في المصحف">
                <Icon d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5" className="size-[22px]" />
              </button>
            )}
          </div>
          {/* the text size is in the panel the last button opens */}
          <div className="flex items-center gap-1.5">
            <button className={slimBtn} onClick={goHome} aria-label="الصفحة الرئيسية" title="الصفحة الرئيسية">
              <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" className="size-[22px]" />
            </button>
            {feat.bookmark && <PageMarkButton marked={marked} onToggle={toggleMark} className={slimBtn} iconClass="size-[22px]" />}
            <button data-display-toggle onClick={() => setZoomOpen(o => !o)} aria-label="الخط وطبعة المصحف" title="الخط وطبعة المصحف" aria-expanded={zoomOpen}
              className={`${slimBtn} ${zoomOpen ? 'is-on' : ''}`}>
              {feat.display ? <Icon d={DISPLAY_ICON} className="size-[22px]" /> : <span className="text-xl leading-none font-medium">أ<span className="text-[15px]">أ</span></span>}
            </button>
          </div>
        </>) : <>
        <div className="flex items-center gap-1">
          {/* every other reader tool lives in the menu; home, the page mark and search in the mushaf get buttons of their own */}
          <button className={`${iconBtn} size-10 ${navOpen ? 'is-on' : ''}`}
            onClick={() => setNavOpen('menu')} aria-haspopup="dialog" aria-expanded={!!navOpen} aria-label="القائمة" title="القائمة">
            <Icon d="M4 6h16M4 12h16M10 18h10" />
          </button>
          {/* home: wanted on the bar itself, beside the page mark and search (do not move it into the menu) */}
          <button className={`${iconBtn} size-10`} onClick={goHome} aria-label="الصفحة الرئيسية" title="الصفحة الرئيسية">
            <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" />
          </button>
          {feat.bookmark && <PageMarkButton marked={marked} onToggle={toggleMark} className={`${iconBtn} size-10`} />}
          {feat.find && (
            <button className={`${iconBtn} size-10 ${findOpen ? 'is-on' : ''}`}
              onClick={() => setFindOpen(o => !o)} aria-label="بحث في المصحف" title="بحث في المصحف">
              <Icon d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5" />
            </button>
          )}
        </div>

        <div data-slide="1" className="flex items-center gap-1 justify-self-end">
          <button className={`${iconBtn} size-9`} disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(z => stepZoom(z, 0.1))} aria-label="تكبير الخط" title="تكبير الخط">
            <Icon d="M12 6v12M6 12h12" className="size-4" />
          </button>
          <button data-display-toggle className={`ink h-9 min-w-13 rounded-full px-2 text-[15px] tabular-nums ${zoomOpen ? 'is-on' : ''}`} onClick={() => setZoomOpen(o => !o)} aria-expanded={zoomOpen} title="الخط وطبعة المصحف">
            {toArabicDigits(Math.round(zoom * 100))}٪
          </button>
          <button className={`${iconBtn} size-9`} disabled={zoom <= 1} onClick={() => setZoom(z => stepZoom(z, -0.1))} aria-label="تصغير الخط" title="تصغير الخط">
            <Icon d="M6 12h12" className="size-4" />
          </button>
        </div>
        </>}
      </header>

      {/* pages span the full viewport under the header/footer so hiding the bars causes zero layout shift */}
      <main
        ref={main}
        data-under={menuOpen || undefined}
        data-slide=".5"
        onPointerDownCapture={onMainPointerDown}
        onClick={onMainClick}
        data-top={(slim && mode === 'book' && !barsHidden) || undefined} data-low={(slim && mode === 'book' && (!barsHidden || (floating && !resting))) || undefined}
        className={`relative flex flex-1 items-center justify-center ${mode === 'scroll' ? 'overflow-hidden' : 'overflow-x-clip'}`}
        style={{ touchAction: canPinch ? 'pan-x pan-y' : undefined, /* two fingers size the text (pinch.ts), not the whole site */ marginTop: `calc(-${HEAD}px - var(--sys-top, 0px))`, marginBottom: `calc(-${FOOT}px - var(--sys-bottom, 0px))` }}>
        {ready && scope && mode === 'book' && (
          <>
            <button onClick={next} aria-label="الصفحة التالية" tabIndex={barsHidden ? -1 : undefined}
              className={`ink !absolute left-2 z-40 hidden size-14 place-items-center rounded-full md:grid ${tight ? '!left-0 !w-7' : 'lg:left-6'} ${barsHidden ? 'opacity-0 pointer-events-none' : ''}`}>
              <Icon d="M15 6l-6 6 6 6" className="size-6" />
            </button>
            <Book page={page} spread={spread} pageW={pageW} pageH={pageH} air={air} surahs={surahs} scope={scope} zoom={textZoom} farZoom={farZoom} hl={hl} marks={feat.bookmark ? bookmarks.map(b => b.page) : []} onPageChange={setPage} />
            <button onClick={prev} disabled={atStart} aria-label="الصفحة السابقة" tabIndex={barsHidden ? -1 : undefined}
              className={`ink !absolute right-2 z-40 hidden size-14 place-items-center rounded-full md:grid ${tight ? '!right-0 !w-7' : 'lg:right-6'} ${barsHidden ? 'opacity-0 pointer-events-none' : ''}`}>
              <Icon d="M9 6l6 6-6 6" className="size-6" />
            </button>
          </>
        )}
        {ready && scope && mode === 'scroll' && (
          <ScrollView padTop={overlay ? 0 : HEAD} padBottom={overlay ? 0 : FOOT} pageW={pageW} pageH={pageH} air={air} surahs={surahs} scope={scope} zoom={textZoom} farZoom={farZoom} juz={juz} jump={jump} posRef={posRef} hl={hl} onVisible={setPage} pinched={!!pinched}
            auto={feat.autoscroll && !hifz.test && !voiceOn ? `calc(${FOOT + (player.open ? 76 : 10)}px + var(--sys-bottom, 0px) + var(--gest))` : undefined} />
        )}
        <ZoomNote bottom={`calc(${FOOT + (player.open || voiceOn || hifz.test || picking ? 76 : 14)}px + var(--sys-bottom, 0px) + var(--gest))`} />
      </main>

      {/* previous / next surah (or juz / hizb) */}
      <footer
        data-close={inApp || undefined}
        aria-hidden={barsHidden || undefined}
        inert={barsHidden || undefined}
        className={`z-30 flex shrink-0 relative ${barsHidden ? 'is-away' : quiet ? 'opacity-0 pointer-events-none has-[:focus-visible]:opacity-100' : ''} bar-page items-center justify-between px-3 select-none sm:px-8 ${((hifz.test || voiceOn || picking) && vp.w < 1200) || (mini && vp.w < 960) ? '[&>button]:invisible' : ''}`} style={{ height: `calc(${FOOT}px + var(--sys-bottom, 0px))`, paddingBottom: 'calc(var(--sys-bottom, 0px) + var(--gest))', paddingRight: vp.w >= 960 && (player.open || testOn || voiceOn) ? (player.open && testOn ? 144 : 100) : undefined }}>{/* the test/player bar takes the footer on smaller screens */}
        <button className={navBtn} disabled={!hasPrev} onClick={() => open(route.kind, currentId - 1)} aria-label={`${kindWord} ${route.kind === 'surah' ? 'السابقة' : 'السابق'}: ${hasPrev ? label(route.kind, currentId - 1) : ''}`}>
          <Icon d="M9 6l6 6-6 6" className="size-4 shrink-0 max-sm:size-5 text-muted transition group-hover:translate-x-0.5" />
          <span className="flex min-w-0 items-baseline gap-2.5 sm:-translate-y-[5px]">
            {!slim && !(mini && vp.w - dock < 1100) && <span className="shrink-0 text-xs text-muted max-md:hidden">{kindWord} {route.kind === 'surah' ? 'السابقة' : 'السابق'}</span>}
            <span className={`block q-trunc font-quran ${slim ? 'text-[16px] leading-[2]' : 'text-lg leading-[1.8]'}`}>{hasPrev ? label(route.kind, currentId - 1) : ''}</span>
          </span>
        </button>
        {!voiceOn && !hifz.test && !picking && !(mini && vp.w < 960) && (
          <div data-slide=".5" className="absolute inset-x-0 top-0 mx-auto flex w-fit items-center gap-1 max-sm:gap-3" style={{ height: `calc(${FOOT}px - var(--gest))` }}>
            {feat.recitation && !player.open && (
              <button onClick={() => openPlayer()} aria-label="استمع: اختر القارئ ومن أي آية إلى أي آية" title="استمع: اختر القارئ ومن أي آية إلى أي آية" className={`${iconBtn} ink-main size-10 ${slim ? 'slim-hit' : ''}`}>
                <Icon d="M8 5.5v13l10.5-6.5z" className={`${slim ? 'size-[22px]' : 'size-5'} fill-current`} />
              </button>
            )}
            <VoiceButton slim={slim} className={`${iconBtn} size-10 ${slim ? 'slim-hit' : ''}`} />
          </div>
        )}
        <button data-slide="1" className={navBtn} disabled={!hasNext} onClick={() => open(route.kind, currentId + 1)} aria-label={`${kindWord} ${route.kind === 'surah' ? 'التالية' : 'التالي'}: ${hasNext ? label(route.kind, currentId + 1) : ''}`}>
          <span className="flex min-w-0 items-baseline gap-2.5 sm:-translate-y-[5px]">
            {!slim && !(mini && vp.w - dock < 1100) && <span className="shrink-0 text-xs text-muted max-md:hidden">{kindWord} {route.kind === 'surah' ? 'التالية' : 'التالي'}</span>}
            <span className={`block q-trunc font-quran ${slim ? 'text-[16px] leading-[2]' : 'text-lg leading-[1.8]'}`}>{hasNext ? label(route.kind, currentId + 1) : ''}</span>
          </span>
          <Icon d="M15 6l-6 6 6 6" className="size-4 shrink-0 max-sm:size-5 text-muted transition group-hover:-translate-x-0.5" />
        </button>
      </footer>

      {zoomOpen && (
        <DisplaySettings zoom={zoom} setZoom={setZoom} top={HEAD + 4} onClose={closeDisplay} />
      )}
      {themesOpen && <ThemesSheet onClose={() => setThemesOpen(false)} />}
      {navDrawn && menu(navDrawn, !navOpen)}
      {unseen >= 0 && !navDrawn && (
        <div data-unseen inert aria-hidden className="pointer-events-none invisible fixed inset-0 -z-10 [contain:strict]">{unseen === 0 ? <VerseMenuUnseen /> : unseen === 1 ? menu('menu', true) : unseen === 2 ? <ShareVerseModal unseen /> : home()}</div>
      )}
      {findOpen && feat.find && (
        <FindBar surahs={surahs} top={HEAD + 6} inBar={vp.w - dock >= 820 && !overlay} onClose={() => setFindOpen(false)}
          here={mode === 'scroll' && posRef.current ? posRef.current.page : displayPage}
          onGo={o => go(pageOf(o), true, { verse: { s: o.s, a: o.a } })}
          onSurah={x => go(x.startPage, true, { surah: x.id })} />
      )}
      {ready && <VoiceBar surahs={surahs} bottom={low} folds={{ bottom: corner, edge, bare: true }} onFold={setVoiceFolded} barsHidden={barsHidden} />}
      {hifz.test && !voiceOn && feat.hifzTest && ready && (
        <HifzBar bottom={12} folds={{ bottom: corner, edge, bare: player.open && playerFolded }} onFold={setTestFolded} barsHidden={barsHidden} surahs={surahs}
          pages={mode === 'scroll' ? [posRef.current?.page ?? page] : spread ? [displayPage, Math.min(TOTAL_PAGES, displayPage + 1)] : [page]} />
      )}
      {ready && !hifz.test && !voiceOn && !player.open && !picking && verseMenuOn(feat) && <VerseHint bottom={barsHidden ? 12 : FOOT + 10} />}
      <OfflineNotice />
      <WordMeaningTip />
      {ready && <PickBar bottom={`${low}px + var(--gest)`} onHeight={setPickBar} />}
      <VerseMenu busy={voiceOn} count={n => surahs[n - 1]?.versesCount ?? 0} name={n => surahs[n - 1]?.name ?? ''} />
      {tafsirState.open && feat.tafsir && ready && <TafsirPanel surahs={surahs} dock={tafsirSide ? dock : 0} dockMax={spare} onScreen={onScreen} onGo={(vs, va, vp) => go(vp, true, { verse: { s: vs, a: va } })} />}
      {player.open && feat.recitation && ready && <PlayerBar surahs={surahs} juz={juz} side={playerSide ? dock : 0} phone={slim} tafsir={feat.tafsir} barsHidden={barsHidden} onFold={setPlayerFolded} bottom={`calc(${testBar ? `${testBar}px` : `${low}px + var(--gest)`} + var(--sys-bottom, 0px))`}
        folds={picking || (testOn && !testFolded) ? { bottom: `calc(${testBar}px + var(--sys-bottom, 0px))`, away: slim, bare: true } // on a phone it would stand on the text
           : { bottom: corner, edge, slot: testOn ? 1 : 0, bare: !testOn }} />}
      <NoteEditor surahs={surahs} />
      <ShareVerseModal />
      {markAsk && <PageMarkAsk page={markAsk.page} old={bookmarks.map(b => b.page)} onCancel={cancelMark}
        onChoose={m => { addMark(markAsk, m === 'many'); setMarkAsk(null) }} />}
      {fromAsk && <PageMarkFromAsk page={fromAsk.page} from={getMarkFrom()} onCancel={cancelMark}
        onChoose={how => { markFromHere(fromAsk, how); setFromAsk(null) }} />}
      <QiraatModal surahs={surahs} onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />
      {surahs[surahInfo - 1] && <SurahInfoModal surah={surahs[surahInfo - 1]} onClose={closeSurahInfo} />}
      {backupOpen && <BackupSheet onClose={() => setBackupOpen(false)} />}
      {microOpen && <MicroSession surahs={surahs} onClose={() => setMicroOpen(false)} onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />}
      {wirdToast && !navOpen && (
        <div role="status" aria-live="polite"
          style={{ top: `calc(${HEAD + 12}px + var(--sys-top, 0px))` }} // clear of the player and the hint, which sit at the bottom
          className="fade-in fixed right-[var(--dock-r)] left-[var(--dock)] z-[65] mx-auto flex w-fit max-w-[calc(100vw-24px)] items-start gap-3 rounded-2xl border border-accent/45 bg-bg-2/95 px-4 py-3 shadow-2xl">
          <div className="min-w-0 text-right">
            <p className="font-quran text-base leading-[2] text-ink">
              «أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ أَدْوَمُهَا وَإِنْ قَلَّ»
            </p>
            <p className="mt-0.5 text-xs text-muted">رواه البخاري ومسلم · تقبّل الله منك وثبّتك على وِردك</p>
          </div>
          <button onClick={() => setWirdToast(false)} aria-label="إغلاق"
            className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
            <Icon d="M6 6l12 12M18 6L6 18" className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
