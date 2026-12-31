import { APP_BUILD, IN_APP, IS_IOS } from './app'

// Sending the verse card as a picture. Three ways, by where the page runs:
//  - the Android app (build 22+): QuraanScreen hands the picture straight to the chosen app
//  - phone browsers: the system share sheet, which lists the installed apps and carries the picture
//  - computers: no site can put a picture into another program, so it is copied and the chosen app (or its site) opened, ready to paste
export type Platform = { id: string; name: string; color: string; url: string; app?: string; d: string } // app: link that opens the computer's own program
export const PLATFORMS: Platform[] = [
  { id: 'whatsapp', name: 'واتساب', color: '#25d366', url: 'https://web.whatsapp.com/', app: 'whatsapp://', d: 'M3.5 20.5l1.3-4.3A8.5 8.5 0 118 19.3zM9 8.2c-.6 1 .1 2.900 1.800 4.700s3.700 2.500 4.700 1.900l.3-1.300-2-1-1 .9c-1.100-.5-1.800-1.200-2.300-2.300l.9-1-1-2z' },
  { id: 'instagram', name: 'إنستجرام', color: '#e1306c', url: 'https://www.instagram.com/', d: 'M8 3h8a5 5 0 015 5v8a5 5 0 01-5 5H8a5 5 0 01-5-5V8a5 5 0 015-5zM12 8a4 4 0 100 8 4 4 0 000-8zM17.200 6.800h.01' },
  { id: 'facebook', name: 'فيسبوك', color: '#1877f2', url: 'https://www.facebook.com/', d: 'M14 21v-8h3l.5-3.500H14V7.500c0-1 .5-1.500 1.500-1.500h2V3h-2.700C12 3 10.500 4.700 10.500 7.200v2.300H8V13h2.500v8z' },
  { id: 'telegram', name: 'تيليجرام', color: '#29a9eb', url: 'https://web.telegram.org/', app: 'tg://', d: 'M21 4L3 11l5.500 2L11 19.500l3-3.500 4.500 3.500zM8.500 13L21 4' },
  { id: 'x', name: 'إكس', color: 'var(--ink)', url: 'https://x.com/compose/post', d: 'M4 4l16 16M20 4L4 20' },
]

type Bridge = { shareText?: (text: string, app: string) => boolean; shareImage?: (base64: string, app: string) => boolean; saveImage?: (base64: string, name: string) => boolean }
const bridge = () => (window as unknown as { QuraanScreen?: Bridge }).QuraanScreen
const PHONE = /Android/i.test(navigator.userAgent) || IS_IOS
// kept left-to-right inside the Arabic text (else it shows as V⌘)
export const PASTE_KEY = `\u2066${/Mac/.test(navigator.userAgent) ? '⌘V' : 'Ctrl+V'}\u2069`

// the app before build 22 can neither share nor save a picture: only an update helps
export const IN_OLD_APP = IN_APP && (APP_BUILD ?? 0) < 22
export const appShares = () => IN_APP && !!bridge()?.shareImage

const toFile = (blob: Blob, name: string) => new File([blob], name, { type: 'image/png' })
export const hasSystemSheet = () => {
  try { return PHONE && !IN_APP && !!navigator.canShare?.({ files: [toFile(new Blob(['x']), 'x.png')] }) } catch { return false }
}

// Opens a program installed on the computer. A page is never told whether it exists, only that the window lost focus
// (to the program, or to the browser's "open it?" question); if nothing happens in two seconds, it isn't there.
// The link goes through a hidden frame, so a browser that can't open it never replaces this page with an error.
export function openProgram(link: string): Promise<boolean> {
  return new Promise(done => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    const end = (opened: boolean) => {
      clearTimeout(timer)
      removeEventListener('blur', left)
      document.removeEventListener('visibilitychange', left)
      setTimeout(() => frame.remove(), 1000)
      done(opened)
    }
    const left = () => end(true)
    const timer = setTimeout(() => end(false), 2000)
    addEventListener('blur', left)
    document.addEventListener('visibilitychange', left)
    document.body.append(frame)
    frame.src = link
  })
}

// A finished card, encoded ahead of the tap: on a phone the encoding is the slow part of sharing.
export type Card = { blob: Blob; base64: string }
export async function encodeCard(canvas: HTMLCanvasElement): Promise<Card> {
  const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/png'))
  if (!blob) throw new Error('no picture')
  return { blob, base64: IN_APP ? await base64(blob) : '' } // only the app's bridge takes text
}

const base64 = (blob: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1])
  r.onerror = () => fail(r.error)
  r.readAsDataURL(blob)
})

// app '' = let the phone list every app
export const shareInApp = (card: Card, app: string) => !!bridge()?.shareImage?.(card.base64, app)

// words (an invitation with its link) to an app, or '' for the phone's list; false where the app can't (build 28+)
export const textToApp = Object.assign((text: string, app: string) => !!bridge()?.shareText?.(text, app), { can: () => !!bridge()?.shareText })

// The picture alone: with a title beside it some targets (copying on a Mac) received it twice.
export const shareOnSheet = (all: [blob: Blob, name: string][]) => navigator.share({ files: all.map(([blob, name]) => toFile(blob, name)) })

export async function copyImage(blob: Blob): Promise<boolean> {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); return true } catch { return false }
}

export function saveImage(card: Card, name: string): boolean {
  if (IN_APP) return !!bridge()?.saveImage?.(card.base64, name)
  const u = URL.createObjectURL(card.blob)
  const a = document.createElement('a')
  a.href = u
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(u), 10000)
  return true
}
