import { useEffect, useMemo, useRef, useState } from 'react'
import type { Division, ScopeKind, Surah } from '../api'
import { normalizeArabic, surahAtPage, toArabicDigits } from '../api'
import { FEATURE_IDS, allOn, setAll, setFeature, useFeatures, type FeatureId } from '../features'
import { useMarks } from '../marks'
import { useNotes } from '../notes'
import { CAN_DOWNLOAD } from '../offline'
import { ROTATIONS, rotationSupported, setRotation, useRotation } from '../orientation'
import { THEMES, setAutoTheme, setSettings, useSettings } from '../settings'
import { keepAwakeSupported, setKeepAwake, useKeepAwake } from '../wakelock'
import { WIRD_GOALS, completeTodayWird, setWirdGoal, useWird } from '../wird'
import { hapticConfirm } from '../haptics'
import { CheckIcon, ChevronDownIcon, CloseIcon, SvgIcon as Icon } from './Icons'
import { AllMarks } from './Marks'
import Switch from './Switch'
import { PageMarkChoice } from './PageMark'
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
  { id: 'downloads', label: 'التنزيلات للعمل دون اتصال', appOnly: true },
]

const PRESETS: { id: string; label: string; ids: FeatureId[] }[] = [
  { id: 'read', label: 'قراءة هادئة', ids: ['display', 'find'] },
  { id: 'hifz', label: 'حفظ ومراجعة', ids: ['hifzTest', 'hifzPage', 'recite', 'similar', 'find'] },
  { id: 'study', label: 'تدبّر وبحث', ids: ['search', 'find', 'notes', 'qiraat', 'display'] },
]

export type NavTab = 'menu' | 'features' | 'surah' | 'juz' | 'notes' | 'marks'
type Tab = NavTab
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
  marked: boolean // the page on screen is bookmarked
  onToggleMark: () => void
  onOpenDisplay: () => void
  onHome: () => void
  onOpenSurahInfo?: () => void
  onOpenMicroSession?: () => void
  onVoice?: () => void
  onWirdDone?: () => void
}

// Side drawer opened from inside the reader: sectioned tools/settings menu, plus surah / juz / hizb / marks / notes.
export const NAV_OUT = 220 // ms, the slide out (nav-out in index.css)
export default function Navigator({ tab: initial = 'surah', leaving = false, tabs, menu, surahs, juz, hizb = [], bookmarks = [], current, onClose, onSurah, onJuz, onHizb, onOpenBookmark, onRemoveBookmark, onVerse }: {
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
  const [tab, setTab] = useState<Tab>(initial)
  useEffect(() => setTab(initial), [initial])
  const [divKind, setDivKind] = useState<'juz' | 'hizb'>('juz')
  const [wirdOpen, setWirdOpen] = useState(false)
  const [q, setQ] = useState('')
  const notes = useNotes()
  const marks = useMarks()
  const feat = useFeatures()
  const settings = useSettings()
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
  const menuRow = 'flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-right transition hover:bg-accent-soft/50 active:bg-accent-soft'
  const secBand = 'flex items-center gap-2 px-3 pb-1.5 text-[11px] font-semibold text-accent/85 after:h-px after:flex-1 after:bg-accent/12'
  const secCard = 'mx-2 mt-6 first:mt-2'
  // (5) each row's icon sits on a small tinted tile; accent when that tool is on
  const tile = (d: string, on?: boolean) => (
    <span className={`grid size-8 shrink-0 place-items-center rounded-full transition ${on ? 'bg-accent text-bg' : 'text-accent/70'}`}>
      <Icon d={d} className="size-[18px]" />
    </span>
  )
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

  type MenuEntry = { label: string; sub?: string; on?: boolean; fn: () => void; d: string }
  // Section 1: Reading & listening (highest daily frequency)
  const readingItems: MenuEntry[] = menu ? [
    ...(feat.recitation ? [{ label: 'التلاوات الصوتية', sub: '٢١ قارئًا · استماع متواصل', on: menu.playerOpen, fn: run(menu.onTogglePlayer), d: 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z' }] : []),
    ...(menu.onVoice ? [{ label: 'التسميع بالصوت (بيتا)', sub: 'اقرأ فيجد الآية ويتابعك وينبّهك', fn: run(menu.onVoice), d: MIC }] : []),
    ...(feat.tafsir ? [{ label: 'التفاسير وأسباب النزول', sub: '٧ تفاسير · أسباب النزول · غريب القرآن', on: menu.tafsirOpen, fn: run(menu.onOpenTafsir), d: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5' }] : []),
    ...(menu.onOpenSurahInfo && current.surah ? [{ label: 'تعريف ومقاصد السورة', sub: 'محاور السورة وهدي النبي ﷺ المتعلق بها', fn: run(menu.onOpenSurahInfo), d: 'M12 2a10 10 0 100 20 10 10 0 000-20zM12 16v-4M12 8h.01' }] : []),
    ...(menu.onOpenMicroSession ? [{ label: 'دقيقة مع القرآن', sub: '٣ آيات · استماع وتفسير ميسّر', fn: run(menu.onOpenMicroSession), d: 'M12 6v6l4 2M12 22a10 10 0 100-20 10 10 0 000 20z' }] : []),
    ...(feat.bookmark ? [{ label: menu.marked ? 'إزالة علامة الصفحة' : 'حفظ علامة للصفحة', on: menu.marked, fn: run(menu.onToggleMark), d: 'M6 3h12v18l-6-4-6 4zM12 7v5M9.5 9.5h5' }] : []),
  ] : []

  // Section 2: Memorization & study
  const studyItems: MenuEntry[] = menu ? [
    ...(feat.recite ? [{ label: 'تسميع الآيات', sub: 'تدريب إكمال الآية التالية', fn: goHash('#/recite'), d: 'M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2' }] : []),
    ...(feat.hifzPage ? [{ label: 'الحفظ والمراجعة', sub: 'خريطة الصفحات وجدول التكرار', fn: goHash('#/hifz'), d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4' }] : []),
    ...(feat.similar ? [{ label: 'المتشابهات', sub: 'مقارنة الآيات المتشابهة', fn: goHash('#/similar'), d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2' }] : []),
    ...(feat.qiraat ? [{ label: 'أصول القراءات', sub: 'أبواب الأصول · شرح طيبة النشر', fn: goHash('#/usul'), d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6' }] : []),
    ...(feat.search ? [{ label: 'البحث المتقدم والإحصائيات', sub: 'الجذور · عدّ الحروف · التوزيع', fn: goHash('#/search'), d: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM19.5 19.5l-4-4M8 10.5h5M10.5 8v5' }] : []),
  ] : []

  return (
    <div className={`fixed inset-0 z-[55] ${leaving ? 'nav-leaving pointer-events-none' : ''}`} inert={leaving || undefined} onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="nav-dim fade-in absolute inset-0 bg-black/30 backdrop-blur-[3px]" onClick={onClose} />
      <aside role={leaving ? undefined : 'dialog'} aria-label={tab === 'menu' ? 'القائمة' : 'انتقال سريع'}
        className="nav-panel absolute inset-y-2 right-2 flex w-[min(380px,92vw)] flex-col overflow-hidden rounded-3xl border border-line/50 bg-bg-2/85 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 max-sm:inset-y-0 max-sm:right-0 max-sm:rounded-r-none max-sm:border-r-0">

        {/* Top header: brand on the right, index + close on the left */}
        <div className="flex items-center justify-between gap-2 px-4 pt-[max(1.25rem,var(--sys-top,0px))] pb-4">
          <div className="flex items-center gap-3">
            {menu ? (
              <button onClick={run(menu.onHome)} aria-label="الفهرس" title="الفهرس" className="shrink-0 rounded-xl transition hover:opacity-80">
                <Logo className="size-12" />
              </button>
            ) : <Logo className="size-12 shrink-0" />}
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-tight">بالحق أنزلناه</h2>
              {current.surah && (
                menu?.onOpenSurahInfo ? (
                  <button onClick={run(menu.onOpenSurahInfo)} title="تعريف ومقاصد السورة"
                    className="mt-0.5 inline-flex max-w-full items-center gap-1 text-accent/90 transition hover:text-accent">
                    <span className="truncate font-quran text-sm leading-normal">سورة {surahs[current.surah - 1]?.name}</span>
                    <Icon d="M12 2a10 10 0 100 20 10 10 0 000-20zM12 16v-4M12 8h.01" className="size-3.5 shrink-0 opacity-75" />
                  </button>
                ) : (
                  <p className="mt-0.5 truncate font-quran text-sm leading-normal text-accent/85">سورة {surahs[current.surah - 1]?.name}</p>
                )
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {menu && (
              <button onClick={run(menu.onHome)} aria-label="الفهرس" title="الفهرس"
                className="grid size-9 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-accent">
                <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" className="size-4" />
              </button>
            )}
            <button onClick={onClose} aria-label="إغلاق"
              className="grid size-9 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-ink">
              <CloseIcon className="size-4" />
            </button>
          </div>
        </div>

        {/* Single-row section switcher tabs (notes live inside marks; features open from the menu) */}
        <div className="px-4 pb-3">
          <div className="flex gap-1.5 rounded-full bg-ink/[0.04] p-1">
            {menu && (
              <button onClick={() => setTab('menu')} className={`flex-1 rounded-full px-2 py-1.5 text-xs font-medium whitespace-nowrap transition ${tab === 'menu' || tab === 'features' ? 'bg-accent text-bg shadow-sm' : 'text-muted hover:bg-accent-soft/50 hover:text-ink'}`}>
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

              {/* Section 1: القراءة والاستماع */}
              {readingItems.length > 0 && (
                <div className={secCard}>
                  <div className={secBand}>القراءة والاستماع</div>
                  <div className="space-y-0.5">
                    {readingItems.map(item => (
                      <button key={item.label} onClick={item.fn} className={`${menuRow} ${item.on ? 'text-accent' : ''}`}>
                        {tile(item.d, item.on)}
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] leading-snug">{item.label}</span>
                          {item.sub && <span className="mt-0.5 block text-[11px] text-muted">{item.sub}</span>}
                        </span>
                        {item.on && <span className="size-2 shrink-0 rounded-full bg-accent" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Section 2: الحفظ والبحث */}
              {studyItems.length > 0 && (
                <div className={secCard}>
                  <div className={secBand}>الحفظ والبحث</div>
                  <div className="space-y-0.5">
                    {studyItems.map(item => (
                      <button key={item.label} onClick={item.fn} className={`${menuRow} ${item.on ? 'text-accent' : ''}`}>
                        {tile(item.d, item.on)}
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] leading-snug">{item.label}</span>
                          {item.sub && <span className="mt-0.5 block text-[11px] text-muted">{item.sub}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Section 3: العرض والتخصيص */}
              <div className={secCard}>
              <div className={secBand}>العرض والتخصيص</div>
              <div className="space-y-0.5">
                <button onClick={menu.onToggleTheme} role="switch" aria-checked={menu.theme === 'dark'} className={menuRow}>
                  {tile("M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z", menu.theme === 'dark')}
                  <span className="flex-1 text-[15px]">القراءة الليلية</span>
                  <Switch slim on={menu.theme === 'dark'} />
                </button>

                <button onClick={() => setAutoTheme(!settings.autoTheme)} role="switch" aria-checked={!!settings.autoTheme} className={menuRow}>
                  {tile("M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18", !!settings.autoTheme)}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">تلقائي حسب الجهاز</span>
                    <span className="mt-0.5 block text-[11px] text-muted">يتبع وضع النظام الليلي والنهاري</span>
                  </span>
                  <Switch slim on={!!settings.autoTheme} />
                </button>

                {feat.hifzTest && (
                  <button onClick={run(menu.onToggleHifzTest)} role="switch" aria-checked={menu.hifzTest} className={menuRow}>
                    {tile("M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1", menu.hifzTest)}
                    <span className="flex-1 text-[15px]">إخفاء الآيات للتسميع</span>
                    <Switch slim on={menu.hifzTest} />
                  </button>
                )}

                {keepAwakeSupported && (
                  <button onClick={() => setKeepAwake(!keepAwake)} role="switch" aria-checked={keepAwake} className={menuRow}>
                    {tile("M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83", keepAwake)}
                    <span className="flex-1 text-[15px]">عدم إطفاء الشاشة</span>
                    <Switch slim on={keepAwake} />
                  </button>
                )}

                <div className="flex min-h-12 items-center gap-3 px-3 py-2.5">
                  {tile("M7 4v16M7 4l-3 3M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3")}
                  <span className="flex-1 text-[15px]">اتجاه المصحف</span>
                  <div className="inline-flex rounded-full bg-ink/10 p-0.5 text-[11px]">
                    {([['book', 'أفقي'], ['scroll', 'رأسي']] as const).map(([m, label]) => (
                      <button key={m} onClick={() => { onClose(); menu.onMode(m) }} aria-pressed={menu.mode === m}
                        className={`rounded-full px-2.5 py-0.5 font-medium transition ${menu.mode === m ? 'bg-accent text-bg' : 'text-muted hover:text-ink'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {rotationSupported && (
                  <div className="flex min-h-12 items-center gap-3 px-3 py-2.5">
                    {tile("M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4")}
                    <span className="flex-1 text-[15px]">دوران الشاشة</span>
                    <div className="inline-flex rounded-full bg-ink/10 p-0.5 text-[11px]">
                      {ROTATIONS.map(([m, label]) => (
                        <button key={m} onClick={() => setRotation(m)} aria-pressed={rotation === m}
                          className={`rounded-full px-2.5 py-0.5 font-medium transition ${rotation === m ? 'bg-accent text-bg' : 'text-muted hover:text-ink'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {feat.display && (
                  <div className="rounded-2xl px-3 py-2.5">
                    <button onClick={run(menu.onOpenDisplay)} className="flex w-full items-center gap-3 text-right transition hover:text-accent">
                      {tile("M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.4-4-8.5-9-8.5z")}
                      <span className="flex-1 text-[15px]">لوّن مصحفك</span>
                      <span className="text-xs text-accent">المزيد</span>
                    </button>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 ps-11">
                      {THEMES.map(t => {
                        const active = settings.theme === t.id && !customColors
                        return (
                          <button
                            key={t.id}
                            onClick={() => setSettings({ theme: t.id, page: null, ink: null })}
                            title={t.name}
                            aria-label={`سمة ${t.name}`}
                            aria-pressed={active}
                            className={`grid size-7 place-items-center rounded-full border transition ${active ? 'border-transparent ring-2 ring-accent ring-offset-2 ring-offset-bg-2' : 'border-line/50 hover:scale-110'}`}
                            style={{ background: t.page, color: t.ink }}
                          >
                            <span className="font-quran text-[10px] leading-none">ق</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {!feat.display && (
                  <button onClick={run(menu.onOpenDisplay)} className={menuRow}>
                    {tile("M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.4-4-8.5-9-8.5z")}
                    <span className="flex-1 text-[15px]">حجم الخط والعرض</span>
                  </button>
                )}
              </div></div>

              {/* Section 4: التطبيق */}
              <div className={secCard}>
              <div className={secBand}>التطبيق</div>
              <div className="space-y-0.5">
                <button onClick={() => setTab('features')} className={menuRow}>
                  {tile("M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z")}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">تفعيل المميزات وقفلها</span>
                    <span className="mt-0.5 block text-[11px] text-muted">مفعّل {toArabicDigits(enabledCount)} من {toArabicDigits(visibleFeatures.length)} ميزة</span>
                  </span>
                </button>

                {CAN_DOWNLOAD && feat.downloads && (
                  <button onClick={goHash('#/downloads')} className={menuRow}>
                    {tile("M12 4v11m0 0l-4-4m4 4l4-4M5 20h14")}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-snug">التنزيلات دون اتصال</span>
                      <span className="mt-0.5 block text-[11px] text-muted">الخطوط والتفاسير والتلاوات</span>
                    </span>
                  </button>
                )}

                <button onClick={goHash('#/features')} className={menuRow}>
                  {tile("M12 2a10 10 0 100 20 10 10 0 000-20zM12 16v-4M12 8h.01")}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">دليل الميزات</span>
                    <span className="mt-0.5 block text-[11px] text-muted">التعرّف على جميع إمكانيات التطبيق</span>
                  </span>
                </button>
              </div></div>
            </div>
          )}

          {tab === 'features' && (
            <div className="px-5 pt-1">
              {menu && (
                <button onClick={() => setTab('menu')} className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                  <Icon d="M9 6l6 6-6 6" className="size-3.5" />
                  <span>العودة للقائمة</span>
                </button>
              )}
              <div className="flex items-center justify-between gap-2 pb-2.5">
                <span className="text-xs text-muted">مفعّل {toArabicDigits(enabledCount)} من {toArabicDigits(visibleFeatures.length)}</span>
                <button onClick={() => setAll(!allEnabled)} className="text-xs font-medium text-accent hover:underline">
                  {allEnabled ? 'تعطيل الكل' : 'تفعيل الكل'}
                </button>
              </div>
              <div className="mb-3 grid grid-cols-3 gap-1.5">
                {PRESETS.map(p => {
                  const active = p.ids.every(id => feat[id]) && FEATURE_IDS.every(id => p.ids.includes(id) || !feat[id])
                  return (
                    <button key={p.id} onClick={() => applyPreset(p.ids)} aria-pressed={active}
                      className={`rounded-xl border px-2 py-1.5 text-[11px] font-medium transition ${active ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                      {p.label}
                    </button>
                  )
                })}
              </div>
              <div className="divide-y divide-line/60">
                <div className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm">
                  <span>علامة الصفحة</span>
                  <PageMarkChoice />
                </div>
                {visibleFeatures.map(f => (
                  <button key={f.id} role="switch" aria-checked={feat[f.id]} onClick={() => setFeature(f.id, !feat[f.id])}
                    className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-right text-sm transition hover:text-accent">
                    <span className={feat[f.id] ? 'text-ink' : 'text-muted'}>{f.label}</span>
                    <Switch slim on={feat[f.id]} />
                  </button>
                ))}
              </div>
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
                                  <span className="block font-quran text-base leading-tight">{s ? `سورة ${s.name}` : `صفحة ${toArabicDigits(b.page)}`}</span>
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
                        <p className="px-4 py-3 text-center text-xs text-muted">لا توجد علامات صفحات بعد. اضغط زر العلامة بجانب الفهرس.</p>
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
