import { useEffect, useState } from 'react'
import { afterPaint } from '../afterPaint'
import { THEMES, baseOf, isDefaultLook, resetLook, setSettings, useSettings, type ThemeId } from '../settings'
import CustomColors from './CustomColors'
import { CheckIcon, ChevronDownIcon } from './Icons'
import { Card, Sheet, Tabs } from './Sheet'

// The colour themes, light and dark, in a sheet low on the screen: what is chosen is seen on the page above it at once.
export default function ThemesSheet({ onClose }: { onClose: () => void }) {
  const s = useSettings()
  const [base, setBase] = useState(() => baseOf(s))
  const own = !!(s.page || s.ink)
  const [mixing, setMixing] = useState(own)
  const [picked, setPicked] = useState<ThemeId | null>(null) // the tick moves first: colouring the whole screen anew holds it up
  useEffect(() => setPicked(null), [s])
  return (
    <Sheet name="ألوان المصحف" onClose={onClose}>{() => <>
      <h2 className="mb-3 text-center text-base font-semibold">ألوان المصحف</h2>
      <Tabs name="ألوان المصحف" value={base} onChange={setBase} tabs={[['light', 'فاتحة'], ['dark', 'داكنة']]} />
      <div role="radiogroup" aria-label={base === 'light' ? 'سمات فاتحة' : 'سمات داكنة'} className="mb-4 grid grid-cols-3 gap-2.5">
        {THEMES.filter(t => t.base === base).map(t => {
          const on = picked ? picked === t.id : s.theme === t.id && !own
          return (
            <button key={t.id} role="radio" aria-checked={on} onClick={() => { setPicked(t.id); afterPaint(() => setSettings({ theme: t.id, page: null, ink: null })) }}
              className={`rounded-2xl p-1.5 text-center last:nth-[3n+1]:col-start-2 inset-ring transition active:scale-[.97] ${on ? 'bg-accent-soft inset-ring-2 inset-ring-accent' : 'inset-ring-ink/10 hover:inset-ring-accent/50'}`}>
              {/* data-theme gives the sample the theme's own colours: its paper on its background */}
              <span aria-hidden data-theme={t.id} className="theme-page">
                <span>{[0, 1, 2].map(i => <span key={i}><i /><b /><i /></span>)}</span>
              </span>
              <span className={`mt-1.5 mb-0.5 flex items-center justify-center gap-1 text-[13px] ${on ? 'font-medium text-accent' : ''}`}>{on && <CheckIcon className="size-3.5" />}{t.name}</span>
            </button>
          )
        })}
      </div>
      <Card>
        <button onClick={() => setMixing(o => !o)} aria-expanded={mixing} className="flex min-h-13 w-full items-center gap-3 px-4 text-right">
          <span className="flex-1">ألوانك الخاصة</span>{own && <span className="text-[13px] text-accent">مفعّلة</span>}
          <ChevronDownIcon className={`size-4 text-muted transition-transform duration-200 ${mixing ? 'rotate-180' : ''}`} />
        </button>
        {mixing && <div className="px-4 pb-4"><CustomColors /></div>}
      </Card>
      {!isDefaultLook(s) && <button onClick={() => { resetLook(); setBase('light') }} className="mx-auto -mt-1 block min-h-9 px-3 text-xs text-accent hover:underline">استعادة الافتراضي</button>}
    </>}</Sheet>
  )
}
