import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toArabicDigits } from '../api'
import { LETTERS } from '../introArt'
import { MARKS } from '../logoMarks'
import { fetchTafsir } from '../meanings'
import { CloseIcon, SvgIcon } from './Icons'

type ShareTarget = { s: number; a: number; surahName: string; text: string } | null
let target: ShareTarget = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())
export const openShareVerse = (t: NonNullable<ShareTarget>) => { target = t; emit() }
const closeShare = () => { target = null; emit() }

type Aspect = 'square' | 'story'
type CardTheme = { id: string; name: string; bg: string; bg2: string; ink: string; muted: string; accent: string; border: string; logoInk: string; logoMark: string }

const CARD_THEMES: CardTheme[] = [
  { id: 'paper', name: 'مصحف', bg: '#f7f4ec', bg2: '#efe9da', ink: '#1d1a16', muted: '#6b6254', accent: '#9e7528', border: 'rgba(158,117,40,0.32)', logoInk: '#0c1b34', logoMark: '#c8a24a' },
  { id: 'dark', name: 'ليلي', bg: '#131519', bg2: '#1b1e24', ink: '#f2ede2', muted: '#9c9484', accent: '#d4af5a', border: 'rgba(212,175,90,0.34)', logoInk: '#e6c25e', logoMark: '#f5efe6' },
  { id: 'emerald', name: 'زمردي', bg: '#0e221e', bg2: '#15312b', ink: '#f4f0e6', muted: '#9cb3aa', accent: '#d6b25e', border: 'rgba(214,178,94,0.34)', logoInk: '#e6c25e', logoMark: '#f5efe6' },
]

const logoImgCache = new Map<string, Promise<HTMLImageElement>>()
function loadLogoImage(ink: string, mark: string): Promise<HTMLImageElement> {
  const key = `${ink}:${mark}`
  let p = logoImgCache.get(key)
  if (!p) {
    const marksSvg = MARKS.map(([d, t]) => `<path d="${d}" transform="${t}"/>`).join('')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="250 230 1500 1500"><path d="${LETTERS}" fill-rule="evenodd" fill="${ink}"/><g fill="${mark}">${marksSvg}</g></svg>`
    p = new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
      img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
      img.onerror = e => { URL.revokeObjectURL(url); reject(e) }
      img.src = url
    })
    p.catch(() => logoImgCache.delete(key))
    logoImgCache.set(key, p)
  }
  return p
}

function stripHtml(html: string): string {
  const d = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  return (d.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (ctx.measureText(next).width <= maxW || !cur) {
      cur = next
    } else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  return lines
}

function drawCard(
  canvas: HTMLCanvasElement,
  verseText: string,
  surahName: string,
  ayah: number,
  tafsirText: string,
  aspect: Aspect,
  theme: CardTheme,
  logoImg: HTMLImageElement | null,
) {
  const W = 1080
  const H = aspect === 'story' ? 1920 : 1080
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  // Clean soft radial gradient background (no frame)
  const grad = ctx.createRadialGradient(W / 2, H * 0.42, 80, W / 2, H / 2, Math.max(W, H) * 0.72)
  grad.addColorStop(0, theme.bg)
  grad.addColorStop(1, theme.bg2)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)

  // App logo in the top-right corner (slightly more compact for long verses to maximize breathing room)
  const isLong = verseText.length > 180
  if (logoImg) {
    const logoSize = aspect === 'story' ? (isLong ? 124 : 150) : (isLong ? 104 : 132)
    ctx.drawImage(logoImg, W - (isLong ? 54 : 68) - logoSize, isLong ? 48 : 60, logoSize, logoSize)
  }

  const maxW = isLong ? W - 136 : W - 180
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Choose verse font size adaptively based on verse length and aspect
  const fullVerse = `﴿ ${verseText} ﴾`
  let vSize = aspect === 'story' ? 66 : 58
  if (verseText.length > 340) vSize = aspect === 'story' ? 42 : 34
  else if (verseText.length > 240) vSize = aspect === 'story' ? 48 : 38
  else if (verseText.length > 160) vSize = aspect === 'story' ? 54 : 44
  else if (verseText.length > 90) vSize = aspect === 'story' ? 60 : 50

  ctx.font = `400 ${vSize}px "Amiri Quran", serif`
  let vLines = wrapText(ctx, fullVerse, maxW)
  // Shrink once more if lines would overflow card vertically
  const maxVerseLines = aspect === 'story' ? 16 : tafsirText ? 7 : 11
  while (vLines.length > maxVerseLines && vSize > 24) {
    vSize -= 3
    ctx.font = `400 ${vSize}px "Amiri Quran", serif`
    vLines = wrapText(ctx, fullVerse, maxW)
  }
  const vLineH = vSize * (isLong ? 2.1 : 2.25)

  // Optional tafsir lines
  let tLines: string[] = []
  const tSize = aspect === 'story' ? 30 : 26
  const tLineH = tSize * 1.75
  if (tafsirText) {
    ctx.font = `400 ${tSize}px "IBM Plex Sans Arabic", sans-serif`
    tLines = wrapText(ctx, tafsirText, maxW - 20)
    const maxTLines = aspect === 'story' ? 8 : 4
    if (tLines.length > maxTLines) {
      tLines = tLines.slice(0, maxTLines)
      tLines[maxTLines - 1] = `${tLines[maxTLines - 1].replace(/\s+\S*$/, '')}…`
    }
  }

  const verseBlockH = vLines.length * vLineH
  const metaH = 56
  const tafsirBlockH = tLines.length ? 48 + tLines.length * tLineH : 0
  const totalH = verseBlockH + metaH + tafsirBlockH
  let y = (H - totalH) / 2 + vLineH * 0.45

  // Draw verse
  ctx.fillStyle = theme.ink
  ctx.font = `400 ${vSize}px "Amiri Quran", serif`
  for (const line of vLines) {
    ctx.fillText(line, W / 2, y)
    y += vLineH
  }

  // Surah & ayah reference
  y += 12
  ctx.fillStyle = theme.accent
  ctx.font = `500 32px "IBM Plex Sans Arabic", sans-serif`
  ctx.fillText(`سورة ${surahName}  ·  آية ${toArabicDigits(ayah)}`, W / 2, y)
  y += 44

  // Optional Al-Muyassar tafsir
  if (tLines.length) {
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(W / 2 - 120, y)
    ctx.lineTo(W / 2 + 120, y)
    ctx.stroke()
    y += 42

    ctx.fillStyle = theme.muted
    ctx.font = `400 ${tSize}px "IBM Plex Sans Arabic", sans-serif`
    for (const line of tLines) {
      ctx.fillText(line, W / 2, y)
      y += tLineH
    }
  }
}

export default function ShareVerseModal() {
  const t = useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => target)
  const [aspect, setAspect] = useState<Aspect>('square')
  const [themeId, setThemeId] = useState<string>('paper')
  const [withTafsir, setWithTafsir] = useState(false)
  const [tafsir, setTafsir] = useState('')
  const [customText, setCustomText] = useState('')
  const [editOpen, setEditOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const theme = CARD_THEMES.find(x => x.id === themeId) ?? CARD_THEMES[0]

  useEffect(() => {
    setCustomText(t?.text ?? '')
    setEditOpen(!!t && t.text.length > 220)
  }, [t])

  const shownText = customText.trim() || t?.text || ''

  useEffect(() => {
    setTafsir('')
    setStatus('')
    if (!t || !withTafsir) return
    let live = true
    fetchTafsir(16, t.s, t.a)
      .then(d => { if (live) setTafsir(stripHtml(d.html)) })
      .catch(() => { if (live) setTafsir('') })
    return () => { live = false }
  }, [t, withTafsir])

  useEffect(() => {
    if (!t || !canvasRef.current) return
    let live = true
    let logoImg: HTMLImageElement | null = null
    const render = () => {
      if (live && canvasRef.current) {
        drawCard(canvasRef.current, shownText, t.surahName, t.a, withTafsir ? tafsir : '', aspect, theme, logoImg)
      }
    }
    render()
    loadLogoImage(theme.logoInk, theme.logoMark).then(img => { logoImg = img; render() }).catch(() => {})
    document.fonts?.ready.then(render).catch(() => {})
    return () => { live = false }
  }, [t, shownText, aspect, theme, withTafsir, tafsir])

  useEffect(() => {
    if (!t) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeShare() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [t])

  if (!t) return null

  const exportBlob = () =>
    new Promise<Blob | null>(resolve => canvasRef.current?.toBlob(resolve, 'image/png', 1))

  const downloadPng = async () => {
    setBusy(true)
    setStatus('')
    try {
      const blob = await exportBlob()
      if (!blob) return
      const u = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = u
      a.download = `quraan-${t.s}-${t.a}-${aspect}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(u), 2000)
      setStatus('تم حفظ الصورة')
    } finally {
      setBusy(false)
    }
  }

  const sharePng = async () => {
    setBusy(true)
    setStatus('')
    try {
      const blob = await exportBlob()
      if (!blob) return
      const file = new File([blob], `quraan-${t.s}-${t.a}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `سورة ${t.surahName} – آية ${toArabicDigits(t.a)}`,
        })
        setStatus('تمت المشاركة')
      } else {
        await downloadPng()
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setStatus('تعذّرت المشاركة، يمكنك حفظ الصورة')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[62] flex items-end justify-center sm:items-center sm:p-4"
      onPointerDown={e => { if (e.target === e.currentTarget) closeShare() }}>
      <div className="fade-in absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={closeShare} />
      <section role="dialog" aria-modal="true" aria-label="مشاركة الآية كصورة"
        className="sheet-up relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-accent/35 bg-bg-2/98 shadow-2xl backdrop-blur sm:max-h-[88dvh] sm:max-w-lg sm:rounded-3xl sm:border">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-line/90 sm:hidden" aria-hidden="true" />

        <header className="flex items-center justify-between border-b border-line/70 px-5 pt-3.5 pb-3">
          <div className="flex items-center gap-2">
            <SvgIcon d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13" className="size-4 text-accent" />
            <h2 className="text-sm font-semibold">بطاقة مشاركة الآية</h2>
          </div>
          <button onClick={closeShare} aria-label="إغلاق"
            className="grid size-8 place-items-center rounded-full bg-ink/[0.05] text-muted transition hover:bg-accent-soft hover:text-ink">
            <CloseIcon className="size-4" />
          </button>
        </header>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {/* Live Canvas Preview */}
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              className={`rounded-2xl border border-line/70 shadow-lg ${aspect === 'story' ? 'h-80 w-auto' : 'h-64 w-64 sm:h-72 sm:w-72'}`}
            />
          </div>

          {/* Controls */}
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Aspect */}
              <div className="inline-flex rounded-xl border border-line bg-bg p-0.5 text-xs">
                <button onClick={() => setAspect('square')} aria-pressed={aspect === 'square'}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${aspect === 'square' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  مربع (١:١)
                </button>
                <button onClick={() => setAspect('story')} aria-pressed={aspect === 'story'}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${aspect === 'story' ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
                  ستوري (٩:١٦)
                </button>
              </div>

              {/* Card Themes */}
              <div className="flex items-center gap-1.5">
                {CARD_THEMES.map(ct => (
                  <button key={ct.id} onClick={() => setThemeId(ct.id)} aria-pressed={themeId === ct.id}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${themeId === ct.id ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
                    {ct.name}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line/80 bg-bg/50 px-3.5 py-2.5 text-xs">
              <span>إضافة التفسير الميسّر أسفل الآية</span>
              <input type="checkbox" checked={withTafsir} onChange={e => setWithTafsir(e.target.checked)}
                className="size-4 accent-[var(--accent)]" />
            </label>

            <div className="rounded-xl border border-line/80 bg-bg/50 px-3.5 py-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <button onClick={() => setEditOpen(o => !o)} className="font-medium text-ink transition hover:text-accent">
                  {editOpen ? 'إخفاء تعديل المقطع' : 'اختيار مقطع من الآية (للآيات الطويلة)'}
                </button>
                {customText.trim() !== t.text.trim() && (
                  <button onClick={() => setCustomText(t.text)} className="text-[11px] text-accent hover:underline">
                    استعادة النص كاملًا
                  </button>
                )}
              </div>
              {editOpen && (
                <textarea
                  value={customText}
                  onChange={e => setCustomText(e.target.value)}
                  rows={3}
                  dir="rtl"
                  placeholder="احذف الأجزاء غير المطلوبة للإبقاء على المقطع المراد مشاركته…"
                  className="mt-2 w-full rounded-lg border border-line bg-bg px-3 py-2 font-quran text-base leading-relaxed outline-none focus:border-accent"
                />
              )}
            </div>

            {status && <p className="text-center text-xs text-accent">{status}</p>}
          </div>
        </div>

        <footer className="flex items-center gap-2 border-t border-line/70 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button onClick={sharePng} disabled={busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-bg transition hover:opacity-90 disabled:opacity-50">
            <SvgIcon d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13" className="size-4" />
            <span>مشاركة الصورة</span>
          </button>
          <button onClick={downloadPng} disabled={busy}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-line px-4 py-2.5 text-sm text-ink transition hover:border-accent/50 hover:text-accent disabled:opacity-50">
            <SvgIcon d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" className="size-4" />
            <span>حفظ</span>
          </button>
        </footer>
      </section>
    </div>
  )
}
