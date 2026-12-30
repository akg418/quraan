import { CalculationMethod, CalculationParameters, Coordinates, HighLatitudeRule, Madhab, PolarCircleResolution, PrayerTimes, Qibla } from 'adhan'
import { PRAYERS, methodOf, type Place, type Prayer, type PrayerCfg } from './prayer'

// The times themselves, by the adhan library. In a file of its own: loaded when the page opens or an adhan is due.
export type Day = Record<Prayer | 'sunrise', Date>
const DAY = 864e5

const hijriMonth = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { month: 'numeric', timeZone: 'UTC' })
// the calendar day it is at the place, as a local date (the library reads its year, month and day)
export function dayAt(t: number, tz?: string): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(t).map(x => [x.type, Number(x.value)]))
  return new Date(p.year, p.month - 1, p.day, 12)
}

export function timesOn(day: Date, at: Place, cfg: PrayerCfg): Day {
  const m = methodOf(cfg, at), where = new Coordinates(at.lat, at.lng)
  const p = m === 'Jordan' ? new CalculationParameters('Other', 18, 18) : m === 'Morocco' ? new CalculationParameters('Other', 19, 17) : CalculationMethod[m]()
  p.madhab = cfg.hanafi ? Madhab.Hanafi : Madhab.Shafi
  p.highLatitudeRule = HighLatitudeRule.recommended(where)
  p.polarCircleResolution = PolarCircleResolution.AqrabYaum // no sunrise or sunset at all: the closest day that has them
  // Umm al-Qura: isha is two hours after maghrib in Ramadan, an hour and a half otherwise
  if (m === 'UmmAlQura' && hijriMonth.format(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12)).startsWith('9')) p.adjustments.isha = 30
  const { fajr, sunrise, dhuhr, asr, maghrib, isha } = new PrayerTimes(where, day, p)
  return { fajr, sunrise, dhuhr, asr, maghrib, isha }
}

export type Call = { p: Prayer; at: number }
// the prayers after a moment, for so many days
export function callsAfter(t: number, days: number, at: Place, cfg: PrayerCfg, which: readonly Prayer[] = PRAYERS): Call[] {
  const out: Call[] = [], first = dayAt(t, at.tz)
  for (let i = -1; i <= days; i++) { // isha may come after midnight, on the day before
    const d = timesOn(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, 12), at, cfg)
    for (const p of which) { const x = d[p].getTime(); if (x > t && x <= t + days * DAY) out.push({ p, at: x }) }
  }
  return out.sort((a, b) => a.at - b.at)
}

// degrees from the true north, clockwise
export const qiblaFrom = (at: Place) => Qibla(new Coordinates(at.lat, at.lng))
