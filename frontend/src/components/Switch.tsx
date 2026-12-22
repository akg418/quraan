// The on/off pill; the button around it carries role="switch". slim: a smaller, quieter one for light lists;
// soft: for the sheets, quiet enough not to compete with their main button.
export default function Switch({ on, slim, soft }: { on: boolean; slim?: boolean; soft?: boolean }) {
  if (soft) return (
    <span className={`relative inline-flex h-[25px] w-[42px] shrink-0 rounded-full transition-colors ${on ? 'bg-accent/35' : 'bg-ink/15'}`}>
      <span className={`absolute top-[3px] size-[19px] rounded-full shadow-sm transition-all ${on ? 'left-[3px] bg-accent' : 'left-[20px] bg-ink/70'}`} />
    </span>
  )
  if (slim) return (
    <span className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors ${on ? 'bg-accent' : 'bg-ink/15'}`}>
      <span className={`absolute top-[3px] size-3 rounded-full shadow-sm transition-all ${on ? 'left-[3px] bg-bg' : 'left-[calc(100%-15px)] bg-ink/60'}`} />
    </span>
  )
  return (
    <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${on ? 'border-accent bg-accent' : 'border-line bg-bg'}`}>
      <span className={`absolute top-0.5 size-4.5 rounded-full shadow transition-all ${on ? 'left-0.5 bg-bg' : 'left-[calc(100%-20px)] bg-muted'}`} />
    </span>
  )
}
