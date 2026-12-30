import { closeAdhan, playAdhan, stopAdhan, useAdhan } from '../adhan'
import { NAMES } from '../prayer'
import { CloseButton } from './Icons'

// It is time to pray: over whatever is open, until it is closed.
export default function AdhanCard() {
  const { due, playing, blocked } = useAdhan()
  if (!due) return null
  return (
    <div role="alert" className="fade-in fixed inset-x-3 top-[calc(12px+max(var(--sys-top,0px),env(safe-area-inset-top)))] z-[90] mx-auto flex max-w-sm items-center gap-3 rounded-2xl border border-accent/45 bg-bg-2 py-3 pr-4 pl-2 shadow-xl">
      <p className="min-w-0 flex-1 font-medium">حان وقت صلاة {due.p === 'dhuhr' && new Date(due.at).getDay() === 5 ? 'الجمعة' : NAMES[due.p]}</p>
      {playing && <button onClick={stopAdhan} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg">أوقف الأذان</button>}
      {blocked && <button onClick={playAdhan} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-bg">استمع للأذان</button>}
      <CloseButton onClick={closeAdhan} />
    </div>
  )
}
