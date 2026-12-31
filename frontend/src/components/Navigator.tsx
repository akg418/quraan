import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Division, ScopeKind, Surah } from '../api'
import { markPage, normalizeArabic, surahAtPage, toArabicDigits } from '../api'
import { IN_APP, REPORT_URL } from '../app'
import { FEATURE_IDS, SWITCHED, setAll, setFeature, useSwitches, type FeatureId } from '../features'
import { hlRanges, useMarks } from '../marks'
import { useNotes } from '../notes'
import { CAN_DOWNLOAD } from '../offline'
import { ROTATIONS, rotationSupported, setRotation, useRotation } from '../orientation'
import { THEMES, isDefaultLook, resetLook, setSettings, useSettings, type ThemeId } from '../settings'
import { keepAwakeSupported, setKeepAwake, useKeepAwake } from '../wakelock'
import { WIRD_GOALS, WIRD_SHOWN, completeTodayWird, setWirdGoal, useWird } from '../wird'
import { wantKhatma } from '../khatma'
import { glow } from '../glow'
import { afterPaint } from '../afterPaint'
import { useFilling } from '../useFilling'
import { hapticConfirm } from '../haptics'
import { CheckIcon, ChevronDownIcon, CloseIcon, SvgIcon as Icon, CloseButton } from './Icons'
import { AllMarks } from './Marks'
import CustomColors from './CustomColors'
import Switch from './Switch'
import { MIC } from './VoiceBar'
import Logo from './Logo'
import { useBack } from '../back'

export type NavBookmark = { page: number; frac?: number; kind: ScopeKind; id: number }

// the lines' icons: most are the ones the rest of the app has for the same thing
const D = {
  headphones: 'M4 15v-3a8 8 0 0116 0v3M4 14h3v6H6a2 2 0 01-2-2zM20 14h-3v6h1a2 2 0 002-2z',
  tafsir: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5',
  about: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5',
  find: 'M11 21H5V3h8l4 4v3M13 3v4h4M16 19a3 3 0 100-6 3 3 0 000 6zM20.5 21l-2.4-2.6',
  qiraat: 'M12 3l9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5L12 21l9-4.5',
  downloads: 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14',
  index: 'M4 6h11M4 12h11M4 18h11M19.5 6h.01M19.5 12h.01M19.5 18h.01',
  clock: 'M12 6v6l4 2M12 22a10 10 0 100-20 10 10 0 000 20z',
  voice: 'M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4',
  scrolling: 'M12 4v15M6 13l6 6 6-6',
  khatma: 'M5 4h14v17l-7-4-7 4zM9 10l2 2 4-4',
  review: 'M4 6h16v14H4zM4 10.5h16M8.5 3.5V8M15.5 3.5V8M9.5 15l2 2 3.5-3.5',
  sajda: 'M4 20h16M6 20c0-7 3-11 6-14 3 3 6 7 6 14',
  backup: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',
  contest: 'M8 4h8v6a4 4 0 01-8 0V4zM8 6H4.500v1A3.5 3.5 0 008 10.5M16 6h3.5v1A3.5 3.5 0 0116 10.5M12 14v6M8.5 20h7',
  prayer: 'M4 8l8-4 8 4v11H4zM4 11.500l8-3.500 8 3.500M13.500 19v-5h3v5',
  recite: 'M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  hidden: 'M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1',
  hifz: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4',
  similar: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2',
  moon: 'M20 14.5A8.5 8.5 0 119.5 4 7 7 0 0020 14.5z',
  bulb: 'M9.5 18h5M10.5 21h3M12 3a6 6 0 00-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0012 3z',
  direction: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4',
  rotate: 'M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4',
  type: 'M5 7V4h14v3M12 4v16M9 20h6',
  drop: 'M12 3s6.5 6.6 6.5 11.2a6.5 6.5 0 01-13 0C5.5 9.6 12 3 12 3z',
  palette: 'M12 21.5a9.5 9.5 0 110-19c5.25 0 9.5 3.8 9.5 8.5a4.75 4.75 0 01-4.75 4.75H14.6a1.75 1.75 0 00-1.35 2.85l.2.25a1.65 1.65 0 01-1.45 2.65zM7 12.5h.01M8.7 8h.01M13.2 6.5h.01M17 9.7h.01',
  meaning: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9.2 9a2.8 2.8 0 015.4 1c0 1.8-2.6 2.2-2.6 3.5M12 17h.01',
  note: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  speaker: 'M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11',
  power: 'M12 3v9M6.3 7a8 8 0 1011.4 0',
  day: 'M5 5h14v15H5zM5 9.5h14M8.5 3v4M15.5 3v4M9 14.5l2 2 4-4',
}

const FEATURE_LIST: { id: FeatureId; label: string; d: string; appOnly?: boolean }[] = [
  { id: 'display', label: 'طبعات المصحف والألوان', d: D.palette },
  { id: 'notes', label: 'الملاحظات على الآيات', d: D.note },
  { id: 'find', label: 'البحث السريع داخل المصحف', d: D.find },
  { id: 'search', label: 'البحث المتقدم والإحصائيات', d: D.search },
  { id: 'hifzTest', label: 'اختبار الحفظ على الصفحة', d: D.hidden },
  { id: 'hifzPage', label: 'جدول المراجعة بالتكرار المتباعد', d: D.hifz },
  { id: 'recite', label: 'تسميع الآيات (أكمل الآية)', d: D.recite },
  { id: 'contest', label: 'مسابقة التسميع مع غيرك', d: D.contest },
  { id: 'similar', label: 'الآيات المتشابهة', d: D.similar },
  { id: 'qiraat', label: 'القراءات المتواترة وتوجيهها', d: D.qiraat },
  { id: 'wordAudio', label: 'نطق الكلمة عند لمسها', d: D.speaker },
  { id: 'prayer', label: 'مواقيت الصلاة والأذان والقبلة', d: D.prayer },
  { id: 'breath', label: 'وقفة بعد كل آية للترديد', d: D.headphones },
  { id: 'sleep', label: 'مؤقت النوم للتلاوة', d: D.moon },
  { id: 'khatma', label: 'خطة ختمة بوردٍ يومي', d: D.khatma },
  { id: 'review', label: 'خطة المراجعة بجدول يومي', d: D.review },
  { id: 'sajda', label: 'التنبيه إلى موضع السجدة', d: D.sajda },
  { id: 'autoscroll', label: 'التمرير التلقائي', d: D.scrolling },
  { id: 'backup', label: 'نسخة احتياطية', d: D.backup },
  { id: 'downloads', label: 'التنزيلات للعمل دون اتصال', d: D.downloads, appOnly: true },
]

// Each turns on what is named here and turns off the rest, but for KEPT: tools of no one way of reading, left as they are.
// A new feature is added to those it suits, or a press on any of them turns it off.
const KEPT: FeatureId[] = ['backup', 'downloads', 'prayer']
const PRESETS: { id: string; label: string; ids: FeatureId[] }[] = [
  { id: 'read', label: 'قراءة هادئة', ids: ['display', 'find', 'khatma', 'sajda', 'autoscroll', 'sleep'] },
  { id: 'hifz', label: 'حفظ ومراجعة', ids: ['hifzTest', 'hifzPage', 'review', 'recite', 'contest', 'breath', 'similar', 'find', 'gharib', 'display'] },
  { id: 'study', label: 'تدبّر وبحث', ids: ['search', 'find', 'notes', 'qiraat', 'similar', 'gharib', 'display'] },
]

type Tab = 'menu' | 'surah' | 'juz' | 'notes' | 'marks'
export type NavTab = Tab | 'features'
export const openNavigator = (tab: NavTab) => dispatchEvent(new CustomEvent('open-navigator', { detail: tab }))

export type DrawerMenu = {
  mode: 'book' | 'scroll'
  onMode: (m: 'book' | 'scroll') => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  hifzTest: boolean
  onToggleHifzTest: () => void
  tafsirOpen: boolean
  onOpenTafsir: () => void
  playerOpen: boolean
  onTogglePlayer: () => void
  onOpenDisplay: () => void
  onHome: () => void
  onOpenSurahInfo?: () => void
  onOpenMicroSession?: () => void
  onOpenBackup?: () => void
  onArrive: () => void // the address was changed: draw its page now
  onVoice?: () => void
  onWirdDone?: () => void
}

const GROUPS = 'nav.groups' // the groups left open

const LEAF_ICON = 'ml-2.5 size-[18px]'
// a choice between a few, on a line of a group: a press on the one already chosen moves on to the next
function Pick<T extends string>({ label, d, value, options, onPick }: { label: string; d: string; value: T | null; options: readonly (readonly [T, string, ...string[]])[]; onPick: (v: T) => void }) {
  const at = options.findIndex(o => o[0] === value)
  const lit = Math.max(0, at) // not chosen yet: the first is what is shown
  return (
    <div className="nav-leaf">
      <Icon d={d} className={`${LEAF_ICON} text-muted`} /><span className="flex-1">{label}</span>
      <div className="nav-pick" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
        <i style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${-100 * lit}%)` }} />
        {options.map(([v, text], i) => (
          <button key={v} onClick={() => onPick(i === at ? options[(at + 1) % options.length][0] : v)} aria-pressed={i === lit}>{text}</button>
        ))}
      </div>
    </div>
  )
}

// surahs as cards, the same style as the juz and hizb cards: number and where revealed, name, verses and page. It opens at the current one
function SurahCards({ list, current, onSurah }: { list: Surah[]; current?: number; onSurah: (id: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const filling = useFilling(box)
  const from = Math.max(0, Math.min(list.length - 40, list.findIndex(s => s.id === current) - 20))
  return (
    <div ref={box} className="grid grid-cols-2 gap-2">
      {list.map((s, i) => (
        <button key={s.id} data-late={(filling && (i < from || i >= from + 40)) || undefined} data-current={s.id === current || undefined} onClick={() => onSurah(s.id)}
          className={`rounded-xl border px-2 py-2.5 text-center transition hover:border-accent/60 hover:bg-accent-soft ${s.id === current ? 'border-accent bg-accent-soft text-accent' : 'border-frame'}`}>
          <span className="block text-[11px] text-muted"><span className="tabular-nums">{toArabicDigits(s.id)}</span> · {s.revelation === 'makkah' ? 'مكية' : 'مدنية'}</span>
          <span className="block truncate text-lg leading-normal">سورة {s.name}</span>
          <span className="block text-[10px] text-muted">آياتها {toArabicDigits(s.versesCount)} · ص {toArabicDigits(s.startPage)}</span>
        </button>
      ))}
    </div>
  )
}

// Side drawer opened from inside the reader: sectioned tools/settings menu, plus surah / juz / hizb / marks / notes.
export const NAV_OUT = 220 // ms, the slide out (nav-out in index.css)
export default function Navigator({ tab: asked = 'surah', leaving = false, tabs, menu, surahs, juz, hizb = [], bookmarks = [], current, onClose, onSurah, onJuz, onHizb, onOpenBookmark, onRemoveBookmark, onVerse }: {
  tab?: NavTab
  leaving?: boolean // closed, sliding out
  tabs: { marks: boolean; notes: boolean; bookmark?: boolean } // optional tabs that are switched on
  menu?: DrawerMenu
  surahs: Surah[]
  juz: Division[]
  hizb?: Division[]
  bookmarks?: NavBookmark[]
  current: { surah?: number; juz?: number; hizb?: number }
  onClose: () => void
  onSurah: (id: number) => void
  onJuz: (n: number) => void
  onHizb?: (n: number) => void
  onOpenBookmark?: (m: NavBookmark) => void
  onRemoveBookmark?: (page: number) => void
  onVerse: (s: number, a: number, page: number) => void
}) {
  const initial: Tab = asked === 'features' ? 'menu' : asked // the switches are a group of the menu
  const [tab, setTab] = useState<Tab>(initial)
  useEffect(() => setTab(initial), [initial])
  const [divKind, setDivKind] = useState<'juz' | 'hizb'>('juz')
  const [wirdOpen, setWirdOpen] = useState(false)
  const [colorsOpen, setColorsOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<string[]>(() => { try { return (localStorage.getItem(GROUPS) ?? 'library').split(',') } catch { return ['library'] } })
  useEffect(() => {
    if (asked !== 'features') return
    setOpenGroups(o => (o.includes('features') ? o : [...o, 'features']))
    const t = setTimeout(() => document.getElementById('nav-features')?.previousElementSibling?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 320) // once it has slid in and opened
    return () => clearTimeout(t)
  }, [asked])
  const toggleGroup = (id: string) => {
    const next = openGroups.includes(id) ? openGroups.filter(g => g !== id) : [...openGroups, id]
    setOpenGroups(next)
    try { localStorage.setItem(GROUPS, next.join(',')) } catch { /* blocked */ }
  }
  const [typed, setTyped] = useState({ surah: '', notes: '' }) // each list has a search of its own
  const box = tab === 'notes' ? 'notes' : 'surah', q = typed[box], setQ = (v: string) => setTyped(t => ({ ...t, [box]: v }))
  const notes = useNotes()
  const marks = useMarks()
  const feat = useSwitches()
  const settings = useSettings()
  // the night switch moves first: colouring the whole screen anew holds it up
  const [night, setNight] = useState<boolean | null>(null)
  const dark = night ?? menu?.theme === 'dark'
  useEffect(() => setNight(null), [menu?.theme])
  const [picked, setPicked] = useState<ThemeId | null>(null) // and so does the tick on a theme
  useEffect(() => setPicked(null), [settings])
  const rotation = useRotation()
  const keepAwake = useKeepAwake()
  const wird = useWird()
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    if (leaving) return
    window.addEventListener('keydown', key)
    if (matchMedia('(hover: hover)').matches) input.current?.focus({ preventScroll: true })
    return () => window.removeEventListener('keydown', key)
  }, [onClose, leaving])

  // back returns to the section the drawer opened on, then closes it
  useBack(!leaving, onClose)
  useBack(!leaving && tab !== initial, () => setTab(initial))

  // bring the current surah / juz / hizb into view when its list opens
  const shownTab = useRef(tab)
  useEffect(() => {
    if (q || (tab === 'menu' && shownTab.current === tab)) return // just opened: it is at its top, and asking for that has it laid out within the press
    shownTab.current = tab
    list.current?.scrollTo(0, 0)
    requestAnimationFrame(() => list.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'center' }))
  }, [tab, divKind]) // eslint-disable-line react-hooks/exhaustive-deps

  const nq = normalizeArabic(q.trim())
  const num = Number(q.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))))
  const shownSurahs = useMemo(() => !nq ? surahs : surahs.filter(s =>
    normalizeArabic(s.name).includes(nq) || s.nameSimple.toLowerCase().includes(q.trim().toLowerCase()) || (num > 0 && s.id === num)), [nq, num, q, surahs])
  const shownNotes = !nq ? notes : notes.filter(n => normalizeArabic(n.text).includes(nq) || normalizeArabic(surahs[n.s - 1]?.name ?? '').includes(nq))

  // the strip under the header: the drawer's sections, or the parts of the index once it is open
  const tabBtn = (label: string, active: boolean, fn: () => void, count = 0) => (
    <button key={label} onClick={fn} aria-pressed={active} className={`flex-1 rounded-full px-2 py-1.5 text-xs font-medium whitespace-nowrap transition ${active ? 'bg-accent text-bg shadow-sm' : 'text-muted hover:bg-accent-soft/50 hover:text-ink'}`}>
      {label}{count > 0 && <span className="mr-1 text-[11px] tabular-nums opacity-75">({toArabicDigits(count)})</span>}
    </button>
  )
  const inIndex = tab === 'surah' || tab === 'juz'
  const openDiv = (k: 'juz' | 'hizb') => () => { setDivKind(k); setTab('juz') }
  const navRow = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-accent-soft'
  const run = (fn: () => void) => () => { onClose(); fn() }
  const goHash = (hash: string) => () => { onClose(); location.hash = hash; menu?.onArrive() }

  const marksCount = (tabs.marks ? marks.fawasil.length + hlRanges(marks.hl).length : 0) + (tabs.bookmark ? bookmarks.length : 0)
  const showMarksTab = tabs.marks || !!tabs.bookmark
  const customColors = !!(settings.page || settings.ink)
  const visibleFeatures = FEATURE_LIST.filter(f => !f.appOnly || CAN_DOWNLOAD)
  const enabledCount = visibleFeatures.filter(f => feat[f.id]).length
  const allEnabled = enabledCount === visibleFeatures.length // of the lines shown here: «معنى الكلمة» has one of its own above
  const applyPreset = (ids: FeatureId[]) => {
    const keep = new Set(ids)
    for (const id of FEATURE_IDS) if (!KEPT.includes(id)) setFeature(id, keep.has(id))
  }

  // The menu: a line for the features' guide, the rest in groups that open under their name
  type Entry = { label: string; d: string; fn: () => void; on?: boolean; toggle?: boolean }
  type Group = { id: string; label: string; d: string; items: Entry[]; note?: string; top?: ReactNode; more?: ReactNode }
  const has = (yes: unknown, e: Entry): Entry[] => (yes ? [e] : [])
  const leaf = (e: Entry) => (
    <button key={e.label} onClick={e.fn} role={e.toggle ? 'switch' : undefined} aria-checked={e.toggle ? !!e.on : undefined} className={`nav-leaf nav-row ${e.on && !e.toggle ? 'text-accent' : ''}`}>
      <Icon d={e.d} className={`${LEAF_ICON} ${e.on && !e.toggle ? 'text-accent' : 'text-muted'}`} /><span className="flex-1">{e.label}</span>
      {e.toggle && <Switch slim on={!!e.on} />}
    </button>
  )
  const groups: Record<'library' | 'hifz' | 'view' | 'features', Group> | null = menu ? {
    hifz: { id: 'hifz', label: 'الحفظ والتسميع', d: MIC, items: [
      ...has(menu.onVoice, { label: 'التسميع بالصوت (بيتا)', d: D.voice, fn: run(menu.onVoice!) }),
      ...has(feat.recite, { label: 'إكمال الآيات', d: D.recite, fn: goHash('#/recite') }),
      ...has(feat.contest, { label: 'مسابقة التسميع', d: D.contest, fn: goHash('#/contest') }),
      ...has(feat.hifzTest, { label: 'إخفاء الآيات للتسميع', d: D.hidden, fn: run(menu.onToggleHifzTest), on: menu.hifzTest, toggle: true }),
      ...has(feat.hifzPage, { label: 'جدول الحفظ والمراجعة', d: D.hifz, fn: goHash('#/hifz') }),
      ...has(feat.similar, { label: 'المتشابهات', d: D.similar, fn: goHash('#/similar') }),
    ] },
    library: { id: 'library', label: 'المكتبة', d: 'M12 7v13.5M12 7a4 4 0 00-4-3.5H3.5a1 1 0 00-1 1v12a1 1 0 001 1h5a3.5 3.5 0 013.5 3 3.5 3.5 0 013.5-3h5a1 1 0 001-1v-12a1 1 0 00-1-1H16A4 4 0 0012 7z', items: [
      ...has(feat.recitation, { label: 'الاستماع والتلاوة', d: D.headphones, fn: run(menu.onTogglePlayer), on: menu.playerOpen }),
      ...has(feat.tafsir, { label: 'التفاسير وأسباب النزول', d: D.tafsir, fn: run(menu.onOpenTafsir), on: menu.tafsirOpen }),
      ...has(menu.onOpenSurahInfo && current.surah, { label: 'تعريف السورة ومقاصدها', d: D.about, fn: run(menu.onOpenSurahInfo!) }),
      ...has(feat.search, { label: 'البحث المتقدم', d: D.search, fn: goHash('#/search') }),
      ...has(CAN_DOWNLOAD && feat.downloads, { label: 'التنزيلات دون اتصال', d: D.downloads, fn: goHash('#/downloads') }),
    ] },
    view: { id: 'view', label: 'العرض والتخصيص', d: D.palette, items: [
      ...has(keepAwakeSupported, { label: 'إبقاء الشاشة مضاءة', d: D.bulb, fn: () => setKeepAwake(!keepAwake), on: keepAwake, toggle: true }),
      ...has(feat.backup && menu.onOpenBackup, { label: 'نسخة احتياطية', d: D.backup, fn: run(menu.onOpenBackup!) }),
    ], more: <>
      <Pick label="اتجاه المصحف" d={D.direction} value={menu.mode} options={[['book', 'أفقي'], ['scroll', 'رأسي']]} onPick={menu.onMode} />
      {rotationSupported && <Pick label="دوران الشاشة" d={D.rotate} value={rotation} options={ROTATIONS} onPick={setRotation} />}
      {leaf({ label: feat.display ? 'الخط وطبعة المصحف' : 'حجم الخط', d: D.type, fn: run(menu.onOpenDisplay) })}
      {feat.display && (
        <>
          <div className="nav-leaf">
            <Icon d={D.drop} className={`${LEAF_ICON} text-muted`} /><span className="flex-1">ألوان المصحف</span>
            <button onClick={() => setColorsOpen(o => !o)} aria-expanded={colorsOpen} aria-controls="nav-colors" className="-ml-2 inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-xs text-accent">
              المزيد<ChevronDownIcon className={`size-3.5 transition-transform duration-200 ${colorsOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div className="nav-leaf justify-between gap-1.5">
            {/* the light ones together, then the dark ones */}
            {[...THEMES].sort((a, b) => Number(a.base === 'dark') - Number(b.base === 'dark')).map(t => {
              const active = picked ? picked === t.id : settings.theme === t.id && !customColors
              return (
                <button key={t.id} onClick={() => { setPicked(t.id); afterPaint(() => setSettings({ theme: t.id, page: null, ink: null })) }} title={t.name} aria-label={`سمة ${t.name}`} aria-pressed={active} className="aspect-square w-7 min-w-0">
                  <span data-theme={t.id} className="theme-dot font-quran">{active ? <CheckIcon className="size-[55%]" /> : 'ق'}</span>
                </button>
              )
            })}
          </div>
          <div id="nav-colors" className={`nav-fold ${colorsOpen ? 'is-open' : ''}`} inert={!colorsOpen}>
            <div className="min-h-0 overflow-hidden pr-[2.75rem] pl-3.5"><div className="pt-1 pb-3">
              <CustomColors />
              {!isDefaultLook(settings) && (
                <button onClick={resetLook} className="mt-1 min-h-9 text-xs text-accent hover:underline">استعادة الافتراضي</button>
              )}
            </div></div>
          </div>
        </>
      )}
    </> },
    features: { id: 'features', label: 'التحكم في المميزات', d: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
      note: `${toArabicDigits(enabledCount)} من ${toArabicDigits(visibleFeatures.length)}`,
      top: (
        <div className="nav-leaf gap-1.5">
          {PRESETS.map(p => {
            const active = SWITCHED.every(id => KEPT.includes(id) || feat[id] === p.ids.includes(id))
            return (
              <button key={p.id} onClick={() => applyPreset(p.ids)} aria-pressed={active}
                className={`flex-1 rounded-full border px-1 py-1.5 text-[11px] font-medium whitespace-nowrap transition ${active ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink [[data-base=light]_&]:border-frame'}`}>
                {p.label}
              </button>
            )
          })}
        </div>
      ),
      items: [
        { label: 'تفعيل الكل', d: D.power, fn: () => setAll(!allEnabled), on: allEnabled, toggle: true },
        ...visibleFeatures.map(f => ({ label: f.label, d: f.d, fn: () => setFeature(f.id, !feat[f.id]), on: feat[f.id], toggle: true })),
      ],
    },
  } : null

  const row = 'nav-row flex min-h-13 w-full items-center gap-3.5 rounded-full px-4 text-right text-[15px]'
  const icon = (d: string, on?: boolean) => <Icon d={d} className={`size-[21px] ${on ? 'text-accent' : 'text-muted'}`} />
  const single = (label: string, d: string, fn: () => void, on?: boolean) => (
    <button onClick={fn} className={`${row} ${on ? 'text-accent' : ''}`}>{icon(d, on)}<span className="flex-1">{label}</span></button>
  )
  const group = (g: Group) => {
    if (!g.items.length && !g.more) return null
    const isOpen = openGroups.includes(g.id)
    return (
      <div>
        <button onClick={() => toggleGroup(g.id)} aria-expanded={isOpen} aria-controls={`nav-${g.id}`} className={row}>
          {icon(g.d, isOpen)}<span className="flex-1">{g.label}</span>
          {g.note && <span className="text-xs text-muted">{g.note}</span>}
          <ChevronDownIcon className={`size-4 text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
        <div id={`nav-${g.id}`} className={`nav-fold ${isOpen ? 'is-open' : ''}`} inert={!isOpen}>
          <div className="nav-tree">
            {g.top}
            {g.items.map(leaf)}
            {g.more}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`fixed inset-0 z-[55] ${leaving ? 'nav-leaving pointer-events-none' : ''}`} inert={leaving || undefined} onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="nav-dim fade-in absolute inset-0 bg-black/40" onClick={onClose} />
      <aside role={leaving ? undefined : 'dialog'} aria-label={tab === 'menu' ? 'القائمة' : inIndex ? 'الفهرس' : 'انتقال سريع'}
        className="nav-panel absolute top-[calc(0.5rem+var(--sys-top,0px))] right-2 bottom-[calc(0.5rem+var(--sys-bottom,0px))] flex w-[min(380px,calc(100vw-2.5rem))] max-[359px]:w-[calc(100vw-1.625rem)] flex-col overflow-hidden rounded-3xl border border-line/50 shadow-2xl">

        {/* Top header: brand on the right (opens the index), close on the left */}
        <div className="flex items-center justify-between gap-2 px-4 pt-5 pb-4">
          <div className="flex items-center gap-3">
            {menu ? (
              <button onClick={run(menu.onHome)} aria-label="الصفحة الرئيسية" title="الصفحة الرئيسية" className="shrink-0 rounded-xl transition hover:opacity-80">
                <Logo className="size-12" />
              </button>
            ) : <Logo className="size-12 shrink-0" />}
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-tight">
                {menu ? <button onClick={run(menu.onHome)} className="transition hover:text-accent">بالحق أنزلناه</button> : 'بالحق أنزلناه'}
              </h2>
              {current.surah && (
                menu?.onOpenSurahInfo ? (
                  <button onClick={run(menu.onOpenSurahInfo)} title="تعريف ومقاصد السورة"
                    className="mt-0.5 inline-flex max-w-full items-center gap-1 text-accent/90 transition hover:text-accent">
                    <span className="q-trunc font-quran text-sm leading-normal">سورة {surahs[current.surah - 1]?.name}</span>
                    <Icon d="M12 2a10 10 0 100 20 10 10 0 000-20zM12 16v-4M12 8h.01" className="mt-1.5 size-3.5 shrink-0 opacity-75" />
                  </button>
                ) : (
                  <p className="q-trunc font-quran text-sm leading-normal text-accent/85">سورة {surahs[current.surah - 1]?.name}</p>
                )
              )}
            </div>
          </div>
          <div className="flex items-center">
            {menu && (
              <button onClick={run(menu.onHome)} aria-label="الصفحة الرئيسية" title="الصفحة الرئيسية" className="grid size-10 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
                <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" className="size-[18px]" />
              </button>
            )}
            <CloseButton onClick={onClose} className="-ml-1.5" />
          </div>
        </div>

        {/* Single-row section switcher tabs (notes live inside marks; the index and the features open from the menu) */}
        <div className="px-4 pb-3">
          {menu && inIndex && (
            <button onClick={() => setTab('menu')} aria-label="رجوع إلى القائمة" className="-mt-1 mb-2 inline-flex min-h-10 items-center gap-2 rounded-full pr-1 pl-4 text-[15px] font-medium transition hover:text-accent">
              <Icon d="M9 5l7 7-7 7" className="size-5 text-muted" />الفهرس
            </button>
          )}
          <div className="flex gap-1.5 rounded-full bg-ink/[0.04] p-1">
            {inIndex ? <>
              {tabBtn('السور', tab === 'surah', () => setTab('surah'))}
              {tabBtn('الأجزاء', tab === 'juz' && divKind === 'juz', openDiv('juz'))}
              {hizb.length > 0 && onHizb && tabBtn('الأحزاب', tab === 'juz' && divKind === 'hizb', openDiv('hizb'))}
            </> : <>
              {menu && tabBtn('القائمة', tab === 'menu', () => setTab('menu'))}
              {(showMarksTab || tabs.notes) && tabBtn('العلامات', tab === 'marks' || tab === 'notes', () => setTab(showMarksTab ? 'marks' : 'notes'), marksCount + (tabs.notes ? notes.length : 0))}
            </>}
          </div>
          {(tab === 'surah' || tab === 'notes') && (
            <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'surah' ? 'ابحث باسم السورة أو رقمها' : 'ابحث في الملاحظات'}
              className="mt-3 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none placeholder:text-muted/70 focus:border-accent" />
          )}
        </div>

        {/* ends above the panel's rounded bottom corners, so the scrollbar isn't cut by them */}
        <div ref={list} className="mb-4 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
          {tab === 'menu' && menu && (
            <div>
              {/* Daily Wird & dignified streak */}
              {WIRD_SHOWN && <div className="mx-4 mt-1 mb-2 rounded-2xl border border-accent/20 bg-bg/50 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => setWirdOpen(o => !o)} aria-expanded={wirdOpen}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-right">
                    <Icon d={D.day} className="size-[18px] text-muted" />
                    <span className="text-xs font-medium text-ink">الورد اليومي</span>
                    <span className="text-xs tabular-nums text-accent">
                      {toArabicDigits(wird.todayCount)} / {toArabicDigits(wird.goalPages)} ص
                    </span>
                    <ChevronDownIcon className={`size-3.5 text-muted transition ${wirdOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {wird.streak > 0 && (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium tabular-nums text-accent">
                        {wird.streak === 1 ? 'يوم واحد' : wird.streak === 2 ? 'يومان' : `${toArabicDigits(wird.streak)} ${wird.streak <= 10 ? 'أيام' : 'يومًا'}`}
                      </span>
                    )}
                    {wird.doneToday ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-accent">
                        <CheckIcon className="size-3" />
                        تم الورد
                      </span>
                    ) : (
                      <button
                        onClick={() => { completeTodayWird(); hapticConfirm(); onClose(); menu.onWirdDone?.() }}
                        className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-bg transition hover:opacity-90 active:scale-95">
                        تم الورد
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/10">
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(wird.progress * 100)}%` }} />
                </div>
                {wirdOpen && (
                  <div className="mt-3 border-t border-line/60 pt-2.5">
                    <div className="mb-1.5 text-[11px] text-muted">الهدف اليومي</div>
                    <div className="grid grid-cols-4 gap-1">
                      {WIRD_GOALS.map(g => (
                        <button key={g.id} onClick={() => setWirdGoal(g.pages)} aria-pressed={wird.goalPages === g.pages}
                          className={`rounded-lg border px-1 py-1.5 text-center text-[11px] font-medium transition ${wird.goalPages === g.pages ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                          {g.label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-muted">
                      <span>{wird.freezeUsedRecently ? 'تم حفظ السلسلة ليوم واحد هذا الأسبوع' : 'حفظ السلسلة ليوم واحد متاح أسبوعيًا'}</span>
                      {wird.bestStreak > 1 && <span className="tabular-nums">الأطول: {toArabicDigits(wird.bestStreak)}</span>}
                    </div>
                  </div>
                )}
              </div>}

              <nav className="px-2 pt-1" aria-label="القائمة" onPointerDown={glow}>
                {single('الفهرس', D.index, () => { setQ(''); setTab('surah') })}
                {feat.khatma && single('خطة الختمة', D.khatma, () => { wantKhatma(); goHash('#/home')() })}
                {feat.review && single('خطة المراجعة', D.review, () => { wantKhatma(); goHash('#/home')() })}
                {feat.prayer && single('مواقيت الصلاة', D.clock, goHash('#/prayer'))}
                {feat.prayer && single('اتجاه القبلة', D.prayer, goHash('#/prayer/qibla'))}
                {menu.onOpenMicroSession && single('دقيقة مع القرآن', D.clock, run(menu.onOpenMicroSession))}
                <button onClick={() => setFeature('gharib', !feat.gharib)} role="switch" aria-checked={feat.gharib} className={row}>
                  {icon(D.meaning)}<span className="flex-1">معنى الكلمة</span><Switch slim on={feat.gharib} />
                </button>
                <button onClick={() => { setNight(!dark); afterPaint(menu.onToggleTheme) }} role="switch" aria-checked={dark} className={row}>
                  {icon(D.moon)}<span className="flex-1">القراءة الليلية</span><Switch slim on={dark} />
                </button>
                {groups && group(groups.library)}
                {groups && group(groups.hifz)}
                {groups && group(groups.view)}
                {groups && group(groups.features)}
                {single('دليل المميزات', 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01', goHash('#/features'))}
                <a href={REPORT_URL} target={IN_APP ? undefined : '_blank'} rel="noopener" className="mx-auto mt-1 mb-2 flex min-h-9 w-fit items-center gap-1.5 rounded-full px-3 text-xs text-muted transition hover:text-ink">
                  <Icon d="M5 21V4m0 1h12l-2.5 4L17 13H5" className="size-3.5" />الإبلاغ عن خطأ
                </a>
              </nav>
            </div>
          )}

          {tab === 'surah' && <div className="p-4 pt-2">
            <SurahCards list={shownSurahs} current={current.surah} onSurah={onSurah} />
            {shownSurahs.length === 0 && <p className="p-6 text-center text-sm text-muted">لا توجد سورة بهذا الاسم</p>}
          </div>}

          {tab === 'juz' && (
            <div className="p-4 pt-2">
              {divKind === 'juz' ? (
                <div className="grid grid-cols-3 gap-2">
                  {juz.map(d => (
                    <button key={d.number} data-current={d.number === current.juz || undefined} onClick={() => onJuz(d.number)}
                      className={`rounded-xl border px-2 py-3 text-center transition hover:border-accent/60 hover:bg-accent-soft ${d.number === current.juz ? 'border-accent bg-accent-soft text-accent' : 'border-frame'}`}>
                      <span className="block text-[11px] text-muted">الجزء</span>
                      <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
                      <span className="block text-[10px] text-muted">ص {toArabicDigits(d.startPage)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {hizb.map(d => (
                    <button key={d.number} data-current={d.number === current.hizb || undefined} onClick={() => onHizb?.(d.number)}
                      className={`rounded-xl border px-2 py-2.5 text-center transition hover:border-accent/60 hover:bg-accent-soft ${d.number === current.hizb ? 'border-accent bg-accent-soft text-accent' : 'border-frame'}`}>
                      <span className="block text-[11px] text-muted">الحزب</span>
                      <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
                      <span className="block text-[10px] text-muted">ج {toArabicDigits(Math.ceil(d.number / 2))} · ص {toArabicDigits(d.startPage)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {(tab === 'marks' || tab === 'notes') && (showMarksTab || tabs.notes) && (
            <div className="px-2">
              {showMarksTab && tabs.notes && (
                <div className="mx-2 mb-3 mt-1 grid grid-cols-2 rounded-xl border border-line bg-bg p-0.5 text-xs">
                  <button onClick={() => setTab('marks')} aria-pressed={tab === 'marks'}
                    className={`rounded-lg py-1.5 font-medium transition ${tab === 'marks' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                    العلامات{marksCount ? ` (${toArabicDigits(marksCount)})` : ''}
                  </button>
                  <button onClick={() => setTab('notes')} aria-pressed={tab === 'notes'}
                    className={`rounded-lg py-1.5 font-medium transition ${tab === 'notes' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                    الملاحظات{notes.length ? ` (${toArabicDigits(notes.length)})` : ''}
                  </button>
                </div>
              )}
              {tab === 'marks' && showMarksTab && (
                <>
                  {tabs.bookmark && (
                    <div className="mb-2">
                      <h3 className="mb-1.5 mt-2 px-3 text-xs font-medium text-muted">علامات الصفحات</h3>
                      {bookmarks.length > 0 ? (
                        <div className="mx-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-bg/40">
                          {bookmarks.map(b => {
                            const s = surahAtPage(surahs, b.page)
                            return (
                              <div key={b.page} className="flex items-center gap-3 px-3 py-2.5">
                                <button onClick={() => onOpenBookmark?.(b)} className="min-w-0 flex-1 text-right">
                                  <span className="block font-quran text-base leading-[1.7]">{s ? `سورة ${s.name}` : `صفحة ${toArabicDigits(b.page)}`}</span>
                                  <span className="block text-[11px] text-muted">الصفحة {toArabicDigits(b.page)}</span>
                                </button>
                                {onRemoveBookmark && (
                                  <button onClick={() => onRemoveBookmark(b.page)} className="grid size-7 place-items-center rounded-full text-muted hover:text-ink" aria-label="حذف العلامة">
                                    <CloseIcon className="size-3.5" />
                                  </button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="px-4 py-3 text-center text-xs text-muted">لا توجد علامات صفحات بعد. اضغط زر العلامة أعلى الصفحة.</p>
                      )}
                    </div>
                  )}
                  {tabs.marks && <AllMarks surahs={surahs} onGo={onVerse} />}
                </>
              )}
              {tab === 'notes' && tabs.notes && (
                <div className="pt-1">
                  {shownNotes.length ? shownNotes.map(n => (
                    <button key={`${n.s}:${n.a}`} className={`${navRow} items-start`} onClick={() => onVerse(n.s, n.a, markPage(n))}>
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-accent/40 text-accent">
                        <Icon d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted"><span className="font-quran text-base text-ink">سورة {surahs[n.s - 1]?.name}</span> – آية {toArabicDigits(n.a)} · ص {toArabicDigits(markPage(n))}</span>
                        <span className="mt-0.5 line-clamp-2 block text-sm leading-relaxed" dir="auto">{n.text}</span>
                      </span>
                    </button>
                  )) : (
                    <div className="p-6 text-center text-sm leading-relaxed text-muted">
                      {notes.length ? 'لا توجد ملاحظات مطابقة' : <>لا توجد ملاحظات بعد.<br />اضغط على <b className="text-accent">رقم أي آية</b> أو بالزر الأيمن على أي كلمة (أو ضغطة مطوّلة على الهاتف) لإضافة ملاحظة.</>}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
