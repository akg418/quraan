import { useCallback, useEffect, useRef, useState } from 'react'
import { pageOf, toArabicDigits, type Surah, tied } from '../api'
import { fetchTafsir } from '../meanings'
import { openPlayer, play } from '../player'
import { CloseButton, SvgIcon } from './Icons'
import { leaves } from '../leaves'
import { useBack } from '../back'

type VerseItem = { s: number; a: number; p: number; words: string[] }
type SessionData = { verses: VerseItem[]; tafsir: string[] }

// "دقيقة مع القرآن" — 3 consecutive verses with one-tap audio and Al-Muyassar tafsir.
export default function MicroSession({
  surahs,
  onClose,
  onOpenVerse,
}: {
  surahs: Surah[]
  onClose: () => void
  onOpenVerse: (s: number, a: number, page: number) => void
}) {
  const [data, setData] = useState<SessionData | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(false)
  const [showTafsir, setShowTafsir] = useState(true)
  const ctlRef = useRef<AbortController | null>(null)

  const loadSession = useCallback(async () => {
    ctlRef.current?.abort()
    const ctl = new AbortController()
    ctlRef.current = ctl
    setLoading(true)
    setErr(false)
    try {
      const r = await fetch('/api/quiz', { signal: ctl.signal })
      if (!r.ok) throw new Error('quiz failed')
      const q = (await r.json()) as { verse: VerseItem; next: VerseItem }
      const verses: VerseItem[] = [q.verse, q.next]

      // Try to include a 3rd consecutive verse in the same surah if available
      const r3 = await fetch(`/api/verse?s=${q.next.s}&a=${q.next.a + 1}`, { signal: ctl.signal })
      if (r3.ok) {
        const d3 = (await r3.json()) as { verse?: VerseItem }
        if (d3.verse) verses.push(d3.verse)
      }

      if (ctl.signal.aborted) return
      setData({ verses, tafsir: [] })
      setLoading(false)

      // Load Al-Muyassar (id 16 — bundled offline on Android) for each verse in parallel
      const tafsirs = await Promise.all(
        verses.map(v => fetchTafsir(16, v.s, v.a).then(t => t.html).catch(() => '')),
      )
      if (!ctl.signal.aborted) {
        setData({ verses, tafsir: tafsirs })
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setErr(true)
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    loadSession()
    return () => ctlRef.current?.abort()
  }, [loadSession])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useBack(true, onClose)

  const first = data?.verses[0]
  const last = data?.verses[data.verses.length - 1]
  const surahName = first ? surahs[first.s - 1]?.name ?? '' : ''

  const listenPassage = () => {
    if (!first || !last) return
    openPlayer(true, false)
    play({ s: first.s, a: first.a }, { s: last.s, a: last.a })
  }

  return (
    <div ref={leaves} className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-4"
      onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <section role="dialog" aria-modal="true" aria-label="دقيقة مع القرآن"
        className="sheet-up relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-accent/35 bg-bg-2/98 shadow-2xl backdrop-blur sm:max-h-[84dvh] sm:max-w-xl sm:rounded-3xl sm:border">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line/90 sm:hidden" aria-hidden="true" />

        <header className="flex items-center justify-between gap-2 border-b border-line/70 px-5 pt-4 pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <SvgIcon d="M12 6v6l4 2M12 22a10 10 0 100-20 10 10 0 000 20z" className="size-4 text-accent" />
              <h2 className="text-base font-semibold">دقيقة مع القرآن</h2>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              {first && last
                ? `سورة ${surahName} · الآيات ${toArabicDigits(first.a)} – ${toArabicDigits(last.a)} · ص ${toArabicDigits(pageOf(first))}`
                : 'وقفة قصيرة مع آيات من كتاب الله وتفسيرها الميسّر'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={loadSession} disabled={loading} aria-label="آيات أخرى" title="آيات أخرى"
              className="grid size-8 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-accent disabled:opacity-40">
              <SvgIcon d="M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4" className="size-4" />
            </button>
            <CloseButton onClick={onClose} className="-my-1 -ml-1" />
          </div>
        </header>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {loading && <p className="py-10 text-center text-sm text-muted">جارٍ اختيار الآيات…</p>}

          {err && (
            <div className="py-8 text-center">
              <p className="text-sm text-muted">تعذّر تحميل الآيات، حاول مجددًا.</p>
              <button onClick={loadSession} className="mt-3 rounded-xl bg-accent px-4 py-2 text-xs font-medium text-bg">
                إعادة المحاولة
              </button>
            </div>
          )}

          {data && !loading && (
            <div className="space-y-4">
              {/* Verses card */}
              <div className="rounded-2xl border border-accent/25 bg-bg/65 p-4 sm:p-5">
                <p className="font-quran text-xl leading-[2.4] sm:text-2xl">
                  {data.verses.map(v => (
                    <span key={`${v.s}:${v.a}`}>
                      {tied(v.words.join(' '))}{' '}
                      <span className="text-accent/85">﴿{toArabicDigits(v.a)}﴾</span>{' '}
                    </span>
                  ))}
                </p>
              </div>

              {/* Quick actions */}
              <div className="grid grid-cols-2 gap-2">
                <button onClick={listenPassage}
                  className="flex items-center justify-center gap-2 rounded-xl bg-accent/12 px-3 py-2.5 text-sm font-medium text-accent transition hover:bg-accent/20">
                  <SvgIcon d="M8 5v14l11-7z" className="size-4" />
                  <span>استمع للآيات</span>
                </button>
                <button onClick={() => setShowTafsir(s => !s)}
                  className="flex items-center justify-center gap-2 rounded-xl border border-line bg-bg/60 px-3 py-2.5 text-sm text-ink transition hover:border-accent/40 hover:text-accent">
                  <SvgIcon d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7M8 11h5" className="size-4 text-accent" />
                  <span>{showTafsir ? 'إخفاء الميسّر' : 'عرض الميسّر'}</span>
                </button>
              </div>

              {/* Al-Muyassar tafsir */}
              {showTafsir && (
                <div className="rounded-2xl border border-line/80 bg-bg/40 p-4">
                  <div className="mb-2 text-xs font-medium text-accent">التفسير الميسّر</div>
                  {data.tafsir.length === 0 ? (
                    <p className="text-xs text-muted">جارٍ تحميل التفسير الميسّر…</p>
                  ) : data.tafsir.some(Boolean) ? (
                    <div className="space-y-3 text-sm leading-[1.9] text-ink/90">
                      {data.verses.map((v, i) => (
                        data.tafsir[i] && data.tafsir[i] !== data.tafsir[i - 1] ? ( // verses explained together have one text: once is enough
                          <div key={`${v.s}:${v.a}`}>
                            <span className="ml-1.5 inline-block rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                              {data.tafsir[i + 1] === data.tafsir[i] ? `الآيات ${toArabicDigits(v.a)}–${toArabicDigits(v.a + (data.tafsir[i + 2] === data.tafsir[i] ? 2 : 1))}` : `آية ${toArabicDigits(v.a)}`}
                            </span>
                            <span className="[&_p]:inline" dangerouslySetInnerHTML={{ __html: data.tafsir[i] }} />
                          </div>
                        ) : null
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted">التفسير غير متاح حاليًا دون اتصال.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {first && (
          <footer className="flex items-center gap-2 border-t border-line/70 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              onClick={() => { onClose(); onOpenVerse(first.s, first.a, pageOf(first)) }}
              className="flex-1 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-bg transition hover:opacity-90">
              أكمل القراءة في المصحف
            </button>
            <button onClick={loadSession} disabled={loading}
              className="rounded-xl border border-line px-3.5 py-2.5 text-sm text-muted transition hover:text-ink disabled:opacity-40">
              آيات أخرى
            </button>
          </footer>
        )}
      </section>
    </div>
  )
}
