package app

import (
	"slices"
	"testing"
)

// the tajweed print lays the 1421 one's words on other lines: the same words in the same order, 15 lines a page, and
// the title of every surah once, on the page or right before it
func TestTajweedLines(t *testing.T) {
	data()
	surah := 1
	for i, p := range printPages("v4") {
		var got, want []Word
		for _, l := range p.Lines {
			got = append(got, l.Words...)
			if l.Type == "surah" {
				if l.Surah != surah {
					t.Errorf("page %d: title of surah %d, want %d", p.Number, l.Surah, surah)
				}
				surah++
			}
			if l.Type == "text" && len(l.Words) == 0 {
				t.Errorf("page %d has a line without words", p.Number)
			}
		}
		for _, l := range printPages("v2")[i].Lines {
			want = append(want, l.Words...)
		}
		if !slices.Equal(got, want) {
			t.Errorf("page %d: not the words of the 1421 print", p.Number)
		}
		if p.Number > 2 && len(p.Lines) != 15 {
			t.Errorf("page %d: %d lines", p.Number, len(p.Lines))
		}
	}
	if surah != 115 {
		t.Errorf("%d titles, want 114", surah-1)
	}
}

// a word that a print breaks over two lines is still one word
func TestWordNumbers(t *testing.T) {
	data()
	for _, m := range []string{"v1", "v2", "v4"} {
		last := map[[2]int]int{}
		for _, p := range printPages(m) {
			for _, l := range p.Lines {
				for _, w := range l.Words {
					last[[2]int{w.S, w.A}] = max(last[[2]int{w.S, w.A}], w.P)
				}
			}
		}
		for _, v := range verses() {
			if n := last[[2]int{v.S, v.A}]; n != len(v.U) {
				t.Errorf("%s %d:%d: %d words, want %d", m, v.S, v.A, n, len(v.U))
			}
		}
	}
}

// every verse's page, as answered and as turned into the 1422 print's, is where that print begins the verse
func TestVersePages(t *testing.T) {
	data() // loads the pages
	for _, m := range []string{"v1", "v2", "v4"} {
		at := map[[2]int]int{}
		for _, p := range printPages(m) {
			for _, l := range p.Lines {
				for _, w := range l.Words {
					if _, ok := at[[2]int{w.S, w.A}]; !ok {
						at[[2]int{w.S, w.A}] = p.Number
					}
				}
			}
		}
		for _, v := range verses() {
			if p, want := pageIn(m, v), at[[2]int{v.S, v.A}]; p != want {
				t.Errorf("%s %d:%d: page %d, want %d", m, v.S, v.A, p, want)
			}
		}
	}
}
