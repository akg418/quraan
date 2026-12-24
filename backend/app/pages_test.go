package app

import "testing"

// every verse's page, as answered and as turned into the 1422 print's, is where that print begins the verse
func TestVersePages(t *testing.T) {
	data() // loads the pages
	for _, m := range []string{"v1", "v2"} {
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
