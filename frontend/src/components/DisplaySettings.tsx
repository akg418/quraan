import { useEffect, useRef, useState } from 'react'
import type { PageData } from '../api'
import { fetchPage, toArabicDigits } from '../api'
import { fontFamily, loadPageFont } from '../qcf'
import type { MushafId } from '../settings'
import { CAN_DOWNLOAD, useOfflineDownload } from '../offline'
import { MUSHAFS, THEMES, baseOf, setSettings, themeOf, useSettings } from '../settings'

type Mode = 'book' | 'scroll'
export const ZOOM_MIN = 1
export const ZOOM_MAX = 2.5
export const stepZoom = (z: number, d: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((z + d) * 10) / 10))

// Reader display panel: text size, view mode, which printed mushaf, and colours.
export default function DisplaySettings({ zoom, setZoom, mode, setMode, canSpread, top, onClose }: {
  zoom: number; setZoom: (z: number) => void
  mode: Mode; setMode: (m: Mode) => void; canSpread: boolean
  top: number; onClose: () => void
}) {
  const s = useSettings()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Element
      if (!ref.current?.contains(t) && !t.closest?.('[data-display-toggle]')) onClose()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', away)
    addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); removeEventListener('keydown', key) }
  }, [onClose])

  const h = 'mb-2 text-xs font-medium text-muted'
  const big = 'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl border border-line bg-bg/50 py-2.5 transition hover:border-accent hover:bg-accent-soft active:scale-[.97] disabled:opacity-35 disabled:pointer-events-none'
  const t = themeOf(s.theme)
  const custom = !!(s.page || s.ink)

  return (
    <div ref={ref} role="dialog" aria-label="إعدادات العرض"
      className="fade-in fixed left-2 z-50 w-[min(380px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-bg-2/97 p-4 shadow-2xl backdrop-blur sm:left-4"
      style={{ top, maxHeight: `calc(100dvh - ${top + 12}px)` }}>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium">حجم الخط</h3>
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-sm tabular-nums text-accent">{toArabicDigits(Math.round(zoom * 100))}٪</span>
        </div>
        <div className="flex gap-2">
          <button className={big} disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(stepZoom(zoom, -0.1))} aria-label="تصغير الخط">
            <span className="flex items-center gap-1 leading-none"><span className="text-lg">−</span><span className="font-quran text-base">أ</span></span><span className="text-xs">تصغير</span>
          </button>
          <button className={big} disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(stepZoom(zoom, 0.1))} aria-label="تكبير الخط">
            <span className="flex items-center gap-1 leading-none"><span className="text-lg">+</span><span className="font-quran text-2xl">أ</span></span><span className="text-xs">تكبير</span>
          </button>
        </div>
        <input type="range" min={ZOOM_MIN * 100} max={ZOOM_MAX * 100} step={10} value={Math.round(zoom * 100)} dir="ltr"
          onChange={e => setZoom(parseInt(e.target.value, 10) / 100)} className="page-range mt-3 w-full" aria-label="حجم الخط" />
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] leading-relaxed text-muted">
          <span>{zoom > 1.01 ? 'عند التكبير تُعاد السطور لتملأ الشاشة.' : 'الحجم الأصلي بترتيب سطور المصحف.'}</span>
          {zoom > 1.01 && <button onClick={() => setZoom(1)} className="shrink-0 text-accent hover:underline">الحجم الأصلي</button>}
        </div>
      </section>

      {canSpread && (
        <section className="mt-5">
          <h3 className={h}>طريقة العرض</h3>
          <div className="grid grid-cols-2 gap-2">
            {([['book', 'كتاب (تقليب)', 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14'], ['scroll', 'تمرير', 'M7 3h10v7H7zM7 14h10v7H7z']] as const).map(([m, label, d]) => (
              <button key={m} onClick={() => setMode(m)}
                className={`flex items-center justify-center gap-2 rounded-xl border py-2 text-sm transition ${mode === m ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d={d} /></svg>{label}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="mt-5">
        <h3 className={h}>عرض العلامات والتمييز</h3>
        <div className="grid grid-cols-2 gap-2">
          {([['fill', 'تلوين الآية', 'الآية كلها بلون العلامة'], ['badge', 'رقم الآية بس', 'الآيات عادية، واللون على رقمها']] as const).map(([v, title, note]) => (
            <button key={v} onClick={() => setSettings({ markStyle: v })} aria-pressed={s.markStyle === v}
              className={`rounded-xl border p-2 text-right transition ${s.markStyle === v ? 'border-accent bg-accent-soft' : 'border-line hover:border-accent/50'}`}>
              <span className="mb-1.5 flex h-7 items-center justify-center gap-1 rounded-lg font-quran text-sm" style={{ background: 'var(--page)', color: 'var(--ink)' }}>
                <span className="rounded px-1" style={v === 'fill' ? { background: 'color-mix(in srgb, #46a758 35%, var(--page))' } : undefined}>ٱلْحَمْدُ لِلَّهِ</span>
                <span className="grid size-4 place-items-center rounded-full text-[8px]" style={v === 'badge' ? { background: '#46a758', color: '#fff' } : { border: '1px solid var(--accent)' }}>٢</span>
              </span>
              <span className="block text-xs font-medium">{title}</span>
              <span className="block text-[10px] text-muted">{note}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="mt-5">
        <h3 className={h}>المصحف</h3>
        <MushafPicker value={s.mushaf} onPick={m => setSettings({ mushaf: m })} />
      </section>

      {CAN_DOWNLOAD && <OfflineDownload />}

      <section className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-medium text-muted">الألوان</h3>
          {(custom || s.theme !== 'dark') && (
            <button onClick={() => setSettings({ theme: 'dark', page: null, ink: null })} className="text-[11px] text-accent hover:underline">رجوع للافتراضي</button>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {THEMES.map(x => (
            <button key={x.id} onClick={() => setSettings({ theme: x.id, page: null, ink: null })} aria-pressed={s.theme === x.id && !custom}
              className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 text-[11px] transition ${s.theme === x.id && !custom ? 'border-accent text-accent' : 'border-line text-muted hover:text-ink'}`}>
              <span className="grid h-9 w-full place-items-center overflow-hidden rounded-lg border border-black/10 font-quran text-sm leading-none" style={{ background: x.page, color: x.ink }}>ٱلْحَمْدُ</span>
              {x.name}
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-line p-3">
          <p className="mb-2 text-[11px] text-muted">أو اختار ألوانك على مزاجك:</p>
          <ColorRow label="لون الصفحة" value={s.page ?? t.page} customised={!!s.page} onChange={v => setSettings({ page: v })} onReset={() => setSettings({ page: null })} />
          <ColorRow label="لون الكلام" value={s.ink ?? t.ink} customised={!!s.ink} onChange={v => setSettings({ ink: v })} onReset={() => setSettings({ ink: null })} />
          <div className="mt-2 grid h-12 place-items-center rounded-lg border border-line font-quran text-xl" style={{ background: s.page ?? t.page, color: s.ink ?? t.ink }}>ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ</div>
        </div>
      </section>
    </div>
  )
}

// In the Android app: fetch every printed-mushaf font and every tafsir once, for reading without internet.
function OfflineDownload() {
  const { st, start, stop } = useOfflineDownload()
  const pct = st && st.total ? Math.floor((st.done / st.total) * 100) : 0
  const complete = !!st && st.total > 0 && st.done >= st.total
  const err = st?.error === 'offline' ? 'مفيش إنترنت. اتصل وكمّل التحميل.' : st?.error ? 'حصلت مشكلة في بعض الملفات. دوس «كمّل التحميل» تاني.' : ''
  return (
    <section className="mt-5 rounded-xl border border-line p-3">
      <h3 className="mb-1 text-sm font-medium">بدون إنترنت</h3>
      <p className="text-[11px] leading-relaxed text-muted">
        نزّل خطوط المصاحف المطبوعة الثلاثة وكل التفاسير مرة واحدة (حوالي ٣٠٠ ميجا)، وبعدها كله يشتغل من غير نت. الأفضل على واي فاي، ولو اتقطع بيكمّل من مكانه.
      </p>
      {st && (
        <>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-line/60" dir="ltr">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
            <span>{complete ? '✓ كله متنزل ومتاح بدون إنترنت' : `${toArabicDigits(pct)}٪`}</span>
            {st.running && <span>{toArabicDigits((st.bytes / 1048576).toFixed(0))} ميجا</span>}
          </div>
        </>
      )}
      {err && !st?.running && <p className="mt-1 text-[11px] text-red-400">{err}</p>}
      {!complete && st && (st.running
        ? <button onClick={stop} className="mt-2 w-full rounded-xl border border-line py-2 text-sm text-muted hover:text-ink">إيقاف</button>
        : <button onClick={start} className="mt-2 w-full rounded-xl border border-accent bg-accent-soft py-2 text-sm text-accent">{st.done > 0 ? 'كمّل التحميل' : 'تنزيل الكل'}</button>)}
    </section>
  )
}

function ColorRow({ label, value, customised, onChange, onReset }: { label: string; value: string; customised: boolean; onChange: (v: string) => void; onReset: () => void }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <label className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-full border border-line shadow-inner" style={{ background: value }}>
        <input type="color" value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label} />
      </label>
      <span className="flex-1 text-sm">{label}</span>
      {customised && <button onClick={onReset} className="text-[11px] text-muted hover:text-ink">إلغاء</button>}
    </div>
  )
}

// Each mushaf shown with its own opening line (al-Fatiha 1), so the reader recognizes the print they memorized from.
function MushafPicker({ value, onPick }: { value: MushafId; onPick: (m: MushafId) => void }) {
  const [p1, setP1] = useState<{ v1?: PageData; v2?: PageData }>({})
  const [fonts, setFonts] = useState<Set<string>>(new Set())
  const dark = baseOf(useSettings()) === 'dark'
  useEffect(() => {
    let live = true
    fetchPage(1, 'v1').then(p => live && setP1(x => ({ ...x, v1: p }))).catch(() => {})
    fetchPage(1, 'v2').then(p => live && setP1(x => ({ ...x, v2: p }))).catch(() => {})
    for (const m of ['v1', 'v2', 'v4'] as const) loadPageFont(m, 1).then(() => live && setFonts(f => new Set(f).add(m))).catch(() => {})
    return () => { live = false }
  }, [])
  const sample = (m: MushafId) => {
    if (m === 'default') return <span className="font-quran">بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</span>
    const pg = m === 'v1' ? p1.v1 : p1.v2
    const line = pg?.lines.find(l => l.type === 'text')
    if (!line || line.type !== 'text' || !fonts.has(m)) return <span className="inline-block h-4 w-40 animate-pulse rounded bg-line/60" />
    const fam = fontFamily(m, 1)
    return <span style={{ fontFamily: fam, fontSize: m === 'v1' ? '1.3em' : undefined, fontPalette: m === 'v4' && dark ? `--${fam}-d` : undefined }}>{line.words.map(w => w.g).join(' ')}</span>
  }
  return (
    <div className="space-y-2">
      {MUSHAFS.map(m => (
        <button key={m.id} onClick={() => onPick(m.id)} aria-pressed={value === m.id}
          className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-right transition ${value === m.id ? 'border-accent bg-accent-soft' : 'border-line hover:border-accent/50'}`}>
          <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${value === m.id ? 'border-accent' : 'border-line'}`}>
            {value === m.id && <span className="size-2.5 rounded-full bg-accent" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{m.name}</span>
            <span className="block text-[11px] text-muted">{m.note}</span>
            <span className="mushaf-page mt-1.5 block truncate rounded-lg px-2 py-1 text-center text-xl leading-[1.9]" style={{ boxShadow: 'none', color: 'var(--ink)' }} dir="rtl">{sample(m.id)}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
