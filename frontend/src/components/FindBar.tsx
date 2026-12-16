import { useEffect, useMemo, useRef, useState } from 'react'
import type { Surah } from '../api'
import { normalizeArabic, toArabicDigits } from '../api'
import type { Occ } from '../find'
import { clearFind, runFind, selectFind, useFind } from '../find'

// Find-in-mushaf bar: jumps to the nearest match after the reader, shows how many are before/after,
// steps through them, and lists them all to jump anywhere.
export default function FindBar({ surahs, here, top, onGo, onSurah, onClose }: {
  surahs: Surah[]
  here: number // current page, to start from the nearest match after it
  top: number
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
  // debounce typing, then jump to the nearest occurrence at/after the current page
  useEffect(() => {
    if (q === f.q) return
    const t = setTimeout(() => runFind(q, here).then(o => o && onGo(o)), 280)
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
    return name.length < 2 ? [] : surahs.filter(x => normalizeArabic(x.name).includes(name)).slice(0, 6)
  }, [q, surahs])
  const step = (d: number) => { const o = selectFind(f.idx + d); if (o) onGo(o) }
  const close = () => { clearFind(); onClose() }
  const n = f.occ.length
  const before = f.idx, after = n - f.idx - 1
  const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'

  return (
    <div role="search" className="fade-in fixed left-1/2 z-[45] w-[min(560px,calc(100vw-24px))] -translate-x-1/2" style={{ top }}>
      <div className="rounded-2xl border border-accent/35 bg-bg-2/95 p-2 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-1.5">
          <svg viewBox="0 0 24 24" className="mr-1 size-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="ابحث في المصحف…"
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); if (q !== f.q) runFind(q, here).then(o => o && onGo(o)); else step(e.shiftKey ? -1 : 1) }
              if (e.key === 'Escape') close()
            }}
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 font-quran text-lg leading-[2.2] outline-none placeholder:font-ui placeholder:text-sm placeholder:text-muted/70" />
          <span className="shrink-0 px-1 text-xs tabular-nums text-muted">
            {f.loading ? '…' : f.q && (n ? <><b className="text-ink">{toArabicDigits(f.idx + 1)}</b> من {toArabicDigits(n)}</> : 'لا نتائج')}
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
          <button className={iconBtn} onClick={close} title="إغلاق (Esc)" aria-label="إغلاق البحث">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        {surahHits.length > 0 && (
          <div className="mt-1.5 border-t border-line pt-1.5">
            <div className="px-2 pb-1 text-[11px] text-muted">السور</div>
            {surahHits.map(x => (
              <button key={x.id} onClick={() => { close(); onSurah(x) }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-right transition hover:bg-accent-soft">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-accent/40 text-sm font-medium tabular-nums text-accent">{toArabicDigits(x.id)}</span>
                <span className="min-w-0 flex-1 font-quran text-lg leading-[1.7]">سورة {x.name}</span>
                <span className="shrink-0 text-[11px] text-muted">{x.revelation === 'makkah' ? 'مكية' : 'مدنية'} · ص {toArabicDigits(x.startPage)}</span>
              </button>
            ))}
          </div>
        )}

        {n > 0 && (
          <div className="mt-1.5 flex items-center justify-between border-t border-line px-2 pt-1.5 text-[11px] text-muted">
            <span>قبلها <b className="tabular-nums text-ink">{toArabicDigits(before)}</b> · بعدها <b className="tabular-nums text-ink">{toArabicDigits(after)}</b></span>
            {f.occ[f.idx] && <span><span className="font-quran text-sm text-ink">سورة {surahs[f.occ[f.idx].s - 1]?.name}</span> – آية {toArabicDigits(f.occ[f.idx].a)} · ص {toArabicDigits(f.occ[f.idx].p)}</span>}
          </div>
        )}

        {list && n > 0 && (
          <div ref={listRef} className="mt-1.5 max-h-[55vh] overflow-y-auto overscroll-contain border-t border-line pt-1">
            <div className="px-2 pb-1 pt-0.5 text-[11px] text-muted">الآيات ({toArabicDigits(n)})</div>
            {f.occ.map((o, i) => (
              <button key={i} data-cur={i === f.idx || undefined} onClick={() => { selectFind(i); onGo(o); setList(false) }}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-right transition hover:bg-accent-soft ${i === f.idx ? 'bg-accent-soft' : ''}`}>
                <span className={`mt-1 w-8 shrink-0 text-center text-[10px] tabular-nums ${i === f.idx ? 'text-accent' : 'text-muted'}`}>{toArabicDigits(i + 1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] text-muted">سورة {surahs[o.s - 1]?.name} – آية {toArabicDigits(o.a)} · ص {toArabicDigits(o.p)}</span>
                  <span className="block truncate font-quran text-base leading-[2.1] text-ink/90">{o.c}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
