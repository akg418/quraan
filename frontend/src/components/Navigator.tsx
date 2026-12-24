import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Division, ScopeKind, Surah } from '../api'
import { normalizeArabic, surahAtPage, toArabicDigits } from '../api'
import { FEATURE_IDS, allOn, setAll, setFeature, useFeatures, type FeatureId } from '../features'
import { useMarks } from '../marks'
import { setFromMark, setPageMarkMode, useFromMark, usePageMarkMode } from '../pageMark'
import { useNotes } from '../notes'
import { APK_URL, IN_APP, IS_IOS, countDownload } from '../app'
import { CAN_DOWNLOAD } from '../offline'
import { ROTATIONS, rotationSupported, setRotation, useRotation } from '../orientation'
import { THEMES, setAutoTheme, setSettings, useSettings } from '../settings'
import { keepAwakeSupported, setKeepAwake, useKeepAwake } from '../wakelock'
import { WIRD_GOALS, completeTodayWird, setWirdGoal, useWird } from '../wird'
import { glow } from '../glow'
import { hapticConfirm } from '../haptics'
import { CheckIcon, ChevronDownIcon, CloseIcon, SvgIcon as Icon, CloseButton } from './Icons'
import { AllMarks } from './Marks'
import CustomColors from './CustomColors'
import Switch from './Switch'
import { MIC } from './VoiceBar'
import Logo from './Logo'
import { useBack } from '../back'

export type NavBookmark = { page: number; frac?: number; kind: ScopeKind; id: number }

const FEATURE_LIST: { id: FeatureId; label: string; appOnly?: boolean }[] = [
  { id: 'display', label: 'طبعات المصحف والألوان' },
  { id: 'notes', label: 'الملاحظات على الآيات' },
  { id: 'find', label: 'البحث السريع داخل المصحف' },
  { id: 'search', label: 'البحث المتقدم والإحصائيات' },
  { id: 'hifzTest', label: 'اختبار الحفظ على الصفحة' },
  { id: 'hifzPage', label: 'جدول المراجعة بالتكرار المتباعد' },
  { id: 'recite', label: 'تسميع الآيات (أكمل الآية)' },
  { id: 'similar', label: 'الآيات المتشابهة' },
  { id: 'qiraat', label: 'القراءات المتواترة وتوجيهها' },
  { id: 'gharib', label: 'معاني غريب القرآن على الصفحة' },
  { id: 'wordAudio', label: 'نطق الكلمة عند لمسها' },
  { id: 'downloads', label: 'التنزيلات للعمل دون اتصال', appOnly: true },
]

const PRESETS: { id: string; label: string; ids: FeatureId[] }[] = [
  { id: 'read', label: 'قراءة هادئة', ids: ['display', 'find'] },
  { id: 'hifz', label: 'حفظ ومراجعة', ids: ['hifzTest', 'hifzPage', 'recite', 'similar', 'find', 'gharib'] },
  { id: 'study', label: 'تدبّر وبحث', ids: ['search', 'find', 'notes', 'qiraat', 'gharib', 'display'] },
]

type Tab = 'menu' | 'surah' | 'juz' | 'notes' | 'marks'
export type NavTab = Tab | 'features'
export const openNavigator = (tab: NavTab) => dispatchEvent(new CustomEvent('open-navigator', { detail: tab }))

export type DrawerMenu = {
  mode: 'book' | 'scroll'
  onMode: (m: 'book' | 'scroll') => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  findOpen: boolean
  onToggleFind: () => void
  hifzTest: boolean
  onToggleHifzTest: () => void
  tafsirOpen: boolean
  onOpenTafsir: () => void
  playerOpen: boolean
  onTogglePlayer: () => void
  onListen: () => void
  onShare: () => void // the verse on screen, as a picture
  marked: boolean // the page on screen is bookmarked
  onToggleMark: () => void
  onOpenDisplay: () => void
  onHome: () => void
  onOpenSurahInfo?: () => void
  onOpenMicroSession?: () => void
  onVoice?: () => void
  onWirdDone?: () => void
}

const GROUPS = 'nav.groups' // the groups left open

// a choice between a few, on a line of a group: a press on the one already chosen moves on to the next
function Pick<T extends string>({ label, value, options, onPick }: { label: string; value: T | null; options: readonly (readonly [T, string, ...string[]])[]; onPick: (v: T) => void }) {
  const at = options.findIndex(o => o[0] === value)
  return (
    <div className="nav-leaf">
      <span className="flex-1">{label}</span>
      <div className="nav-pick" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
        <i style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${-100 * Math.max(0, at)}%)` }} />
        {options.map(([v, text], i) => (
          <button key={v} onClick={() => onPick(i === at ? options[(at + 1) % options.length][0] : v)} aria-pressed={i === at}>{text}</button>
        ))}
      </div>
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
  const [q, setQ] = useState('')
  const notes = useNotes()
  const marks = useMarks()
  const feat = useFeatures()
  const settings = useSettings()
  const rotation = useRotation()
  const keepAwake = useKeepAwake()
  const wird = useWird()
  const markMode = usePageMarkMode()
  const fromMark = useFromMark()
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

  // bring the current surah / juz into view when a tab opens
  useEffect(() => {
    if (q) return
    list.current?.scrollTo(0, 0)
    requestAnimationFrame(() => list.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'center' }))
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  const nq = normalizeArabic(q.trim())
  const num = Number(q.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))))
  const shownSurahs = useMemo(() => !nq ? surahs : surahs.filter(s =>
    normalizeArabic(s.name).includes(nq) || s.nameSimple.toLowerCase().includes(q.trim().toLowerCase()) || (num > 0 && s.id === num)), [nq, num, q, surahs])
  const shownNotes = !nq ? notes : notes.filter(n => normalizeArabic(n.text).includes(nq) || normalizeArabic(surahs[n.s - 1]?.name ?? '').includes(nq))

  const tabBtn = (t: Tab, label: string, count?: number) => (
    <button onClick={() => setTab(t)} key={t} className={`flex-1 rounded-full border px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${tab === t ? 'border-transparent bg-accent text-bg shadow-sm' : 'border-transparent text-muted hover:bg-accent-soft/50 hover:text-ink'}`}>
      {label}{count ? <span className="mr-1 text-[11px] tabular-nums opacity-70">({toArabicDigits(count)})</span> : null}
    </button>
  )
  const navRow = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-accent-soft'
  const run = (fn: () => void) => () => { onClose(); fn() }
  const goHash = (hash: string) => () => { onClose(); location.hash = hash }

  const marksCount = (tabs.marks ? marks.fawasil.length + Object.keys(marks.hl).length : 0) + (tabs.bookmark ? bookmarks.length : 0)
  const showMarksTab = tabs.marks || !!tabs.bookmark
  const customColors = !!(settings.page || settings.ink)
  const visibleFeatures = FEATURE_LIST.filter(f => !f.appOnly || CAN_DOWNLOAD)
  const enabledCount = visibleFeatures.filter(f => feat[f.id]).length
  const allEnabled = allOn(feat)
  const applyPreset = (ids: FeatureId[]) => {
    const keep = new Set(ids)
    for (const id of FEATURE_IDS) setFeature(id, keep.has(id))
  }

  // The menu: a line for the search, the rest in groups that open under their name
  type Entry = { label: string; fn: () => void; on?: boolean; toggle?: boolean }
  type Group = { id: string; label: string; d: string; items: Entry[]; note?: string; top?: ReactNode; more?: ReactNode }
  const has = (yes: unknown, e: Entry): Entry[] => (yes ? [e] : [])
  const groups: Record<'library' | 'hifz' | 'view' | 'features', Group> | null = menu ? {
    hifz: { id: 'hifz', label: 'الحفظ والتسميع', d: MIC, items: [
      ...has(menu.onVoice, { label: 'التسميع بالصوت (بيتا)', fn: run(menu.onVoice!) }),
      ...has(feat.recite, { label: 'إكمال الآيات', fn: goHash('#/recite') }),
      ...has(feat.hifzTest, { label: 'إخفاء الآيات للتسميع', fn: run(menu.onToggleHifzTest), on: menu.hifzTest, toggle: true }),
      ...has(feat.hifzPage, { label: 'جدول الحفظ والمراجعة', fn: goHash('#/hifz') }),
      ...has(feat.similar, { label: 'المتشابهات', fn: goHash('#/similar') }),
    ] },
    library: { id: 'library', label: 'المكتبة', d: 'M12 7v13.5M12 7a4 4 0 00-4-3.5H3.5a1 1 0 00-1 1v12a1 1 0 001 1h5a3.5 3.5 0 013.5 3 3.5 3.5 0 013.5-3h5a1 1 0 001-1v-12a1 1 0 00-1-1H16A4 4 0 0012 7z', items: [
      ...has(feat.recitation, { label: 'الاستماع والتلاوة', fn: run(menu.onTogglePlayer), on: menu.playerOpen }),
      ...has(feat.recitation, { label: 'شاشة الاستماع', fn: run(menu.onListen) }),
      ...has(feat.tafsir, { label: 'التفاسير وأسباب النزول', fn: run(menu.onOpenTafsir), on: menu.tafsirOpen }),
      ...has(menu.onOpenSurahInfo && current.surah, { label: 'تعريف السورة ومقاصدها', fn: run(menu.onOpenSurahInfo!) }),
      ...has(menu.onOpenMicroSession, { label: 'دقيقة مع القرآن', fn: run(menu.onOpenMicroSession!) }),
      ...has(feat.find, { label: 'البحث داخل المصحف', fn: run(menu.onToggleFind), on: menu.findOpen }),
      { label: 'مشاركة آية كصورة', fn: run(menu.onShare) },
      ...has(feat.qiraat, { label: 'أصول القراءات', fn: goHash('#/usul') }),
      ...has(feat.bookmark, { label: menu.marked ? 'إزالة علامة الصفحة' : 'حفظ علامة للصفحة', fn: run(menu.onToggleMark), on: menu.marked }),
      ...has(CAN_DOWNLOAD && feat.downloads, { label: 'التنزيلات دون اتصال', fn: goHash('#/downloads') }),
    ] },
    view: { id: 'view', label: 'العرض والتخصيص', d: 'M12 21.5a9.5 9.5 0 110-19c5.25 0 9.5 3.8 9.5 8.5a4.75 4.75 0 01-4.75 4.75H14.6a1.75 1.75 0 00-1.35 2.85l.2.25a1.65 1.65 0 01-1.45 2.65zM7 12.5h.01M8.7 8h.01M13.2 6.5h.01M17 9.7h.01', items: [
      { label: feat.display ? 'الخط والألوان وطبعة المصحف' : 'حجم الخط', fn: run(menu.onOpenDisplay) },
      { label: 'القراءة الليلية', fn: menu.onToggleTheme, on: menu.theme === 'dark', toggle: true },
      { label: 'ليلي أو نهاري حسب الجهاز', fn: () => setAutoTheme(!settings.autoTheme), on: !!settings.autoTheme, toggle: true },
      ...has(keepAwakeSupported, { label: 'إبقاء الشاشة مضاءة', fn: () => setKeepAwake(!keepAwake), on: keepAwake, toggle: true }),
    ], more: <>
      <Pick label="اتجاه المصحف" value={menu.mode} options={[['book', 'أفقي'], ['scroll', 'رأسي']]} onPick={menu.onMode} />
      {rotationSupported && <Pick label="دوران الشاشة" value={rotation} options={ROTATIONS} onPick={setRotation} />}
      {feat.display && (
        <>
          <div className="nav-leaf">
            <span className="flex-1">ألوان المصحف</span>
            <button onClick={() => setColorsOpen(o => !o)} aria-expanded={colorsOpen} aria-controls="nav-colors" className="-ml-2 inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-xs text-accent">
              المزيد<ChevronDownIcon className={`size-3.5 transition-transform duration-200 ${colorsOpen ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div className="nav-leaf justify-between gap-1.5">
            {/* the plain dark one is what the night switch above gives; it is in the display panel with the rest */}
            {THEMES.filter(t => t.id !== 'dark').map(t => {
              const active = settings.theme === t.id && !customColors
              return (
                <button key={t.id} onClick={() => setSettings({ theme: t.id, page: null, ink: null })} title={t.name} aria-label={`سمة ${t.name}`} aria-pressed={active} className="aspect-square w-7 min-w-0">
                  <span data-theme={t.id} className="theme-dot font-quran">{active ? <CheckIcon className="size-[55%]" /> : 'ق'}</span>
                </button>
              )
            })}
          </div>
          <div id="nav-colors" className={`nav-fold ${colorsOpen ? 'is-open' : ''}`} inert={!colorsOpen}>
            <div className="min-h-0 overflow-hidden pr-[3.6rem] pl-3.5"><div className="pt-1 pb-3"><CustomColors /></div></div>
          </div>
        </>
      )}
    </> },
    features: { id: 'features', label: 'التحكم في المميزات', d: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
      note: `${toArabicDigits(enabledCount)} من ${toArabicDigits(visibleFeatures.length)}`,
      top: (
        <div className="nav-leaf gap-1.5">
          {PRESETS.map(p => {
            const active = p.ids.every(id => feat[id]) && FEATURE_IDS.every(id => p.ids.includes(id) || !feat[id])
            return (
              <button key={p.id} onClick={() => applyPreset(p.ids)} aria-pressed={active}
                className={`flex-1 rounded-full border px-1 py-1.5 text-[11px] font-medium whitespace-nowrap transition ${active ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                {p.label}
              </button>
            )
          })}
        </div>
      ),
      items: [
        { label: 'تفعيل الكل', fn: () => setAll(!allEnabled), on: allEnabled, toggle: true },
        ...visibleFeatures.map(f => ({ label: f.label, fn: () => setFeature(f.id, !feat[f.id]), on: feat[f.id], toggle: true })),
      ],
      more: <>
        <Pick label="علامة الصفحة" value={markMode} options={[['one', 'واحدة'], ['many', 'أكثر من صفحة']]} onPick={setPageMarkMode} />
        {markMode === 'many' && <Pick label="القراءة من علامة" value={fromMark} options={[['ask', 'اسألني'], ['move', 'انقلها'], ['new', 'جديدة']]} onPick={setFromMark} />}
      </> },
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
            {g.items.map(e => (
              <button key={e.label} onClick={e.fn} role={e.toggle ? 'switch' : undefined} aria-checked={e.toggle ? !!e.on : undefined} className={`nav-leaf nav-row ${e.on && !e.toggle ? 'text-accent' : ''}`}>
                <span className="flex-1">{e.label}</span>{e.toggle && <Switch slim on={!!e.on} />}
              </button>
            ))}
            {g.more}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`fixed inset-0 z-[55] ${leaving ? 'nav-leaving pointer-events-none' : ''}`} inert={leaving || undefined} onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="nav-dim fade-in absolute inset-0 bg-black/30 backdrop-blur-[3px]" onClick={onClose} />
      <aside role={leaving ? undefined : 'dialog'} aria-label={tab === 'menu' ? 'القائمة' : 'انتقال سريع'}
        className="nav-panel absolute top-[calc(0.5rem+var(--sys-top,0px))] right-2 bottom-[calc(0.5rem+var(--sys-bottom,0px))] flex w-[min(380px,calc(100vw-2.5rem))] max-[359px]:w-[calc(100vw-1.625rem)] flex-col overflow-hidden rounded-3xl border border-line/50 bg-bg-2/85 shadow-2xl backdrop-blur-2xl backdrop-saturate-150">

        {/* Top header: brand on the right (opens the index), close on the left */}
        <div className="flex items-center justify-between gap-2 px-4 pt-5 pb-4">
          <div className="flex items-center gap-3">
            {menu ? (
              <button onClick={run(menu.onHome)} aria-label="الفهرس" title="الفهرس" className="shrink-0 rounded-xl transition hover:opacity-80">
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
              <button onClick={run(menu.onHome)} aria-label="الفهرس" title="الفهرس" className="grid size-10 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
                <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" className="size-[18px]" />
              </button>
            )}
            <CloseButton onClick={onClose} className="-ml-1.5" />
          </div>
        </div>

        {/* Single-row section switcher tabs (notes live inside marks; features open from the menu) */}
        <div className="px-4 pb-3">
          <div className="flex gap-1.5 rounded-full bg-ink/[0.04] p-1">
            {menu && (
              <button onClick={() => setTab('menu')} className={`flex-1 rounded-full px-2 py-1.5 text-xs font-medium whitespace-nowrap transition ${tab === 'menu' ? 'bg-accent text-bg shadow-sm' : 'text-muted hover:bg-accent-soft/50 hover:text-ink'}`}>
                القائمة
              </button>
            )}
            {tabBtn('surah', 'السور')}
            {tabBtn('juz', 'الأجزاء')}
            {(showMarksTab || tabs.notes) && (
              <button onClick={() => setTab(showMarksTab ? 'marks' : 'notes')} className={`flex-1 rounded-full px-2 py-1.5 text-xs font-medium whitespace-nowrap transition ${tab === 'marks' || tab === 'notes' ? 'bg-accent text-bg shadow-sm' : 'text-muted hover:bg-accent-soft/50 hover:text-ink'}`}>
                العلامات
                {(marksCount + (tabs.notes ? notes.length : 0)) > 0 && (
                  <span className="mr-1 text-[11px] tabular-nums opacity-75">({toArabicDigits(marksCount + (tabs.notes ? notes.length : 0))})</span>
                )}
              </button>
            )}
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
              <div className="mx-4 mt-1 mb-2 rounded-2xl border border-accent/20 bg-bg/50 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => setWirdOpen(o => !o)} aria-expanded={wirdOpen}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-right">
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
              </div>

              <nav className="px-2 pt-1" aria-label="القائمة" onPointerDown={glow}>
                {groups && group(groups.library)}
                {groups && group(groups.hifz)}
                {groups && group(groups.view)}
                {groups && group(groups.features)}
                {feat.search && single('البحث المتقدم', 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5', goHash('#/search'))}
                {single('دليل المميزات', 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01', goHash('#/features'))}
                {!IN_APP && !IS_IOS && (
                  <a href={APK_URL} download="quraan.apk" onClick={countDownload} className={row}>{icon('M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2zM11 18h2')}<span className="flex-1">تحميل تطبيق أندرويد</span></a>
                )}
              </nav>
            </div>
          )}

          {/* surahs as cards, the same style as the juz and hizb cards below: number and where revealed, name, verses and page */}
          {tab === 'surah' && <div className="p-4 pt-2">
            <div className="grid grid-cols-2 gap-2">
              {shownSurahs.map(s => (
                <button key={s.id} data-current={s.id === current.surah || undefined} onClick={() => onSurah(s.id)}
                  className={`rounded-xl border px-2 py-2.5 text-center transition hover:border-accent/60 hover:bg-accent-soft ${s.id === current.surah ? 'border-accent bg-accent-soft text-accent' : 'border-frame'}`}>
                  <span className="block text-[11px] text-muted"><span className="tabular-nums">{toArabicDigits(s.id)}</span> · {s.revelation === 'makkah' ? 'مكية' : 'مدنية'}</span>
                  <span className="block truncate text-lg leading-normal">سورة {s.name}</span>
                  <span className="block text-[10px] text-muted">آياتها {toArabicDigits(s.versesCount)} · ص {toArabicDigits(s.startPage)}</span>
                </button>
              ))}
            </div>
            {shownSurahs.length === 0 && <p className="p-6 text-center text-sm text-muted">لا توجد سورة بهذا الاسم</p>}
          </div>}

          {tab === 'juz' && (
            <div className="p-4 pt-2">
              {hizb.length > 0 && onHizb && (
                <div className="mb-3 grid grid-cols-2 rounded-xl border border-line bg-bg p-0.5 text-xs">
                  <button onClick={() => setDivKind('juz')} aria-pressed={divKind === 'juz'}
                    className={`rounded-lg py-1.5 font-medium transition ${divKind === 'juz' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>الأجزاء ({toArabicDigits(juz.length)})</button>
                  <button onClick={() => setDivKind('hizb')} aria-pressed={divKind === 'hizb'}
                    className={`rounded-lg py-1.5 font-medium transition ${divKind === 'hizb' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>الأحزاب ({toArabicDigits(hizb.length)})</button>
                </div>
              )}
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
                    <button key={`${n.s}:${n.a}`} className={`${navRow} items-start`} onClick={() => onVerse(n.s, n.a, n.page)}>
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-accent/40 text-accent">
                        <Icon d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted"><span className="font-quran text-base text-ink">سورة {surahs[n.s - 1]?.name}</span> – آية {toArabicDigits(n.a)} · ص {toArabicDigits(n.page)}</span>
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
