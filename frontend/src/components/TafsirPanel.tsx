import { useEffect, useState } from 'react'
import type { Surah } from '../api'
import { toArabicDigits } from '../api'
import type { MeaningRow } from '../meanings'
import { TAFASIR, bookName, closeTafsir, fetchTafsir, loadPageMeanings, setTafsirSource, setTafsirVerse, useTafsir, verseMeanings } from '../meanings'

type V = { s: number; a: number; p: number; words: string[] }

// Side panel: the verse, its tafsir (choice of 7 classical/modern works via quran.com) and the
// meanings of its uncommon words from four غريب books.
export default function TafsirPanel({ surahs, onGo }: { surahs: Surah[]; onGo: (s: number, a: number, p: number) => void }) {
  const t = useTafsir()
  const [verse, setVerse] = useState<V | null>(null)
  const [tafsir, setTafsir] = useState<{ html: string; verses: string[] } | null>(null)
  const [err, setErr] = useState('')
  const [rows, setRows] = useState<MeaningRow[]>([])

  useEffect(() => {
    const ctl = new AbortController()
    setVerse(null); setRows([])
    fetch(`/api/verse?s=${t.s}&a=${t.a}`, { signal: ctl.signal }).then(r => r.json()).then(async d => {
      setVerse(d.verse)
      await loadPageMeanings(d.verse.p).catch(() => null)
      if (!ctl.signal.aborted) setRows(verseMeanings(t.s, t.a) ?? [])
    }).catch(() => {})
    return () => ctl.abort()
  }, [t.s, t.a])
  useEffect(() => {
    let live = true
    setTafsir(null); setErr('')
    fetchTafsir(t.source, t.s, t.a).then(x => live && setTafsir(x)).catch(() => live && setErr('تعذّر تحميل التفسير. اتأكد إنك متصل بالإنترنت.'))
    return () => { live = false }
  }, [t.source, t.s, t.a])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeTafsir() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])

  const count = (s: number) => surahs[s - 1]?.versesCount ?? 0
  const step = (d: 1 | -1) => {
    let { s, a } = t
    a += d
    if (a < 1) { if (s === 1) return; s--; a = count(s) }
    if (a > count(s)) { if (s === 114) return; s++; a = 1 }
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
    <div className="fixed inset-0 z-[55]" onPointerDown={e => { if (e.target === e.currentTarget) closeTafsir() }}>
      <div className="fade-in absolute inset-0 bg-black/30" onClick={closeTafsir} />
      <aside role="dialog" aria-label="التفسير"
        className="tafsir-panel absolute inset-y-0 left-0 flex w-[min(460px,94vw)] flex-col border-r border-line bg-bg-2/97 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-1 border-b border-line px-3 py-3">
          <button onClick={() => step(-1)} className={iconBtn} aria-label="الآية السابقة" title="الآية السابقة"><svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg></button>
          <div className="min-w-0 flex-1 text-center">
            <div className="font-quran text-lg leading-tight">سورة {surahs[t.s - 1]?.name}</div>
            <div className="text-[11px] text-muted">آية {toArabicDigits(t.a)}{verse ? ` · صفحة ${toArabicDigits(verse.p)}` : ''}</div>
          </div>
          <button onClick={() => step(1)} className={iconBtn} aria-label="الآية التالية" title="الآية التالية"><svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg></button>
          <button onClick={closeTafsir} className={iconBtn} aria-label="إغلاق"><svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
          {verse && (
            <button onClick={() => onGo(verse.s, verse.a, verse.p)} className="mt-4 block w-full rounded-2xl border border-line bg-bg/50 p-4 text-right font-quran text-xl leading-[2.1] transition hover:border-accent/50" title="افتحها في المصحف">
              {verse.words.join(' ')} <span className="text-accent/80">﴿{toArabicDigits(verse.a)}﴾</span>
            </button>
          )}

          <div className="sticky top-0 z-10 -mx-4 mt-3 flex flex-wrap gap-1 border-b border-line/60 bg-bg-2/97 px-4 py-2 backdrop-blur">
            {TAFASIR.map(x => (
              <button key={x.id} onClick={() => setTafsirSource(x.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs transition ${t.source === x.id ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>{x.name}</button>
            ))}
          </div>

          <section className="mt-2">
            {span && <p className="mb-2 text-[11px] text-muted">{span}</p>}
            {err ? <p className="text-sm text-muted">{err}</p>
              : !tafsir ? <div className="space-y-2 pt-1">{[90, 100, 75, 95].map((w, i) => <div key={i} className="h-3 animate-pulse rounded bg-line/60" style={{ width: `${w}%` }} />)}</div>
              : tafsir.html.trim() ? <div className="tafsir-text text-[15px] leading-loose text-ink/90" dangerouslySetInnerHTML={{ __html: tafsir.html }} />
              : <p className="text-sm text-muted">تفسير الآية دي جاي مع الآيات اللي قبلها في الكتاب ده. جرّب الآية السابقة أو تفسير تاني.</p>}
          </section>

          {groups.size > 0 && (
            <section className="mt-6">
              <h3 className="mb-2 text-sm font-medium">معاني الكلمات</h3>
              <div className="divide-y divide-line rounded-2xl border border-line">
                {[...groups.values()].map((g, i) => (
                  <div key={i} className="px-4 py-2.5">
                    <div className="font-quran text-lg text-accent">{g.text}</div>
                    {g.items.map((r, j) => (
                      <p key={j} className="mt-0.5 text-sm leading-relaxed text-ink/85">{r[4]} <span className="text-[10px] text-muted">— {bookName(r[2])}</span></p>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="mt-6 text-center text-[10px] text-muted">التفاسير من quran.com · معاني الكلمات من quranpedia.net</p>
        </div>
      </aside>
    </div>
  )
}
