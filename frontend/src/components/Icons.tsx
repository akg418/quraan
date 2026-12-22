type P = { className?: string }

export const SvgIcon = ({ d, className = 'size-5', strokeWidth = 1.75 }: { d: string; className?: string; strokeWidth?: number }) => (
  <svg viewBox="0 0 24 24" className={`inline-block shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

export const CheckIcon = ({ className = 'size-3.5' }: P) => <SvgIcon d="M5 13l4 4L19 7" className={className} strokeWidth={2} />
export const CloseIcon = ({ className = 'size-3.5' }: P) => <SvgIcon d="M6 6l12 12M18 6L6 18" className={className} strokeWidth={2} />
// closes a panel or ends what it runs: one look and size everywhere, in the panel's top left corner
export const CloseButton = ({ onClick, label = 'إغلاق', className = '' }: { onClick: () => void; label?: string; className?: string }) => (
  <button onClick={onClick} aria-label={label} title={label} className={`grid size-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-accent-soft hover:text-ink ${className}`}>
    <SvgIcon d="M6 6l12 12M18 6L6 18" className="size-5" />
  </button>
)
export const ChevronUpIcon = ({ className = 'size-3.5' }: P) => <SvgIcon d="M6 15l6-6 6 6" className={className} strokeWidth={2} />
export const ChevronDownIcon = ({ className = 'size-3.5' }: P) => <SvgIcon d="M6 9l6 6 6-6" className={className} strokeWidth={2} />
export const MenuIcon = ({ className = 'size-3.5' }: P) => <SvgIcon d="M4 6h16M4 12h16M4 18h16" className={className} strokeWidth={2} />
export const PlusIcon = ({ className = 'size-4' }: P) => <SvgIcon d="M12 6v12M6 12h12" className={className} />
export const MinusIcon = ({ className = 'size-4' }: P) => <SvgIcon d="M6 12h12" className={className} />
export const SearchIcon = ({ className = 'size-4' }: P) => <SvgIcon d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-3.5-3.5" className={className} />

