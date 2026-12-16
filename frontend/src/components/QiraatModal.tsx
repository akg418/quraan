import { useEffect, useRef, useState } from 'react'
import { toArabicDigits, type Surah } from '../api'
import { closeQiraat, loadPageQiraat, loadUsulList, useQiraatModal, type PageQiraat, type UsulTocItem } from '../qiraat'
import { CloseIcon, SvgIcon } from './Icons'

export default function QiraatModal({ surahs }: { surahs: Surah[] }) {
  const target = useQiraatModal()
  const [data, setData] = useState<PageQiraat | null>(null)
  const [err, setErr] = useState(false)
  const [wordIdx, setWordIdx] = useState(0)
  const [sourceTab, setSourceTab] = useState<'zanjala' | 'nuwayri'>('zanjala')
  const [playingAudio, setPlayingAudio] = useState<string | null>(null)
  const [usulToc, setUsulToc] = useState<UsulTocItem[]>([])
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.onended = null
      audioRef.current = null
    }
    setPlayingAudio(null)
  }

  useEffect(() => {
    stopAudio()
    if (!target) return
    let live = true
    setErr(false)
    loadPageQiraat(target.page)
      .then(d => {
        if (!live) return
        setData(d)
        const entry = d.v[`${target.s}:${target.a}`]
        if (entry) {
          const hit = entry.w.findIndex(([pos, len]) => pos > 0 && target.p >= pos && target.p < pos + Math.max(1, len))
          setWordIdx(hit >= 0 ? hit : 0)
          // open on Ibn Zanjala when he has a text for the verse, else Al-Nuwayri
          setSourceTab((entry.t?.length ?? 0) > 0 ? 'zanjala' : 'nuwayri')
        } else {
          setWordIdx(0)
          setSourceTab('zanjala')
        }
      })
      .catch(() => { if (live) setErr(true) })
    return () => { live = false; stopAudio() }
  }, [target])

  // the usul chapter titles, fetched once (not repeated in every page's response)
  useEffect(() => {
    if (!target || usulToc.length) return
    loadUsulList().then(d => setUsulToc(d.chapters)).catch(() => {})
  }, [target, usulToc.length])

  useEffect(() => {
    if (!target) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeQiraat() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [target])

  if (!target) return null

  const surahName = surahs[target.s - 1]?.name ?? ''
  const entry = data?.v[`${target.s}:${target.a}`]
  const words = entry?.w ?? []
  const currentWord = words[wordIdx] ?? words[0]
  // each source's texts split into the ones that discuss this word and the ones about other words of the verse
  const curIdx = currentWord ? words.indexOf(currentWord) : -1
  const split = (ids: number[] | undefined, map: number[][] | undefined, texts: Record<string, string> | undefined) => {
    const own: string[] = []
    const other: string[] = []
    ;(ids ?? []).forEach((id, j) => {
      const html = texts?.[String(id)]
      if (!html) return
      if (map?.[j]?.includes(curIdx)) own.push(html)
      else other.push(html)
    })
    return { own, other }
  }
  const zanjala = split(entry?.t, entry?.tm, data?.tawjih)
  const nuwayri = split(entry?.n, entry?.nm, data?.nuwayri)
  const usulMap = new Map(usulToc.map(x => [x.id, x.title]))
  const usulLinks = (currentWord?.[4] ?? []).filter(id => usulMap.has(id)).map(id => ({ id, title: usulMap.get(id)! }))

  const playRiwayah = (path: string) => {
    if (!data) return
    const url = path.startsWith('http') ? path : `${data.audioBase}${path}`
    if (playingAudio === url) { stopAudio(); return }
    stopAudio()
    const a = new Audio(url)
    audioRef.current = a
    setPlayingAudio(url)
    a.onended = () => { if (audioRef.current === a) stopAudio() }
    a.onerror = () => { if (audioRef.current === a) stopAudio() }
    a.play().catch(() => stopAudio())
  }

  // Group rawis by their Qari (الإمام) for clean display: e.g. "عاصم (حفص، شعبة)"
  const formatReaders = (rawiIds: number[]) => {
    if (!data) return []
    const byQari = new Map<string, string[]>()
    for (const id of rawiIds) {
      const r = data.rawis[id]
      if (!r) continue
      const [rawi, qari] = r
      const key = qari || rawi
      const list = byQari.get(key) ?? []
      if (rawi && rawi !== key && !list.includes(rawi)) list.push(rawi)
      byQari.set(key, list)
    }
    return [...byQari.entries()].map(([qari, rs]) => (rs.length ? `${qari} (${rs.join('، ')})` : qari))
  }

  return (
    <div className="fixed inset-0 z-[62] flex items-end justify-center sm:items-center sm:p-4"
      onPointerDown={e => { if (e.target === e.currentTarget) closeQiraat() }}>
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={closeQiraat} />
      <section role="dialog" aria-modal="true" aria-label="القراءات وتوجيهها"
        className="sheet-up relative flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-accent/35 bg-bg-2/98 shadow-2xl backdrop-blur sm:max-h-[84dvh] sm:max-w-xl sm:rounded-3xl sm:border">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line/90 sm:hidden" aria-hidden="true" />

        <header className="flex items-start justify-between gap-3 border-b border-line/70 px-5 pt-4 pb-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-accent">
              <SvgIcon d="M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6" className="size-4" />
              <span>القراءات المتواترة وتوجيهها</span>
            </div>
            <h2 className="mt-1 font-quran text-2xl leading-[2]">
              {currentWord ? currentWord[2] : `سورة ${surahName}`}
            </h2>
            <p className="mt-1 text-xs text-muted">
              سورة {surahName} – آية {toArabicDigits(target.a)} · ص {toArabicDigits(target.page)}
            </p>
          </div>
          <button onClick={closeQiraat} aria-label="إغلاق"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-ink">
            <CloseIcon className="size-4" />
          </button>
        </header>

        {words.length > 1 && (
          <div className="flex flex-wrap gap-1.5 border-b border-line/60 bg-bg/35 px-5 py-2">
            {words.map((w, i) => (
              <button key={i} onClick={() => setWordIdx(i)} aria-pressed={i === wordIdx}
                className={`rounded-full px-3.5 pt-1.5 pb-2 font-quran text-base leading-[1.9] transition ${i === wordIdx ? 'bg-accent text-bg shadow-sm' : 'bg-ink/[0.05] text-muted hover:bg-accent-soft hover:text-accent'}`}>
                {w[2]}
              </button>
            ))}
          </div>
        )}

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {!data && !err && <p className="py-8 text-center text-sm text-muted">جارٍ تحميل القراءات…</p>}
          {err && <p className="py-8 text-center text-sm text-muted">تعذّر تحميل بيانات القراءات.</p>}

          {data && currentWord && (
            <div className="space-y-4">
              {/* Faces of Qira'at */}
              <div className="space-y-2.5">
                {currentWord[3].map(([faceText, rawiIds, audio, audioRawi], fi) => {
                  const fullUrl = audio ? (audio.startsWith('http') ? audio : `${data.audioBase}${audio}`) : ''
                  const isPlaying = !!fullUrl && playingAudio === fullUrl
                  const readers = formatReaders(rawiIds)
                  const audioBy = audioRawi != null ? data.rawis[audioRawi]?.[0] : ''
                  const audioLabel = `استماع للآية كاملة برواية ${audioBy || 'هذا الوجه'}`
                  return (
                    <div key={fi} className="rounded-2xl border border-line/80 bg-bg/55 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[15px] leading-[1.9] font-normal text-ink">
                          {faceText.split(/(\([^)]+\))/).map((part, pi) =>
                            part.startsWith('(') && part.endsWith(')')
                              ? <span key={pi} className="font-quran text-lg text-accent">{part}</span>
                              : <span key={pi}>{part}</span>,
                          )}
                        </p>
                        {audio && (
                          <button onClick={() => playRiwayah(audio)} aria-label={isPlaying ? 'إيقاف' : audioLabel} title={audioLabel}
                            className={`grid size-8 shrink-0 place-items-center rounded-full transition ${isPlaying ? 'bg-accent text-bg' : 'bg-accent-soft text-accent hover:bg-accent hover:text-bg'}`}>
                            <SvgIcon d={isPlaying ? 'M7 6h3v12H7zM14 6h3v12h-3z' : 'M8 5v14l11-7z'} className="size-3.5" />
                          </button>
                        )}
                      </div>
                      {readers.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {readers.map(r => (
                            <span key={r} className="rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[11px] text-muted">
                              {r}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Usul chapter links (شرح طيبة النشر — النويري) */}
              {usulLinks.length > 0 && (
                <div className="rounded-2xl border border-line/80 bg-bg/45 p-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted">
                    <SvgIcon d="M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6" className="size-3.5 text-accent" />
                    <span>قاعدة أصولية مرتبطة (شرح طيبة النشر — النويري)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {usulLinks.map(u => (
                      <button
                        key={u.id}
                        onClick={() => { closeQiraat(); location.hash = `#/usul/${u.id}` }}
                        className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft/35 px-3 py-1 text-xs font-medium text-accent transition hover:bg-accent hover:text-bg"
                      >
                        <span>{u.title}</span>
                        <span aria-hidden="true">←</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Per-source Classical Tawjih tabs (NEVER merged) */}
              {(() => {
                const hasZ = zanjala.own.length + zanjala.other.length > 0
                const hasN = nuwayri.own.length + nuwayri.other.length > 0
                if (!hasZ && !hasN) {
                  return (
                    <div className="rounded-2xl border border-line/70 bg-bg/35 px-4 py-3 text-xs leading-relaxed text-muted">
                      لم يرد لهذا الموضع توجيه مفرَد في <b className="text-ink/85">حجة القراءات</b> ولا في فرش <b className="text-ink/85">شرح طيبة النشر</b>
                      {usulLinks.length > 0 ? ' — ويمكن مراجعة القاعدة الأصولية المرتبطة أعلاه.' : '.'}
                    </div>
                  )
                }
                const activeTab = (sourceTab === 'zanjala' && hasZ) || !hasN ? 'zanjala' : 'nuwayri'
                const active = activeTab === 'zanjala' ? zanjala : nuwayri
                const activeBookLabel = activeTab === 'zanjala'
                  ? (data.tawjihBook || 'حجة القراءات — أبو زرعة ابن زنجلة')
                  : (data.nuwayriBook || 'شرح طيبة النشر — أبو القاسم النويري (ت 857هـ)')
                const body = (list: string[]) => (
                  <div className="tafsir-text space-y-3 text-sm leading-[2.05] text-ink/90" dir="rtl">
                    {list.map((html, idx) => (
                      <div key={idx} dangerouslySetInnerHTML={{ __html: html }} />
                    ))}
                  </div>
                )
                return (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="مصادر توجيه القراءة">
                      {hasZ && (
                        <button
                          role="tab"
                          aria-selected={activeTab === 'zanjala'}
                          onClick={() => setSourceTab('zanjala')}
                          className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${activeTab === 'zanjala' ? 'bg-accent text-bg shadow-sm' : 'border border-line bg-bg/60 text-muted hover:text-ink'}`}
                        >
                          حجة القراءات · ابن زنجلة
                        </button>
                      )}
                      {hasN && (
                        <button
                          role="tab"
                          aria-selected={activeTab === 'nuwayri'}
                          onClick={() => setSourceTab('nuwayri')}
                          className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${activeTab === 'nuwayri' ? 'bg-accent text-bg shadow-sm' : 'border border-line bg-bg/60 text-muted hover:text-ink'}`}
                        >
                          شرح طيبة النشر · النويري
                        </button>
                      )}
                    </div>

                    {active.own.length > 0 && (
                      <div className="rounded-2xl border border-accent/30 bg-accent-soft/25 p-4">
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-accent">
                          <SvgIcon d="M8 21h12a2 2 0 002-2v-2H10v2a2 2 0 11-4 0V5a2 2 0 10-4 0v3h4M19 17V5a2 2 0 00-2-2H4M15 8h-5M15 12h-5" className="size-3.5" />
                          <span>{activeBookLabel}</span>
                        </div>
                        {body(active.own)}
                      </div>
                    )}
                    {active.own.length === 0 && (
                      <p className="px-1 text-xs leading-relaxed text-muted">لم يُذكر لفظ هذه الكلمة صراحةً في توجيه هذا الكتاب لهذه الآية.</p>
                    )}
                    {active.other.length > 0 && (
                      <details className="rounded-2xl border border-line/80 bg-bg/45 p-3.5">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-muted hover:text-accent">
                          <span className="flex items-center gap-1.5">
                            <SvgIcon d="M8 21h12a2 2 0 002-2v-2H10v2a2 2 0 11-4 0V5a2 2 0 10-4 0v3h4M19 17V5a2 2 0 00-2-2H4M15 8h-5M15 12h-5" className="size-3.5 text-accent/80" />
                            <span>توجيه مواضع أخرى في نفس الآية · {activeBookLabel}</span>
                          </span>
                          <span className="text-[11px] text-accent">عرض</span>
                        </summary>
                        <div className="mt-3 border-t border-line/60 pt-3">{body(active.other)}</div>
                      </details>
                    )}
                  </div>
                )
              })()}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
