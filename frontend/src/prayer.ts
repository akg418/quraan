import { useSyncExternalStore } from 'react'
import { CITIES, km, nearest } from './cities'
import { whenStored } from './stored'

// Prayer times, the qibla and the adhan: what the reader chose, and where they are. It stays on the device: the times
// are worked out here (prayerTimes.ts), and the place is sent nowhere.
export const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const
export type Prayer = (typeof PRAYERS)[number]
export const NAMES: Record<Prayer | 'sunrise', string> = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' }

export const METHODS = {
  Egyptian: 'الهيئة المصرية العامة للمساحة', UmmAlQura: 'أم القرى، مكة المكرمة', MuslimWorldLeague: 'رابطة العالم الإسلامي', Karachi: 'جامعة العلوم الإسلامية، كراتشي',
  Dubai: 'الإمارات', Qatar: 'قطر', Kuwait: 'الكويت', Jordan: 'الأردن وتونس (١٨° و١٨°)', Morocco: 'المغرب (١٩° و١٧°)', Turkey: 'رئاسة الشؤون الدينية، تركيا', Tehran: 'طهران',
  Singapore: 'سنغافورة وماليزيا وإندونيسيا', NorthAmerica: 'أمريكا الشمالية (ISNA)', MoonsightingCommittee: 'لجنة رؤية الهلال',
} as const
export type Method = keyof typeof METHODS
const BY_COUNTRY: Record<string, Method> = {
  EG: 'Egyptian', SD: 'Egyptian', LY: 'Egyptian', SY: 'Egyptian', LB: 'Egyptian', PS: 'Egyptian', SA: 'UmmAlQura', YE: 'UmmAlQura', BH: 'UmmAlQura', AE: 'Dubai', QA: 'Qatar', KW: 'Kuwait',
  JO: 'Jordan', TN: 'Jordan', OM: 'Jordan', MA: 'Morocco', TR: 'Turkey', IR: 'Tehran', PK: 'Karachi', IN: 'Karachi', BD: 'Karachi', AF: 'Karachi', ID: 'Singapore', MY: 'Singapore', SG: 'Singapore',
  US: 'NorthAmerica', CA: 'NorthAmerica', GB: 'MoonsightingCommittee',
}

// tz: the city's own time zone, when it was picked from the list. Without one the device's is used.
export type Place = { lat: number; lng: number; name: string; tz?: string }
export type PrayerCfg = {
  place: Place | null
  method: Method | null // null: the one used where they are
  hanafi: boolean
  adhan: Prayer[] // called to these
  sound: 'adhan' | 'tone'
}
const KEY = 'prayer'
const none: PrayerCfg = { place: null, method: null, hanafi: false, adhan: [], sound: 'adhan' }
const num = (x: unknown, max: number) => typeof x === 'number' && Math.abs(x) <= max
function read(): PrayerCfg {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!v || typeof v !== 'object') return none
    const p = v.place
    return {
      place: p && num(p.lat, 90) && num(p.lng, 180) ? { lat: p.lat, lng: p.lng, name: String(p.name ?? ''), ...(CITIES.some(c => c.tz === p.tz) ? { tz: p.tz } : {}) } : null,
      method: Object.hasOwn(METHODS, v.method ?? '') ? v.method : null,
      hanafi: !!v.hanafi,
      adhan: PRAYERS.filter(x => Array.isArray(v.adhan) && v.adhan.includes(x)),
      sound: v.sound === 'tone' ? 'tone' : 'adhan',
    }
  } catch { return none }
}
let st = read()
const subs = new Set<() => void>()
const tell = () => subs.forEach(f => f())
whenStored([KEY], () => { st = read(); tell() })
export const getPrayer = () => st
export const onPrayer = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const usePrayer = () => useSyncExternalStore(onPrayer, () => st)
export function setPrayer(p: Partial<PrayerCfg>) {
  st = { ...st, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(st)) } catch { /* blocked */ }
  tell()
}

// Until a place is chosen: the first city of the device's time zone, said to be a guess
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const guess = (): Place | null => CITIES.find(c => c.tz === zone()) ?? null
export const placeOf = (c: PrayerCfg): Place | null => c.place ?? guess()
export const methodOf = (c: PrayerCfg, at: Place): Method => c.method ?? BY_COUNTRY[nearest(at).cc] ?? 'MuslimWorldLeague'

export class NoPlace extends Error {}
export function locate(): Promise<Place> {
  return new Promise((ok, fail) => {
    if (!navigator.geolocation) { fail(new NoPlace('هذا المتصفح لا يحدد الموقع. اختر مدينتك')); return }
    navigator.geolocation.getCurrentPosition(p => {
      const at = { lat: Math.round(p.coords.latitude * 1e4) / 1e4, lng: Math.round(p.coords.longitude * 1e4) / 1e4 }
      const c = nearest(at)
      ok({ ...at, name: km(at, c) < 60 ? c.name : 'موقعي الحالي' })
    }, e => fail(new NoPlace(e.code === 1 ? 'لم يُسمح بتحديد الموقع. اسمح به من الإعدادات أو اختر مدينتك' : 'تعذّر تحديد الموقع. تأكد من تشغيله أو اختر مدينتك')), { timeout: 20000, maximumAge: 600000 })
  })
}
// the noon prayer is Friday's on a Friday, by the day at the place
export const isFriday = (at: number, tz?: string) => new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: tz }).format(at) === 'Fri'
export const nameAt = (p: Prayer, at: number, tz?: string) => (p === 'dhuhr' && isFriday(at, tz) ? 'الجمعة' : NAMES[p])
