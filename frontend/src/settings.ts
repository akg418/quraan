import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

// Reader appearance: which printed mushaf to show, the colour theme, and optional custom page/text colours.

export type MushafId = 'default' | 'v1' | 'v2' | 'v4'
export const MUSHAFS: { id: MushafId; name: string; note: string }[] = [
  { id: 'default', name: 'الخط الأميري', note: 'خط واضح بترتيب سطور مصحف المدينة' },
  { id: 'v1', name: 'مصحف المدينة ١٤٠٥هـ', note: 'خط مجمع الملك فهد – الطبعة القديمة' },
  { id: 'v2', name: 'مصحف المدينة ١٤٢٢هـ', note: 'خط مجمع الملك فهد – الطبعة الحديثة' },
  { id: 'v4', name: 'مصحف التجويد الملوّن', note: 'طبعة ١٤٢٢هـ بألوان أحكام التجويد' },
]

export type ThemeId = 'dark' | 'black' | 'navy' | 'light' | 'cream' | 'white' | 'green'
// base: whether the rest of the UI is dark or light; page/ink are shown on the swatch
export const THEMES: { id: ThemeId; name: string; base: 'dark' | 'light'; page: string; ink: string; bg: string }[] = [
  { id: 'dark', name: 'داكن', base: 'dark', page: '#15181e', ink: '#e6dfcf', bg: '#0b0d10' },
  { id: 'black', name: 'أسود', base: 'dark', page: '#000000', ink: '#f4f4f4', bg: '#000000' },
  { id: 'navy', name: 'ليلي', base: 'dark', page: '#101b2c', ink: '#dde6f2', bg: '#08101c' },
  { id: 'light', name: 'فاتح', base: 'light', page: '#fbf7ee', ink: '#2a2418', bg: '#ece6d8' },
  { id: 'cream', name: 'كريمي', base: 'light', page: '#fdf3df', ink: '#1d1710', bg: '#e9dcc2' },
  { id: 'white', name: 'أبيض', base: 'light', page: '#ffffff', ink: '#111111', bg: '#eeeeee' },
  { id: 'green', name: 'أخضر', base: 'light', page: '#eef6ee', ink: '#13301f', bg: '#d7e7d9' },
]

// markStyle: how a فاصل or highlight shows on its verse — 'fill' colours the verse, 'badge' keeps the verse
// plain and colours only its number
export type MarkStyle = 'fill' | 'badge'
export type Settings = { mushaf: MushafId; theme: ThemeId; page: string | null; ink: string | null; markStyle: MarkStyle }
const KEY = 'reader.settings'
const V2_KEY = 'reader.mushaf-v2'
const DEFAULTS: Settings = { mushaf: 'v2', theme: 'dark', page: null, ink: null, markStyle: 'fill' }

function read(): Settings {
  try {
    const v = localStorage.getItem(KEY)
    if (v) {
      const saved = { ...DEFAULTS, ...JSON.parse(v) }
      // v2 became the default after many had already saved the old one: move everyone to it once
      if (!localStorage.getItem(V2_KEY)) {
        saved.mushaf = 'v2'
        localStorage.setItem(V2_KEY, '1')
        localStorage.setItem(KEY, JSON.stringify(saved))
      }
      return saved
    }
    localStorage.setItem(V2_KEY, '1')
    const old = JSON.parse(localStorage.getItem('theme') ?? 'null') // before themes: just dark / light
    return { ...DEFAULTS, theme: old === 'light' ? 'light' : 'dark' }
  } catch { return DEFAULTS }
}

let st = read()
const subs = new Set<() => void>()
export const getSettings = () => st
export const useSettings = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f) } }, () => st)
export function setSettings(p: Partial<Settings>) {
  const prev = st
  st = { ...st, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { /* blocked */ }
  const commit = () => { apply(); subs.forEach(f => f()) }
  if (prev.theme !== st.theme || prev.page !== st.page || prev.ink !== st.ink) recolor(commit)
  else commit()
}

// Colour change as one smooth cross-fade of the whole screen. Each element's own CSS transition is
// switched off meanwhile, otherwise every button, card and border would fade on its own clock.
type VT = { finished: Promise<void> }
function recolor(commit: () => void) {
  const root = document.documentElement
  const doc = document as Document & { startViewTransition?: (cb: () => void) => VT }
  root.classList.add('recoloring')
  const done = () => requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('recoloring')))
  if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { commit(); done(); return }
  doc.startViewTransition(() => flushSync(commit)).finished.finally(done)
}
export const themeOf = (id: ThemeId) => THEMES.find(t => t.id === id) ?? THEMES[0]
export const baseOf = (s: Settings) => themeOf(s.theme).base
// header sun/moon: flip between the default dark and light themes, dropping custom colours
export const toggleBase = () => setSettings({ theme: baseOf(st) === 'dark' ? 'light' : 'dark', page: null, ink: null })

const HEX = /^#[0-9a-f]{6}$/i
// put the theme on <html>: data-theme picks the palette in index.css; custom colours apply to the mushaf
// pages only (the rest of the UI keeps the theme's colours so it stays readable)
export function apply() {
  const root = document.documentElement
  const t = themeOf(st.theme)
  root.dataset.theme = t.id
  root.dataset.base = t.base
  let css = ''
  if (st.page && HEX.test(st.page)) css += `--page:${st.page};--page-edge:color-mix(in srgb, ${st.page} 94%, ${t.base === 'dark' ? 'white' : 'black'});`
  if (st.ink && HEX.test(st.ink)) css += `--ink:${st.ink};`
  let el = document.getElementById('custom-colors')
  if (!el) { el = document.createElement('style'); el.id = 'custom-colors'; document.head.appendChild(el) }
  el.textContent = css ? `.mushaf-page{${css}}` : ''
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.bg)
}
apply()
