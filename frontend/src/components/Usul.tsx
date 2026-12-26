import { useEffect, useRef, useState } from 'react'
import { loadUsulChapter, loadUsulList, type QiraatSource, type UsulChapter, type UsulTocItem } from '../qiraat'
import { toArabicDigits } from '../api'
import TopNav from './TopNav'
import { SvgIcon } from './Icons'
import Failed from './Failed'

type Props = {
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  onBackToMushaf: () => void
}

function currentUsulId() {
  const m = location.hash.match(/^#\/usul\/([^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : ''
}

export default function Usul({ theme, onToggleTheme, onBackToMushaf }: Props) {
  const [selectedId, setSelectedId] = useState(currentUsulId)
  const [toc, setToc] = useState<UsulTocItem[]>([])
  const [source, setSource] = useState<QiraatSource | undefined>()
  const [chapter, setChapter] = useState<UsulChapter | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const scroller = useRef<HTMLDivElement>(null) // body doesn't scroll (reader), so the page has its own

  useEffect(() => {
    const onHash = () => setSelectedId(currentUsulId())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    let live = true
    loadUsulList()
      .then(d => {
        if (!live) return
        setToc(d.chapters ?? [])
        setSource(d.source)
        if (!selectedId) setLoading(false)
      })
      .catch(() => { if (live) { setErr(true); setLoading(false) } })
    return () => { live = false }
  }, [attempt])

  useEffect(() => {
    if (!selectedId) { setChapter(null); setLoading(false); return }
    let live = true
    setLoading(true)
    setErr(false)
    loadUsulChapter(selectedId)
      .then(c => { if (live) { setChapter(c); setLoading(false); scroller.current?.scrollTo({ top: 0 }) } })
      .catch(() => { if (live) { setErr(true); setLoading(false) } })
    return () => { live = false }
  }, [selectedId, attempt])

  const filtered = query.trim()
    ? toc.filter(c => c.title.includes(query.trim()) || (c.summary ?? '').includes(query.trim()))
    : toc

  const curIdx = selectedId ? toc.findIndex(c => c.id === selectedId) : -1
  const prevCh = curIdx > 0 ? toc[curIdx - 1] : null
  const nextCh = curIdx >= 0 && curIdx < toc.length - 1 ? toc[curIdx + 1] : null

  return (
    <div ref={scroller} className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
      <TopNav theme={theme} onToggleTheme={onToggleTheme} />
      <main>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-accent">
              <SvgIcon d="M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6" className="size-4" />
              <span>أصول القراءات العشر</span>
            </div>
            <h1 className="mt-1 font-quran text-2xl sm:text-3xl">
              {chapter ? chapter.title : 'أصول القراءات — شرح طيبة النشر'}
            </h1>
            <p className="mt-1 text-xs text-muted">
              {source ? toArabicDigits(`${source.name} · ${source.author}`) : 'شرح طيبة النشر في القراءات العشر — أبو القاسم النويري (ت ٨٥٧هـ)'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedId && (
              <button onClick={() => { location.hash = '#/usul' }}
                className="rounded-full border border-line bg-bg-2 px-3.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent">
                فهرس الأبواب
              </button>
            )}
            <button onClick={onBackToMushaf}
              className="rounded-full bg-accent/14 px-3.5 py-1.5 text-xs font-medium text-accent transition hover:bg-accent/22">
              العودة للمصحف
            </button>
          </div>
        </div>

        {loading && <p className="py-12 text-center text-sm text-muted">جارٍ التحميل…</p>}
        {err && <Failed text="تعذّر تحميل أصول القراءات." retry={() => { setErr(false); setLoading(true); setAttempt(n => n + 1) }} className="py-12" />}

        {!loading && !err && !selectedId && (
          <>
            <div className="mb-4">
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="ابحث في أبواب الأصول (الإمالة، الإدغام، المد)…"
                className="w-full rounded-2xl border border-line bg-bg-2 px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent/60 focus:outline-none"
              />
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {filtered.map(ch => (
                <button
                  key={ch.id}
                  onClick={() => { location.hash = `#/usul/${ch.id}` }}
                  className="group rounded-2xl border border-line/80 bg-bg-2/80 p-4 text-right transition hover:border-accent/50 hover:bg-accent-soft/20"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-quran text-lg text-ink group-hover:text-accent">{ch.title}</h2>
                    <SvgIcon d="M15 18l-6-6 6-6" className="size-4 shrink-0 text-muted group-hover:text-accent" />
                  </div>
                  {ch.summary && (
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted">{ch.summary}</p>
                  )}
                </button>
              ))}
            </div>

            <p className="mt-6 rounded-2xl border border-line/60 bg-bg-2/50 px-4 py-3 text-xs leading-relaxed text-muted">
              المصدر: متن <b className="text-ink">شرح طيبة النشر في القراءات العشر</b> لأبي القاسم النويري (ت ٨٥٧هـ) من أرشيف Quranpedia — حُذفت مقدمات التحقيق وهوامش المحقق بالكامل، وأُبقي على متن النويري فقط.
            </p>
          </>
        )}

        {!loading && !err && chapter && (
          <article className="space-y-4">
            {chapter.sections.map((sec, i) => (
              <section key={i} className="rounded-2xl border border-line/80 bg-bg-2/80 p-5">
                {sec.title && sec.title !== chapter.title && (
                  <h2 className="mb-3 border-b border-line/60 pb-2 font-quran text-base text-accent">{sec.title}</h2>
                )}
                <div
                  className="tafsir-text text-[15px] leading-[2.1] text-ink/92"
                  dangerouslySetInnerHTML={{ __html: sec.html }}
                />
              </section>
            ))}

            <div className="flex items-center justify-between gap-3 pt-2">
              {prevCh ? (
                <button onClick={() => { location.hash = `#/usul/${prevCh.id}` }}
                  className="rounded-xl border border-line bg-bg-2 px-4 py-2 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent">
                  → {prevCh.title}
                </button>
              ) : <span />}
              {nextCh ? (
                <button onClick={() => { location.hash = `#/usul/${nextCh.id}` }}
                  className="rounded-xl border border-line bg-bg-2 px-4 py-2 text-xs font-medium text-ink transition hover:border-accent/50 hover:text-accent">
                  {nextCh.title} ←
                </button>
              ) : <span />}
            </div>
          </article>
        )}
      </main>
      </div>
    </div>
  )
}
