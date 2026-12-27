import { useLayoutEffect, useRef, type ReactNode } from 'react'
import TopNav from './TopNav'

// The frame every page outside the reader stands in: one width, one bar that stays where it is while the page under it
// changes, and the scrolling. The room for the scrollbar is kept, so a short page is not wider than a long one.
export default function Site({ page, theme, onToggleTheme, children }: { page: string; theme: 'dark' | 'light'; onToggleTheme: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // a new page starts at its top. In the clean-up, which runs before the new page's own effects: the index goes back to its place in one
  useLayoutEffect(() => () => { if (box.current) box.current.scrollTop = 0 }, [page])
  return (
    <div ref={box} data-site className="scroll-thin h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="mx-auto max-w-6xl px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+2.5rem))] sm:px-8">
        <TopNav theme={theme} onToggleTheme={onToggleTheme} />
        <div key={page} className="site-page">{children}</div>
      </div>
    </div>
  )
}

// the box a page scrolls in, from any element of the page
export const siteBox = (el: Element | null) => el?.closest<HTMLElement>('[data-site]') ?? null
