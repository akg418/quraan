import { useEffect, useRef, useState } from 'react'
import { APK_URL, IN_APP, IOS_INSTALLED, IS_IOS, countDownload } from '../app'
import { useFeatures, type FeatureId } from '../features'
import Logo from './Logo'
import { IosInstallButton } from './IosInstall'

// One top bar for every page outside the reader, so the site's sections are always one tap away.
// Sections that belong to an optional feature show only while it is switched on.
export const NAV: { hash: string; label: string; short?: string; d: string; feature?: FeatureId }[] = [
  { hash: '#/', label: 'المصحف', d: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14' },
  { hash: '#/search', label: 'البحث', d: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5', feature: 'search' },
  { hash: '#/similar', label: 'المتشابهات', d: 'M4 7h10M4 12h16M4 17h10M18 5l2 2-2 2', feature: 'similar' },
  { hash: '#/hifz', label: 'الحفظ والمراجعة', short: 'الحفظ', d: 'M4 19V6a2 2 0 012-2h12v15H6a2 2 0 00-2 2zM9 9l2 2 4-4', feature: 'hifzPage' },
  { hash: '#/recite', label: 'تسميع الآيات', short: 'التسميع', d: 'M10 6h10M10 12h10M10 18h10M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2', feature: 'recite' },
  { hash: '#/contest', label: 'مسابقة التسميع', short: 'المسابقة', d: 'M8 4h8v6a4 4 0 01-8 0V4zM8 6H4.500v1A3.5 3.5 0 008 10.5M16 6h3.5v1A3.5 3.5 0 0116 10.5M12 14v6M8.5 20h7', feature: 'contest' },
  { hash: '#/prayer', label: 'الصلاة والقبلة', short: 'الصلاة', d: 'M4 8l8-4 8 4v11H4zM4 11.500l8-3.500 8 3.500M13.500 19v-5h3v5', feature: 'prayer' },
  { hash: '#/features', label: 'المميزات', d: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z' },
]
// the downloads page exists only in the Android app (the app's QuraanAudio bridge); its tab goes before the features'
if ('QuraanAudio' in window) NAV.splice(-1, 0, { hash: '#/downloads', label: 'التنزيلات', d: 'M12 4v11m0 0l-4-4m4 4l4-4M5 20h14', feature: 'downloads' })
const activeOf = (h: string) => (h === '' || h === '#/' || h === '#' || h.startsWith('#/home') ? '#/' : NAV.slice(1).find(n => h.startsWith(n.hash))?.hash ?? '')

export default function TopNav({ theme, onToggleTheme }: { theme: 'dark' | 'light'; onToggleTheme: () => void }) {
  const [active, setActive] = useState(() => activeOf(location.hash))
  useEffect(() => {
    const on = () => setActive(activeOf(location.hash))
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  // phones: keep the current section's tab in sight in the swipeable row
  const row = useRef<HTMLDivElement>(null), opened = useRef(false)
  useEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>('[aria-current]')
    // the first tab is in sight as the row opens, and measuring it would have the page laid out within the press
    if (el && on && (opened.current || on.previousElementSibling)) el.scrollBy({ left: on.getBoundingClientRect().left + on.offsetWidth / 2 - el.getBoundingClientRect().left - el.clientWidth / 2,
      behavior: opened.current && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' })
    opened.current = true
  }, [active])
  const f = useFeatures()
  const nav = NAV.filter(n => !n.feature || f[n.feature])
  return (
    <nav className="sticky top-0 z-30 -mx-4 mb-5 px-4 before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:backdrop-blur-md before:content-[''] before:[mask-image:linear-gradient(to_bottom,#000_55%,transparent)] pt-2 pb-1 sm:-mx-8 sm:px-8 sm:pt-3" aria-label="أقسام الموقع">
      {/* no flat background behind the bar (it showed as a dark box over the page's top glow): content scrolling
          under it is blurred, fading out downwards */}
      {/* floating bar: rounded, soft shadow and a faint top highlight instead of a hard edge. Its parts size to
          the bar's own width (container queries) */}
      <div className="topnav @container rounded-3xl border border-line/50 bg-bg-2/70 px-2.5 backdrop-blur-xl sm:px-3">
      <div className="flex h-14 items-center gap-2">
        <a href="#/" className="flex shrink-0 items-center gap-2 ps-1 font-semibold" aria-label="الصفحة الرئيسية">
          <Logo className="size-10 shrink-0" />
          <span className="@max-5xl:hidden">بالحق أنزلناه</span>
        </a>
        <div className="scroll-none mx-auto flex min-w-0 items-center gap-1 overflow-x-auto px-1.5 scroll-px-2 @max-2xl:hidden">
          {nav.map(n => <Link key={n.hash} n={n} on={active === n.hash} />)}
        </div>
        {/* iPhone/iPad: how to add the site to the home screen (gone once it's opened from there) */}
        {!IN_APP && IS_IOS && !IOS_INSTALLED && (
          <IosInstallButton className="mr-auto flex shrink-0 items-center gap-1.5 rounded-full border border-accent/50 bg-accent-soft px-3 py-1.5 text-sm text-accent transition hover:bg-accent hover:text-bg @2xl:mr-0" />
        )}
        {/* Android app download (hidden inside the app itself, and on iPhone/iPad where an APK can't install) */}
        {!IN_APP && !IS_IOS && (
          <a href={APK_URL} download="quraan.apk" onClick={countDownload} title="تحميل تطبيق بالحق أنزلناه لأندرويد (APK)"
            className="mr-auto flex shrink-0 items-center gap-1.5 rounded-full border border-accent/50 bg-accent-soft px-3 py-1.5 text-sm text-accent transition hover:bg-accent hover:text-bg @2xl:mr-0">
            <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d="M17.6 9.48l1.84-3.18a.38.38 0 00-.66-.38l-1.86 3.22a11.4 11.4 0 00-9.84 0L5.22 5.92a.38.38 0 00-.66.38L6.4 9.48A10.8 10.8 0 001 18h22a10.8 10.8 0 00-5.4-8.52zM7 15.25a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5zm10 0a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5z" /></svg>
            <span className="@max-4xl:hidden">تحميل التطبيق</span><span className="@4xl:hidden @max-2xl:inline hidden">التطبيق</span>
          </a>
        )}
        <button onClick={onToggleTheme} aria-label="تبديل الوضع" className={`${IN_APP || IOS_INSTALLED ? 'mr-auto @2xl:mr-0' : ''} grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink`}>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d={theme === 'dark' ? 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41M16 12a4 4 0 11-8 0 4 4 0 018 0z' : 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'} />
          </svg>
        </button>
      </div>
      {/* phones: the sections as a swipeable row under the brand */}
      <div ref={row} className="scroll-none flex gap-1.5 overflow-x-auto px-1 pb-2.5 scroll-px-2 after:block after:w-2 after:shrink-0 @2xl:hidden">
        {nav.map(n => <Link key={n.hash} n={n} on={active === n.hash} />)}
      </div>
      </div>
    </nav>
  )
}

function Link({ n, on }: { n: (typeof NAV)[number]; on: boolean }) {
  return (
    <a href={n.hash} aria-current={on ? 'page' : undefined}
      className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 max-sm:px-2.5 text-sm whitespace-nowrap transition ${on ? 'bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent)_22%,transparent)]' : 'text-muted hover:bg-accent-soft/60 hover:text-ink'}`}>
      <svg viewBox="0 0 24 24" className="size-4 @2xl:@max-4xl:hidden" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={n.d} /></svg>
      {n.short ? <><span className="@6xl:hidden">{n.short}</span><span className="@max-6xl:hidden">{n.label}</span></> : n.label}
    </a>
  )
}
