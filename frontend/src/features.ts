import { useSyncExternalStore } from 'react'
import { whenStored } from './stored'
import { afterPaint } from './afterPaint'
import { CAN_DOWNLOAD } from './offline'

// Optional features. Reading the mushaf, moving between surahs/pages and the text size are always on;
// everything else starts off so the site stays simple (except DEFAULT_ON), and each one is switched on from
// the features page.

export type FeatureId =
  | 'display' | 'bookmark' | 'marks' | 'notes'
  | 'wordAudio' | 'recitation' | 'tafsir'
  | 'find' | 'search' | 'hifzTest' | 'hifzPage' | 'recite' | 'contest' | 'similar' | 'qiraat' | 'gharib' | 'downloads'
  | 'breath' | 'sleep' | 'khatma' | 'review' | 'sajda' | 'autoscroll' | 'backup'
  | 'prayer'

export const FEATURE_IDS: FeatureId[] = [
  'display', 'bookmark', 'marks', 'notes', 'wordAudio', 'recitation', 'tafsir',
  'find', 'search', 'hifzTest', 'hifzPage', 'recite', 'contest', 'similar', 'qiraat', 'gharib', 'downloads',
  'breath', 'sleep', 'khatma', 'review', 'sajda', 'autoscroll', 'backup', 'prayer',
]

const KEY = 'features'
type State = Record<FeatureId, boolean>
const none = (): State => Object.fromEntries(FEATURE_IDS.map(id => [id, false])) as State
// on for newcomers, and switched on once for everyone who already had saved choices (DEFAULTS_KEY)
const DEFAULT_ON: FeatureId[] = ['display', 'recite', 'contest', 'find', 'search', 'gharib', 'prayer', 'downloads']
// part of the reader for everyone: no longer switchable, so whatever was saved for them is overridden
export const ALWAYS_ON: FeatureId[] = ['marks', 'bookmark', 'tafsir', 'recitation']
const always = (s: State): State => ({ ...s, ...Object.fromEntries(ALWAYS_ON.map(id => [id, true])) })
const DEFAULTS_KEY = 'features.defaults'
// v1 (6 Dec 2026, live for a few hours) also switched on 'find': v2 switched it back off.
// v3 (15 Dec 2026): quick find (its button sits beside the menu) and advanced search are on by default.
// v4 (22 Dec 2026): word meanings on the page; who had v3 gets that one alone, so what they switched off since stays off.
// v5 (23 Dec 2026): the mushaf's prints and colours, and quick find once more for who has it off. The sound of a
// pressed word, until then on for everyone, is off until switched on.
// v6 (27 Dec 2026): the recitation contest
// v7 (30 Dec 2026): prayer times and the qibla
// v8 (31 Dec 2026): the downloads page of the Android app
const DEFAULTS_VER = '8'

const raw = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const has = (k: string) => { const v = raw(k); return !!v && v !== '[]' && v !== '{}' && v !== 'null' }

// Someone who used the site before features could be switched off keeps whatever they already have data in
// (marks, notes, memorization…), so nothing they relied on disappears; newcomers start with everything off.
function migrate(): State {
  const s = none()
  for (const id of DEFAULT_ON) s[id] = true
  if (has('bookmarks')) s.bookmark = true
  if (has('fawasil') || has('highlights')) s.marks = true
  if (has('notes')) s.notes = true
  if (has('hifz.cards') || has('hifz.marks')) { s.hifzTest = true; s.hifzPage = true }
  if (has('recite.cfg') || has('recite.cfg2')) s.recite = true
  try {
    const r = JSON.parse(raw('reader.settings') ?? 'null')
    if (r && ((r.mushaf && r.mushaf !== 'v2') || r.page || r.ink || (r.theme && !['dark', 'light'].includes(r.theme)))) s.display = true
  } catch { /* ignore */ }
  if (raw('tafsir.source') || raw('gharib.book')) s.tafsir = true
  if (raw('player.reciter') || raw('player.repeat')) s.recitation = true
  return s
}

function read(): State {
  try {
    const v = raw(KEY)
    if (v) {
      const saved = JSON.parse(v)
      // the recitation drill used to live on the memorization page: whoever had that page keeps the drill
      if (saved.recite === undefined) saved.recite = !!saved.hifzPage
      const ver = raw(DEFAULTS_KEY)
      if (ver !== DEFAULTS_VER) {
        if (ver === '1') saved.find = false
        for (const id of ver === '7' ? ['downloads'] : ver === '6' ? ['prayer', 'downloads'] : ver === '5' ? ['contest', 'prayer', 'downloads'] : ver === '4' ? ['display', 'find', 'contest', 'prayer', 'downloads'] : ver === '3' ? ['display', 'find', 'gharib', 'contest', 'prayer', 'downloads'] : DEFAULT_ON) saved[id] = true
        if (ver !== '5' && ver !== '6' && ver !== '7') saved.wordAudio = false
        try { localStorage.setItem(DEFAULTS_KEY, DEFAULTS_VER) } catch { /* blocked */ }
      }
      const s = always({ ...none(), ...saved })
      save(s)
      return s
    }
  } catch { /* fall through */ }
  const s = always(migrate())
  try { localStorage.setItem(DEFAULTS_KEY, DEFAULTS_VER) } catch { /* blocked */ }
  save(s)
  return s
}
function save(s: State) { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* blocked */ } }

// A switch answers at once and the reader follows once that is on the screen: drawing the pages again in the same
// moment held the switch still under the finger. st is what is chosen, shown what the reader has been drawn with.
let st = read(), shown = st
const switches = new Set<() => void>(), subs = new Set<() => void>()
const follow = () => { shown = st; subs.forEach(f => f()) }
const emit = () => { save(st); switches.forEach(f => f()); afterPaint(follow) }

// not read(): it saves, and a tab of an older build and one of a newer would answer each other without end
whenStored([KEY], () => {
  try {
    const saved = JSON.parse(raw(KEY) ?? 'null')
    if (saved) { st = always({ ...none(), ...saved }); switches.forEach(f => f()); follow() }
  } catch { /* not ours */ }
})

export const getFeatures = () => st
export const isOn = (id: FeatureId) => st[id]
const listen = (to: Set<() => void>) => (f: () => void) => { to.add(f); return () => { to.delete(f) } }
const onShown = listen(subs), onSwitched = listen(switches)
export const useFeatures = () => useSyncExternalStore(onShown, () => shown)
export const useSwitches = () => useSyncExternalStore(onSwitched, () => st) // for the lists of switches themselves
export const onFeatures = onSwitched // outside the page: the adhan
// one of them alone: what draws a whole page isn't drawn again for a switch that changes nothing in it
export const useFeature = (id: FeatureId) => useSyncExternalStore(onShown, () => shown[id])
export function setFeature(id: FeatureId, on: boolean) { st = always({ ...st, [id]: on }); emit() }
export function setAll(on: boolean) { st = always(Object.fromEntries(FEATURE_IDS.map(id => [id, on])) as State); emit() }
// what the reader can switch: not those always on, nor the downloads in a browser, where they are not shown
export const SWITCHED = FEATURE_IDS.filter(id => !ALWAYS_ON.includes(id) && (id !== 'downloads' || CAN_DOWNLOAD))
export const allOn = (s: State) => SWITCHED.every(id => s[id])

// the verse options menu (tap a verse number, long-press, select) has something to offer
export const verseMenuOn = (s: State) => s.tafsir || s.recitation || s.notes || s.marks

// pages that belong to a feature: opening one while it's off shows a "switch it on" card instead
export const ROUTE_FEATURE: [prefix: string, id: FeatureId, name: string][] = [
  ['#/search', 'search', 'البحث'],
  ['#/similar', 'similar', 'المتشابهات'],
  ['#/hifz', 'hifzPage', 'الحفظ والمراجعة'],
  ['#/recite', 'recite', 'تسميع الآيات'],
  ['#/contest', 'contest', 'مسابقة التسميع'],
  ['#/prayer', 'prayer', 'الصلاة والقبلة'],
  ['#/downloads', 'downloads', 'التنزيلات'],
]
