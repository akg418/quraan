import { useState } from 'react'
import { IN_APP } from '../app'
import { PLATFORMS, textToApp } from '../shareImage'
import { SvgIcon } from './Icons'
import { Sheet } from './Sheet'

// Where to send the link of a contest's room: the same choices as for a verse card, less those that take no link
const TO: Record<string, (text: string, link: string) => string> = {
  whatsapp: (t, l) => `https://wa.me/?text=${encodeURIComponent(`${t}\n${l}`)}`,
  telegram: (t, l) => `https://t.me/share/url?url=${encodeURIComponent(l)}&text=${encodeURIComponent(t)}`,
  x: (t, l) => `https://x.com/intent/post?text=${encodeURIComponent(t)}&url=${encodeURIComponent(l)}`,
}
const tile = 'flex flex-col items-center gap-2 rounded-2xl py-3 text-xs text-ink transition hover:bg-accent-soft'
const Dot = ({ d, color, wide }: { d: string; color?: string; wide?: boolean }) => (
  <span className="grid size-11 place-items-center rounded-full bg-ink/[0.07] text-accent" style={{ color }}><SvgIcon d={d} strokeWidth={wide ? 3 : undefined} className="size-6" /></span>
)

export default function InviteSheet({ text, link, onClose }: { text: string; link: string; onClose: () => void }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const all = `${text}\n${link}`
  return (
    <Sheet name="ادعُ غيرك" onClose={onClose}>{close => (
      <>
        <h2 className="mb-3 font-medium">ادعُ غيرك</h2>
        <div className="grid grid-cols-3 gap-2">
          {PLATFORMS.filter(p => TO[p.id]).map(p => (
            // the app sends it straight to the other app; anywhere else, and in older copies of the app, a link does
            <a key={p.id} href={TO[p.id](text, link)} target="_blank" rel="noopener" className={tile}
              onClick={e => { if (textToApp(all, p.id)) e.preventDefault(); close() }}><Dot d={p.d} color={p.color} />{p.name}</a>
          ))}
          {(IN_APP ? textToApp.can() : 'share' in navigator) && (
            <button className={tile} onClick={() => { if (!textToApp(all, '')) navigator.share({ text, url: link }).catch(() => {}); close() }}>
              <Dot d="M6 12h.01M12 12h.01M18 12h.01" wide />تطبيق آخر</button>
          )}
          <button className={tile} onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
            <Dot d={copied ? 'M5 12.5l4.5 4.5L19 7.500' : 'M8 8h11v13H8zM5 16V3h11'} />{copied ? 'نُسخ الرابط' : 'نسخ الرابط'}</button>
        </div>
        {copied === false && <p role="alert" className="mt-3 text-center text-xs break-all select-all" dir="ltr">{link}</p>}
      </>
    )}</Sheet>
  )
}
