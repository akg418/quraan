// The on/off pill; the button around it carries role="switch". slim: a smaller, quieter one for light lists;
// soft: for the sheets, quiet enough not to compete with their main button. The knob moves by translate, which goes on
// smoothly while the page behind is being drawn again.
export default function Switch({ on, slim, soft }: { on: boolean; slim?: boolean; soft?: boolean }) {
  if (soft) return (
    <span className={`relative inline-flex h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-ink/20'}`}>
      <span className={`absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/.28)] transition-[translate] ${on ? '' : 'translate-x-4'}`} />
    </span>
  )
  if (slim) return (
    <span className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-accent' : 'bg-ink/15'}`}>
      <span className={`absolute top-[3px] left-[3px] size-3 rounded-full shadow-sm transition-[translate,background-color] ${on ? 'bg-bg' : 'translate-x-3.5 bg-ink/60'}`} />
    </span>
  )
  return (
    <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${on ? 'border-accent bg-accent' : 'border-line bg-bg'}`}>
      <span className={`absolute top-0.5 left-0.5 size-4.5 rounded-full shadow transition-[translate,background-color] ${on ? 'bg-bg' : 'translate-x-5 bg-muted'}`} />
    </span>
  )
}
