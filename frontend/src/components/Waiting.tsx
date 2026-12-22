import { useEffect, useState } from 'react'

// Over something that isn't coming: at once when offline, after a while on a very slow connection. What failed is
// asked for again by itself (usePages, lazyPage), so there is nothing to press.
export default function Waiting({ className = '', children }: { className?: string; children?: React.ReactNode }) {
  const [late, setLate] = useState(!navigator.onLine)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), navigator.onLine ? 8000 : 0)
    return () => clearTimeout(t)
  }, [])
  if (!late) return null
  return (
    <div role="status" className={`fade-in rounded-2xl border border-line bg-bg-2 p-4 text-center text-sm leading-relaxed text-ink ${className}`}>
      تعذّر تحميل الصفحة. تأكّد من اتصالك بالإنترنت، وستظهر تلقائيًا عند عودته.
      {children}
    </div>
  )
}
