import type { Expected } from './track.ts'

// الحروف المقطعة are recited by the letters' names («ألف لام ميم»), so they can't be compared with what is written
const OPENERS = new Set(['الم', 'المص', 'الر', 'المر', 'كهيعص', 'طه', 'طسم', 'طس', 'يس', 'ص', 'حم', 'عسق', 'ق', 'ن'])
export const openers = (w: Expected): Expected => (w.p === 1 && w.a <= 2 && w.s !== 1 && OPENERS.has(w.f) ? { ...w, optional: true } : w)
