package search

import (
	"strings"
	"unicode"
)

// isMark reports Quranic annotation marks (waqf signs, small letters) and tatweel.
// Invisible characters (spaces, RTL/LTR marks, zero-width joiners) also count as marks: the source
// text carries a few of them inside words, and they must never make two spellings differ.
func isMark(r rune) bool {
	if r >= 0x0621 && r <= 0x064A { // the letters themselves, nearly every call
		return r == 0x0640
	}
	return (r >= 0x06D6 && r <= 0x06ED) || r == 0x0640 || unicode.IsSpace(r) || unicode.Is(unicode.Cf, r)
}

// isHaraka reports tashkeel (short vowels, shadda, sukun, tanween, dagger alef, hamza diacritics).
func isHaraka(r rune) bool { return (r >= 0x064B && r <= 0x065F) || r == 0x0670 }

func hasHaraka(s string) bool {
	for _, r := range s {
		if isHaraka(r) {
			return true
		}
	}
	return false
}

// isStop reports what a pasted verse brings along and the text doesn't have: punctuation, brackets and verse
// numbers. It parts words like a space does.
func isStop(r rune) bool { return unicode.IsPunct(r) || unicode.IsDigit(r) }

// Normalize folds a word for loose matching: no tashkeel/marks, alef forms unified (أ إ آ ٱ → ا),
// ى → ي, ة → ه. Hamza on a seat (ؤ ئ) stays distinct: folding it made "يوم" match "يؤمنون".
func Normalize(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if isMark(r) || isHaraka(r) {
			continue
		}
		switch r {
		case 'أ', 'إ', 'آ', 'ٱ', 'ٲ', 'ٳ':
			r = 'ا'
		case 'ى', 'ی':
			r = 'ي'
		case 'ة', 'ہ', 'ھ', 'ە':
			r = 'ه'
		case 'ک': // a Persian or Urdu keyboard's letters, which the text doesn't have
			r = 'ك'
		}
		b.WriteRune(r)
	}
	return b.String()
}

// Exact keeps letters and tashkeel, dropping only annotation marks (for diacritics-sensitive search).
func Exact(s string) string {
	var b strings.Builder
	for _, r := range s {
		if !isMark(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// Letters keeps only the letters as written (no tashkeel, no marks, no folding) — the rasm.
func Letters(s string) string {
	var b strings.Builder
	for _, r := range s {
		if !isMark(r) && !isHaraka(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// hamzaWays respells a hamza before a waw as the text writes it: مسؤول is مسئول there, رؤوف is رءوف. Only for what was
// not found as typed (تؤوي is in the text).
func hamzaWays(s string) []string {
	if !strings.Contains(s, "ؤو") {
		return nil
	}
	return []string{strings.ReplaceAll(s, "ؤو", "ئو"), strings.ReplaceAll(s, "ؤو", "ءو")}
}

func reverse(s string) string {
	r := []rune(s)
	for i, j := 0, len(r)-1; i < j; i, j = i+1, j-1 {
		r[i], r[j] = r[j], r[i]
	}
	return string(r)
}
