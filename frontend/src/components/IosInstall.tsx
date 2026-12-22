import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon } from './Icons'
import { useBack } from '../back'

// iPhone and iPad install the site from Safari's «إضافة إلى الشاشة الرئيسية» (IS_IOS in app.ts)

// Safari's share icon, so the steps show the very button to press
const ShareIcon = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 15V3m0 0L8 7m4-4l4 4M7 10H6a2 2 0 00-2 2v7a2 2 0 002 2h12a2 2 0 002-2v-7a2 2 0 00-2-2h-1" />
  </svg>
)
const AddIcon = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <rect x="4" y="4" width="16" height="16" rx="4" /><path d="M12 8v8M8 12h8" />
  </svg>
)

export function IosInstallSheet({ onClose }: { onClose: () => void }) {
  useBack(true, onClose)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [onClose])
  // Chrome and other browsers on iOS can add to the home screen too, but not every version does: Safari always can
  const inSafari = !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent)
  const steps = [
    { icon: <ShareIcon className="size-5" />, text: <>اضغط على زر <b>المشاركة</b> {inSafari ? 'في شريط Safari بالأسفل (أو بالأعلى في iPad)' : 'في المتصفح'}.</> },
    { icon: <AddIcon className="size-5" />, text: <>اختر <b>«إضافة إلى الشاشة الرئيسية»</b>، وإن لم تجده فاسحب القائمة لأعلى.</> },
    { icon: <span className="text-sm font-bold">✓</span>, text: <>اضغط <b>«إضافة»</b>، فيظهر التطبيق على الشاشة الرئيسية ويفتح بملء الشاشة.</> },
  ]
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="تثبيت التطبيق على iPhone">
      <div className="fade-in absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="sheet-up relative w-full rounded-t-3xl border-t border-accent/35 bg-bg-2/98 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl sm:border">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/apple-touch-icon.png" alt="" className="size-12 rounded-xl" />
            <div>
              <h2 className="font-semibold">تثبيت التطبيق على iPhone و iPad</h2>
              <p className="mt-0.5 text-xs text-muted">مجانًا ومن غير App Store، ويتحدّث تلقائيًا.</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="إغلاق" className="grid size-8 shrink-0 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-ink">
            <CloseIcon className="size-4" />
          </button>
        </div>
        <ol className="mt-5 space-y-3">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center gap-3 rounded-2xl border border-line/70 bg-bg/45 p-3 text-sm leading-relaxed">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">{s.icon}</span>
              <span>{s.text}</span>
            </li>
          ))}
        </ol>
        {!inSafari && <p className="mt-3 text-xs text-muted">إن لم يظهر الخيار في هذا المتصفح، افتح الموقع في Safari.</p>}
      </div>
    </div>
  )
}

// the top bar's button on iPhone/iPad, in place of the Android APK link
export function IosInstallButton({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)} title="تثبيت التطبيق على iPhone و iPad" className={className}>
        <AddIcon className="size-4" />
        <span className="@max-4xl:hidden">تثبيت التطبيق</span><span className="@4xl:hidden @max-2xl:inline hidden">التطبيق</span>
      </button>
      {/* in <body>: the top bar's backdrop blur would otherwise pin a fixed sheet inside the bar */}
      {open && createPortal(<IosInstallSheet onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
