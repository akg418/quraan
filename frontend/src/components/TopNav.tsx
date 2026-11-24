import { useEffect, useState } from 'react'

// One top bar for every page outside the reader, so the site's sections are always one tap away.
export const NAV: { hash: string; label: string; short?: string; d: string }[] = [
  { hash: '#/', label: 'المصحف', d: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14' },
  { hash: '#/search', label: 'البحث', d: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5' },
  { hash: '#/similar', label: 'المتشابهات', d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2' },
  { hash: '#/hifz', label: 'الحفظ والمراجعة', short: 'الحفظ', d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4' },
  { hash: '#/features', label: 'المميزات', d: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z' },
]
const activeOf = (h: string) => (h === '' || h === '#/' || h === '#' ? '#/' : NAV.slice(1).find(n => h.startsWith(n.hash))?.hash ?? '')

export default function TopNav({ theme, onToggleTheme }: { theme: 'dark' | 'light'; onToggleTheme: () => void }) {
  const [active, setActive] = useState(() => activeOf(location.hash))
  useEffect(() => {
    const on = () => setActive(activeOf(location.hash))
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return (
    <nav className="sticky top-0 z-30 -mx-4 mb-4 border-b border-line/70 bg-bg/85 px-4 backdrop-blur-md sm:-mx-8 sm:px-8" aria-label="أقسام الموقع">
      <div className="flex h-14 items-center gap-2">
        <a href="#/" className="flex shrink-0 items-center gap-2 font-semibold" aria-label="الصفحة الرئيسية">
          <span className="grid size-8 place-items-center rounded-lg border border-accent/50 font-quran text-lg text-accent">ق</span>
          <span className="max-sm:hidden">المصحف</span>
        </a>
        <div className="scroll-none mx-auto flex min-w-0 items-center gap-1 overflow-x-auto max-md:hidden">
          {NAV.map(n => <Link key={n.hash} n={n} on={active === n.hash} />)}
        </div>
        <button onClick={onToggleTheme} aria-label="تبديل الوضع" className="mr-auto grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink md:mr-0">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d={theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} />
          </svg>
        </button>
      </div>
      {/* phones: the sections as a swipeable row under the brand */}
      <div className="scroll-none -mx-4 flex gap-1 overflow-x-auto px-4 pb-2 md:hidden">
        {NAV.map(n => <Link key={n.hash} n={n} on={active === n.hash} />)}
      </div>
    </nav>
  )
}

function Link({ n, on }: { n: (typeof NAV)[number]; on: boolean }) {
  return (
    <a href={n.hash} aria-current={on ? 'page' : undefined}
      className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 max-sm:px-2.5 text-sm whitespace-nowrap transition ${on ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-accent-soft/60 hover:text-ink'}`}>
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={n.d} /></svg>
      {n.short ? <><span className="md:hidden">{n.short}</span><span className="max-md:hidden">{n.label}</span></> : n.label}
    </a>
  )
}
