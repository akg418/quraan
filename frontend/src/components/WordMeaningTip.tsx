import { useEffect, useLayoutEffect, useRef } from 'react'
import { useBack } from '../back'
import { leaves } from '../leaves'
import { closeWordTip, useWordTip } from '../meanings'
import { openQiraat } from '../qiraat'
import { SvgIcon } from './Icons'

const GAP = 6 // px between the card and the word
const EDGE = 12 // px kept free at the sides of the screen

// The meaning of a rare word, on a small card that points at it, under the word that was tapped (over it where there is no room below).
export default function WordMeaningTip() {
  const t = useWordTip()
  const box = useRef<HTMLDivElement>(null)
  useBack(!!t, closeWordTip)

  useLayoutEffect(() => {
    const el = box.current
    if (!t || !el) return
    const w = el.offsetWidth, h = el.offsetHeight
    // the bars that stand at the bottom are not to be covered, nor to cover it
    const floor = Math.min(innerHeight, ...[...document.querySelectorAll('[data-player], [data-voice-bar], footer.bar-page:not(.is-away)')].map(e => e.getBoundingClientRect().top)) - EDGE / 2
    const above = t.bottom + GAP + h > floor && t.top - GAP - h >= EDGE
    const left = Math.max(EDGE, Math.min(innerWidth - w - EDGE, t.x - w / 2))
    el.style.left = `${left}px`
    el.style.setProperty('--ax', `${Math.max(16, Math.min(w - 16, t.x - left))}px`) // where its arrow points
    el.classList.toggle('is-above', above)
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
      className="word-tip fixed z-[45] w-max max-w-[min(17rem,calc(100vw-1.5rem))] rounded-xl px-3 text-[13px] leading-relaxed">
      {/* a word alone is right over it, so it is said to screen readers only; what is explained together is written, else
          it reads as the meaning of the one that was pressed */}
      <div className="flex items-start gap-1">
      <div className="max-h-[40vh] min-w-0 flex-1 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none]"><span className={t.phrase ? 'font-quran text-[15px]' : 'sr-only'}>{t.text}: </span>{t.meaning.replace(/\.$/, '')}
      {t.qiraat && <button onClick={() => { closeWordTip(); openQiraat(t.qiraat!) }} className="block min-h-9 text-xs underline underline-offset-4">أوجه القراءة في هذه الكلمة</button>}
      </div>
      <button onClick={t.say} aria-label="اسمع الكلمة" title="اسمع الكلمة" className="-ml-2 grid size-[2.35rem] shrink-0 place-items-center rounded-full opacity-85 transition hover:opacity-100 active:scale-90">
        <SvgIcon d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 010 6M18 6.500a7.800 7.800 0 010 11" className="size-[1.1rem]" />
      </button>
      </div>
    </div>
  )
}
