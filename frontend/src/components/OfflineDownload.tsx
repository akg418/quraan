import { toArabicDigits } from '../api'
import { useOfflineDownload } from '../offline'
import { CheckIcon } from './Icons'

// In the Android app: fetch every printed-mushaf font and every tafsir once, for reading without internet.
export default function OfflineDownload({ bare }: { bare?: boolean }) {
  const { st, start, stop } = useOfflineDownload()
  const pct = st && st.total ? Math.floor((st.done / st.total) * 100) : 0
  const complete = !!st && st.total > 0 && st.done >= st.total
  const err = st?.error === 'offline' ? 'لا يوجد اتصال بالإنترنت. اتصل لاستئناف التنزيل.' : st?.error ? 'حدثت مشكلة في بعض الملفات. اضغط «استئناف التنزيل» مجددًا.' : ''
  return (
    <section className={bare ? '' : 'mt-5 rounded-xl border border-line p-3'}>
      {!bare && <h3 className="mb-1 text-sm font-medium">العمل دون إنترنت</h3>}
      <p className="text-[11px] leading-relaxed text-muted">
        نزّل خطوط المصاحف المطبوعة الثلاثة وجميع التفاسير والإعراب مرة واحدة (نحو ٣٦٠ ميجابايت)، لتعمل جميعها دون اتصال بالإنترنت. يُفضّل استخدام شبكة Wi-Fi، وفي حال انقطاع الاتصال يُستأنف التنزيل من موضع التوقّف.
      </p>
      {st && (
        <>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/60" dir="ltr">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
            <span>{complete ? <span className="inline-flex items-center gap-1 text-accent"><CheckIcon />تم تنزيل الكل وهو متاح دون إنترنت</span> : `${toArabicDigits(pct)}٪`}</span>
            {st.running && <span>{toArabicDigits((st.bytes / 1048576).toFixed(0))} ميجابايت</span>}
          </div>
        </>
      )}
      {err && !st?.running && <p className="mt-1 text-[11px] text-red-400">{err}</p>}
      {!complete && st && (st.running
        ? <button onClick={stop} className="mt-2 w-full rounded-xl border border-line py-2 text-sm text-muted hover:text-ink">إيقاف</button>
        : <button onClick={start} className="mt-2 w-full rounded-xl border border-accent bg-accent-soft py-2 text-sm text-accent">{st.done > 0 ? 'استئناف التنزيل' : 'تنزيل الكل'}</button>)}
    </section>
  )
}

