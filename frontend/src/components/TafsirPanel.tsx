import { useEffect, useRef, useState } from 'react'
import type { Surah } from '../api'
import { pageOf, toArabicDigits, tied } from '../api'
import type { MeaningRow } from '../meanings'
import { TAFASIR, bookCount, bookName, closeTafsir, fetchAsbab, fetchTafsir, loadPageMeanings, setGharibBook, setPanelTab, setTafsirSource, setTafsirVerse, setTafsirWidth, useTafsir, verseMeanings } from '../meanings'
import type { PanelTab } from '../meanings'
import { IRAB } from '../tafsirBooks'
import { CloseButton } from './Icons'
import Failed from './Failed'
import { leaves } from '../leaves'
import { useBack } from '../back'
import { setPinnedVerse } from '../verseFocus'

type V = { s: number; a: number; p: number; words: string[] }

// Side panel: the verse, its tafsir (choice of 11 classical/modern works), its i'rab and the
// meanings of its uncommon words from three غريب books.
// dock: on a wide screen it stands beside the mushaf, this wide (up to dockMax), with the page free to read and press: a
// press on a verse's number brings its tafsir. 0: it opens over the page.
export default function TafsirPanel({ surahs, dock, dockMax, onScreen, onGo }: { surahs: Surah[]; dock: number; dockMax: number; onScreen: (p: number) => boolean; onGo: (s: number, a: number, p: number) => void }) {
  const t = useTafsir()
  const stepped = useRef(false) // moved by its own buttons, not by a press on the page
  const [verse, setVerse] = useState<V | null>(null)
  const [tafsir, setTafsir] = useState<{ html: string; verses: string[] } | null>(null)
  const [err, setErr] = useState('')
  const [rows, setRows] = useState<MeaningRow[]>([])
  const [meanings, setMeanings] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  const retry = () => setAttempt(n => n + 1)
  const [asbab, setAsbab] = useState<{ book: string; html: string }[] | null>(null)
  const [asbabErr, setAsbabErr] = useState(false)
  const source = t.tab === 'irab' ? IRAB : t.source
  useEffect(() => {
    if (t.tab !== 'asbab') return
    let live = true
    setAsbab(null); setAsbabErr(false)
    fetchAsbab(t.s, t.a).then(x => live && setAsbab(x)).catch(() => live && setAsbabErr(true))
    return () => { live = false }
  }, [t.tab, t.s, t.a, attempt])

  useEffect(() => {
    const ctl = new AbortController()
    setVerse(null); setRows([]); setMeanings('loading')
    fetch(`/api/verse?s=${t.s}&a=${t.a}`, { signal: ctl.signal }).then(r => r.json()).then(async d => {
      const page = pageOf(d.verse)
      setVerse(d.verse)
      await loadPageMeanings(page)
      if (!ctl.signal.aborted) { setRows(verseMeanings(t.s, t.a) ?? []); setMeanings('ready') }
    }).catch(() => { if (!ctl.signal.aborted) setMeanings('failed') })
    return () => ctl.abort()
  }, [t.s, t.a, attempt])
  useEffect(() => {
    if (t.tab !== 'tafsir' && t.tab !== 'irab') return
    let live = true
    setTafsir(null); setErr('')
    fetchTafsir(source, t.s, t.a).then(x => {
      if (!live) return
      setTafsir(x)
      // the verses either side, for the next and previous buttons
      for (const a of [t.a + 1, t.a - 1]) if (a >= 1 && a <= (surahs[t.s - 1]?.versesCount ?? 0)) fetchTafsir(source, t.s, a).catch(() => {})
    }).catch(() => live && setErr(`تعذّر تحميل ${t.tab === 'irab' ? 'الإعراب' : 'التفسير'}. تأكّد من اتصالك بالإنترنت.`))
    return () => { live = false }
  }, [source, t.s, t.a, t.tab, surahs, attempt])
  useEffect(() => {
    if (dock) return // the reader's own Esc closes it (App)
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTafsir() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [!dock]) // eslint-disable-line react-hooks/exhaustive-deps
  // beside the page: the verse it explains is softly shaded there, and the page follows when the next verse is on another
  useEffect(() => {
    setPinnedVerse(dock ? `${t.s}:${t.a}` : null)
    return () => setPinnedVerse(null)
  }, [!dock, t.s, t.a]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dock && verse && stepped.current && !onScreen(pageOf(verse))) onGo(verse.s, verse.a, pageOf(verse)); if (verse) stepped.current = false }, [verse]) // eslint-disable-line react-hooks/exhaustive-deps

  useBack(true, closeTafsir)

  const [vw, setVw] = useState(innerWidth)
  useEffect(() => { const on = () => setVw(innerWidth); addEventListener('resize', on); return () => removeEventListener('resize', on) }, [])
  const phone = vw < 640
  // width limits: 320px up to 85% of the screen (and never past 1000px)
  const clampW = (w: number) => Math.round(dock ? Math.max(340, Math.min(w, dockMax)) : Math.max(320, Math.min(w, vw * 0.85, 1000)))
  const count = (s: number) => surahs[s - 1]?.versesCount ?? 0
  const step = (d: 1 | -1) => {
    let { s, a } = t
    a += d
    if (a < 1) { if (s === 1) return; s--; a = count(s) }
    if (a > count(s)) { if (s === 114) return; s++; a = 1 }
    stepped.current = true
    setTafsirVerse(s, a)
  }
  // group meanings by the words they explain, in verse order
  const groups = new Map<string, { text: string; pos: number; items: MeaningRow[] }>()
  for (const r of [...rows].sort((x, y) => (x[0] || 999) - (y[0] || 999) || x[2] - y[2])) {
    const key = r[0] ? `${r[0]}:${r[1]}` : `x:${r[3]}`
    const g = groups.get(key) ?? { text: r[3], pos: r[0], items: [] }
    g.items.push(r)
    groups.set(key, g)
  }
  const span = tafsir && tafsir.verses.length > 1 ? `تفسير الآيات ${toArabicDigits(Number(tafsir.verses[0].split(':')[1]))}–${toArabicDigits(Number(tafsir.verses.at(-1)!.split(':')[1]))} معًا` : ''
  const iconBtn = 'grid size-8 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink disabled:opacity-30'

  return (
    <div ref={leaves} className={`fixed inset-0 ${dock ? 'pointer-events-none z-[46]' : t.over ? 'z-[65]' : 'z-[55]'}`} onPointerDown={e => { if (e.target === e.currentTarget) closeTafsir() }}>
      {!dock && <div className="fade-in absolute inset-0 bg-black/35 backdrop-blur-[1px]" onClick={closeTafsir} />}
      <aside role={dock ? 'complementary' : 'dialog'} aria-label="التفسير" style={phone ? undefined : { width: dock || clampW(t.width) }}
        className={`tafsir-panel absolute flex flex-col ${dock ? 'pointer-events-auto bg-bg-2' : 'bg-bg-2/98 shadow-2xl backdrop-blur'} ${phone ? 'sheet-up inset-x-0 bottom-0 h-[84dvh] rounded-t-3xl border-t border-line' : 'inset-y-0 left-0 border-r border-line'}`}>
        {phone && <div className="mx-auto mt-2.5 mb-0.5 h-1 w-10 shrink-0 rounded-full bg-line/90" aria-hidden="true" />}
        {/* drag the edge to widen or narrow the panel (within limits); double-click resets */}
        {!phone && (
          <div role="separator" aria-orientation="vertical" aria-label="تغيير عرض لوحة التفسير" title="اسحب لتكبير أو تصغير اللوحة"
            className="group absolute inset-y-0 -right-2 z-20 w-4 cursor-col-resize touch-none"
            onDoubleClick={() => setTafsirWidth(460, true)}
            onPointerDown={e => {
              e.preventDefault()
              const el = e.currentTarget
              el.setPointerCapture(e.pointerId)
              let w = t.width
              const move = (ev: PointerEvent) => { w = clampW(ev.clientX); setTafsirWidth(w) }
              const up = () => { setTafsirWidth(w, true); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }
              el.addEventListener('pointermove', move)
              el.addEventListener('pointerup', up)
              el.addEventListener('pointercancel', up)
            }}>
            <span className="absolute inset-y-0 left-1/2 w-px bg-line transition group-hover:w-[3px] group-hover:bg-accent group-active:w-[3px] group-active:bg-accent" />
            <span className="absolute top-1/2 left-1/2 grid h-12 w-3 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-line bg-bg-2 group-hover:border-accent">
              <span className="h-5 w-px bg-muted" />
            </span>
          </div>
        )}
        <div className="flex items-center gap-1 border-b border-line px-3 py-3">
          <button onClick={() => step(-1)} className={iconBtn} aria-label="الآية السابقة" title="الآية السابقة"><svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg></button>
          <div className="min-w-0 flex-1 text-center">
            <div className="font-quran text-lg leading-[1.8]">سورة {surahs[t.s - 1]?.name}</div>
            <div className="text-[11px] text-muted">آية {toArabicDigits(t.a)}{verse ? ` · صفحة ${toArabicDigits(pageOf(verse))}` : ''}</div>
          </div>
          <button onClick={() => step(1)} className={iconBtn} aria-label="الآية التالية" title="الآية التالية"><svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></button>
          <CloseButton onClick={closeTafsir} className="-my-1 -ml-1" />
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
          {verse && (
            <button disabled={t.over} onClick={() => onGo(verse.s, verse.a, pageOf(verse))} className="mt-4 block w-full rounded-2xl border border-line bg-bg/50 p-4 text-right font-quran text-xl leading-[2.4] transition enabled:hover:border-accent/50" title={t.over ? undefined : 'افتحها في المصحف'}>
              {tied(verse.words.join(' '))} <span className="text-accent/80">﴿{toArabicDigits(verse.a)}﴾</span>
            </button>
          )}

          <div className="mt-3 flex rounded-xl border border-line bg-bg p-0.5">
            {([['tafsir', 'التفسير'], ['irab', 'الإعراب'], ['asbab', 'أسباب النزول'], ['gharib', 'غريب القرآن']] as [PanelTab, string][]).map(([k, label]) => (
              <button key={k} onClick={() => setPanelTab(k)} className={`flex-1 rounded-lg py-1.5 text-sm transition ${t.tab === k ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>{label}</button>
            ))}
          </div>

          {t.tab === 'asbab' && (
            <section className="mt-3">
              {asbabErr ? <Failed text="تعذّر التحميل. تأكّد من اتصالك بالإنترنت." retry={retry} className="py-6" />
                : !asbab ? <div className="space-y-2 pt-1">{[90, 100, 75].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-line/60" style={{ width: `${w}%` }} />)}</div>
                : asbab.length ? asbab.map((x, i) => (
                  <div key={i} className="mb-4 rounded-2xl border border-line p-4">
                    <h4 className="mb-2 text-xs font-medium text-accent">{x.book}</h4>
                    <div className="tafsir-text text-[15px] leading-loose text-ink/90" dangerouslySetInnerHTML={{ __html: x.html }} />
                  </div>
                ))
                : <p className="py-6 text-center text-sm leading-relaxed text-muted">لم يُذكر لهذه الآية سبب نزول في الكتب المتاحة<br /><span className="text-[11px]">(أسباب النزول للواحدي، المحرر في أسباب النزول)</span></p>}
            </section>
          )}

          {t.tab === 'gharib' && (() => {
            const n = Math.max(bookCount(), 4)
            const mine = [...groups.values()].map(g => ({ ...g, items: g.items.filter(r => r[2] === t.gharib) })).filter(g => g.items.length)
            return (
              <section className="mt-3">
                <div className="mb-3 flex flex-wrap gap-1">
                  {Array.from({ length: n }, (_, b) => bookName(b) && (
                    <button key={b} onClick={() => setGharibBook(b)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs transition ${t.gharib === b ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>{bookName(b)}</button>
                  ))}
                </div>
                {mine.length ? (
                  <div className="divide-y divide-line rounded-2xl border border-line">
                    {mine.map((g, i) => (
                      <div key={i} className="px-4 py-2.5">
                        <div className="font-quran text-lg leading-[2.1] text-accent">{g.text}</div>
                        {g.items.map((r, j) => <p key={j} className="mt-0.5 text-[15px] leading-relaxed text-ink/90">{r[4]}</p>)}
                      </div>
                    ))}
                  </div>
                ) : meanings === 'failed' ? <Failed text="تعذّر التحميل. تأكّد من اتصالك بالإنترنت." retry={retry} className="py-6" />
                  : <p className="py-6 text-center text-sm text-muted">{meanings === 'ready' ? 'لا توجد كلمات مشروحة لهذه الآية في هذا الكتاب. جرّب كتابًا آخر.' : 'جارٍ التحميل…'}</p>}
              </section>
            )
          })()}

          {(t.tab === 'tafsir' || t.tab === 'irab') && <>
          {t.tab === 'tafsir' && <div className="sticky top-0 z-10 -mx-4 mt-3 flex flex-wrap gap-1 border-b border-line/60 bg-bg-2/97 px-4 py-2 backdrop-blur">
            {TAFASIR.map(x => (
              <button key={x.id} onClick={() => setTafsirSource(x.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs transition ${t.source === x.id ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>{x.name}</button>
            ))}
          </div>}

          <section className="mt-2">
            {span && <p className="mb-2 text-[11px] text-muted">{span}</p>}
            {err ? <Failed text={err} retry={retry} className="py-6" />
              : !tafsir ? <div className="space-y-2 pt-1">{[90, 100, 75, 95].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-line/60" style={{ width: `${w}%` }} />)}</div>
              : tafsir.html.trim() ? <div className="tafsir-text text-[15px] leading-loose text-ink/90" dangerouslySetInnerHTML={{ __html: tafsir.html }} />
              : <p className="text-sm text-muted">تفسير هذه الآية مدمج مع الآيات السابقة لها في هذا الكتاب. جرّب الآية السابقة أو تفسيرًا آخر.</p>}
          </section>

          {t.tab === 'tafsir' && groups.size > 0 && (
            <section className="mt-6">
              <h3 className="mb-2 text-sm font-medium">معاني الكلمات</h3>
              <div className="divide-y divide-line rounded-2xl border border-line">
                {[...groups.values()].map((g, i) => (
                  <div key={i} className="px-4 py-2.5">
                    <div className="font-quran text-lg leading-[2.1] text-accent">{g.text}</div>
                    {g.items.map((r, j) => (
                      <p key={j} className="mt-0.5 text-sm leading-relaxed text-ink/85">{r[4]} <span className="text-[10px] text-muted">— {bookName(r[2])}</span></p>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}
          </>}
        </div>
      </aside>
    </div>
  )
}
