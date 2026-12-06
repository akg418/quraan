import { lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Division, ScopeKind, Surah } from './api'
import type { Scope, VerseRef } from './api'
import { HIZB, JUZ, SURAHS, TOTAL_PAGES, fetchHizb, fetchJuz, fetchSurahs, makeScope, surahAtPage, toArabicDigits } from './api'
import Book from './components/Book'
import Home from './components/Home'
const Search = lazy(() => import('./components/Search'))
import { playWord, preload } from './audio'
import Navigator from './components/Navigator'
import NoteEditor from './components/NoteEditor'
import FindBar from './components/FindBar'
const Similar = lazy(() => import('./components/Similar'))
const Hifz = lazy(() => import('./components/Hifz'))
const Recite = lazy(() => import('./components/Recite'))
const Downloads = lazy(() => import('./components/Downloads'))
import Features, { FeatureOff } from './components/Features'
const Admin = lazy(() => import('./components/Admin'))
import { getFeatures, useFeatures, verseMenuOn } from './features'
import { ROTATIONS, rotationSupported, setRotation, useRotation } from './orientation'
import { useWakeLock } from './wakelock'
import OfflineNotice from './components/OfflineNotice'
import HifzBar, { revealNext } from './components/HifzBar'
import { cycleMark, getHifz, reveal, setTest, useHifz } from './hifz'
import PlayerBar from './components/PlayerBar'
import VerseMenu, { VerseHint, openVerseMenu } from './components/VerseMenu'
import TafsirPanel from './components/TafsirPanel'
import { closeTafsir, openTafsir, useTafsir } from './meanings'
import { getPlayer, openPlayer, pauseRecitation, resumeRecitation, setSurahs as setPlayerSurahs, stop as stopRecitation, usePlayer } from './player'
import ScrollView, { type Jump, type Pos } from './components/ScrollView'
import DisplaySettings, { ZOOM_MAX, stepZoom } from './components/DisplaySettings'
import { baseOf, toggleBase, useSettings } from './settings'
import type { NavTab } from './components/Navigator'

const HEADER = 64
const FOOTER = 68
const MAX: Record<ScopeKind, number> = { surah: 114, juz: 30, hizb: 60 }
type Mode = 'book' | 'scroll'
type Route = { kind: ScopeKind; id: number; page?: number; y?: number; v?: number } | null
export type Mark = { page: number; frac?: number; kind: ScopeKind; id: number }

const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch { return d } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } },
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
const isSearchHash = () => location.hash.startsWith('#/search')
const isSimilarHash = () => location.hash.startsWith('#/similar')
const isHifzHash = () => location.hash.startsWith('#/hifz')
const isReciteHash = () => location.hash.startsWith('#/recite')
const isFeaturesHash = () => location.hash.startsWith('#/features')
const isDownloadsHash = () => location.hash.startsWith('#/downloads')
const isAdminHash = () => location.hash.startsWith('#/admin')

function useViewport() {
  const [v, setV] = useState({ w: window.innerWidth, h: window.innerHeight })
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

function layoutFor(mode: Mode, w: number, h: number, barsHidden = false) {
  if (mode === 'scroll') {
    const pageW = Math.floor(Math.min(w - 24, 720))
    return { spread: false, pageW, pageH: Math.floor(pageW / (w < 640 ? 0.6 : 0.68)) }
  }
  const RATIO = 0.66
  const compact = isCompact(w, h)
  const baseAvailH = h - HEADER - FOOTER - 16
  const availH = barsHidden || compact ? h - 16 : baseAvailH // compact: bars overlay, so toggling them never resizes the page
  const spread = compact ? w >= 700 && w / (h - 16) > 1.35 : w >= 1000 && w / baseAvailH > 1.15
  let pageH = availH
  let pageW = pageH * RATIO
  const maxW = spread ? (w - 64) / 2 : w - 20
  if (pageW > maxW) { pageW = maxW; pageH = spread ? pageW / RATIO : Math.min(availH, pageW / 0.52) }
  return { spread, pageW: Math.floor(pageW), pageH: Math.floor(pageH) }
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

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash)
  const [searching, setSearching] = useState(isSearchHash)
  const [similar, setSimilar] = useState(isSimilarHash)
  const [hifzPage, setHifzPage] = useState(isHifzHash)
  const [recitePage, setRecitePage] = useState(isReciteHash)
  const [features, setFeatures] = useState(isFeaturesHash)
  const [downloads, setDownloads] = useState(isDownloadsHash)
  const [admin, setAdmin] = useState(isAdminHash)
  const [hl, setHl] = useState<VerseRef | null>(() => { const r = parseHash(); return r?.v ? { s: r.id, a: r.v } : null })
  const [page, setPage] = useState<number>(() => parseHash()?.page ?? 0)
  const [jump, setJump] = useState<Jump>(() => { const r = parseHash(); return { page: r?.page ?? 0, smooth: false, n: 0, frac: r?.y, verse: r?.v ? { s: r.id, a: r.v } : undefined } })
  const settings = useSettings()
  const theme = baseOf(settings)
  const feat = useFeatures()
  const [savedMode, setMode] = useState<Mode>(() => store.get('mode', 'scroll'))
  // horizontal paging is an optional feature: while it's off the reader scrolls
  const mode: Mode = feat.horizontal ? savedMode : 'scroll'
  const [zoom, setZoom] = useState<number>(() => Math.min(ZOOM_MAX, store.get('zoom', 1)))
  const [zoomOpen, setZoomOpen] = useState(false)
  const [navOpen, setNavOpen] = useState<NavTab | false>(false)
  const [findOpen, setFindOpen] = useState(false)
  const [barsHiddenRaw, setBarsHidden] = useState(() => isCompact(window.innerWidth, window.innerHeight))
  const tapRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const hifz = useHifz()
  const [surahs, setSurahs] = useState<Surah[]>(SURAHS)
  const player = usePlayer()
  useEffect(() => setPlayerSurahs(surahs), [surahs])
  const [juz, setJuz] = useState<Division[]>(JUZ)
  const [hizb, setHizb] = useState<Division[]>(HIZB)
  const [bookmarks, setBookmarks] = useState<Mark[]>(() =>
    store.get<(Mark | number)[]>('bookmarks', []).map(b => (typeof b === 'number' ? { page: b, kind: 'surah', id: 0 } : b)))
  const posRef = useRef<Pos | null>(null)
  const [last, setLast] = useState<{ kind: ScopeKind; id: number; page: number; frac?: number } | null>(() => store.get('last', null))
  const vp = useViewport()
  const tafsirState = useTafsir()
  const [moreOpen, setMoreOpen] = useState(false)
  const barsHidden = barsHiddenRaw && !!route && !zoomOpen && !navOpen && !findOpen && !moreOpen && !hifz.test
  const dock = 0
  const compact = isCompact(vp.w, vp.h)
  // turning the phone on its side hides the bars (a tap brings them back); turning it upright shows them
  useEffect(() => setBarsHidden(compact), [compact])
  const { spread, pageW, pageH } = layoutFor(mode, vp.w - dock, vp.h, barsHidden)
  // scroll view: header/footer stay see-through only when there's room beside the pages for the title and surah buttons
  const roomy = (vp.w - dock - pageW) / 2 >= 170
  const solidBars = compact || (mode === 'scroll' && !roomy)
  useQuranCopy()

  useEffect(() => { fetchSurahs().then(setSurahs); fetchJuz().then(setJuz); fetchHizb().then(setHizb) }, [])

  useEffect(() => store.set('mode', savedMode), [savedMode])
  useEffect(() => store.set('zoom', zoom), [zoom])
  useEffect(() => { if (!feat.hifzTest && getHifz().test) setTest(false) }, [feat.hifzTest])
  useEffect(() => { if (!feat.recitation && getPlayer().open) { stopRecitation(); openPlayer(false) } }, [feat.recitation])
  useEffect(() => { if (!feat.tafsir) closeTafsir() }, [feat.tafsir])
  useEffect(() => { if (!feat.find) setFindOpen(false) }, [feat.find])
  // other parts of the reader (the verse menu) open the quick-nav panel on a tab
  useEffect(() => {
    const on = (e: Event) => setNavOpen((e as CustomEvent<NavTab>).detail)
    addEventListener('open-navigator', on)
    return () => removeEventListener('open-navigator', on)
  }, [])
  const rotation = useRotation()
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!moreOpen) return
    const away = (e: PointerEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [moreOpen])

  // the opened surah/juz/hizb only decides where reading starts; pages flow across the whole mushaf
  const target = useMemo(() => (route ? makeScope(route.kind, route.id, surahs, juz, hizb) : null), [route, surahs, juz, hizb])
  const scope: Scope | null = useMemo(() => (target
    ? { ...target, start: 1, end: TOTAL_PAGES, first: { s: 1, a: 1 }, last: { s: 114, a: 6 } }
    : null), [target])

  const go = useCallback((p: number, smooth = false, at: { surah?: number; frac?: number; verse?: VerseRef } = {}) => {
    setPage(p)
    setJump(j => ({ page: p, smooth, n: j.n + 1, ...at }))
  }, [])

  // recitation: keep the verse being recited on screen (turn the page when it moves on)
  useEffect(() => {
    const v = player.cur
    if (!v || !route) return
    const el = document.querySelector(`.mushaf-page .q-word[data-v="${v.s}:${v.a}"]`)
    if (el) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.top >= 0 && r.bottom <= innerHeight) return }
    const ctl = new AbortController()
    fetch(`/api/verse?s=${v.s}&a=${v.a}`, { signal: ctl.signal }).then(r => r.json()).then(d => d?.verse && go(d.verse.p, true, { verse: v })).catch(() => {})
    return () => ctl.abort()
  }, [player.cur, route, go])

  // opened without a page → start of the chosen surah/juz/hizb
  useEffect(() => {
    if (target && (page < 1 || page > TOTAL_PAGES)) go(target.start, false, { surah: target.kind === 'surah' ? target.id : undefined })
  }, [target, page, go])

  // which surah/juz/hizb the reader is in now (follows the visible page)
  const viewPage = spread ? Math.min(TOTAL_PAGES, (page % 2 === 0 ? page - 1 : page) + 1) : page
  const currentId = !route ? 0
    : route.kind === 'surah' ? surahAtPage(surahs, viewPage)?.id ?? route.id
    : [...(route.kind === 'juz' ? juz : hizb)].reverse().find(d => d.startPage <= viewPage)?.number ?? route.id

  useEffect(() => {
    if (!route || page < 1 || page > TOTAL_PAGES) return
    const l = { kind: route.kind, id: currentId, page, frac: posRef.current?.page === page ? posRef.current.frac : undefined }
    store.set('last', l)
    setLast(l)
    history.replaceState(null, '', `#/${route.kind}/${currentId}/${page}`)
  }, [page, route, currentId])

  useEffect(() => {
    const on = () => {
      const r = parseHash()
      setSearching(isSearchHash())
      setSimilar(isSimilarHash())
      setHifzPage(isHifzHash())
      setRecitePage(isReciteHash())
      setFeatures(isFeaturesHash())
      setDownloads(isDownloadsHash())
      setAdmin(isAdminHash())
      setRoute(r)
      const v = r?.v ? { s: r.id, a: r.v } : null
      setHl(v)
      if (r) go(r.page ?? 0, false, { frac: r.y, verse: v ?? undefined })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [go])

  const open = (kind: ScopeKind, id: number, p?: number, frac?: number) => {
    setBarsHidden(compact)
    location.hash = `#/${kind}/${id}${p ? `/${p}` : ''}${p && frac != null ? `?y=${frac.toFixed(4)}` : ''}`
  }
  const goHome = () => {
    setBarsHidden(false)
    // remember the exact scroll spot for "continue reading"
    if (route && posRef.current) { const l = { kind: route.kind, id: currentId, ...posRef.current }; store.set('last', l); setLast(l) }
    location.hash = '#/'
  }
  const toggleTheme = toggleBase
  const switchMode = (m: Mode) => { if (m === mode) return; setMode(m); setJump(j => ({ page, smooth: false, n: j.n + 1 })) }

  const unitOf = (p: number) => (spread ? Math.floor((p - 1) / 2) : p - 1)
  const step = spread ? 2 : 1
  const atStart = !scope || unitOf(page) <= unitOf(scope.start)
  const atEnd = !scope || unitOf(page) >= unitOf(scope.end)
  const next = useCallback(() => { if (!atEnd && scope) go(Math.min(scope.end, page + step), true) }, [atEnd, scope, go, page, step])
  const prev = useCallback(() => { if (!atStart && scope) go(Math.max(scope.start, page - step), true) }, [atStart, scope, go, page, step])

  const onMainPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) { tapRef.current = null; return }
    if (zoomOpen || navOpen || findOpen || moreOpen || tafsirState.open || document.querySelector('[role="dialog"], [role="menu"], .verse-menu')) {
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
    setBarsHidden(h => !h)
  }

  useEffect(() => {
    if (!route) return
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && getFeatures().find) { e.preventDefault(); setBarsHidden(false); setFindOpen(true); return } // our search, not the browser's
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) return
      if (document.querySelector('[role="dialog"], .verse-menu')) return // note editor / quick-nav panel / verse menu handle their own keys
      if (getHifz().test && e.key === ' ') { e.preventDefault(); revealNext(); return }
      if (e.key === 'ArrowLeft' || (mode === 'book' && (e.key === 'PageDown' || e.key === ' '))) { e.preventDefault(); next() }
      if (e.key === 'ArrowRight' || (mode === 'book' && e.key === 'PageUp')) { e.preventDefault(); prev() }
      if (e.key === 'Escape') {
        if (moreOpen) { setMoreOpen(false); return }
        if (findOpen) { setFindOpen(false); return }
        if (barsHidden) { setBarsHidden(false); return }
        goHome()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [next, prev, route, mode, moreOpen, findOpen, barsHidden])

  // tap a word → hear it recited (skipped when the click ends a text selection or a page drag)
  useEffect(() => {
    // the verse a word / marker belongs to, plus the page it is on
    const target = (el: HTMLElement) => {
      const [s, a] = (el.dataset.v ?? el.dataset.mark ?? '').split(':').map(Number)
      const page = Number((el.closest('[data-pg]') as HTMLElement | null)?.dataset.pg)
      return s && a && page ? { s, a, page } : null
    }
    let pressed = false // a long-press just opened a note: swallow the click that follows
    let resumeAfter = false // a word interrupted the recitation
    const on = (e: MouseEvent) => {
      if (pressed) { pressed = false; e.preventDefault(); return }
      if (e.button !== 0 || e.defaultPrevented) return
      const mark = (e.target as Element).closest?.('[data-mark]') as HTMLElement | null
      if (mark) { const t = target(mark); if (t && verseMenuOn(getFeatures())) { const r = mark.getBoundingClientRect(); openVerseMenu({ ...t, x: r.left + r.width / 2, y: r.top + r.height / 2 }) } return }
      const el = (e.target as Element).closest?.('.q-word[data-p]') as HTMLElement | null
      if (!el || document.querySelector('.book.turning')) return
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.toString().trim()) return
      const [s, a] = (el.dataset.v ?? '').split(':').map(Number)
      const p = Number(el.dataset.p)
      if (!(s && a && p)) return
      if (getHifz().test) { // memorization test: uncover a hidden word, or mark a visible one
        if (el.classList.contains('q-hidden')) reveal([`${s}:${a}:${p}`])
        else { const t = target(el); if (t) cycleMark({ s, a, p, page: t.page, t: el.dataset.w ?? '' }) }
        return
      }
      if (!getFeatures().wordAudio) return
      // a recitation in progress pauses for the tapped word, then carries on
      if (getPlayer().playing) { resumeAfter = true; pauseRecitation() }
      playWord(s, a, p, el, () => { if (resumeAfter) { resumeAfter = false; resumeRecitation() } })
    }
    // hovering a word fetches its recording so the tap plays instantly
    const hover = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !getFeatures().wordAudio) return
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
    // right-click a word → the verse's options
    const menu = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.('.q-word[data-v], [data-mark]') as HTMLElement | null
      if (!el || !target(el) || !verseMenuOn(getFeatures()) || window.getSelection()?.toString().trim()) return // keep the native menu for copying a selection
      e.preventDefault()
      menuAt(el)
    }
    // selecting part of a verse (mouse drag, or the phone's selection handles) → that verse's options
    let selTimer = 0
    const selected = () => {
      clearTimeout(selTimer)
      selTimer = window.setTimeout(() => {
        const sel = window.getSelection()
        if (!sel || sel.isCollapsed || !sel.toString().trim() || document.querySelector('.verse-menu')) return
        const node = sel.anchorNode
        const el = (node instanceof Element ? node : node?.parentElement)?.closest?.('.q-word[data-v]') as HTMLElement | null
          ?? [...document.querySelectorAll<HTMLElement>('.mushaf-page .q-word[data-v]')].find(w => sel.containsNode(w, true)) ?? null
        if (el) menuAt(el, sel.getRangeAt(0).getBoundingClientRect())
      }, 450)
    }
    // touch: long-press a word → note (iOS has no contextmenu event)
    let timer = 0, start: { x: number; y: number } | null = null
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      const el = (e.target as Element).closest?.('.q-word[data-v]') as HTMLElement | null
      if (!el) return
      start = { x: e.clientX, y: e.clientY }
      timer = window.setTimeout(() => { if (target(el)) { pressed = true; menuAt(el) } }, 550)
    }
    const move = (e: PointerEvent) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) { clearTimeout(timer); start = null } }
    const up = () => { clearTimeout(timer); start = null }
    document.addEventListener('click', on, true)
    document.addEventListener('pointerover', hover)
    document.addEventListener('contextmenu', menu)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    document.addEventListener('selectionchange', selected)
    return () => {
      clearTimeout(selTimer); document.removeEventListener('selectionchange', selected)
      document.removeEventListener('click', on, true); document.removeEventListener('pointerover', hover)
      document.removeEventListener('contextmenu', menu); document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up)
    }
  }, [])

  const closeNav = useCallback(() => setNavOpen(false), [])
  // header tafsir: the panel opens on the first verse on screen
  const openTafsirHere = () => {
    const el = [...document.querySelectorAll<HTMLElement>('.mushaf-page .q-word[data-v]')].find(w => { const r = w.getBoundingClientRect(); return r.width > 0 && r.top > HEADER && r.top < innerHeight - FOOTER })
    const [s, a] = (el?.dataset.v ?? `${curSurahId()}:1`).split(':').map(Number)
    openTafsir(s, a)
  }
  const curSurahId = () => surahAtPage(surahs, page)?.id ?? 1
  const closeDisplay = useCallback(() => setZoomOpen(false), [])
  const saveMarks = (nb: Mark[]) => { setBookmarks(nb); store.set('bookmarks', nb) }
  useWakeLock(!!route && !admin && !downloads && !features && !hifzPage && !recitePage && !similar && !searching)

  if (admin) return <Admin />
  const off = (id: Parameters<typeof FeatureOff>[0]['id'], name: string) => <FeatureOff id={id} name={name} theme={theme} onToggleTheme={toggleTheme} />
  if (downloads && !feat.downloads) return off('downloads', 'التنزيلات')
  if (hifzPage && !feat.hifzPage) return off('hifzPage', 'الحفظ والمراجعة')
  if (recitePage && !feat.recite) return off('recite', 'تسميع الآيات')
  if (similar && !feat.similar) return off('similar', 'المتشابهات')
  if (searching && !feat.search) return off('search', 'البحث')
  if (downloads)
    return <Downloads surahs={surahs} juz={juz} hizb={hizb} theme={theme} onToggleTheme={toggleTheme} />
  if (features)
    return <Features theme={theme} onToggleTheme={toggleTheme} />
  if (hifzPage)
    return <Hifz surahs={surahs} juz={juz} theme={theme} onToggleTheme={toggleTheme} onHome={goHome}
      onOpenPage={(p, test) => { setTest(test && feat.hifzTest); location.hash = `#/surah/${surahAtPage(surahs, p)?.id ?? 1}/${p}` }}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />

  if (recitePage)
    return <Recite surahs={surahs} juz={juz} hizb={hizb} theme={theme} onToggleTheme={toggleTheme}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />

  if (similar)
    return <Similar surahs={surahs} theme={theme} onToggleTheme={toggleTheme} onHome={goHome}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />

  if (searching)
    return <Search surahs={surahs} juz={juz} hizb={hizb} theme={theme} onToggleTheme={toggleTheme} onHome={goHome}
      onOpenVerse={(s, a, p) => { location.hash = `#/surah/${s}/${p}?v=${a}` }} />

  if (!route)
    return <Home surahs={surahs} juz={juz} hizb={hizb} bookmarks={feat.bookmark ? bookmarks : []} showMarks={feat.bookmark} canSearch={feat.search} last={last} theme={theme}
      onToggleTheme={toggleTheme} onOpen={open} onSearch={q => { location.hash = `#/search?tab=words${q ? `&q=${encodeURIComponent(q)}` : ''}` }} onRemoveBookmark={p => saveMarks(bookmarks.filter(b => b.page !== p))} />

  const ready = !!scope && page >= 1 && page <= TOTAL_PAGES
  const displayPage = spread ? (page % 2 === 0 ? page - 1 : page) : page
  const curSurah = surahAtPage(surahs, viewPage)
  const curJuz = [...juz].reverse().find(j => j.startPage <= displayPage)
  // in scroll mode the mark keeps the exact scroll spot; in book mode the visible page
  const markPage = mode === 'scroll' && posRef.current ? posRef.current.page : displayPage
  const marked = bookmarks.some(b => b.page === markPage)
  const toggleMark = () => {
    if (marked) return saveMarks(bookmarks.filter(b => b.page !== markPage))
    const frac = mode === 'scroll' && posRef.current ? posRef.current.frac : undefined
    saveMarks([...bookmarks, { page: markPage, frac, kind: route.kind, id: currentId }].sort((a, b) => a.page - b.page))
  }

  const label = (kind: ScopeKind, id: number) =>
    kind === 'surah' ? surahs.find(s => s.id === id)?.name ?? '' : `${kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(id)}`
  const kindWord = route.kind === 'surah' ? 'السورة' : route.kind === 'juz' ? 'الجزء' : 'الحزب'
  const hasPrev = currentId > 1
  const hasNext = currentId < MAX[route.kind]

  const btn = 'grid size-9 sm:size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink active:scale-95'
  // big screens: header tools show a short label under the icon, so it's clear what each one does
  const tool = 'lg:flex lg:h-12 lg:w-auto lg:min-w-11 lg:flex-col lg:items-center lg:justify-center lg:gap-1 lg:rounded-xl lg:px-1.5'
  const seg = (m: Mode) => `flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs transition sm:px-3 ${mode === m ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`
  const navBtn = 'group flex max-w-[48%] items-center gap-2 rounded-full border border-line bg-bg-2/70 px-3 py-2 text-sm transition hover:border-accent/60 hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-0 sm:px-4'

  return (
    <div className="flex h-full flex-col">
      <header
        aria-hidden={barsHidden || undefined}
        inert={barsHidden || undefined}
        className={`relative z-30 grid shrink-0 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none ${barsHidden ? '-translate-y-full opacity-0 pointer-events-none' : ''} ${solidBars ? 'bg-bg/85 backdrop-blur-md' : ''} grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[auto_1fr_auto] items-center gap-1 px-1.5 select-none sm:px-6`} style={{ height: HEADER }}>
        {solidBars && <div className="pointer-events-none absolute inset-x-0 top-full h-10 bg-linear-to-b from-bg/85 to-transparent" />}
        <div className="flex items-center">
          <button className={`${btn} ${tool}`} onClick={goHome} aria-label="الفهرس" title="الفهرس">
            <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" />
          <span className="hidden text-[10px] leading-none lg:block">الفهرس</span>
          </button>
          <button className={`${tool} ${btn} ${navOpen ? 'text-accent' : ''}`} onClick={() => setNavOpen('surah')} aria-label="انتقال سريع" title="انتقال سريع: السور والأجزاء والملاحظات">
            <Icon d="M4 6h16M4 12h16M4 18h10" />
          <span className="hidden text-[10px] leading-none lg:block">السور</span>
          </button>
          {feat.find && <button className={`${tool} ${btn} max-sm:hidden ${findOpen ? 'text-accent' : ''}`} onClick={() => setFindOpen(o => !o)} aria-label="بحث في المصحف" title="بحث في المصحف (Ctrl/⌘+F)">
            <Icon d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5" />
          <span className="hidden text-[10px] leading-none lg:block">بحث</span>
          </button>}
          {feat.hifzTest && <button className={`${tool} ${btn} max-sm:hidden ${hifz.test ? 'text-accent' : ''}`} onClick={() => setTest(!hifz.test)} aria-label="اختبار الحفظ" title="اختبار الحفظ: إخفاء الكلمات وتسميعها">
            <Icon d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1" />
          <span className="hidden text-[10px] leading-none lg:block">تسميع</span>
          </button>}
          {feat.tafsir && <button className={`${tool} ${btn} max-sm:hidden ${tafsirState.open ? 'text-accent' : ''}`} onClick={openTafsirHere} aria-label="التفسير" title="التفسير وأسباب النزول وغريب القرآن">
            <Icon d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" />
          <span className="hidden text-[10px] leading-none lg:block">التفسير</span>
          </button>}
          {feat.recitation && <button className={`${tool} ${btn} max-sm:hidden ${player.open ? 'text-accent' : ''}`} onClick={() => openPlayer(!player.open)} aria-label="الاستماع" title="الاستماع: تلاوة بصوت القرّاء">
            <Icon d="M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z" />
          <span className="hidden text-[10px] leading-none lg:block">استماع</span>
          </button>}
          {feat.bookmark && <button className={`${tool} ${btn} ${marked ? 'text-accent' : ''}`} onClick={toggleMark} aria-label="علامة" title="حفظ علامة">
            <svg viewBox="0 0 24 24" className="size-5" fill={marked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
          <span className="hidden text-[10px] leading-none lg:block">علامة</span>
          </button>}
          {feat.marks && <button className={`${tool} ${btn} max-[359px]:hidden ${navOpen === 'marks' ? 'text-accent' : ''}`} onClick={() => setNavOpen('marks')} aria-label="علاماتي: الفواصل والآيات المميزة" title="علاماتي: الفواصل والآيات المميزة بالألوان">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M9 3h10v16l-5-3.5L9 19z" /><path d="M5 7v14l5-3.5" opacity=".6" /><circle cx="14" cy="8" r="1.6" fill="currentColor" stroke="none" /></svg>
            <span className="hidden text-[10px] leading-none lg:block">علاماتي</span>
          </button>}
          {rotationSupported && (() => {
            const i = ROTATIONS.findIndex(r => r[0] === rotation), [, label, d] = ROTATIONS[i]
            return <button className={`${tool} ${btn} max-sm:hidden ${rotation !== 'auto' ? 'text-accent' : ''}`} onClick={() => setRotation(ROTATIONS[(i + 1) % 3][0])}
              aria-label={`دوران الشاشة: ${label}`} title={`دوران الشاشة: ${label} (دوس للتغيير)`}>
              <Icon d={d} />
              <span className="hidden text-[10px] leading-none lg:block">{rotation === 'auto' ? 'الدوران' : `ثابت ${label}`}</span>
            </button>
          })()}
          {/* phones: the less-used tools fold into a menu so the header fits */}
          <div className="relative sm:hidden" ref={moreRef}>
            <button className={`${btn} ${moreOpen ? 'text-accent' : ''}`} onClick={() => setMoreOpen(o => !o)} aria-label="المزيد" aria-expanded={moreOpen}>
              <Icon d="M5 12h.01M12 12h.01M19 12h.01" className="size-6" />
            </button>
            {moreOpen && (
              <div role="menu" className="fade-in absolute top-11 right-0 z-50 w-56 rounded-2xl border border-line bg-bg-2/97 p-1.5 shadow-2xl backdrop-blur">
                {feat.horizontal && <><div className="px-3 pt-1.5 pb-2">
                  <div className="mb-1.5 text-xs text-muted">طريقة العرض</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {([
                      ['book', 'أفقي', 'M3 6h7v12H3zM14 6h7v12h-7z'],
                      ['scroll', 'رأسي', 'M7 3h10v7H7zM7 14h10v7H7z'],
                    ] as const).map(([m, label, d]) => (
                      <button key={m} onClick={() => { setMoreOpen(false); switchMode(m) }}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs transition ${mode === m ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                        <Icon d={d} className="size-4" />{label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="my-1 h-px bg-line/70" /></>}
                {rotationSupported && <><div className="px-3 pt-1.5 pb-2">
                  <div className="mb-1.5 text-xs text-muted">دوران الشاشة</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ROTATIONS.map(([m, label, d]) => (
                      <button key={m} onClick={() => setRotation(m)} aria-pressed={rotation === m}
                        className={`flex items-center justify-center gap-1 rounded-xl border py-1.5 text-xs transition ${rotation === m ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                        <Icon d={d} className="size-4" />{label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="my-1 h-px bg-line/70" /></>}
                {([
                  feat.find && ['بحث في المصحف', findOpen, () => setFindOpen(o => !o), 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5'],
                  feat.hifzTest && ['اختبار الحفظ', hifz.test, () => setTest(!hifz.test), 'M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1'],
                  feat.tafsir && ['التفسير', tafsirState.open, openTafsirHere, 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5'],
                  feat.marks && ['علاماتي (الفواصل والتمييز)', false, () => setNavOpen('marks'), 'M6 3h12v18l-6-4.5L6 21z'],
                  feat.recitation && ['الاستماع', player.open, () => openPlayer(!player.open), 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z'],
                  [theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن', false, toggleTheme, theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'],
                  ['المميزات (فتح وقفل)', false, () => { location.hash = '#/features' }, 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z'],
                ].filter(Boolean) as [string, boolean, () => void, string][]).map(([label, on, fn, d]) => (
                  <button key={label} role="menuitem" onClick={() => { setMoreOpen(false); fn() }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right text-sm transition hover:bg-accent-soft ${on ? 'text-accent' : ''}`}>
                    <Icon d={d} />{label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={`flex min-w-0 flex-col items-center leading-none md:items-start md:pr-3 ${mode === 'scroll' && roomy ? 'title-halo pointer-events-none absolute top-[calc(100%-6px)] right-6 !items-start pr-1' : ''}`}>{/* scroll mode: the title sits under the icons at the side, clear of the pages */}
          <span className="q-trunc block max-w-full font-quran text-lg leading-[1.5] whitespace-nowrap max-[359px]:text-base sm:text-2xl">{route.kind === 'surah' ? (curSurah ? <><span className="max-[399px]:hidden">سورة </span>{curSurah.name}</> : '') : `${route.kind === 'juz' ? 'الجزء' : 'الحزب'} ${toArabicDigits(currentId)}`}</span>{/* tiny phones: drop the word سورة so the name fits */}
          <span className="max-w-full truncate text-[10px] whitespace-nowrap text-muted sm:text-xs">
            {route.kind === 'surah'
              ? (curJuz ? `الجزء ${toArabicDigits(curJuz.number)}` : '')
              : (curSurah ? `سورة ${curSurah.name}` : '')} – صفحة {toArabicDigits(displayPage || '')}
          </span>
        </div>

        <div className="flex items-center gap-1 justify-self-end">
          {feat.horizontal && <div className="flex rounded-full border border-line bg-bg-2/70 p-0.5 max-sm:hidden">
            <button className={seg('book')} onClick={() => switchMode('book')} title="عرض أفقي (سحب يمين وشمال)">
              <Icon className="size-4" d="M3 6h7v12H3zM14 6h7v12h-7z" />
              <span className="hidden sm:inline">أفقي</span>
            </button>
            <button className={seg('scroll')} onClick={() => switchMode('scroll')} title="عرض رأسي (تمرير فوق وتحت)">
              <Icon className="size-4" d="M7 3h10v7H7zM7 14h10v7H7z" />
              <span className="hidden sm:inline">رأسي</span>
            </button>
          </div>}
          {/* text size: always in sight as a −/+ pill; the middle opens the full display panel */}
          <div className="flex items-center rounded-full border border-accent/40 bg-bg-2/80 max-sm:hidden">
            <button className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink disabled:opacity-30" disabled={zoom <= 1}
              onClick={() => setZoom(z => stepZoom(z, -0.1))} aria-label="تصغير الخط" title="تصغير الخط">
              <span className="font-quran text-sm leading-none">أ−</span>
            </button>
            <button data-display-toggle className={`h-9 min-w-12 px-1 text-xs tabular-nums transition hover:text-accent ${zoomOpen ? 'text-accent' : ''}`} onClick={() => setZoomOpen(o => !o)} title="حجم الخط والألوان والمصحف">
              {toArabicDigits(Math.round(zoom * 100))}٪
            </button>
            <button className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink disabled:opacity-30" disabled={zoom >= ZOOM_MAX}
              onClick={() => setZoom(z => stepZoom(z, 0.1))} aria-label="تكبير الخط" title="تكبير الخط">
              <span className="font-quran text-lg leading-none">أ+</span>
            </button>
          </div>
          {/* phones: one clear labeled button; bigger screens: an icon (with a label on large ones) */}
          <button data-display-toggle onClick={() => setZoomOpen(o => !o)} aria-label="الخط والألوان والمصحف" title="الخط والألوان والمصحف"
            className={`flex h-9 shrink-0 items-center gap-1 rounded-full border border-accent/45 bg-bg-2/80 px-2.5 text-xs transition active:scale-95 sm:hidden ${zoomOpen ? 'bg-accent-soft text-accent' : ''}`}>
            <span className="font-quran text-lg leading-none">أ<span className="text-xs">أ</span></span>الخط
          </button>
          {feat.display && <button data-display-toggle className={`${btn} ${tool} max-sm:hidden ${zoomOpen ? 'text-accent' : ''}`} onClick={() => setZoomOpen(o => !o)} aria-label="العرض: الألوان والمصحف" title="العرض: الألوان والمصحف">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.4-4-8.5-9-8.5z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="14.5" cy="7" r="1" /></svg>
            <span className="hidden text-[10px] leading-none lg:block">العرض</span>
          </button>}
          <button className={`${btn} max-sm:hidden`} onClick={toggleTheme} aria-label="تبديل الوضع">
            {theme === 'dark'
              ? <Icon d="M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              : <Icon d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />}
          </button>
        </div>
      </header>

      {/* pages span the full viewport under the header/footer so hiding the bars causes zero layout shift */}
      <main
        onPointerDownCapture={onMainPointerDown}
        onClick={onMainClick}
        className={`relative flex flex-1 items-center justify-center ${mode === 'scroll' ? 'overflow-hidden' : 'overflow-x-clip'}`}
        style={{ marginTop: -HEADER, marginBottom: -FOOTER, marginLeft: dock }}>
        {ready && scope && mode === 'book' && (
          <>
            <button onClick={next} disabled={atEnd} aria-label="الصفحة التالية" tabIndex={barsHidden ? -1 : undefined}
              className={`absolute left-2 z-40 hidden size-12 place-items-center rounded-full border border-line bg-bg-2/70 text-muted backdrop-blur transition-[color,opacity] duration-200 hover:text-accent disabled:opacity-25 md:grid lg:left-6 ${barsHidden ? 'opacity-0 pointer-events-none' : ''}`}>
              <Icon d="M15 6l-6 6 6 6" className="size-6" />
            </button>
            <Book page={page} spread={spread} pageW={pageW} pageH={pageH} surahs={surahs} scope={scope} zoom={zoom} hl={hl} marks={feat.bookmark ? bookmarks.map(b => b.page) : []} onPageChange={setPage} />
            <button onClick={prev} disabled={atStart} aria-label="الصفحة السابقة" tabIndex={barsHidden ? -1 : undefined}
              className={`absolute right-2 z-40 hidden size-12 place-items-center rounded-full border border-line bg-bg-2/70 text-muted backdrop-blur transition-[color,opacity] duration-200 hover:text-accent disabled:opacity-25 md:grid lg:right-6 ${barsHidden ? 'opacity-0 pointer-events-none' : ''}`}>
              <Icon d="M9 6l6 6-6 6" className="size-6" />
            </button>
          </>
        )}
        {ready && scope && mode === 'scroll' && (
          <ScrollView padTop={compact ? 0 : HEADER} padBottom={compact ? 0 : FOOTER} pageW={pageW} pageH={pageH} surahs={surahs} scope={scope} zoom={zoom} juz={juz} jump={jump} posRef={posRef} hl={hl} onVisible={setPage} />
        )}
      </main>

      {/* previous / next surah (or juz / hizb) */}
      <footer
        aria-hidden={barsHidden || undefined}
        inert={barsHidden || undefined}
        className={`z-30 flex shrink-0 relative transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none ${barsHidden ? 'translate-y-full opacity-0 pointer-events-none' : ''} ${solidBars ? 'bg-bg/85 backdrop-blur-md' : ''} items-center justify-between px-3 select-none sm:px-8 ${(hifz.test && vp.w < 1200) || (player.open && vp.w < 960) ? '[&>button]:invisible' : ''}`} style={{ height: FOOTER }}>{/* the test/player bar takes the footer on smaller screens */}
        {solidBars && <div className="pointer-events-none absolute inset-x-0 bottom-full h-10 bg-linear-to-t from-bg/85 to-transparent" />}
        <button className={navBtn} disabled={!hasPrev} onClick={() => open(route.kind, currentId - 1)}>
          <Icon d="M9 6l6 6-6 6" className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5" />
          <span className="min-w-0 text-right leading-tight">
            <span className="block text-[10px] text-muted">{kindWord} {route.kind === 'surah' ? 'السابقة' : 'السابق'}</span>
            <span className="block q-trunc font-quran text-base">{hasPrev ? label(route.kind, currentId - 1) : ''}</span>
          </span>
        </button>
        <button className={navBtn} disabled={!hasNext} onClick={() => open(route.kind, currentId + 1)}>
          <span className="min-w-0 text-left leading-tight">
            <span className="block text-[10px] text-muted">{kindWord} {route.kind === 'surah' ? 'التالية' : 'التالي'}</span>
            <span className="block q-trunc font-quran text-base">{hasNext ? label(route.kind, currentId + 1) : ''}</span>
          </span>
          <Icon d="M15 6l-6 6 6 6" className="size-4 shrink-0 text-muted transition group-hover:-translate-x-0.5" />
        </button>
      </footer>

      {zoomOpen && (
        <DisplaySettings zoom={zoom} setZoom={setZoom} mode={mode} setMode={switchMode} top={HEADER + 4} onClose={closeDisplay} />
      )}
      {navOpen && (
        <Navigator tab={navOpen} tabs={{ marks: feat.marks, notes: feat.notes }} surahs={surahs} juz={juz} current={{ surah: curSurah?.id, juz: curJuz?.number }} onClose={closeNav}
          onSurah={id => { setNavOpen(false); open('surah', id) }}
          onJuz={n => { setNavOpen(false); open('juz', n) }}
          onVerse={(s, a, p) => { setNavOpen(false); location.hash = `#/surah/${s}/${p}?v=${a}` }} />
      )}
      {findOpen && feat.find && (
        <FindBar surahs={surahs} top={HEADER + 6} onClose={() => setFindOpen(false)}
          here={mode === 'scroll' && posRef.current ? posRef.current.page : displayPage}
          onGo={o => go(o.p, true, { verse: { s: o.s, a: o.a } })} />
      )}
      {hifz.test && feat.hifzTest && ready && (
        <HifzBar bottom={12} surahs={surahs}
          pages={mode === 'scroll' ? [posRef.current?.page ?? page] : spread ? [displayPage, Math.min(TOTAL_PAGES, displayPage + 1)] : [page]} />
      )}
      {ready && !hifz.test && !player.open && verseMenuOn(feat) && <VerseHint bottom={barsHidden ? 12 : FOOTER + 10} />}
      <OfflineNotice />
      <VerseMenu count={n => surahs[n - 1]?.versesCount ?? 0} name={n => surahs[n - 1]?.name ?? ''} />
      {tafsirState.open && feat.tafsir && ready && <TafsirPanel surahs={surahs} onGo={(vs, va, vp) => go(vp, true, { verse: { s: vs, a: va } })} />}
      {player.open && feat.recitation && ready && <PlayerBar surahs={surahs} juz={juz} bottom={hifz.test ? 66 : 12} />}
      <NoteEditor surahs={surahs} />
    </div>
  )
}
