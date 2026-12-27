// The Android app and its update notice, plus one anonymous ping a day for the dashboard's counts.

export const IN_APP = navigator.userAgent.includes('QuraanApp')
// iPhone and iPad take no APK and install nothing from outside the App Store, but Safari's «إضافة إلى الشاشة
// الرئيسية» opens the site full screen with its own icon, like an app (index.html's apple-* tags).
// iPadOS reports itself as a Mac, so a Mac with a touch screen counts as an iPad.
export const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
// already opened from the home screen
export const IOS_INSTALLED = IS_IOS && ((navigator as Navigator & { standalone?: boolean }).standalone === true ||
  matchMedia('(display-mode: standalone)').matches)

// app 1.8+ adds its versionCode to the user agent; older apps only say "QuraanApp/1" → 0
export const APP_BUILD: number | null = IN_APP ? Number(navigator.userAgent.match(/QuraanBuild\/(\d+)/)?.[1] ?? 0) : null
// the site's download button links straight to the file (a redirect through the API was unreliable on
// some phones, and followed the dashboard's update link even when that pointed at a page); the click is
// counted on the side
export const APK_URL = '/quraan.apk'
export const countDownload = () => { try { navigator.sendBeacon?.('/api/download') } catch { /* no beacon */ } }
// The app opens links to its own site inside itself and can't download files there. From build 15 a link
// with ?open=browser opens in the phone's browser instead; older apps get the same APK from GitHub.
const GITHUB_APK = 'https://github.com/akg418/quraan/raw/main/frontend/public/quraan.apk'
const OPENS_BROWSER = 15

export type Latest = { version: number; name: string; message: string; url: string }

export function updateLink(l: Latest) {
  const u = l.url || '/quraan.apk'
  let sameSite = u.startsWith('/')
  try { if (!sameSite) sameSite = new URL(u).host === location.host } catch { /* bad url: keep it */ }
  if (!IN_APP || !sameSite) return u
  if (!l.url || (APP_BUILD ?? 0) < OPENS_BROWSER) return GITHUB_APK
  const x = new URL(u, location.origin)
  x.searchParams.set('open', 'browser')
  return x.href
}

// the site's page for reporting a mistake: in the phone's browser when pressed in the app
export const REPORT_URL = (APP_BUILD ?? 0) >= OPENS_BROWSER ? '/about/report/?open=browser' : '/about/report/'

export async function fetchLatest(): Promise<Latest | null> {
  try {
    const r = await fetch('/api/app/latest', { cache: 'no-store' })
    return r.ok ? await r.json() : null
  } catch { return null }
}

// versionCode of the APK the site serves (written by scripts/build-apk.sh): a dashboard version above it
// isn't downloadable yet, so the notice would come back right after updating
export async function publishedBuild(): Promise<number> {
  try {
    const r = await fetch('/quraan-apk.json', { cache: 'no-store' })
    return r.ok ? Number((await r.json()).version) || 0 : 0
  } catch { return 0 }
}

const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const put = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* blocked */ } }

function deviceId() {
  let id = get('device.id')
  if (!id) {
    const b = new Uint8Array(12)
    crypto.getRandomValues(b)
    id = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
    put('device.id', id)
  }
  return id
}

// once per day per device: counts unique visitors (site) and active users (app) — a random id, nothing personal
export function ping() {
  if (!navigator.onLine) return
  const today = new Date().toISOString().slice(0, 10)
  const kind = IN_APP ? 'app' : 'web'
  if (get('ping.day') === `${kind}:${today}`) return
  fetch('/api/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: deviceId(), kind, build: APP_BUILD ?? 0 }) })
    .then(r => { if (r.ok) put('ping.day', `${kind}:${today}`) })
    .catch(() => {})
}

// "later" hides the notice for that version for a day
export const snoozed = (v: number) => { try { const s = JSON.parse(get('update.later') ?? 'null'); return s?.v === v && s.until > Date.now() } catch { return false } }
export const snooze = (v: number) => put('update.later', JSON.stringify({ v, until: Date.now() + 864e5 }))
