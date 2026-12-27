import { CAN_DOWNLOAD } from '../offline'
import { hideOffline, useOfflineNotice } from '../notice'
import { useBack } from '../back'

export default function OfflineNotice() {
  const k = useOfflineNotice()
  useBack(!!k, hideOffline)
  if (!k) return null
  return (
    <div className="fade-in fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" onClick={hideOffline}>
      <div role="alertdialog" aria-label="لا يوجد اتصال بالإنترنت" onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-line bg-bg-2 p-5 text-center shadow-2xl">
        <svg viewBox="0 0 24 24" className="mx-auto mb-2 size-9 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M2 8.8a15 15 0 0120 0M5 12.5a10 10 0 0114 0M8.5 16a5 5 0 017 0M12 20h.01M3 3l18 18" /></svg>
        <h2 className="text-base font-semibold">لا يوجد اتصال بالإنترنت</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          {k === 'word' ? 'ملف نطق هذه الكلمة غير منزّل على جهازك.' : 'هذه التلاوة غير منزّلة على جهازك لهذا القارئ.'}
          {CAN_DOWNLOAD && ' عند توفّر الاتصال، يمكنك تنزيل الصوتيات من صفحة التنزيلات (لسورة أو حزب أو جزء أو القرآن كاملًا) لتعمل دون إنترنت.'}
        </p>
        <div className="mt-4 flex gap-2">
          {CAN_DOWNLOAD && (
            <a href="#/downloads" onClick={hideOffline} className="flex-1 rounded-xl border border-accent bg-accent-soft py-2 text-sm text-accent">صفحة التنزيلات</a>
          )}
          <button onClick={hideOffline} className="flex-1 rounded-xl border border-line py-2 text-sm text-muted hover:text-ink">حسنًا</button>
        </div>
      </div>
    </div>
  )
}
