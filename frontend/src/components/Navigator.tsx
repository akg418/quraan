import { useEffect, useMemo, useRef, useState } from 'react'
import type { Division, Surah } from '../api'
import { normalizeArabic, toArabicDigits } from '../api'
import { useFeatures } from '../features'
import { useNotes } from '../notes'
import { CAN_DOWNLOAD } from '../offline'
import { ROTATIONS, rotationSupported, setRotation, useRotation } from '../orientation'
import { keepAwakeSupported, setKeepAwake, useKeepAwake } from '../wakelock'
import { AllMarks } from './Marks'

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

const Icon = ({ d, className = 'size-4.5 shrink-0' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)

// Side panel opened from inside the reader: tools/settings menu, or jump to any surah / juz / mark / note.
export default function Navigator({ tab: initial = 'surah', tabs, menu, surahs, juz, current, onClose, onSurah, onJuz, onVerse }: {
  tab?: NavTab
  tabs: { marks: boolean; notes: boolean } // optional tabs that are switched on
  menu?: DrawerMenu
  surahs: Surah[]
  juz: Division[]
  current: { surah?: number; juz?: number }
  onClose: () => void
  onSurah: (id: number) => void
  onJuz: (n: number) => void
  onVerse: (s: number, a: number, page: number) => void
}) {
  const [tab, setTab] = useState<Tab>(initial)
  useEffect(() => setTab(initial), [initial])
  const [q, setQ] = useState('')
  const notes = useNotes()
  const feat = useFeatures()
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
    <button onClick={() => setTab(t)} className={`flex-1 shrink-0 rounded-lg px-2 py-1.5 text-xs whitespace-nowrap transition sm:text-[13px] ${tab === t ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
      {label}{count ? <span className="mr-1 text-[11px] tabular-nums opacity-70">({toArabicDigits(count)})</span> : null}
    </button>
  )
  const row = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right transition hover:bg-accent-soft'
  const secTitle = 'px-3 pt-3 pb-1.5 text-[11px] font-medium text-muted'
  const run = (fn: () => void) => () => { onClose(); fn() }
  const goHash = (hash: string) => () => { onClose(); location.hash = hash }

  const toolItems = menu ? ([
    feat.find && ['بحث في المصحف', menu.findOpen, run(menu.onToggleFind), 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5'],
    feat.hifzTest && ['اختبار الحفظ', menu.hifzTest, run(menu.onToggleHifzTest), 'M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A9.8 9.8 0 0112 5c5 0 9 4.5 10 7a11 11 0 01-3 4.1M6.1 6.1A11.4 11.4 0 002 12c1 2.5 5 7 10 7a9.6 9.6 0 004.3-1'],
    feat.tafsir && ['التفسير', menu.tafsirOpen, run(menu.onOpenTafsir), 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5'],
    feat.recitation && ['الاستماع', menu.playerOpen, run(menu.onTogglePlayer), 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012-2h1v7H6a2 2 0 01-2-2zM20 14a2 2 0 00-2-2h-1v7h1a2 2 0 002-2z'],
  ].filter(Boolean) as [string, boolean, () => void, string][]) : []

  const libraryItems = menu ? ([
    feat.marks && ['علاماتي (الفواصل والتمييز)', false, () => setTab('marks'), 'M6 3h12v18l-6-4.5L6 21z'],
    feat.notes && ['الملاحظات', false, () => setTab('notes'), 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4'],
    feat.similar && ['المتشابهات', false, goHash('#/similar'), 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2'],
    feat.hifzPage && ['الحفظ والمراجعة', false, goHash('#/hifz'), 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4'],
    feat.recite && ['تسميع الآيات', false, goHash('#/recite'), 'M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2'],
    CAN_DOWNLOAD && feat.downloads && ['التنزيلات', false, goHash('#/downloads'), 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14'],
  ].filter(Boolean) as [string, boolean, () => void, string][]) : []

  return (
    <div className="fixed inset-0 z-[55]" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside role="dialog" aria-label={tab === 'menu' ? 'القائمة' : 'انتقال سريع'}
        className="nav-panel absolute inset-y-0 right-0 flex w-[min(380px,92vw)] flex-col border-l border-line bg-bg-2/97 shadow-2xl backdrop-blur">
        <div className="flex items-center justify-between px-4 pt-4">
          <h2 className="text-sm font-medium">{tab === 'menu' ? 'القائمة' : 'انتقال سريع'}</h2>
          <button onClick={onClose} aria-label="إغلاق" className="grid size-8 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="px-4 pt-3">
          <div className="scroll-none flex gap-0.5 overflow-x-auto rounded-xl border border-line bg-bg p-0.5">
            {menu && tabBtn('menu', 'القائمة')}{tabBtn('surah', 'السور')}{tabBtn('juz', 'الأجزاء')}{tabs.marks && tabBtn('marks', 'العلامات')}{tabs.notes && tabBtn('notes', 'الملاحظات')}
          </div>
          {(tab === 'surah' || tab === 'notes') && (
            <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'surah' ? 'ابحث باسم السورة أو رقمها' : 'ابحث في الملاحظات'}
              className="mt-3 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none placeholder:text-muted/70 focus:border-accent" />
          )}
        </div>

        <div ref={list} className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
          {tab === 'menu' && menu && (
            <div className="space-y-1">
              {toolItems.length > 0 && (
                <section>
                  <h3 className={secTitle}>أدوات</h3>
                  {toolItems.map(([label, on, fn, d]) => (
                    <button key={label} onClick={fn} className={`${row} text-sm ${on ? 'bg-accent-soft/70 text-accent' : ''}`}>
                      <Icon d={d} className={`size-5 shrink-0 ${on ? 'text-accent' : 'text-muted'}`} />
                      <span className="flex-1">{label}</span>
                      {on && <span className="size-2 rounded-full bg-accent" />}
                    </button>
                  ))}
                  <div className="mx-3 mt-2 h-px bg-line/60" />
                </section>
              )}

              <section>
                <h3 className={secTitle}>عرض وتخصيص</h3>
                {feat.horizontal && (
                  <div className="px-3 py-1.5">
                    <div className="mb-1.5 text-xs text-muted">طريقة العرض</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([
                        ['book', 'أفقي', 'M3 6h7v12H3zM14 6h7v12h-7z'],
                        ['scroll', 'رأسي', 'M7 3h10v7H7zM7 14h10v7H7z'],
                      ] as const).map(([m, label, d]) => (
                        <button key={m} onClick={() => { onClose(); menu.onMode(m) }} aria-pressed={menu.mode === m}
                          className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs transition ${menu.mode === m ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                          <Icon d={d} className="size-4" />{label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {rotationSupported && (
                  <div className="px-3 py-1.5">
                    <div className="mb-1.5 text-xs text-muted">دوران الشاشة</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {ROTATIONS.map(([m, label, d]) => (
                        <button key={m} onClick={() => setRotation(m)} aria-pressed={rotation === m}
                          className={`flex items-center justify-center gap-1 rounded-xl border py-2 text-xs transition ${rotation === m ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                          <Icon d={d} className="size-4" />{label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <button onClick={run(menu.onOpenDisplay)} className={`${row} text-sm`}>
                  <Icon d="M12 3a9 9 0 100 18c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5H17a4 4 0 004-4c0-4.4-4-8.5-9-8.5z" className="size-5 shrink-0 text-muted" />
                  <span className="flex-1">الخط والألوان والمصحف</span>
                </button>
                <button onClick={menu.onToggleTheme} className={`${row} text-sm`}>
                  <Icon d={menu.theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} className="size-5 shrink-0 text-muted" />
                  <span className="flex-1">{menu.theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}</span>
                </button>
                {keepAwakeSupported && (
                  <button onClick={() => setKeepAwake(!keepAwake)} role="switch" aria-checked={keepAwake} className={`${row} text-sm`}>
                    <Icon d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83" className={`size-5 shrink-0 ${keepAwake ? 'text-accent' : 'text-muted'}`} />
                    <span className="flex-1">إبقاء الشاشة مضاءة</span>
                    <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${keepAwake ? 'bg-accent' : 'bg-line'}`}>
                      <span className={`absolute top-0.5 size-4 rounded-full bg-bg transition-all ${keepAwake ? 'right-0.5' : 'right-4.5'}`} />
                    </span>
                  </button>
                )}
                <div className="mx-3 mt-2 h-px bg-line/60" />
              </section>

              {libraryItems.length > 0 && (
                <section>
                  <h3 className={secTitle}>مكتبات</h3>
                  {libraryItems.map(([label, on, fn, d]) => (
                    <button key={label} onClick={fn} className={`${row} text-sm ${on ? 'text-accent' : ''}`}>
                      <Icon d={d} className="size-5 shrink-0 text-muted" />
                      <span className="flex-1">{label}</span>
                    </button>
                  ))}
                  <div className="mx-3 mt-2 h-px bg-line/60" />
                </section>
              )}

              <section>
                <h3 className={secTitle}>أخرى</h3>
                <button onClick={goHash('#/features')} className={`${row} text-sm`}>
                  <Icon d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z" className="size-5 shrink-0 text-muted" />
                  <span className="flex-1">المميزات (فتح وقفل)</span>
                </button>
                <button onClick={run(menu.onHome)} className={`${row} text-sm`}>
                  <Icon d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z" className="size-5 shrink-0 text-muted" />
                  <span className="flex-1">الفهرس (الصفحة الرئيسية)</span>
                </button>
              </section>
            </div>
          )}

          {tab === 'surah' && shownSurahs.map(s => (
            <button key={s.id} className={`${row} ${s.id === current.surah ? 'bg-accent-soft/70' : ''}`} data-current={s.id === current.surah || undefined}
              onClick={() => onSurah(s.id)}>
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg border text-xs tabular-nums ${s.id === current.surah ? 'border-accent text-accent' : 'border-line text-muted'}`}>{toArabicDigits(s.id)}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-quran text-lg leading-tight">{s.name}</span>
                <span className="block text-[11px] text-muted">{s.revelation === 'makkah' ? 'مكية' : 'مدنية'} · {toArabicDigits(s.versesCount)} آية</span>
              </span>
              <span className="text-[11px] text-muted tabular-nums">ص {toArabicDigits(s.startPage)}</span>
            </button>
          ))}
          {tab === 'surah' && shownSurahs.length === 0 && <p className="p-6 text-center text-sm text-muted">لا توجد سورة بهذا الاسم</p>}

          {tab === 'juz' && (
            <div className="grid grid-cols-3 gap-2 p-2">
              {juz.map(d => (
                <button key={d.number} data-current={d.number === current.juz || undefined} onClick={() => onJuz(d.number)}
                  className={`rounded-xl border px-2 py-3 text-center transition hover:border-accent/60 hover:bg-accent-soft ${d.number === current.juz ? 'border-accent bg-accent-soft text-accent' : 'border-line'}`}>
                  <span className="block text-[11px] text-muted">الجزء</span>
                  <span className="block text-lg tabular-nums">{toArabicDigits(d.number)}</span>
                  <span className="block text-[10px] text-muted">ص {toArabicDigits(d.startPage)}</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'marks' && tabs.marks && <AllMarks surahs={surahs} onGo={onVerse} />}

          {tab === 'notes' && tabs.notes && (shownNotes.length ? shownNotes.map(n => (
            <button key={`${n.s}:${n.a}`} className={`${row} items-start`} onClick={() => onVerse(n.s, n.a, n.page)}>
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
          ))}
        </div>
      </aside>
    </div>
  )
}
