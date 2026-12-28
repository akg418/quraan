import { useEffect, useState } from 'react'
import { loadReaders, type ReadersPage } from '../qiraat'
import { SvgIcon } from './Icons'
import Failed from './Failed'

// The ten readers, their rawis and their general rules, as the book of the tawjih has them at its end.
// It opens from the readings' window: a word that differs by a general rule only has no tawjih of its own.
export default function Readers({ onBackToMushaf }: { onBackToMushaf: () => void }) {
  const [page, setPage] = useState<ReadersPage | null>(null)
  const [err, setErr] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    loadReaders().then(d => { if (live) setPage(d) }).catch(() => { if (live) setErr(true) })
    return () => { live = false }
  }, [attempt])

  return (
    <main>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <SvgIcon d="M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM8 8h8M8 12h6" className="size-4" />
            <span>القراءات العشر</span>
          </div>
          <h1 className="mt-1 font-quran text-2xl sm:text-3xl">القراء العشرة وأصولهم العامة</h1>
        </div>
        <button onClick={onBackToMushaf}
          className="rounded-full bg-accent/14 px-3.5 py-1.5 text-xs font-medium text-accent transition hover:bg-accent/22">
          العودة للمصحف
        </button>
      </div>

      {!page && !err && <p className="py-12 text-center text-sm text-muted">جارٍ التحميل…</p>}
      {err && <Failed text="تعذّر تحميل صفحة القراء." retry={() => { setErr(false); setAttempt(n => n + 1) }} className="py-12" />}

      {page && (
        <article className="space-y-4">
          {page.sections.map((sec, i) => (
            <section key={i} className="rounded-2xl border border-line/80 bg-bg-2/80 p-5">
              <h2 className="mb-3 border-b border-line/60 pb-2 font-quran text-base text-accent">{sec.title}</h2>
              <div className="tafsir-text text-[15px] leading-[2.1] text-ink/92" dangerouslySetInnerHTML={{ __html: sec.html }} />
            </section>
          ))}
        </article>
      )}
    </main>
  )
}
