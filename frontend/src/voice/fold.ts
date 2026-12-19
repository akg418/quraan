// The letters of a word as compared between what was recited and the mushaf: no vowels or recitation marks, and
// spellings that sound alike made one. Must match fold() in backend/app/voice.go (the verse finder's index).
const SAME: Record<string, string> = { 'ٱ': 'ا', 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', '\u0670': 'ا', 'ؤ': 'و', 'ئ': 'ي', 'ى': 'ي', 'ة': 'ه', 'ۥ': '', 'ۦ': '' }
export function fold(w: string): string {
  let out = ''
  // a waw or yeh carrying a dagger alif is read as the alif alone: ٱلصَّلَوٰةَ، هُدَىٰ
  for (const c of w.replace(/[وى]\u0670/g, 'ا')) {
    const x = SAME[c] ?? c
    if (!x || x < 'ا' || x > 'ي' || x === 'ـ' || (x > 'غ' && x < 'ف')) continue
    if (x === 'ا' && out.endsWith('ا')) continue
    out += x
  }
  return out
}
