import { useEffect, useLayoutEffect, useRef } from 'react'
import { useBack } from '../back'
import { leaves } from '../leaves'
import { closeWordTip, useWordTip } from '../meanings'
import { openQiraat } from '../qiraat'
import { SvgIcon } from './Icons'

const GAP = 10 // px between the card and the word
const EDGE = 12 // px kept free at the sides of the screen

// The meaning of a rare word, on a small card above or below the word that was tapped.
export default function WordMeaningTip() {
  const t = useWordTip()
  const box = useRef<HTMLDivElement>(null)
  useBack(!!t, closeWordTip)

  useLayoutEffect(() => {
    const el = box.current
    if (!t || !el) return
    const w = el.offsetWidth, h = el.offsetHeight
    const above = t.top - GAP - h >= 64 // clear of the top bar
    el.style.left = `${Math.max(EDGE, Math.min(innerWidth - w - EDGE, t.x - w / 2))}px`
    el.style.top = `${above ? t.top - GAP - h : Math.min(innerHeight - h - EDGE, t.bottom + GAP)}px`
  }, [t])

  useEffect(() => {
    if (!t) return
    // after this press has been handled: while the card is open, a press on the page only closes it
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setTimeout(() => closeWordTip(t)) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key.startsWith('Arrow') || e.key.startsWith('Page') || e.key === ' ') closeWordTip(t) }
    const gone = (e: Event) => { if (!box.current?.contains(e.target as Node)) closeWordTip(t) }
    const off = () => closeWordTip(t)
    addEventListener('pointerdown', down, true)
    addEventListener('keydown', key)
    addEventListener('scroll', gone, true)
    addEventListener('wheel', gone, { capture: true, passive: true })
    addEventListener('resize', off)
    addEventListener('hashchange', off)
    return () => {
      removeEventListener('pointerdown', down, true)
      removeEventListener('keydown', key)
      removeEventListener('scroll', gone, true)
      removeEventListener('wheel', gone, true)
      removeEventListener('resize', off)
      removeEventListener('hashchange', off)
    }
  }, [t])

  if (!t) return null
  return (
    <div key={`${t.x}:${t.top}`} ref={el => { box.current = el; return leaves(el) }} role="dialog" aria-label="معنى الكلمة" dir="rtl"
      className="word-tip fixed z-[45] max-h-[40vh] w-max max-w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border border-line px-4 py-2.5 text-[15px] leading-relaxed text-ink">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1"><span className="font-quran text-lg text-accent">{t.text}</span> : {t.meaning}</p>
        {t.say && <button onClick={t.say} aria-label="اسمع الكلمة" title="اسمع الكلمة" className="-my-1.5 -ml-2.5 grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink">
          <SvgIcon d="M4 9.5v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 010 6M18 6.500a7.800 7.800 0 010 11" className="size-[1.1rem]" />
        </button>}
      </div>
      {t.qiraat && <button onClick={() => { closeWordTip(); openQiraat(t.qiraat!) }} className="block min-h-9 text-xs text-accent">أوجه القراءة في هذه الكلمة</button>}
    </div>
  )
}
