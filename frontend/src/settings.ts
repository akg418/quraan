import { setSystemBars } from './systemBars'
import { whenStored } from './stored'
import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { restAway } from './prepare'

// Reader appearance: which printed mushaf to show, the colour theme, and optional custom page/text colours.

export type MushafId = 'default' | 'v1' | 'v2' | 'v4' | 'm1441'
export const MUSHAFS: { id: MushafId; name: string; note: string }[] = [
  { id: 'default', name: 'الخط الأميري', note: 'خط واضح بترتيب سطور مصحف المدينة' },
  { id: 'v1', name: 'مصحف المدينة ١٤٠٥هـ', note: 'خط مجمع الملك فهد – الطبعة القديمة' },
  { id: 'v2', name: 'مصحف المدينة ١٤٢٢هـ', note: 'خط مجمع الملك فهد – الطبعة الحديثة' },
  { id: 'm1441', name: 'مصحف المدينة ١٤٤١هـ', note: 'خط مجمع الملك فهد – أحدث طبعة' },
  { id: 'v4', name: 'مصحف التجويد الملوّن', note: 'طبعة ١٤٢٢هـ بألوان أحكام التجويد' },
]

export type ThemeId = 'dark' | 'black' | 'navy' | 'gray' | 'brown' | 'emerald' | 'wine' | 'light' | 'cream' | 'white' | 'green' | 'blue' | 'paper' | 'apricot' | 'silver' | 'teal'
// base: whether the rest of the UI is dark or light; page/ink fill the colour pickers, bg the system bars (same values as index.css)
export const THEMES: { id: ThemeId; name: string; base: 'dark' | 'light'; page: string; ink: string; bg: string }[] = [
  { id: 'dark', name: 'داكن', base: 'dark', page: '#15181e', ink: '#e6dfcf', bg: '#0b0d10' },
  { id: 'black', name: 'أسود', base: 'dark', page: '#000000', ink: '#e2ddd2', bg: '#000000' },
  { id: 'navy', name: 'ليلي', base: 'dark', page: '#101b2c', ink: '#dde6f2', bg: '#08101c' },
  { id: 'gray', name: 'رمادي', base: 'dark', page: '#2b2f35', ink: '#dedcd5', bg: '#1f2226' },
  { id: 'brown', name: 'بنّي', base: 'dark', page: '#211a13', ink: '#eadcc4', bg: '#15100b' },
  { id: 'emerald', name: 'زمرّدي', base: 'dark', page: '#0f221a', ink: '#e4ebdd', bg: '#07130e' },
  { id: 'wine', name: 'عنّابي', base: 'dark', page: '#28121a', ink: '#f0dfd9', bg: '#16090d' },
  { id: 'light', name: 'فاتح', base: 'light', page: '#fbf7ee', ink: '#14100a', bg: '#ece6d8' },
  { id: 'cream', name: 'كريمي', base: 'light', page: '#fdf3df', ink: '#0f0b07', bg: '#e9dcc2' },
  { id: 'white', name: 'أبيض', base: 'light', page: '#ffffff', ink: '#101010', bg: '#eeeeee' },
  { id: 'green', name: 'أخضر', base: 'light', page: '#eef6ee', ink: '#071a10', bg: '#d7e7d9' },
  { id: 'blue', name: 'أزرق', base: 'light', page: '#fafdff', ink: '#000000', bg: '#e7f1f8' },
  { id: 'paper', name: 'ورق قديم', base: 'light', page: '#f2e6cb', ink: '#1c1308', bg: '#d9c7a2' },
  { id: 'apricot', name: 'مشمشي', base: 'light', page: '#fff4ea', ink: '#1c1006', bg: '#f3d9c1' },
  { id: 'silver', name: 'فضي', base: 'light', page: '#eef0f2', ink: '#12161a', bg: '#d9dde1' },
  { id: 'teal', name: 'فيروزي', base: 'light', page: '#eefaf8', ink: '#061a1b', bg: '#cde6e4' },
]

// How the page is dressed: its frame and the colour of its ornaments (index.css, «Page styles»). The names are ours.
export type StyleId = 'own' | 'clean' | 'rawda' | 'nile' | 'atlas' | 'bosphorus'
export const STYLES: { id: StyleId; name: string; note: string }[] = [
  { id: 'own', name: 'الأصلي', note: 'بلا إطار' },
  { id: 'clean', name: 'الصافي', note: 'النص وحده' },
  { id: 'rawda', name: 'الروضة', note: 'إطار مزخرف' },
  { id: 'nile', name: 'النيل', note: 'خطوط رفيعة' },
  { id: 'atlas', name: 'الأطلس', note: 'زخرفة هندسية' },
  { id: 'bosphorus', name: 'البوسفور', note: 'إطار ذهبي' },
]

type Look = Pick<Settings, 'theme' | 'page' | 'ink'>
// kept: the last look chosen among the dark themes and among the light ones, for the switch between the two
export type Settings = { mushaf: MushafId; style: StyleId; theme: ThemeId; page: string | null; ink: string | null; autoTheme?: boolean; kept?: { dark?: Look; light?: Look }; before?: Look & Pick<Settings, 'kept' | 'autoTheme'> } // before: the colours in use when a style with its own paper was chosen
export function themeOf(id: ThemeId) { return THEMES.find(t => t.id === id) ?? THEMES[0] }
export function baseOf(s: Pick<Settings, 'theme'>) { return themeOf(s.theme).base }
const KEY = 'reader.settings'
const MOVED_KEY = 'reader.mushaf-v2', MOVED = '2' // the last move to a new default print this browser has had
const DEFAULTS: Settings = { mushaf: 'm1441', style: 'own', theme: 'light', page: null, ink: null, autoTheme: false }
const systemBase = () => (typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' as const : 'light' as const)
const lookFor = (s: Settings, base: 'dark' | 'light'): Look => s.kept?.[base] ?? { theme: base, page: null, ink: null }

function read(): Settings {
  try {
    const v = localStorage.getItem(KEY)
    if (v) {
      const { markStyle: _gone, ...rest } = JSON.parse(v) // markStyle: the number-only highlight was removed
      const saved: Settings = { ...DEFAULTS, ...rest }
      if (!MUSHAFS.some(m => m.id === saved.mushaf)) saved.mushaf = DEFAULTS.mushaf
      if (!STYLES.some(x => x.id === saved.style)) saved.style = DEFAULTS.style
      // moved to the default once: who saved a mushaf before there was a choice of prints (no mark), and who has the 1422
      // print, the default until the 1441 one ('1'). Another print they chose stays, and so does any chosen after the move
      const moved = localStorage.getItem(MOVED_KEY)
      if (moved !== MOVED) {
        if (!moved || saved.mushaf === 'v2') saved.mushaf = DEFAULTS.mushaf
        localStorage.setItem(MOVED_KEY, MOVED)
        localStorage.setItem(KEY, JSON.stringify(saved))
      }
      if (saved.autoTheme && baseOf(saved) !== systemBase()) Object.assign(saved, lookFor(saved, systemBase()))
      return saved
    }
    localStorage.setItem(MOVED_KEY, MOVED)
    const old = JSON.parse(localStorage.getItem('theme') ?? 'null') // before themes: just dark / light
    return { ...DEFAULTS, theme: old === 'dark' ? 'dark' : DEFAULTS.theme }
  } catch { return DEFAULTS }
}

let st = read()
const subs = new Set<() => void>()
export const getSettings = () => st
const listen = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useSettings = () => useSyncExternalStore(listen, () => st)
// only what `pick` gives (a plain value): the page and its words aren't gone through again for a change that is not theirs
export const useSetting = <T extends string | number | boolean | null>(pick: (s: Settings) => T) => useSyncExternalStore(listen, () => pick(st))
export function setSettings(p: Partial<Settings>) {
  const prev = st
  const next: Settings = { ...st, ...p }
  // Manually choosing a theme turns off auto-theme unless autoTheme is explicitly being turned on
  if ('theme' in p && p.autoTheme === undefined) next.autoTheme = false
  if (p.autoTheme === true && baseOf(next) !== systemBase()) Object.assign(next, lookFor(st, systemBase()))
  next.kept = { ...st.kept, [baseOf(st)]: { theme: st.theme, page: st.page, ink: st.ink }, [baseOf(next)]: { theme: next.theme, page: next.page, ink: next.ink } }
  st = next
  try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { /* blocked */ }
  show(prev)
}
// Two styles come with the paper and ink of what they are like; the theme can be changed after. Leaving them for another
// gives back the colours there were, unless others have been chosen meanwhile.
export const PAPER: Partial<Record<StyleId, { light: ThemeId; dark: ThemeId }>> = { clean: { light: 'white', dark: 'black' }, rawda: { light: 'white', dark: 'dark' } }
export function pickStyle(style: StyleId) {
  const was = PAPER[st.style], now = PAPER[style], base = baseOf(st)
  const plain = (theme: ThemeId): Look => ({ theme, page: null, ink: null })
  const untouched = !!was && !!st.before && st.theme === was[base] && !st.page && !st.ink
  const mine = untouched ? st.before! : { theme: st.theme, page: st.page, ink: st.ink, kept: st.kept, autoTheme: st.autoTheme }
  const prev = st
  if (now) st = { ...st, ...plain(now[base]), style, kept: { light: plain(now.light), dark: plain(now.dark) }, before: mine }
  else if (untouched) {
    // the side (light or dark) stays the one on the screen now
    const look = baseOf(mine) === base ? mine : mine.kept?.[base] ?? plain(base)
    st = { ...st, theme: look.theme, page: look.page, ink: look.ink, kept: { ...mine.kept, [baseOf(mine)]: { theme: mine.theme, page: mine.page, ink: mine.ink } }, style, before: undefined }
  } else st = { ...st, style, before: undefined }
  try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { /* blocked */ }
  show(prev)
}
whenStored([KEY], () => { const prev = st; st = read(); show(prev) })
function show(prev: Settings) {
  const commit = () => { apply(); subs.forEach(f => f()) }
  if (prev.theme !== st.theme || prev.page !== st.page || prev.ink !== st.ink) recolor(commit)
  else commit()
}
// the look of a first visit; the night one kept beside it goes too, so the night switch gives the plain dark again
export function resetLook() {
  const prev = st
  st = { ...st, theme: DEFAULTS.theme, page: null, ink: null, autoTheme: false, kept: undefined }
  try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { /* blocked */ }
  show(prev)
}
export const isDefaultLook = (s: Settings) => s.theme === DEFAULTS.theme && !s.page && !s.ink && !s.autoTheme && (!s.kept?.dark || (s.kept.dark.theme === 'dark' && !s.kept.dark.page && !s.kept.dark.ink))

// Colour change at once over the whole screen, which then comes up softly. Each element's own CSS transition is switched
// off meanwhile, otherwise every button, card and border would fade on its own clock. Not a view transition: taking its
// pictures of the two screens held them for twice as long as the change itself.
// They are given back a part of the screen a frame: all at once, it was worked out whole a second time, as slowly as the change.
const PART = 90 // elements
// two names, not one with two values: the browser goes by the name alone, and taking it off the body had all that is in it worked out
const ALL = 'data-still', SELF = 'data-still-self'
let still: Element[] = []
let round = 0
let owed = () => {} // the lines off screen, waiting to be drawn again (restAway)
function hold() {
  const before = still
  still = []
  const walk = (el: Element) => {
    const whole = el.getElementsByTagName('*').length <= PART
    el.setAttribute(whole ? ALL : SELF, '')
    still.push(el)
    if (!whole) for (const c of el.children) walk(c)
  }
  walk(document.body)
  const now = new Set(still)
  for (const el of before) if (!now.has(el)) still.push(el)
}
function release(mine: number) {
  if (mine !== round) return // the colours changed again
  for (let n = 0; still.length && n < PART;) {
    const el = still.shift()!
    n += el.hasAttribute(ALL) ? el.getElementsByTagName('*').length + 1 : 1
    el.removeAttribute(ALL)
    el.removeAttribute(SELF)
  }
  requestAnimationFrame(() => { if (still.length) release(mine); else if (mine === round) { owed(); owed = () => {} } })
}
function recolor(commit: () => void) {
  const mine = ++round
  const before = owed, back = restAway()
  owed = () => { before(); back() }
  hold()
  flushSync(commit)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.getElementById('root')?.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' })
  requestAnimationFrame(() => requestAnimationFrame(() => release(mine)))
}
// header sun/moon: between the last dark look and the last light one; auto-theme goes off
export const toggleBase = () => setSettings({ ...lookFor(st, baseOf(st) === 'dark' ? 'light' : 'dark'), autoTheme: false })

const HEX = /^#[0-9a-f]{6}$/i
// put the theme on <html>: data-theme picks the palette in index.css; custom colours apply to the mushaf
// pages only (the rest of the UI keeps the theme's colours so it stays readable)
export function apply() {
  const root = document.documentElement
  const t = themeOf(st.theme)
  root.dataset.theme = t.id
  root.dataset.base = t.base
  root.dataset.pageStyle = st.style
  let css = ''
  if (st.page && HEX.test(st.page)) css += `--page:${st.page};`
  if (st.ink && HEX.test(st.ink)) css += `--page-ink:${st.ink};`
  let el = document.getElementById('custom-colors')
  if (!el) { el = document.createElement('style'); el.id = 'custom-colors'; document.head.appendChild(el) }
  el.textContent = css ? `.mushaf-page{${css}}` : ''
  setSystemBars(t.bg)
}
apply()

// Follow OS light/dark changes automatically when autoTheme is enabled
if (typeof matchMedia !== 'undefined') {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  mq.addEventListener('change', () => {
    if (st.autoTheme) setSettings({ autoTheme: true })
  })
}
