// Word-by-word recitation: quran.com's teaching recordings, one clear file per word, so the word you
// tap is exactly the word you hear. Files are numbered by the word's position in its verse
// (sss_aaa_ppp.mp3); the API's own audio_url field skips numbers for pause marks and points at files
// that don't exist, so build the name from the position instead.
const url = (s: number, a: number, p: number) =>
  `https://audio.qurancdn.com/wbw/${String(s).padStart(3, '0')}_${String(a).padStart(3, '0')}_${String(p).padStart(3, '0')}.mp3`

// small cache of loaded words (hovering a word preloads it, so the tap plays at once)
const cache = new Map<string, HTMLAudioElement>()
function get(s: number, a: number, p: number) {
  const u = url(s, a, p)
  let el = cache.get(u)
  if (!el) {
    el = Object.assign(new Audio(u), { preload: 'auto' })
    cache.set(u, el)
    if (cache.size > 60) cache.delete(cache.keys().next().value!)
  }
  return el
}

export const preload = (s: number, a: number, p: number) => { get(s, a, p) }

let current: HTMLAudioElement | null = null
let lit: Element | null = null

function stop() {
  if (current) { current.pause(); current.onended = null }
  current = null
  lit?.classList.remove('q-playing', 'q-loading')
  lit = null
}

// onDone runs when this word finishes (or fails), not when another word replaces it
export async function playWord(s: number, a: number, p: number, el?: Element, onDone?: () => void) {
  stop()
  const au = get(s, a, p)
  current = au
  lit = el ?? null
  lit?.classList.add('q-loading')
  au.currentTime = 0
  au.onended = () => { if (current === au) { stop(); onDone?.() } }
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
