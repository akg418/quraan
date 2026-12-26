import { isNetError, showOffline } from './notice'

// Word-by-word recitation: quran.com's teaching recordings, one clear file per word, so the word you
// tap is exactly the word you hear. Files are numbered by the word's position in its verse
// (sss_aaa_ppp.mp3); the API's own audio_url field skips numbers for pause marks and points at files
// that don't exist, so build the name from the position instead.
const url = (s: number, a: number, p: number) =>
  `https://audio.qurancdn.com/wbw/${String(s).padStart(3, '0')}_${String(a).padStart(3, '0')}_${String(p).padStart(3, '0')}.mp3`

// Some of quran.com's word files are wrong: they hold a neighbouring word or several words, are cut short,
// silent, or missing (404). Found by comparing every file's sound profile with its neighbours and with the
// same word elsewhere in the Quran. Those words play cut from a verse recording at quran.com's word timings
// (api.quran.com/api/v4/verses/by_key/S:A?audio=<reciter> → segments), from the reciter whose timings fit
// that verse best (Alafasy where his do).
// key "s:a:p" → [verse file on verses.quran.com, start s, end s]
export const WORD_FIX: Record<string, [string, number, number]> = {
  '2:31:4': ['Alafasy/mp3/002031.mp3', 4.03, 4.95],
  '2:220:8': ['Alafasy/mp3/002220.mp3', 6.48, 7.64],
  '2:235:30': ['Alafasy/mp3/002235.mp3', 33.0, 34.19],
  '2:255:3': ['Minshawi/Murattal/mp3/002255.mp3', 3.74, 4.44],
  '2:266:22': ['Alafasy/mp3/002266.mp3', 25.02, 26.94],
  '2:275:34': ['Alafasy/mp3/002275.mp3', 33.6, 34.2],
  '3:100:6': ['Alafasy/mp3/003100.mp3', 8.16, 9.03],
  '3:112:18': ['Alafasy/mp3/003112.mp3', 18.62, 19.65],
  '3:118:4': ['Alafasy/mp3/003118.mp3', 5.39, 5.79],
  '3:118:5': ['Alafasy/mp3/003118.mp3', 5.8, 7.13],
  '3:118:6': ['Alafasy/mp3/003118.mp3', 7.14, 9.36],
  '3:123:6': ['Alafasy/mp3/003123.mp3', 6.61, 8.08],
  '3:142:1': ['Alafasy/mp3/003142.mp3', 0.07, 0.38],
  '3:145:5': ['Alafasy/mp3/003145.mp3', 3.61, 4.58],
  '3:152:19': ['Minshawi/Murattal/mp3/003152.mp3', 30.1, 30.82],
  '3:161:10': ['Alafasy/mp3/003161.mp3', 8.5, 9.13],
  '4:19:33': ['Alafasy/mp3/004019.mp3', 53.13, 54.58],
  '4:38:10': ['Alafasy/mp3/004038.mp3', 11.05, 12.07],
  '4:52:8': ['Alafasy/mp3/004052.mp3', 9.6, 10.96],
  '4:77:28': ['Alafasy/mp3/004077.mp3', 30.08, 31.09],
  '4:77:29': ['Alafasy/mp3/004077.mp3', 31.1, 31.44],
  '4:77:30': ['Alafasy/mp3/004077.mp3', 31.45, 32.25],
  '4:94:30': ['Alafasy/mp3/004094.mp3', 32.8, 34.08],
  '4:110:4': ['Alafasy/mp3/004110.mp3', 4.3, 4.73],
  '5:59:8': ['Rifai/mp3/005059.mp3', 6.11, 6.46],
  '5:59:9': ['Rifai/mp3/005059.mp3', 6.47, 8.0],
  '5:59:10': ['Rifai/mp3/005059.mp3', 8.01, 8.97],
  '5:59:11': ['Rifai/mp3/005059.mp3', 8.98, 9.63],
  '5:59:12': ['Rifai/mp3/005059.mp3', 9.64, 10.64],
  '5:59:13': ['Rifai/mp3/005059.mp3', 10.65, 11.66],
  '5:59:14': ['Rifai/mp3/005059.mp3', 11.67, 12.18],
  '5:83:2': ['Alafasy/mp3/005083.mp3', 1.03, 1.92],
  '5:96:15': ['Alafasy/mp3/005096.mp3', 13.23, 14.46],
  '5:101:6': ['Alafasy/mp3/005101.mp3', 6.19, 6.66],
  '7:10:10': ['Minshawi/Murattal/mp3/007010.mp3', 10.44, 11.45],
  '8:42:31': ['Alafasy/mp3/008042.mp3', 38.18, 39.73],
  '8:66:2': ['Alafasy/mp3/008066.mp3', 1.05, 1.92],
  '9:6:9': ['Alafasy/mp3/009006.mp3', 8.33, 9.14],
  '9:29:7': ['Alafasy/mp3/009029.mp3', 5.3, 6.35],
  '9:38:5': ['Alafasy/mp3/009038.mp3', 6.0, 6.65],
  '9:38:6': ['Alafasy/mp3/009038.mp3', 6.66, 7.28],
  '9:38:7': ['Alafasy/mp3/009038.mp3', 7.29, 8.03],
  '9:38:8': ['Alafasy/mp3/009038.mp3', 8.04, 8.71],
  '9:47:7': ['Alafasy/mp3/009047.mp3', 5.55, 6.51],
  '9:69:8': ['Alafasy/mp3/009069.mp3', 9.07, 11.0],
  '9:128:13': ['Alafasy/mp3/009128.mp3', 19.22, 20.21],
  '10:19:10': ['Alafasy/mp3/010019.mp3', 15.42, 16.37],
  '11:5:4': ['Alafasy/mp3/011005.mp3', 4.98, 6.34],
  '12:8:15': ['Alafasy/mp3/012008.mp3', 16.66, 19.1],
  '13:16:40': ['Alafasy/mp3/013016.mp3', 42.91, 43.78],
  '13:31:4': ['Alafasy/mp3/013031.mp3', 4.05, 5.27],
  '15:44:2': ['Alafasy/mp3/015044.mp3', 0.63, 1.53],
  '15:57:1': ['Alafasy/mp3/015057.mp3', 0.03, 0.57],
  '15:87:3': ['Alafasy/mp3/015087.mp3', 2.37, 3.13],
  '16:25:1': ['Alafasy/mp3/016025.mp3', 0.06, 2.98],
  '16:46:6': ['Shatri/mp3/016046.mp3', 3.73, 4.46],
  '16:46:7': ['Shatri/mp3/016046.mp3', 4.47, 6.38],
  '16:75:18': ['Alafasy/mp3/016075.mp3', 24.21, 24.94],
  '16:79:4': ['Alafasy/mp3/016079.mp3', 1.78, 2.81],
  '16:86:14': ['Alafasy/mp3/016086.mp3', 20.6, 21.9],
  '16:87:7': ['Minshawi/Murattal/mp3/016087.mp3', 5.26, 6.58],
  '17:1:14': ['Alafasy/mp3/017001.mp3', 13.26, 14.38],
  '18:2:8': ['Minshawi/Murattal/mp3/018002.mp3', 8.93, 10.33],
  '18:49:20': ['Alafasy/mp3/018049.mp3', 26.0, 27.08],
  '18:54:7': ['Alafasy/mp3/018054.mp3', 6.27, 7.37],
  '18:74:7': ['Alafasy/mp3/018074.mp3', 8.76, 9.43],
  '18:101:11': ['Alafasy/mp3/018101.mp3', 11.84, 12.9],
  '19:65:12': ['Alafasy/mp3/019065.mp3', 11.91, 13.49],
  '19:93:4': ['Shatri/mp3/019093.mp3', 2.11, 2.36],
  '20:10:6': ['Alafasy/mp3/020010.mp3', 4.64, 6.04],
  '21:74:15': ['Alafasy/mp3/021074.mp3', 17.04, 18.62],
  '22:35:5': ['Alafasy/mp3/022035.mp3', 3.48, 4.17],
  '22:37:2': ['Alafasy/mp3/022037.mp3', 1.24, 1.99],
  '22:58:15': ['Alafasy/mp3/022058.mp3', 21.55, 22.5],
  '24:60:16': ['Alafasy/mp3/024060.mp3', 25.78, 27.11],
  '26:124:5': ['Alafasy/mp3/026124.mp3', 2.61, 3.4],
  '28:28:4': ['Alafasy/mp3/028028.mp3', 2.43, 4.01],
  '31:15:11': ['Alafasy/mp3/031015.mp3', 8.07, 9.66],
  '31:22:5': ['Alafasy/mp3/031022.mp3', 4.45, 5.23],
  '31:22:6': ['Alafasy/mp3/031022.mp3', 5.24, 5.78],
  '31:22:7': ['Alafasy/mp3/031022.mp3', 5.79, 7.24],
  '31:33:23': ['Alafasy/mp3/031033.mp3', 23.57, 24.05],
  '31:33:24': ['Alafasy/mp3/031033.mp3', 24.06, 26.43],
  '31:33:25': ['Alafasy/mp3/031033.mp3', 26.44, 27.48],
  '31:33:26': ['Alafasy/mp3/031033.mp3', 27.49, 28.42],
  '31:33:27': ['Alafasy/mp3/031033.mp3', 28.43, 28.96],
  '31:33:28': ['Alafasy/mp3/031033.mp3', 28.97, 31.59],
  '31:33:29': ['Alafasy/mp3/031033.mp3', 31.6, 32.55],
  '31:33:30': ['Alafasy/mp3/031033.mp3', 32.56, 34.93],
  '33:52:19': ['Alafasy/mp3/033052.mp3', 17.24, 18.38],
  '34:35:4': ['Alafasy/mp3/034035.mp3', 2.41, 3.29],
  '35:5:8': ['Alafasy/mp3/035005.mp3', 7.87, 10.08],
  '35:5:9': ['Alafasy/mp3/035005.mp3', 10.09, 11.03],
  '35:5:10': ['Alafasy/mp3/035005.mp3', 11.04, 11.98],
  '35:5:11': ['Alafasy/mp3/035005.mp3', 11.99, 12.5],
  '35:5:12': ['Alafasy/mp3/035005.mp3', 12.51, 15.49],
  '36:31:5': ['Alafasy/mp3/036031.mp3', 2.88, 4.7],
  '36:77:10': ['Alafasy/mp3/036077.mp3', 9.95, 10.83],
  '38:22:11': ['Alafasy/mp3/038022.mp3', 8.31, 8.9],
  '39:6:25': ['Rifai/mp3/039006.mp3', 27.55, 29.27],
  '39:53:15': ['Alafasy/mp3/039053.mp3', 18.68, 19.84],
  '43:5:6': ['Alafasy/mp3/043005.mp3', 5.41, 6.97],
  '43:9:8': ['Alafasy/mp3/043009.mp3', 9.03, 10.99],
  '49:12:30': ['Alafasy/mp3/049012.mp3', 38.16, 39.3],
  '50:37:8': ['Alafasy/mp3/050037.mp3', 7.64, 8.55],
  '52:27:1': ['Alafasy/mp3/052027.mp3', 0.16, 1.53],
  '58:8:33': ['Minshawi/Murattal/mp3/058008.mp3', 37.84, 39.09],
  '60:2:7': ['Alafasy/mp3/060002.mp3', 9.34, 10.25],
  '60:4:49': ['Alafasy/mp3/060004.mp3', 54.86, 55.79],
  '61:1:1': ['Alafasy/mp3/061001.mp3', 0.21, 0.96],
  '61:6:15': ['Alafasy/mp3/061006.mp3', 15.23, 16.09],
  '66:4:14': ['Alafasy/mp3/066004.mp3', 13.74, 14.73],
  '79:1:2': ['Alafasy/mp3/079001.mp3', 2.88, 4.01],
  '98:7:1': ['Alafasy/mp3/098007.mp3', 0.2, 1.59],
}
const fixOf = (s: number, a: number, p: number) => WORD_FIX[`${s}:${a}:${p}`]

// Downloading the words (offline.ts) brings the verse recordings those are cut from too, each reader's in a folder of
// its own: 'Alafasy/mp3/002031.mp3' → 'words-Alafasy', '002031.mp3'. The Android app answers for what is in such a
// folder at everyayah.com's address, with internet or without.
export const fixFile = (path: string) => [`words-${path.slice(0, path.indexOf('/'))}`, path.slice(path.lastIndexOf('/') + 1)] as const
const bridge = (window as unknown as { QuraanAudio?: { have(folder: string): string } }).QuraanAudio
function fixUrl(path: string) {
  const [folder, name] = fixFile(path)
  try { if (bridge?.have(folder).includes(`"${name}"`)) return `https://everyayah.com/data/${folder}/${name}` } catch { /* old app */ }
  return `https://verses.quran.com/${path}`
}

// small cache of loaded words (hovering a word preloads it, so the tap plays at once). Files are fetched
// rather than streamed, so the Android app can answer from words downloaded for offline use.
const cache = new Map<string, Promise<HTMLAudioElement>>()
function get(s: number, a: number, p: number) {
  const f = fixOf(s, a, p)
  const u = f ? fixUrl(f[0]) : url(s, a, p)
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

// A real mouse is over the page, judged by what is used and not by what the device says of itself: some phones say they
// have one, and there a pressed word would stay "hovered", and lit, until another is pressed
addEventListener('pointerover', (e: PointerEvent) => document.documentElement.classList.toggle('has-mouse', e.pointerType === 'mouse'), { capture: true, passive: true })

// the light goes when the sound ends, though the mouse may still be on the word
function unlight(el: Element) {
  el.classList.remove('q-playing', 'q-loading')
  el.classList.add('q-spoken')
  el.addEventListener('pointerleave', () => el.classList.remove('q-spoken'), { once: true })
}

let cutTimer = 0, endTimer = 0
function stop() {
  clearTimeout(cutTimer)
  clearTimeout(endTimer)
  if (current) { current.pause(); current.onended = null; current.onplaying = null }
  current = null
  if (lit) unlight(lit)
  lit = null
}

export const stopWord = () => { seq++; stop() }

// onDone runs when this word finishes (or fails), not when another word replaces it
export async function playWord(s: number, a: number, p: number, el?: Element, onDone?: () => void) {
  stop()
  const my = ++seq
  lit = el ?? null
  lit?.classList.remove('q-spoken')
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
    // should the end not be reported (a call, another app taking the sound), the word is not left lit
    const left = (f ? f[2] : au.duration) - au.currentTime
    if (Number.isFinite(left)) endTimer = window.setTimeout(() => au.onended?.(new Event('ended')), Math.max(0, left) * 1000 + 700)
  } catch (e) {
    if (current === au) { stop(); onDone?.() }
    console.warn('recitation failed', e)
    if (el) { // show the failure instead of staying silent
      el.classList.add('q-error')
      setTimeout(() => el.classList.remove('q-error'), 900)
    }
  }
}
