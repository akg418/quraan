import { useEffect, useMemo, useRef, useState } from 'react'
import type { Surah } from '../api'
import { normalizeArabic, pageOf, toArabicDigits } from '../api'
import { surahNamed } from '../surahNames'
import type { Occ } from '../find'
import SurahRow from './SurahRow'
import { clearFind, runFind, selectFind, useFind } from '../find'
import { CloseButton } from './Icons'
import { leaves } from '../leaves'
import { useBack } from '../back'

const SHOWN = 200 // rows of the list: thousands would freeze a phone
// Find-in-mushaf bar: jumps to the nearest match after the reader, shows how many are before/after,
// steps through them, and lists them all to jump anywhere.
export default function FindBar({ surahs, here, top, inBar, onGo, onSurah, onClose }: {
  surahs: Surah[]
  here: number // current page, to start from the nearest match after it
  top: number
  inBar: boolean // wide screens: it stands in the reader's top bar, so it covers no line of the page
  onGo: (o: Occ) => void
  onSurah: (s: Surah) => void // a surah whose name matches the query: opens at its first page
  onClose: () => void
}) {
  const f = useFind()
  const [q, setQ] = useState(f.q)
  const [list, setList] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  // one letter alone is in tens of thousands of places: megabytes to fetch, and nothing anyone looks for
  const run = () => { runFind(normalizeArabic(q).replace(/\s/g, '').length < 2 ? '' : q, here).then(o => o && onGo(o)) }
  // debounce typing, then jump to the nearest occurrence at/after the current page
  useEffect(() => {
    if (q === f.q) return
    const t = setTimeout(run, 280)
    return () => clearTimeout(t)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (list) requestAnimationFrame(() => listRef.current?.querySelector('[data-cur]')?.scrollIntoView({ block: 'center' }))
  }, [list, f.idx])

  // the same box finds surahs by name or number: they sit above the verse matches
  const surahHits = useMemo(() => {
    const raw = q.trim().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    if (/^\d+$/.test(raw)) return surahs.filter(x => x.id === +raw)
    const name = normalizeArabic(raw).replace(/^(ال)?سور(ه|ة)?\s*/, '').trim()
    const known = name && surahNamed(name, surahs) // «ياسين», «تبارك»
    if (name.length < 2) return known ? [known] : [] // ص, ق and ن
    return surahs.filter(x => normalizeArabic(x.name).includes(name) || x === known).slice(0, 6)
  }, [q, surahs])
  const [moved, setMoved] = useState(false) // going through the matches: the surahs of that name make way for the page
  const step = (d: number) => { setMoved(true); const o = selectFind(f.idx + d); if (o) onGo(o) }
  const close = () => { clearFind(); onClose() }
  useBack(true, close)
  const n = f.occ.length
  const first = Math.max(0, Math.min(f.idx - SHOWN / 2, n - SHOWN))
  const before = f.idx, after = n - f.idx - 1
  const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'

  return (
    <div ref={leaves} role="search" className={`fade-in fixed left-[calc(50%+(var(--dock)-var(--dock-r))/2)] z-[45] -translate-x-1/2 ${inBar ? 'w-[min(560px,calc(100vw-var(--dock)-var(--dock-r)-430px))]' : 'w-[min(560px,calc(100vw-24px))]'}`} style={{ top: inBar ? 4 : `calc(${top}px + var(--sys-top, 0px))` }}>
      <div className={`rounded-2xl border ${inBar ? `border-line bg-bg-2 px-2 ${list || (surahHits.length && !moved) ? 'pb-2 shadow-2xl' : ''}` : 'border-accent/35 bg-bg-2/95 p-2 shadow-2xl backdrop-blur'}`}>
        <div className="flex items-center gap-1.5">
          <svg viewBox="0 0 24 24" className="mr-1 size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input ref={input} value={q} onChange={e => { setQ(e.target.value); setMoved(false) }} placeholder="ابحث في المصحف…"
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); if (q !== f.q || f.error) run(); else step(e.shiftKey ? -1 : 1) }
              if (e.key === 'Escape') close()
            }}
            className={`min-w-0 flex-1 bg-transparent px-1 font-quran text-lg outline-none placeholder:font-ui placeholder:text-sm placeholder:text-muted/70 ${inBar ? 'h-10 leading-10' : 'py-0.5 leading-[2.2]'}`} />
          <span className="shrink-0 px-1 text-xs tabular-nums text-muted">
            {f.loading ? '…' : f.error ? <button onClick={run} title="تعذّر البحث" className="text-accent underline underline-offset-4">تعذّر، أعد المحاولة</button> : f.q && (n ? <><b className="text-ink">{toArabicDigits(f.idx + 1)}</b> من {toArabicDigits(n)}</> : 'لا نتائج')}
          </span>
          {/* RTL: "previous" points right, "next" points left */}
          <button className={iconBtn} disabled={!n} onClick={() => step(-1)} title="السابقة (Shift+Enter)" aria-label="النتيجة السابقة">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 15l-6-6-6 6" /></svg>
          </button>
          <button className={iconBtn} disabled={!n} onClick={() => step(1)} title="التالية (Enter)" aria-label="النتيجة التالية">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          <button className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs transition disabled:opacity-30 ${list ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-accent-soft hover:text-ink'}`}
            disabled={!n} onClick={() => setList(l => !l)} title={list ? 'إخفاء قائمة الآيات' : 'عرض كل الآيات'} aria-label="كل الآيات" aria-expanded={list}>
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></svg>
            الآيات
          </button>
          <CloseButton onClick={close} label="إغلاق البحث" className="-my-1 -ml-1" />
        </div>

        {surahHits.length > 0 && !(inBar && moved) && (
          <div className="mt-1.5 border-t border-line pt-1.5">
            <div className="px-2 pb-1 text-[11px] text-muted">السور</div>
            {surahHits.map(x => <SurahRow key={x.id} s={x} onOpen={() => { close(); onSurah(x) }} />)}
          </div>
        )}

        {n > 0 && !inBar && (
          <div className="mt-1.5 flex items-center justify-between border-t border-line px-2 pt-1.5 text-[11px] text-muted">
            <span>قبلها <b className="tabular-nums text-ink">{toArabicDigits(before)}</b> · بعدها <b className="tabular-nums text-ink">{toArabicDigits(after)}</b></span>
            {f.occ[f.idx] && <span><span className="font-quran text-sm text-ink">سورة {surahs[f.occ[f.idx].s - 1]?.name}</span> – آية {toArabicDigits(f.occ[f.idx].a)} · ص {toArabicDigits(pageOf(f.occ[f.idx]))}</span>}
          </div>
        )}

        {list && n > 0 && (
          <div ref={listRef} className="mt-1.5 max-h-[55vh] overflow-y-auto overscroll-contain border-t border-line pt-1">
            <div className="px-2 pb-1 pt-0.5 text-[11px] text-muted">الآيات ({toArabicDigits(n)})</div>
            {f.occ.slice(first, first + SHOWN).map((o, k) => { const i = first + k; return (
              <button key={i} data-cur={i === f.idx || undefined} onClick={() => { selectFind(i); onGo(o); setList(false) }}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-right transition hover:bg-accent-soft ${i === f.idx ? 'bg-accent-soft' : ''}`}>
                <span className={`mt-1 w-8 shrink-0 text-center text-[10px] tabular-nums ${i === f.idx ? 'text-accent' : 'text-muted'}`}>{toArabicDigits(i + 1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] text-muted">سورة {surahs[o.s - 1]?.name} – آية {toArabicDigits(o.a)} · ص {toArabicDigits(pageOf(o))}</span>
                  <span className="block q-trunc font-quran text-base leading-[2.1] text-ink/90">{o.c}</span>
                </span>
              </button>
            ) })}
            {n > SHOWN && <p className="px-2 py-2 text-center text-[11px] text-muted">تظهر أقرب {toArabicDigits(SHOWN)} آية، فأضف كلمة لتضييق البحث</p>}
          </div>
        )}
      </div>
    </div>
  )
}
