import type { Surah } from './api'

// Arabic as people type it: no tashkeel, one shape for the alefs, hamzas, ya and ta marbuta, Latin digits
export const foldName = (t: string) => t.toLowerCase().replace(/[ً-ْٰـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ک/g, 'ك')
  .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))

// surah names in common use besides the mushaf heading (multi-word allowed)
const NAMES: Record<string, number> = {
  'ن': 68, 'تبارك': 67, 'عم': 78, 'الحمد': 1, 'ام الكتاب': 1, 'السبع المثاني': 1, 'الدهر': 76, 'هل اتي': 76, 'المومن': 40, 'حم السجده': 41, 'السجده': 32, 'بني اسرائيل': 17, 'سبحان': 17,
  'براءه': 9, 'براه': 9, 'ياسين': 36, 'سبح': 87, 'سبح اسم ربك': 87, 'الانشراح': 94, 'انشراح': 94, 'الم نشرح': 94, 'اقرا': 96, 'اقرا باسم ربك': 96, 'تبت': 111, 'تبت يدا': 111, 'اللهب': 111, 'ابي لهب': 111,
  'قل هو الله احد': 112, 'التوحيد': 112, 'قل اعوذ برب الفلق': 113, 'قل اعوذ برب الناس': 114, 'قل يا ايها الكافرون': 109, 'الم تر كيف': 105, 'لايلاف': 106, 'لايلاف قريش': 106, 'ارايت': 107,
  'الملائكه': 35, 'المضاجع': 32, 'الاخلاص': 112, 'النعم': 16, 'الواقعه': 56, 'الحجر': 15, 'عمران': 3,
}
export const SURAH_ALIAS: Record<string, number> = Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [foldName(k), v]))

// juz called by how they open
export const JUZ_NAMES: Record<string, number> = { 'عم': 30, 'تبارك': 29, 'قد سمع': 28, 'الذاريات': 27, 'الاحقاف': 26, 'الم': 1 }

// the surah of a whole name, as in the mushaf (with or without its ال) or as people call it
export function surahNamed(name: string, surahs: Surah[]): Surah | undefined {
  const n = foldName(name).trim()
  return surahs.find(x => { const f = foldName(x.name); return f === n || f === `ال${n}` }) ?? surahs.find(x => x.id === SURAH_ALIAS[n])
}
