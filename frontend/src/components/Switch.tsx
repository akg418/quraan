// The on/off pill; the button around it carries role="switch".
export default function Switch({ on }: { on: boolean }) {
  return (
    <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${on ? 'border-accent bg-accent' : 'border-line bg-bg'}`}>
      <span className={`absolute top-0.5 size-4.5 rounded-full shadow transition-all ${on ? 'left-0.5 bg-bg' : 'left-[calc(100%-20px)] bg-muted'}`} />
    </span>
  )
}
