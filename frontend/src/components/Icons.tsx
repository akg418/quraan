type P = { className?: string }

const Svg = ({ d, className = 'size-3.5', strokeWidth = 2 }: { d: string; className?: string; strokeWidth?: number }) => (
  <svg viewBox="0 0 24 24" className={`inline-block shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)

export const CheckIcon = ({ className = 'size-3.5' }: P) => <Svg d="M5 13l4 4L19 7" className={className} />
export const CloseIcon = ({ className = 'size-3.5' }: P) => <Svg d="M6 6l12 12M18 6L6 18" className={className} strokeWidth={2.2} />
export const ChevronUpIcon = ({ className = 'size-3.5' }: P) => <Svg d="M6 15l6-6 6 6" className={className} />
export const ChevronDownIcon = ({ className = 'size-3.5' }: P) => <Svg d="M6 9l6 6 6-6" className={className} />
export const MenuIcon = ({ className = 'size-3.5' }: P) => <Svg d="M4 6h16M4 12h16M4 18h16" className={className} />
