import { isNetError, showOffline } from './notice'

// Word-by-word recitation: quran.com's teaching recordings, one clear file per word, so the word you
// tap is exactly the word you hear. Files are numbered by the word's position in its verse
// (sss_aaa_ppp.mp3); the API's own audio_url field skips numbers for pause marks and points at files
// that don't exist, so build the name from the position instead.
const url = (s: number, a: number, p: number) =>
  `https://audio.qurancdn.com/wbw/${String(s).padStart(3, '0')}_${String(a).padStart(3, '0')}_${String(p).padStart(3, '0')}.mp3`

// A few of quran.com's word files hold a neighbouring word (e.g. 002_220_008 says «لهم» instead of «إصلاح»),
// one is cut short (020_010_006), and 7 are missing (404). Found by comparing every file's sound profile
// with its neighbours and with the same word elsewhere. Those words play from Alafasy's verse recording, cut at quran.com's word timings
// (api.quran.com/api/v4/verses/by_key/S:A?audio=7 → segments).
// key "s:a:p" → [verse file on verses.quran.com, start s, end s]
export const WORD_FIX: Record<string, [string, number, number]> = {
  '2:220:8': ['Alafasy/mp3/002220.mp3', 6.48, 7.64],
  '2:235:30': ['Alafasy/mp3/002235.mp3', 33.0, 34.19],
  '4:110:4': ['Alafasy/mp3/004110.mp3', 4.3, 4.73],
  '8:66:2': ['Alafasy/mp3/008066.mp3', 1.05, 1.92],
  '9:69:8': ['Alafasy/mp3/009069.mp3', 9.07, 11.0],
  '9:128:13': ['Alafasy/mp3/009128.mp3', 19.22, 20.21],
  '12:8:15': ['Alafasy/mp3/012008.mp3', 16.66, 19.1],
  '18:49:20': ['Alafasy/mp3/018049.mp3', 26.0, 27.08],
  '18:54:7': ['Alafasy/mp3/018054.mp3', 6.27, 7.37],
  '20:10:6': ['Alafasy/mp3/020010.mp3', 4.64, 6.04],
  '60:2:7': ['Alafasy/mp3/060002.mp3', 9.34, 10.25],
  '79:1:2': ['Alafasy/mp3/079001.mp3', 2.88, 4.01],
  '98:7:1': ['Alafasy/mp3/098007.mp3', 0.2, 1.59],
}
const fixOf = (s: number, a: number, p: number) => WORD_FIX[`${s}:${a}:${p}`]

// small cache of loaded words (hovering a word preloads it, so the tap plays at once). Files are fetched
// rather than streamed, so the Android app can answer from words downloaded for offline use.
const cache = new Map<string, Promise<HTMLAudioElement>>()
function get(s: number, a: number, p: number) {
  const f = fixOf(s, a, p)
  const u = f ? `https://verses.quran.com/${f[0]}` : url(s, a, p)
  let el = cache.get(u)
  if (!el) {
    el = fetch(u).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob() })
      .then(b => Object.assign(new Audio(URL.createObjectURL(b)), { preload: 'auto' }))
    el.catch(() => cache.delete(u))
    cache.set(u, el)
    if (cache.size > 60) {
      const k = cache.keys().next().value!
      cache.get(k)?.then(x => URL.revokeObjectURL(x.src)).catch(() => {})
      cache.delete(k)
    }
  }
  return el
}

export const preload = (s: number, a: number, p: number) => { get(s, a, p).catch(() => {}) }

let current: HTMLAudioElement | null = null
let seq = 0 // bumps on every tap; a slower earlier fetch then doesn't play
let lit: Element | null = null

let cutTimer = 0
function stop() {
  clearTimeout(cutTimer)
  if (current) { current.pause(); current.onended = null; current.onplaying = null }
  current = null
  lit?.classList.remove('q-playing', 'q-loading')
  lit = null
}

// onDone runs when this word finishes (or fails), not when another word replaces it
export async function playWord(s: number, a: number, p: number, el?: Element, onDone?: () => void) {
  stop()
  const my = ++seq
  lit = el ?? null
  lit?.classList.add('q-loading')
  let au: HTMLAudioElement
  try { au = await get(s, a, p) } catch (e) {
    if (my !== seq) return
    stop(); onDone?.()
    if (isNetError(e)) showOffline('word')
    else if (el) { el.classList.add('q-error'); setTimeout(() => el.classList.remove('q-error'), 900) }
    return
  }
  if (my !== seq) return
  current = au
  const f = fixOf(s, a, p)
  au.currentTime = f ? f[1] : 0
  au.onended = () => { if (current === au) { stop(); onDone?.() } }
  // a word cut from a verse: stop at its end time
  if (f) au.onplaying = () => { clearTimeout(cutTimer); cutTimer = window.setTimeout(() => au.onended?.(new Event('ended')), Math.max(0, (f[2] - au.currentTime) * 1000)) }
  try {
    await au.play()
    if (current !== au) return
    lit?.classList.replace('q-loading', 'q-playing')
  } catch (e) {
    if (current === au) { stop(); onDone?.() }
    console.warn('recitation failed', e)
    if (el) { // show the failure instead of staying silent
      el.classList.add('q-error')
      setTimeout(() => el.classList.remove('q-error'), 900)
    }
  }
}
