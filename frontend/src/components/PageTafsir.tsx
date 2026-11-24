import { useEffect, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import { TAFASIR, fetchPageTafsir, openTafsir, setPageTafsir, setTafsirSource, setTafsirWidth, useTafsir } from '../meanings'

type Item = { key: string; html: string; page: number }

// Tafsir of everything on the open page(s), docked beside the mushaf and following page turns.
export default function PageTafsir({ pages, surahs, width, maxWidth, docked, top, bottom, onGo }: {
  pages: number[]; surahs: Surah[]; width: number; maxWidth: number; docked: boolean; top: number; bottom: number; onGo: (s: number, a: number, p: number) => void
}) {
  const t = useTafsir()
  const [items, setItems] = useState<Item[] | null>(null)
  const [err, setErr] = useState('')
  const pk = pages.join(',')

  useEffect(() => {
    let live = true
    setItems(null); setErr('')
    Promise.all(pages.map(p => fetchPageTafsir(t.source, p).then(rows => rows.map(r => ({ ...r, page: p })))))
      .then(all => { if (live) setItems(all.flat()) })
      .catch(() => { if (live) setErr('تعذّر تحميل التفسير. اتأكد إنك متصل بالإنترنت.') })
    return () => { live = false }
  }, [pk, t.source]) // eslint-disable-line react-hooks/exhaustive-deps

  // drag the inner edge to resize (the panel sits on the left, so its width is the pointer's x)
  const [dragging, setDragging] = useState(false)
  const clamp = (w: number) => Math.max(docked ? 300 : 260, Math.min(maxWidth, w))
  const onDown = (e: React.PointerEvent) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDragging(true) }
  const onMove = (e: React.PointerEvent) => { if (dragging) setTafsirWidth(clamp(e.clientX)) }
  const onUp = (e: React.PointerEvent) => { if (!dragging) return; setDragging(false); setTafsirWidth(clamp(e.clientX), true) }
  const nudge = (e: React.KeyboardEvent) => { const d = e.key === 'ArrowRight' ? 20 : e.key === 'ArrowLeft' ? -20 : 0; if (d) { e.preventDefault(); setTafsirWidth(clamp(width + d), true) } }

  let lastSurah = 0
  return (
    <aside aria-label="تفسير الصفحة" style={docked ? { width, top, bottom } : { width, top: 0, bottom: 0 }}
      className={`tafsir-panel fixed left-0 flex flex-col border-line bg-bg-2/97 backdrop-blur ${docked ? 'z-[45] rounded-r-2xl border-y border-r' : 'z-[56] border-r shadow-2xl'}`}>
      <div role="separator" aria-orientation="vertical" aria-label="غيّر عرض التفسير" tabIndex={0} title="اسحب لتكبير أو تصغير التفسير"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={nudge} onDoubleClick={() => setTafsirWidth(420, true)}
        className={`group absolute inset-y-0 -right-2 z-10 flex w-4 cursor-col-resize touch-none items-center justify-center ${dragging ? '' : ''}`}>
        <span className={`h-12 w-1 rounded-full transition ${dragging ? 'bg-accent' : 'bg-line group-hover:bg-accent/70'}`} />
      </div>
      {dragging && <div className="fixed inset-0 z-[70] cursor-col-resize" />}{/* keeps the cursor and stops text selection while dragging */}
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <svg viewBox="0 0 24 24" className="size-5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" /></svg>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">تفسير {pages.length > 1 ? 'الصفحتين' : 'الصفحة'} {pages.map(p => toArabicDigits(p)).join(' و')}</div>
          <div className="text-[11px] text-muted">{TAFASIR.find(x => x.id === t.source)?.name} · بيتغيّر مع تقليب الصفحات</div>
        </div>
        <button onClick={() => setPageTafsir(false)} aria-label="إغلاق التفسير" className="grid size-8 place-items-center rounded-full text-muted hover:bg-accent-soft hover:text-ink">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-line/60 px-4 py-2">
        {TAFASIR.map(x => (
          <button key={x.id} onClick={() => setTafsirSource(x.id)}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition ${t.source === x.id ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>{x.name}</button>
        ))}
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-10">
        {err && <p className="py-6 text-sm text-muted">{err}</p>}
        {!items && !err && <div className="space-y-2 pt-3">{[92, 100, 70, 96, 84, 60].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-line/60" style={{ width: `${w}%` }} />)}</div>}
        {items?.map(it => {
          const [s, a] = it.key.split(':').map(Number)
          const head = s !== lastSurah
          lastSurah = s
          return (
            <div key={it.key}>
              {head && <div className="mt-4 mb-1 font-quran text-lg text-accent">سورة {surahs[s - 1]?.name}</div>}
              <div className="group border-b border-line/50 py-2.5">
                <div className="mb-1 flex items-center gap-2">
                  <button onClick={() => onGo(s, a, it.page)} className="rounded-full border border-accent/40 px-2 text-xs tabular-nums text-accent transition hover:bg-accent-soft" title="ورّيني الآية في المصحف">﴿{toArabicDigits(a)}﴾</button>
                  <button onClick={() => openTafsir(s, a)} className="text-[11px] text-muted opacity-0 transition group-hover:opacity-100 hover:text-accent" title="تفاسير تانية ومعاني الكلمات">المزيد</button>
                </div>
                {it.html.trim()
                  ? <div className="tafsir-text text-[15px] leading-loose text-ink/90" dangerouslySetInnerHTML={{ __html: it.html }} />
                  : <p className="text-xs text-muted">مفسّرة مع الآية اللي قبلها.</p>}
              </div>
            </div>
          )
        })}
        <p className="mt-6 text-center text-[10px] text-muted">التفاسير من quran.com</p>
      </div>
    </aside>
  )
}
