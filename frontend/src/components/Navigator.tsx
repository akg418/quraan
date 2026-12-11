import { useEffect, useMemo, useRef, useState } from 'react'
import type { Division, ScopeKind, Surah } from '../api'
import { normalizeArabic, surahAtPage, toArabicDigits } from '../api'
import { FEATURE_IDS, allOn, setAll, setFeature, useFeatures, type FeatureId } from '../features'
import { useMarks } from '../marks'
import { useNotes } from '../notes'
import { CAN_DOWNLOAD } from '../offline'
import { ROTATIONS, rotationSupported, setRotation, useRotation } from '../orientation'
import { THEMES, setSettings, useSettings } from '../settings'
import { keepAwakeSupported, setKeepAwake, useKeepAwake } from '../wakelock'
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from './Icons'
import { AllMarks } from './Marks'

export type NavBookmark = { page: number; frac?: number; kind: ScopeKind; id: number }

const FEATURE_LIST: { id: FeatureId; label: string; appOnly?: boolean }[] = [
  { id: 'horizontal', label: 'العرض الأفقي والرأسي' },
  { id: 'display', label: 'طبعات المصحف والألوان' },
  { id: 'marks', label: 'الفواصل وتمييز الآيات' },
  { id: 'bookmark', label: 'علامة حفظ الصفحة' },
  { id: 'notes', label: 'الملاحظات على الآيات' },
  { id: 'tafsir', label: 'التفسير وأسباب النزول والغريب' },
  { id: 'recitation', label: 'التلاوة الصوتية للآيات' },
  { id: 'wordAudio', label: 'نطق الكلمة منفردة' },
  { id: 'find', label: 'البحث السريع داخل المصحف' },
  { id: 'search', label: 'البحث المتقدم والإحصائيات' },
  { id: 'hifzTest', label: 'اختبار الحفظ على الصفحة' },
  { id: 'hifzPage', label: 'جدول المراجعة بالتكرار المتباعد' },
  { id: 'recite', label: 'تسميع الآيات (أكمل الآية)' },
  { id: 'similar', label: 'الآيات المتشابهة' },
  { id: 'downloads', label: 'التنزيلات للعمل دون اتصال', appOnly: true },
]

const PRESETS: { id: string; label: string; ids: FeatureId[] }[] = [
  { id: 'read', label: 'قراءة هادئة', ids: ['horizontal', 'display', 'bookmark', 'marks'] },
  { id: 'hifz', label: 'حفظ ومراجعة', ids: ['hifzTest', 'hifzPage', 'recite', 'similar', 'recitation', 'wordAudio', 'marks'] },
  { id: 'study', label: 'تدبّر وبحث', ids: ['tafsir', 'search', 'find', 'notes', 'marks', 'display'] },
]

export type NavTab = 'menu' | 'surah' | 'juz' | 'notes' | 'marks'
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
  onOpenDisplay: () => void
  onHome: () => void
}

const Icon = ({ d, className = 'size-5 shrink-0' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)

function Switch({ on }: { on: boolean }) {
  return (
    <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${on ? 'border-accent bg-accent' : 'border-line bg-bg'}`}>
      <span className={`absolute top-0.5 size-4.5 rounded-full shadow transition-all ${on ? 'left-0.5 bg-bg' : 'left-[calc(100%-20px)] bg-muted'}`} />
    </span>
  )
}

// Side drawer opened from inside the reader: sectioned tools/settings menu, plus surah / juz / hizb / marks / notes.
export default function Navigator({ tab: initial = 'surah', tabs, menu, surahs, juz, hizb = [], bookmarks = [], current, onClose, onSurah, onJuz, onHizb, onOpenBookmark, onRemoveBookmark, onVerse }: {
  tab?: NavTab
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
  const [q, setQ] = useState('')
  const [manageOpen, setManageOpen] = useState(false)
  const notes = useNotes()
  const marks = useMarks()
  const feat = useFeatures()
  const settings = useSettings()
  const rotation = useRotation()
  const keepAwake = useKeepAwake()
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    if (matchMedia('(hover: hover)').matches) input.current?.focus({ preventScroll: true })
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  // bring the current surah / juz into view when a tab opens
  useEffect(() => {
    if (q) return
    requestAnimationFrame(() => list.current?.querySelector('[data-current]')?.scrollIntoView({ block: 'center' }))
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  const nq = normalizeArabic(q.trim())
  const num = Number(q.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))))
  const shownSurahs = useMemo(() => !nq ? surahs : surahs.filter(s =>
    normalizeArabic(s.name).includes(nq) || s.nameSimple.toLowerCase().includes(q.trim().toLowerCase()) || (num > 0 && s.id === num)), [nq, num, q, surahs])
  const shownNotes = !nq ? notes : notes.filter(n => normalizeArabic(n.text).includes(nq) || normalizeArabic(surahs[n.s - 1]?.name ?? '').includes(nq))

  const tabBtn = (t: Tab, label: string, count?: number) => (
    <button onClick={() => setTab(t)} className={`flex-1 shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${tab === t ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
      {label}{count ? <span className="mr-1 text-[11px] tabular-nums opacity-70">({toArabicDigits(count)})</span> : null}
    </button>
  )
  const navRow = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-accent-soft'
  const menuRow = 'flex min-h-12 w-full items-center gap-3.5 px-5 py-3 text-right transition hover:bg-accent-soft/60 active:bg-accent-soft'
  const secBand = 'border-y border-line/60 bg-bg/55 px-5 py-2 text-xs font-medium text-muted'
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
  const toolItems: MenuEntry[] = menu ? [
    { label: 'الفهرس (الصفحة الرئيسية)', fn: run(menu.onHome), d: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z' },
    ...(feat.find ? [{ label: 'البحث داخل المصحف', on: menu.findOpen, fn: run(menu.onToggleFind), d: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5' }] : []),
    ...(showMarksTab ? [{ label: 'العلامات والفواصل', sub: marksCount ? `${toArabicDigits(marksCount)} علامة محفوظة` : undefined, fn: () => setTab('marks'), d: 'M6 3h12v18l-6-4.5L6 21z' }] : []),
    ...(feat.notes ? [{ label: 'الملاحظات والفوائد', sub: notes.length ? `${toArabicDigits(notes.length)} ملاحظة` : undefined, fn: () => setTab('notes'), d: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4' }] : []),
    ...(feat.hifzPage ? [{ label: 'الحفظ والمراجعة', fn: goHash('#/hifz'), d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4' }] : []),
    ...(feat.recite ? [{ label: 'تسميع الآيات', fn: goHash('#/recite'), d: 'M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2' }] : []),
    ...(feat.similar ? [{ label: 'المتشابهات', fn: goHash('#/similar'), d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2' }] : []),
  ] : []

  const libraryItems: MenuEntry[] = menu ? [
    ...(feat.tafsir ? [{ label: 'التفاسير وأسباب النزول', sub: '٧ تفاسير · أسباب النزول · غريب القرآن', on: menu.tafsirOpen, fn: run(menu.onOpenTafsir), d: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5' }] : []),
    ...(feat.recitation ? [{ label: 'التلاوات الصوتية', sub: '٢٠ رواية بصوت ١٧ قارئًا', on: menu.playerOpen, fn: run(menu.onTogglePlayer), d: 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z' }] : []),
    ...(feat.search ? [{ label: 'البحث المتقدم والإحصائيات', sub: 'الجذور · عدّ الحروف · التوزيع', fn: goHash('#/search'), d: 'M5 20V10M12 20V4M19 20v-7' }] : []),
    ...(CAN_DOWNLOAD && feat.downloads ? [{ label: 'التنزيلات دون اتصال', sub: 'الخطوط والتفاسير والتلاوات', fn: goHash('#/downloads'), d: 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14' }] : []),
  ] : []

  return (
    <div className="fixed inset-0 z-[55]" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="fade-in absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
      <aside role="dialog" aria-label={tab === 'menu' ? 'القائمة' : 'انتقال سريع'}
        className="nav-panel absolute inset-y-0 right-0 flex w-[min(380px,92vw)] flex-col border-l border-line bg-bg-2/98 shadow-2xl backdrop-blur">

        {/* Top header: brand on the right, search + close on the left */}
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-linear-to-b from-accent/25 to-accent/5 font-quran text-lg text-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_30%,transparent)]">ق</span>
            <div>
              <h2 className="text-sm font-semibold leading-tight">قرآني</h2>
              {current.surah && <p className="text-[11px] text-muted">سورة {surahs[current.surah - 1]?.name}</p>}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {menu && feat.find && (
              <button onClick={run(menu.onToggleFind)} aria-label="بحث في المصحف" title="بحث في المصحف"
                className="grid size-9 place-items-center rounded-full bg-bg/70 text-muted transition hover:bg-accent-soft hover:text-accent">
                <Icon d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5" className="size-4.5" />
              </button>
            )}
            <button onClick={onClose} aria-label="إغلاق"
              className="grid size-9 place-items-center rounded-full bg-bg/70 text-muted transition hover:bg-accent-soft hover:text-ink">
              <CloseIcon className="size-4" />
            </button>
          </div>
        </div>

        {/* Section switcher tabs */}
        <div className="px-4 pb-3">
          <div className="scroll-none flex gap-0.5 overflow-x-auto rounded-xl border border-line bg-bg p-0.5">
            {menu && tabBtn('menu', 'القائمة')}{tabBtn('surah', 'السور')}{tabBtn('juz', 'الأجزاء')}{showMarksTab && tabBtn('marks', 'العلامات')}{tabs.notes && tabBtn('notes', 'الملاحظات')}
          </div>
          {(tab === 'surah' || tab === 'notes') && (
            <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'surah' ? 'ابحث باسم السورة أو رقمها' : 'ابحث في الملاحظات'}
              className="mt-3 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none placeholder:text-muted/70 focus:border-accent" />
          )}
        </div>

        <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6">
          {tab === 'menu' && menu && (
            <div>
              {/* Section 1: الأدوات والخواص */}
              <div className={secBand}>الأدوات والخواص</div>
              <div className="py-1">
                {toolItems.map(item => (
                  <button key={item.label} onClick={item.fn} className={`${menuRow} ${item.on ? 'text-accent' : ''}`}>
                    <Icon d={item.d} className={`size-5 shrink-0 ${item.on ? 'text-accent' : 'text-muted'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-snug">{item.label}</span>
                      {item.sub && <span className="mt-0.5 block text-[11px] text-muted">{item.sub}</span>}
                    </span>
                    {item.on && <span className="size-2 shrink-0 rounded-full bg-accent" />}
                  </button>
                ))}
              </div>

              {/* Section 2: العرض والتخصيص */}
              <div className={secBand}>العرض والتخصيص</div>
              <div className="py-1">
                <button onClick={menu.onToggleTheme} role="switch" aria-checked={menu.theme === 'dark'} className={menuRow}>
                  <Icon d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" className={`size-5 shrink-0 ${menu.theme === 'dark' ? 'text-accent' : 'text-muted'}`} />
                  <span className="flex-1 text-[15px]">القراءة الليلية</span>
                  <Switch on={menu.theme === 'dark'} />
                </button>

                {feat.hifzTest && (
                  <button onClick={run(menu.onToggleHifzTest)} role="switch" aria-checked={menu.hifzTest} className={menuRow}>
                    <Icon d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1" className={`size-5 shrink-0 ${menu.hifzTest ? 'text-accent' : 'text-muted'}`} />
                    <span className="flex-1 text-[15px]">إخفاء الآيات للتسميع</span>
                    <Switch on={menu.hifzTest} />
                  </button>
                )}

                {keepAwakeSupported && (
                  <button onClick={() => setKeepAwake(!keepAwake)} role="switch" aria-checked={keepAwake} className={menuRow}>
                    <Icon d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83" className={`size-5 shrink-0 ${keepAwake ? 'text-accent' : 'text-muted'}`} />
                    <span className="flex-1 text-[15px]">عدم إطفاء الشاشة</span>
                    <Switch on={keepAwake} />
                  </button>
                )}

                {feat.horizontal && (
                  <div className="flex min-h-12 items-center gap-3.5 px-5 py-2.5">
                    <Icon d="M7 4v16M7 4l-3 3M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3" className="size-5 shrink-0 text-muted" />
                    <span className="flex-1 text-[15px]">اتجاه المصحف</span>
                    <div className="inline-flex rounded-full border border-line bg-bg p-0.5 text-xs">
                      {([['book', 'أفقي'], ['scroll', 'رأسي']] as const).map(([m, label]) => (
                        <button key={m} onClick={() => { onClose(); menu.onMode(m) }} aria-pressed={menu.mode === m}
                          className={`rounded-full px-3 py-1 font-medium transition ${menu.mode === m ? 'bg-accent text-bg' : 'text-muted hover:text-ink'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {rotationSupported && (
                  <div className="flex min-h-12 items-center gap-3.5 px-5 py-2.5">
                    <Icon d="M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4" className="size-5 shrink-0 text-muted" />
                    <span className="flex-1 text-[15px]">دوران الشاشة</span>
                    <div className="inline-flex rounded-full border border-line bg-bg p-0.5 text-[11px]">
                      {ROTATIONS.map(([m, label]) => (
                        <button key={m} onClick={() => setRotation(m)} aria-pressed={rotation === m}
                          className={`rounded-full px-2.5 py-1 font-medium transition ${rotation === m ? 'bg-accent text-bg' : 'text-muted hover:text-ink'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {feat.display && (
                  <div className="px-5 py-3">
                    <button onClick={run(menu.onOpenDisplay)} className="flex w-full items-center gap-3.5 text-right transition hover:text-accent">
                      <Icon d="M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.4-4-8.5-9-8.5z" className="size-5 shrink-0 text-muted" />
                      <span className="flex-1 text-[15px]">لوّن مصحفك</span>
                      <span className="text-xs text-accent">المزيد</span>
                    </button>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      {THEMES.map(t => {
                        const active = settings.theme === t.id && !customColors
                        return (
                          <button
                            key={t.id}
                            onClick={() => setSettings({ theme: t.id, page: null, ink: null })}
                            title={t.name}
                            aria-label={`سمة ${t.name}`}
                            aria-pressed={active}
                            className={`grid size-8 place-items-center rounded-full border transition ${active ? 'scale-110 border-accent ring-2 ring-accent/45' : 'border-line/80 hover:scale-105'}`}
                            style={{ background: t.page, color: t.ink }}
                          >
                            <span className="font-quran text-[11px] leading-none">ق</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {!feat.display && (
                  <button onClick={run(menu.onOpenDisplay)} className={menuRow}>
                    <Icon d="M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.4-4-8.5-9-8.5z" className="size-5 shrink-0 text-muted" />
                    <span className="flex-1 text-[15px]">حجم الخط والعرض</span>
                  </button>
                )}
              </div>

              {/* Section 3: مكتبات */}
              {libraryItems.length > 0 && (
                <>
                  <div className={secBand}>مكتبات</div>
                  <div className="py-1">
                    {libraryItems.map(item => (
                      <button key={item.label} onClick={item.fn} className={`${menuRow} ${item.on ? 'text-accent' : ''}`}>
                        <Icon d={item.d} className={`size-5 shrink-0 ${item.on ? 'text-accent' : 'text-muted'}`} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] leading-snug">{item.label}</span>
                          {item.sub && <span className="mt-0.5 block text-[11px] text-muted">{item.sub}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {/* Section 4: أخرى والتحكم في الميزات */}
              <div className={secBand}>أخرى</div>
              <div className="py-1">
                <button onClick={() => setManageOpen(o => !o)} aria-expanded={manageOpen} className={menuRow}>
                  <Icon d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z" className={`size-5 shrink-0 ${manageOpen ? 'text-accent' : 'text-muted'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">التحكم في الميزات</span>
                    <span className="mt-0.5 block text-[11px] text-muted">مفعّل {toArabicDigits(enabledCount)} من {toArabicDigits(visibleFeatures.length)} ميزة</span>
                  </span>
                  {manageOpen ? <ChevronUpIcon className="size-4 text-muted" /> : <ChevronDownIcon className="size-4 text-muted" />}
                </button>

                {manageOpen && (
                  <div className="mx-4 mb-2 rounded-2xl border border-line bg-bg/60 p-3">
                    <div className="flex items-center justify-between gap-2 pb-2.5">
                      <span className="text-xs font-medium text-muted">باقات سريعة</span>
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
                      {visibleFeatures.map(f => (
                        <button key={f.id} role="switch" aria-checked={feat[f.id]} onClick={() => setFeature(f.id, !feat[f.id])}
                          className="flex min-h-10 w-full items-center justify-between gap-3 py-2 text-right text-xs transition hover:text-accent">
                          <span className={feat[f.id] ? 'text-ink' : 'text-muted'}>{f.label}</span>
                          <Switch on={feat[f.id]} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button onClick={goHash('#/features')} className={menuRow}>
                  <Icon d="M12 2a10 10 0 100 20 10 10 0 000-20zM12 16v-4M12 8h.01" className="size-5 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug">دليل الميزات</span>
                    <span className="mt-0.5 block text-[11px] text-muted">التعرّف على جميع إمكانيات التطبيق</span>
                  </span>
                </button>
              </div>
            </div>
          )}

          {tab === 'surah' && <div className="px-2 pt-1">
            {shownSurahs.map(s => (
              <button key={s.id} className={`${navRow} ${s.id === current.surah ? 'bg-accent-soft/70' : ''}`} data-current={s.id === current.surah || undefined}
                onClick={() => onSurah(s.id)}>
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg border text-xs tabular-nums ${s.id === current.surah ? 'border-accent text-accent' : 'border-line text-muted'}`}>{toArabicDigits(s.id)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-quran text-lg leading-tight">{s.name}</span>
                  <span className="block text-[11px] text-muted">{s.revelation === 'makkah' ? 'مكية' : 'مدنية'} · {toArabicDigits(s.versesCount)} آية</span>
                </span>
                <span className="text-[11px] text-muted tabular-nums">ص {toArabicDigits(s.startPage)}</span>
              </button>
            ))}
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
                      className={`rounded-xl border px-2 py-3 text-center transition hover:border-accent/60 hover:bg-accent-soft ${d.number === current.juz ? 'border-accent bg-accent-soft text-accent' : 'border-line'}`}>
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
                      className={`rounded-xl border px-2 py-2.5 text-center transition hover:border-accent/60 hover:bg-accent-soft ${d.number === current.hizb ? 'border-accent bg-accent-soft text-accent' : 'border-line'}`}>
                      <span className="block text-[11px] text-muted">الحزب</span>
                      <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
                      <span className="block text-[10px] text-muted">ج {toArabicDigits(Math.ceil(d.number / 2))} · ص {toArabicDigits(d.startPage)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'marks' && showMarksTab && (
            <div className="px-2">
              {tabs.bookmark && (
                <div className="mb-2">
                  <h3 className="mb-1.5 mt-3 px-3 text-xs font-medium text-muted">علامات الصفحات</h3>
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
                    <p className="px-4 py-3 text-center text-xs text-muted">لا توجد علامات صفحات بعد. اضغط أيقونة العلامة في الأعلى لحفظ الصفحة.</p>
                  )}
                </div>
              )}
              {tabs.marks && <AllMarks surahs={surahs} onGo={onVerse} />}
            </div>
          )}

          {tab === 'notes' && tabs.notes && <div className="px-2 pt-1">
            {shownNotes.length ? shownNotes.map(n => (
              <button key={`${n.s}:${n.a}`} className={`${navRow} items-start`} onClick={() => onVerse(n.s, n.a, n.page)}>
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-accent/40 text-accent">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></svg>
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
          </div>}
        </div>
      </aside>
    </div>
  )
}
