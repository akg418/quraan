import { useEffect, useState } from 'react'
import { APP_BUILD, countDownload, fetchLatest, publishedBuild, snooze, snoozed, updateLink, type Latest } from '../app'
import { useBack } from '../back'

// Inside the Android app: a newer version was published from the dashboard → ask to update.
export default function UpdateNotice() {
  const [l, setL] = useState<Latest | null>(null)
  useEffect(() => {
    if (APP_BUILD === null) return
    // our own APK (same-site link) must really be that new; another link is trusted as it is
    Promise.all([fetchLatest(), publishedBuild()]).then(([x, apk]) => {
      if (!x || x.version <= APP_BUILD! || snoozed(x.version)) return
      const own = updateLink(x) !== x.url || !x.url
      if (own && apk && apk <= APP_BUILD!) return
      setL(x)
    })
  }, [])
  const later = () => { if (l) snooze(l.version); setL(null) }
  useBack(!!l, later)
  if (!l) return null
  const update = () => {
    countDownload()
    location.href = updateLink(l)
    setL(null)
  }
  return (
    <div className="fade-in fixed inset-0 z-[90] grid place-items-center bg-black/55 p-4" onClick={later}>
      <div role="alertdialog" aria-label="تحديث جديد" onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-accent/40 bg-bg-2 p-5 text-center shadow-2xl">
        <svg viewBox="0 0 24 24" className="mx-auto mb-2 size-10 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" /></svg>
        <h2 className="text-lg font-semibold">يتوفّر تحديث جديد{l.name ? ` (${l.name})` : ''}</h2>
        <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-muted">
          {l.message || 'توفّر إصدار جديد من التطبيق. حدّث الآن للحصول على أحدث الميزات والإصلاحات.'}
        </p>
        <div className="mt-5 flex gap-2">
          <button onClick={update} className="flex-1 rounded-xl bg-accent py-2.5 text-sm font-medium text-bg transition hover:opacity-90">تحديث الآن</button>
          <button onClick={later} className="rounded-xl border border-line px-4 py-2.5 text-sm text-muted hover:text-ink">لاحقًا</button>
        </div>
      </div>
    </div>
  )
}
