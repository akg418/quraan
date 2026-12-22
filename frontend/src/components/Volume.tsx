import { useRef } from 'react'
import { setVolume, usePlayer } from '../player'
import { SvgIcon } from './Icons'

export function VolumeIcon() {
  const { volume } = usePlayer()
  return <SvgIcon d={`M11 5L6.500 9H3v6h3.500L11 19z${volume === 0 ? 'M16 9.500l5 5M21 9.500l-5 5' : volume < 0.5 ? 'M15 9.500a3.500 3.500 0 010 5' : 'M15 9.500a3.500 3.500 0 010 5M17.800 6.700a7.500 7.500 0 010 10.600'}`} className="size-5" />
}

// How loud the recitation is, from the right to the left like the line of the recitation (Seek). onUse: each time it is touched
export default function Volume({ onUse, className = '' }: { onUse?: () => void; className?: string }) {
  const { volume } = usePlayer()
  const line = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  const to = (v: number) => { setVolume(Math.round(Math.min(1, Math.max(0, v)) * 100) / 100); onUse?.() }
  const at = (x: number) => { const r = line.current!.getBoundingClientRect(); to((r.right - x) / r.width) }
  return (
    <div role="slider" tabIndex={0} aria-label="مستوى الصوت" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(volume * 100)} className={`seek ${className}`}
      onKeyDown={e => {
        const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? 0.1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? -0.1 : 0
        if (d) { e.preventDefault(); e.stopPropagation(); to(volume + d) }
      }}
      onPointerDown={e => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); held.current = true; at(e.clientX) }}
      onPointerMove={e => { if (held.current) at(e.clientX) }}
      onPointerUp={() => { held.current = false }} onPointerCancel={() => { held.current = false }}>
      <div ref={line} className="seek-line" style={{ '--at': `${volume * 100}%` } as React.CSSProperties}><i /><b /></div>
    </div>
  )
}
