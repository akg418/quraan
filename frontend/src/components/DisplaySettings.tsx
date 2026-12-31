import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { PageData } from '../api'
import { fetchPage, toArabicDigits } from '../api'
import { DAY_GREY, NIGHT, fontFamily, loadPageFont, tajweedPalette } from '../qcf'
import type { MushafId, StyleId } from '../settings'
import { CAN_DOWNLOAD } from '../offline'
import OfflineDownload from './OfflineDownload'
import { useFeatures } from '../features'
import { MUSHAFS, PAPER, STYLES, baseOf, pickStyle, setSettings, themeOf, useSettings } from '../settings'
import { leaves } from '../leaves'
import { useBack } from '../back'

// a page with two sliders: the panel holds the page's shape and print besides the text size
export const DISPLAY_ICON = 'M18.5 9.5V5a2 2 0 00-2-2h-11a2 2 0 00-2 2v14a2 2 0 002 2H8M7.5 8h7M11.5 14h3.7M19.2 14h2.3M11.5 19.5h.8M16.3 19.5h5.2M15.2 14a2 2 0 104 0a2 2 0 10-4 0M12.3 19.5a2 2 0 104 0a2 2 0 10-4 0'
export const ZOOM_MIN = 1
export const ZOOM_MAX = 2.5
export const stepZoom = (z: number, d: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((z + d) * 10) / 10))

// Reader display panel: text size and which printed mushaf. The colours, the awake screen and the page's direction are in the side menu only.
export default function DisplaySettings({ zoom, setZoom, top, onClose }: {
  zoom: number; setZoom: (z: number) => void
  top: number; onClose: () => void
}) {
  const s = useSettings()
  const f = useFeatures() // only the switched-on features' sections; text size is always here
  const ref = useRef<HTMLDivElement>(null)
  const box = useCallback((el: HTMLDivElement | null) => { ref.current = el; return leaves(el) }, [])
  useBack(true, onClose)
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

  return (
    <div ref={box} role="dialog" aria-label="إعدادات العرض"
      className="fade-in fixed left-[calc(8px+var(--dock))] z-50 w-[min(380px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-bg-2 p-4 shadow-2xl"
      style={{ top: `calc(${top}px + var(--sys-top, 0px))`, maxHeight: `calc(100dvh - ${top + 12}px - var(--sys-top, 0px) - var(--sys-bottom, 0px))` }}>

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

      {f.display && <section className="mt-5">
        <h3 className={h}>شكل الصفحة</h3>
        <StylePicker value={s.style} onPick={pickStyle} />
        {zoom > 1.01 && <p className="mt-2 text-[11px] text-muted">الإطار يظهر بالحجم الأصلي للخط.</p>}
      </section>}

      {f.display && <section className="mt-5">
        <h3 className={h}>المصحف</h3>
        <MushafPicker value={s.mushaf} onPick={m => setSettings({ mushaf: m })} />
      </section>}

      {CAN_DOWNLOAD && f.downloads && (
        <>
          <OfflineDownload />
          <a href="#/downloads" className="mt-2 block text-center text-xs text-accent hover:underline">كل التنزيلات (الخطوط والتفاسير والأصوات) ←</a>
        </>
      )}

      {!f.display && (
        <a href="#/features" className="mt-4 block rounded-xl border border-dashed border-line py-2 text-center text-xs text-muted transition hover:border-accent hover:text-accent">
          اختيار المصحف والألوان من صفحة المميزات ←
        </a>
      )}
    </div>
  )
}

// Each page style on a small page of its own
function StylePicker({ value, onPick }: { value: StyleId; onPick: (v: StyleId) => void }) {
  const base = baseOf(useSettings())
  // its own paper, where it has one
  const paper = (id: StyleId) => { const t = PAPER[id] && themeOf(PAPER[id][base]); return t ? { '--page': t.page, '--ink': t.ink } as React.CSSProperties : undefined }
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="شكل الصفحة">
      {STYLES.map(x => (
        <button key={x.id} role="radio" aria-checked={value === x.id} onClick={() => onPick(x.id)}
          className={`rounded-xl border p-1.5 text-center transition ${value === x.id ? 'border-accent bg-accent-soft' : 'border-line hover:border-accent/50'}`}>
          <span aria-hidden data-style={x.id} style={paper(x.id)} className="mushaf-page relative block overflow-hidden rounded-md px-[13%] py-[12%]">
            <span className="page-lines flex flex-col items-stretch gap-[8cqw] py-[5cqw]">
              {[100, 100, 100, 100, 62].map((w, i) => (
                <span key={i} className="flex items-center gap-[4cqw]" style={{ width: `${w}%`, marginInline: 'auto' }}>
                  <i className="h-[4cqw] flex-1 rounded-full bg-ink/55" /><i className="size-[7cqw] shrink-0 rounded-full border-[1.2cqw] border-accent" />
                </span>
              ))}
            </span>
          </span>
          <span className="mt-1 block text-[13px] font-medium">{x.name}</span>
          <span className="block text-[10px] text-muted">{x.note}</span>
        </button>
      ))}
    </div>
  )
}

// Each mushaf shown with its own opening line (al-Fatiha 1), so the reader recognizes the print they memorized from.
function MushafPicker({ value, onPick }: { value: MushafId; onPick: (m: MushafId) => void }) {
  const [p1, setP1] = useState<{ v1?: PageData; v2?: PageData }>({})
  const [fonts, setFonts] = useState<Set<string>>(new Set())
  const { theme } = useSettings()
  useEffect(() => {
    let live = true
    fetchPage(1, 'v1').then(p => live && setP1(x => ({ ...x, v1: p }))).catch(() => {})
    fetchPage(1, 'v2').then(p => live && setP1(x => ({ ...x, v2: p }))).catch(() => {})
    return () => { live = false }
  }, [])
  useEffect(() => { // again with another theme: the tajweed font may have a family for each
    let live = true
    // once the panel is open: a font made known has every word on the screen laid out again, and that was done as it opened
    const t = setTimeout(() => {
      for (const m of ['v1', 'v2', 'm1441', 'v4'] as const) loadPageFont(m, 1).then(() => live && setFonts(f => new Set(f).add(fontFamily(m, 1)))).catch(() => {})
    }, 350)
    return () => { live = false; clearTimeout(t) }
  }, [theme])
  const sample = (m: MushafId) => {
    if (m === 'default') return <span className="font-quran">بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</span>
    const pg = m === 'v1' ? p1.v1 : p1.v2
    const line = pg?.lines.find(l => l.type === 'text')
    if (!line || line.type !== 'text' || !fonts.has(fontFamily(m, 1))) return <span className="inline-block h-4 w-40 animate-pulse rounded bg-line/60" />
    const fam = fontFamily(m, 1)
    return <span style={{ fontFamily: fam, fontSize: m === 'v1' ? '1.3em' : undefined, fontPalette: tajweedPalette(m, fam, theme) }}>{line.words.map(w => w.g).join(' ')}</span>
  }
  return (
    <div className="space-y-2">
      {MUSHAFS.map(m => (
        <Fragment key={m.id}>
        <button onClick={() => onPick(m.id)} aria-pressed={value === m.id}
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
        {m.id === 'v4' && value === 'v4' && <TajweedKey dark={baseOf({ theme }) === 'dark'} />}
        </Fragment>
      ))}
    </div>
  )
}

// What the colours of the tajweed font say: its own light and dark palettes (with our changes in qcf.ts), named by what each one falls on in the pages.
const TAJWEED: [light: string, dark: string, name: string, note?: string][] = [
  ['#b50000', NIGHT.lazim, 'مد لازم', '٦ حركات'],
  ['#f40000', '#ff5e8e', 'مد متصل أو منفصل', '٤ أو ٥ حركات'],
  ['#ff7b00', '#ff8e3b', 'مد عارض للسكون أو لين', '٢ أو ٤ أو ٦ حركات'],
  ['#ce9e00', '#ffc1e0', 'مد بحرف صغير', 'حركتان'],
  ['#09b000', NIGHT.ghunna, 'غنة', 'ومنها الإخفاء والإقلاب'],
  [DAY_GREY, '#999999', 'حرف لا يُنطق', 'أو مدغم فيما بعده'],
  ['#2fadff', '#00deff', 'قلقلة'],
  ['#3f48e6', NIGHT.tafkhim, 'تفخيم'],
]
function TajweedKey({ dark }: { dark: boolean }) {
  return (
    <ul aria-label="ألوان التجويد" className="grid grid-cols-2 gap-x-3 gap-y-2 px-2.5 pt-1">
      {TAJWEED.map(([light, night, name, note]) => (
        <li key={name} className="flex items-start gap-2">
          <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: dark ? night : light }} />
          <span className="min-w-0 text-xs leading-snug">{name}{note && <span className="block text-[11px] text-muted">{note}</span>}</span>
        </li>
      ))}
    </ul>
  )
}
