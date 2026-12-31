import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { countNoun, toArabicDigits as ar } from '../api'
import { afterPaint } from '../afterPaint'
import { IN_APP } from '../app'
import { drawSheet, paperFonts, sheetsOf } from '../paper'
import { today, type Part, type Row } from '../plan'
import { PASTE_KEY, PLATFORMS, appShares, copyImage, encodeCard, hasSystemSheet, openProgram, saveImage, shareInApp, shareOnSheet, type Card } from '../shareImage'
import { Main, Sheet } from './Sheet'
import { SvgIcon } from './Icons'
import { PLAN_LINE } from './PlanCard'

const RISE = 320 // ms, the sheet's way up: the paper is drawn once it is there
const WHATSAPP = PLATFORMS.find(x => x.id === 'whatsapp')!
type Made = { card: Card; url: string }

// The plan's table on paper (paper.ts): seen here as it will come out, then printed. The Android app can't print, so
// there it is sent as a picture, to oneself or to whoever prints it.
export default function PlanPaper({ rows, title, name, file, parts, onClose }: { rows: Row[]; title: string; name: string; file: string; parts: (r: Row) => Part[]; onClose: () => void }) {
  const [paper] = useState({ rows, title, parts }) // as it was when opened
  const n = sheetsOf(paper.rows)
  const [made, setMade] = useState<Made[]>([])
  const [status, setStatus] = useState('')
  const now = Math.max(0, paper.rows.findIndex(r => r.day >= today()))
  const [at, setAt] = useState(Math.floor(now / paper.rows.length * n)) // the one looked at: at first, that with today
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    const urls: string[] = []
    const make = async () => {
      await Promise.all([paperFonts(), new Promise(f => setTimeout(f, RISE))])
      for (let i = 0; i < n && live; i++) {
        const card = await encodeCard(await drawSheet(paper, i))
        if (!live) return
        const url = URL.createObjectURL(card.blob)
        urls.push(url)
        setMade(all => [...all, { card, url }])
      }
    }
    make().catch(() => { if (live) setStatus('تعذّر رسم الورقة، حاول مرة أخرى') })
    return () => { live = false; setMade([]); urls.forEach(u => URL.revokeObjectURL(u)) }
  }, [paper, n])
  useEffect(() => {
    if (at) afterPaint(() => strip.current?.children[at]?.scrollIntoView({ inline: 'center', block: 'nearest' }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const moved = (e: React.UIEvent<HTMLElement>) => { const b = e.currentTarget, far = b.scrollWidth - b.clientWidth; if (n > 1 && far > 0) setAt(Math.round(Math.abs(b.scrollLeft) / far * (n - 1))) }

  const ready = made.length === n
  const nameOf = (i: number) => `quraan-${file}${n > 1 ? `-${i + 1}` : ''}.png`
  const prints = !IN_APP && typeof window.print === 'function'
  const [web, setWeb] = useState(false) // WhatsApp's site, offered beside its program
  const failed = 'تعذّر الإرسال، يمكنك حفظ الصورة'
  // to WhatsApp, or '' for the phone's list of apps. The app sends one picture at a time: the sheet looked at
  const send = async (app: string) => {
    setStatus('')
    setWeb(false)
    const { card } = made[at]
    if (IN_APP) { if (!shareInApp(card, app)) setStatus(failed); return }
    if (hasSystemSheet()) { await shareOnSheet(made.map((m, i) => [m.card.blob, nameOf(i)])).catch(e => { if ((e as Error).name !== 'AbortError') setStatus(failed) }); return }
    // a computer: no site can put a picture into another program (shareImage.ts)
    const copied = await copyImage(card.blob)
    if (!copied) saveImage(card, nameOf(at))
    setStatus(copied ? `نُسخت الورقة، الصقها في المحادثة بـ ${PASTE_KEY}` : 'حُفظت الصورة، أرفقها في المحادثة')
    setWeb(true)
    if (await openProgram(WHATSAPP.app!)) return
    const w = window.open(WHATSAPP.url, '_blank')
    if (w) w.opener = null
  }
  const save = () => { setWeb(false); setStatus(made.map((m, i) => saveImage(m.card, nameOf(i))).every(Boolean) ? 'حُفظت الصورة' : 'تعذّر حفظ الصورة') }
  const half = `${PLAN_LINE} flex h-12 flex-1 items-center justify-center gap-2 disabled:opacity-40`
  const whatsapp = <SvgIcon d={WHATSAPP.d} className="size-5" />
  return createPortal(
    <>
      <Sheet name={name} onClose={onClose}>{() => (
        <>
          <h2 className="text-center text-base font-medium">{name}</h2>
          <p className="mt-1 mb-3 text-center text-muted">{prints ? 'علّقها حيث تقرأ، ولوّن نجمة كل يوم تتمّه، ودع الهاتف بعيدًا.' : 'أرسلها إلى من يطبعها، ولوّن نجمة كل يوم تتمّه.'}</p>
          <div ref={strip} onScroll={moved} className={`-mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-none px-[calc(50%+1rem-min(23vh,8.5rem)*0.8)] pt-3 pb-8 [scrollbar-width:none] ${n < 2 ? 'justify-center' : ''}`} role="group" aria-label="معاينة الورقة">
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="aspect-[210/297] w-[calc(min(23vh,8.5rem)*1.6)] shrink-0 snap-center snap-always rounded-[3px] bg-white shadow-[0_8px_24px_rgb(0_0_0/.24),0_1px_3px_rgb(0_0_0/.2)] odd:-rotate-[1.2deg] even:rotate-[1deg]">
                {made[i] && <img src={made[i].url} alt={`${name}${n > 1 ? ` ${ar(i + 1)} من ${ar(n)}` : ''}`} className="fade-in block size-full rounded-[3px]" />}
              </div>
            ))}
          </div>
          {n > 1 && <p className="mb-3 text-center text-xs text-muted">{n === 2 ? 'ورقتان' : `${ar(n)} ${countNoun(n, 'ورقة', 'ورقات')}`}</p>}
          {IN_APP && !appShares() ? <p className="mb-2 text-center">حدّث التطبيق لإرسال الورقة وحفظها.</p> : (
            <>
              {prints
                ? <Main disabled={!ready} onClick={() => window.print()}><SvgIcon d="M7 8V3h10v5M7 17H4V10a2 2 0 012-2h12a2 2 0 012 2v7h-3M7 14h10v7H7z" className="size-5" />اطبعها</Main>
                : <Main disabled={!ready} onClick={() => send(WHATSAPP.id)}>{whatsapp}{n > 1 ? `أرسل الورقة ${ar(at + 1)} على واتساب` : 'أرسلها على واتساب'}</Main>}
              <div className="mt-2 flex gap-2">
                {prints
                  ? <button disabled={!ready} onClick={() => send(WHATSAPP.id)} className={half}><span style={{ color: WHATSAPP.color }}>{whatsapp}</span>{hasSystemSheet() ? 'واتساب وغيره' : 'واتساب'}</button>
                  : <button disabled={!ready} onClick={() => send('')} className={half}><SvgIcon d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13" className="size-4" />تطبيق آخر</button>}
                <button disabled={!ready} onClick={save} className={half}><SvgIcon d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" className="size-4" />احفظها صورة</button>
              </div>
            </>
          )}
          <p role="status" className="mt-2 min-h-5 text-center text-xs text-accent">{status}{web && <a href={WHATSAPP.url} target="_blank" rel="noopener" className="ms-2 whitespace-nowrap underline">واتساب على الويب</a>}</p>
        </>
      )}</Sheet>
      {/* what the printer gets in place of the page (index.css) */}
      <div className="paper-print" aria-hidden>
        <style>{'@page { size: A4 portrait; margin: 0 }'}</style>
        {made.map(m => <img key={m.url} src={m.url} alt="" />)}
      </div>
    </>, document.body)
}
