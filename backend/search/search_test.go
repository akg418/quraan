package search

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"os"
	"sort"
	"strings"
	"testing"
	"time"
)

var ix *Index

func load(t testing.TB) *Index {
	if ix != nil {
		return ix
	}
	b, err := os.ReadFile("../app/data/verses.json")
	if err != nil {
		t.Fatal(err)
	}
	var vs []Verse
	if err := json.Unmarshal(b, &vs); err != nil {
		t.Fatal(err)
	}
	ix = New(vs)
	return ix
}

// brute: which verses contain a word matching pred, and how many positions. Words are matched in
// their modern spelling; the rasm spelling is used only if no modern word anywhere matches.
func brute(ix *Index, sc Scope, pred func(string) bool) (verses []int, occ int) {
	primary := func(vv Verse, wi int) string {
		if vv.I != nil {
			return vv.I[wi]
		}
		return vv.U[wi]
	}
	form := primary
	found := false
	for _, vv := range ix.Verses {
		for wi := range vv.U {
			if pred(Normalize(primary(vv, wi))) {
				found = true
				break
			}
		}
		if found {
			break
		}
	}
	if !found {
		form = func(vv Verse, wi int) string { return vv.U[wi] }
	}
	for v := sc.Lo; v < sc.Hi; v++ {
		vv := ix.Verses[v]
		hit := false
		for wi := range vv.U {
			if pred(Normalize(form(vv, wi))) {
				occ++
				hit = true
			}
		}
		if hit {
			verses = append(verses, v)
		}
	}
	return
}

// bruteWord: whole-word match — the word as written or without its leading و/ف (corpus C count).
func bruteWord(ix *Index, sc Scope, w string) (verses []int, occ int) {
	_, inNorm := ix.norm().id[w]
	_, inBare := ix.bare().id[w]
	if !inNorm && !inBare {
		return brute(ix, sc, func(x string) bool { return x == w })
	}
	for v := sc.Lo; v < sc.Hi; v++ {
		hit := false
		for wi := range ix.Verses[v].U {
			if ix.words["i+n"][v][wi] == w || ix.Bare(v, wi) == w {
				occ++
				hit = true
			}
		}
		if hit {
			verses = append(verses, v)
		}
	}
	return
}

func randomWord(r *rand.Rand, ix *Index) string { return ix.norm().words[r.Intn(len(ix.norm().words))] }

func TestWordAndWildcardsMatchBruteForce(t *testing.T) {
	ix := load(t)
	r := rand.New(rand.NewSource(1))
	all := Scope{0, len(ix.Verses)}
	for i := 0; i < 400; i++ {
		w := randomWord(r, ix)
		rw := []rune(w)
		cases := []struct {
			q    string
			pred func(string) bool
		}{
			{w, func(s string) bool { return s == w }},
			{string(rw[:min(2, len(rw))]) + "*", func(s string) bool { return strings.HasPrefix(s, string(rw[:min(2, len(rw))])) }},
			{"*" + string(rw[max(0, len(rw)-2):]), func(s string) bool { return strings.HasSuffix(s, string(rw[max(0, len(rw)-2):])) }},
			{"*" + string(rw[len(rw)/2:]) + "*", func(s string) bool { return strings.Contains(s, string(rw[len(rw)/2:])) }},
		}
		for _, c := range cases {
			res, err := ix.Search(c.q, all, Options{Limit: 1, Whole: true})
			if err != nil {
				t.Fatal(err)
			}
			wantV, wantOcc := brute(ix, all, c.pred)
			if c.q == w {
				wantV, wantOcc = bruteWord(ix, all, w)
			}
			if res.Verses != len(wantV) || res.Occurrences != wantOcc {
				t.Fatalf("%q: got verses=%d occ=%d want %d/%d", c.q, res.Verses, res.Occurrences, len(wantV), wantOcc)
			}
		}
	}
}

func TestAndNotScopeMatchBruteForce(t *testing.T) {
	ix := load(t)
	r := rand.New(rand.NewSource(2))
	for i := 0; i < 300; i++ {
		// pick two words from the same random verse so intersections are non-trivial
		v := ix.Verses[r.Intn(len(ix.Verses))]
		a, b := Normalize(v.U[r.Intn(len(v.U))]), Normalize(v.U[r.Intn(len(v.U))])
		c := randomWord(r, ix)
		s := 1 + r.Intn(114)
		sc, _ := ix.ParseScope("surah:" + itoa(s) + "-" + itoa(min(114, s+r.Intn(20))))
		if r.Intn(3) == 0 {
			sc = Scope{0, len(ix.Verses)}
		}
		res, err := ix.Search(a+" "+b+" -"+c, sc, Options{Limit: 1, Whole: true})
		if err != nil {
			t.Fatal(err)
		}
		va, _ := bruteWord(ix, sc, a)
		vb, _ := bruteWord(ix, sc, b)
		vc, _ := bruteWord(ix, sc, c)
		want := subtract(intersect(va, vb), vc)
		if res.Verses != len(want) {
			t.Fatalf("%s %s -%s in %v: got %d want %d", a, b, c, sc, res.Verses, len(want))
		}
	}
}

func TestPhraseAndNearMatchBruteForce(t *testing.T) {
	ix := load(t)
	r := rand.New(rand.NewSource(3))
	all := Scope{0, len(ix.Verses)}
	for i := 0; i < 300; i++ {
		v := ix.Verses[r.Intn(len(ix.Verses))]
		if len(v.U) < 3 {
			continue
		}
		k := r.Intn(len(v.U) - 1)
		a, b := Normalize(v.U[k]), Normalize(v.U[k+1])
		res, _ := ix.Search(`"`+a+" "+b+`"`, all, Options{Limit: 1})
		// brute: count adjacent pairs (either script per position)
		occ, verses := 0, 0
		for _, vv := range ix.Verses {
			// a word matches its modern spelling; rasm only if that spelling never occurs in modern text
			f := func(wi int, w string) bool {
				if _, ok := ix.norm().id[w]; ok {
					return vv.I != nil && Normalize(vv.I[wi]) == w || vv.I == nil && Normalize(vv.U[wi]) == w
				}
				return Normalize(vv.U[wi]) == w
			}
			n := 0
			for wi := 0; wi+1 < len(vv.U); wi++ {
				if f(wi, a) && f(wi+1, b) {
					n++
				}
			}
			occ += n
			if n > 0 {
				verses++
			}
		}
		if res.Verses != verses || res.Terms[0].Total != occ {
			t.Fatalf("phrase %s %s: got %d/%d want %d/%d", a, b, res.Verses, res.Terms[0].Total, verses, occ)
		}
		// near: the two adjacent words are always within 1
		near, _ := ix.Search(a+" "+b, all, Options{Near: 1, Limit: 1, Whole: true})
		if near.Verses < verses {
			t.Fatalf("near %s %s: %d < phrase %d", a, b, near.Verses, verses)
		}
	}
}

func TestCountMatchesBruteForce(t *testing.T) {
	ix := load(t)
	r := rand.New(rand.NewSource(4))
	for i := 0; i < 200; i++ {
		script := []string{"u", "i"}[r.Intn(2)]
		fold := r.Intn(2) == 0
		key := script
		if fold {
			key += "+n"
		}
		t2 := ix.texts[key]()
		// random substring of length 1..3 runes from a random verse line
		line := []rune(string(t2.text[t2.starts[r.Intn(len(t2.starts))]:]))
		end := 0
		for end < len(line) && line[end] != '\n' {
			end++
		}
		if end == 0 {
			continue
		}
		st := r.Intn(end)
		ln := 1 + r.Intn(3)
		if st+ln > end {
			ln = end - st
		}
		needle := string(line[st : st+ln])
		if strings.TrimSpace(needle) == "" {
			continue
		}
		res, err := ix.Count(needle, script, fold, Scope{0, len(ix.Verses)}, "", 0, 1)
		if err != nil {
			t.Fatal(err)
		}
		want := 0
		for _, l := range strings.Split(string(t2.text), "\n") {
			want += countOverlapping(" "+l+" ", needle) // verse edges are word boundaries
		}
		if res.Total != want {
			t.Fatalf("count %q (%s fold=%v via %s): got %d want %d", needle, script, fold, res.Method, res.Total, want)
		}
	}
}

func countOverlapping(s, sub string) int {
	n := 0
	for i := 0; ; {
		j := strings.Index(s[i:], sub)
		if j < 0 {
			return n
		}
		n++
		i += j + 1
	}
}

func TestKnownFacts(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	st := ix.Stats(all, 5)
	if st.Verses != 6236 {
		t.Fatalf("verses %d", st.Verses)
	}
	res, _ := ix.Search(`"بسم الله الرحمن الرحيم"`, all, Options{})
	if res.Terms[0].Total != 2 { // Al-Fatiha 1:1 and An-Naml 27:30 (other basmalas are not verses)
		t.Fatalf("basmala occurrences %d", res.Terms[0].Total)
	}
	sc, _ := ix.ParseScope("surah:112")
	res, _ = ix.Search("احد", sc, Options{Whole: true})
	if res.Occurrences != 2 {
		t.Fatalf("احد in Al-Ikhlas: %d", res.Occurrences)
	}
}

func TestSpeed(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	qs := []string{"الله", "رحم*", "*ون", "*كتب*", "الصلاه الزكاه", `"ان الله"`, "موسي -فرعون", "جنه|جنات", "صبر~"}
	for _, q := range qs {
		start := time.Now()
		res, err := ix.Search(q, all, Options{Whole: true})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%-16s verses=%5d occ=%6d  %v", q, res.Verses, res.Occurrences, time.Since(start))
	}
	for _, q := range []string{"ك", "ا", "الله", "ق"} {
		start := time.Now()
		res, _ := ix.Count(q, "u", false, all, "", 0, 30)
		t.Logf("count %-6s total=%6d via %-12s %v", q, res.Total, res.Method, time.Since(start))
	}
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

var _ = sort.Ints

func TestTextSearchMatchesBruteForce(t *testing.T) {
	ix := load(t)
	r := rand.New(rand.NewSource(5))
	all := Scope{0, len(ix.Verses)}
	for i := 0; i < 400; i++ {
		line := []rune(ix.texts["i+n"]().lineOf(r.Intn(len(ix.Verses))))
		if len(line) < 3 {
			continue
		}
		ln := 2 + r.Intn(min(12, len(line)-1))
		st := r.Intn(len(line) - ln + 1)
		needle := strings.TrimSpace(string(line[st : st+ln]))
		if len([]rune(needle)) < 2 {
			continue
		}
		res, err := ix.TextSearch(needle, all, 0, 1, nil)
		if err != nil {
			t.Fatal(err)
		}
		want := 0
		for v := range ix.Verses {
			for _, nd := range spellings(needle) {
				if strings.Contains(ix.texts["i+n"]().lineOf(v), nd) ||
					ix.Verses[v].I == nil && strings.Contains(ix.texts["u+n"]().lineOf(v), nd) {
					want++
					break
				}
			}
		}
		if res.Verses != want {
			t.Fatalf("text %q: got %d verses want %d", needle, res.Verses, want)
		}
	}
}

func TestTextSearchExamples(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	hl := func(h Hit) []string {
		var out []string
		for _, s := range h.Segs {
			out = append(out, string([]rune(h.Words[s.W])[s.From:s.To]))
		}
		return out
	}
	// "موسى" must also find وموسى / لموسى
	res, _ := ix.TextSearch("موسى", all, 0, 200, nil)
	whole, _ := ix.Search("موسى", all, Options{Whole: true})
	if res.Occurrences <= whole.Occurrences {
		t.Fatalf("موسى inside words: %d should exceed whole-word %d", res.Occurrences, whole.Occurrences)
	}
	// "واه" finds فسواها (91:7) and colours only part of the word
	res, _ = ix.TextSearch("واه", all, 0, 200, nil)
	found := false
	for _, h := range res.Hits {
		if h.S == 91 && h.A == 7 {
			found = true
			for _, seg := range h.Segs {
				if seg.From == 0 && seg.To == len([]rune(h.Words[seg.W])) {
					t.Fatalf("واه should colour part of the word, got whole %q", h.Words[seg.W])
				}
			}
			t.Logf("91:7 highlight %q", hl(h))
		}
	}
	if !found {
		t.Fatal("واه should match فسواها in 91:7")
	}
	// exact letter order across words
	res, _ = ix.TextSearch("واذ اخذنا ميثاقكم", all, 0, 50, nil)
	if res.Verses < 3 {
		t.Fatalf("واذ اخذنا ميثاقكم: %d verses", res.Verses)
	}
	for _, h := range res.Hits {
		t.Logf("%d:%d %q", h.S, h.A, hl(h))
	}
}

// The text joins the calling يا to the word after it (ياأيها); people type it apart.
// Words as they are spelled today, and as a Persian keyboard types them, find what the text writes otherwise.
func TestSpellingOfToday(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	for _, c := range []struct{ typed, text string }{
		{"مسؤول", "مسئول"}, {"مسؤولا", "مسئولا"}, {"رؤوف", "رءوف"}, {"رؤوس", "رءوس"}, {"جاؤوا", "جاءوا"},
		{"يؤوس", "يئوس"}, {"لرؤوف رحيم", "لرءوف رحيم"}, {"کتاب", "كتاب"}, {"علی", "علي"},
	} {
		want, err := ix.TextSearch(c.text, all, 0, 200, nil)
		if err != nil || want.Occurrences == 0 {
			t.Fatalf("%s: %v, nothing found", c.text, err)
		}
		got, _ := ix.TextSearch(c.typed, all, 0, 200, nil)
		if got.Occurrences != want.Occurrences || got.Verses != want.Verses {
			t.Errorf("%s: %d in %d verses, want %d in %d", c.typed, got.Occurrences, got.Verses, want.Occurrences, want.Verses)
		}
		w, _ := ix.Search(c.text, all, Options{})
		g, _ := ix.Search(c.typed, all, Options{})
		if g.Occurrences != w.Occurrences || w.Occurrences == 0 {
			t.Errorf("%s by words: %d, want %d", c.typed, g.Occurrences, w.Occurrences)
		}
		wc, _ := ix.Count(c.text, "i", true, all, "", 0, 30)
		gc, _ := ix.Count(c.typed, "i", true, all, "", 0, 30)
		if gc.Total != wc.Total || wc.Total == 0 {
			t.Errorf("%s counted: %d, want %d", c.typed, gc.Total, wc.Total)
		}
	}
	// a hamza the text does write so is found as typed, and only that
	r, _ := ix.TextSearch("تؤو", all, 0, 200, nil)
	if r.Verses != 2 { // وتؤوي 33:51, تؤويه 70:13
		t.Errorf("تؤو: %d verses, want 2", r.Verses)
	}
	if r, _ := ix.TextSearch("يوم", all, 0, 1, nil); r.DidYouMean != nil || r.Occurrences == 0 {
		t.Error("يوم")
	}
}

// Two equal requests get equal answers: what ties must not come out in a map's order.
func TestSameOrderEachTime(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	ask := func() string {
		st := ix.Stats(all, 40)
		r, _ := ix.TextSearch("كتب", all, 0, 250, nil)
		top := []any{st.TopWords, st.TopRoots, st.LongestWords, r.Terms, len(r.Hits)}
		for _, g := range ix.Similar(all, 60).Groups {
			top = append(top, g.Verse.S, g.Verse.A, g.Others[0].S, g.Others[0].A)
		}
		return fmt.Sprint(top)
	}
	first := ask()
	for range 8 {
		if ask() != first {
			t.Fatal("the order changed")
		}
	}
	if r, _ := ix.TextSearch("ا", all, 0, 900, nil); len(r.Hits) != 200 {
		t.Errorf("a limit of 900 gives %d hits, want 200", len(r.Hits))
	}
}

func TestCallingYa(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	for _, c := range [][2]string{
		{"يا أيها الذين آمنوا", "ياأيها الذين آمنوا"},
		{"يَا أَيُّهَا النَّاسُ", "ياأيها الناس"},
		{"يا أهل الكتاب", "ياأهل الكتاب"},
		{"قال يا قوم", "قال ياقوم"},
		{"ويا قوم", "وياقوم"},
		{"ها أنتم", "هاأنتم"},
	} {
		apart, err := ix.TextSearch(c[0], all, 0, 200, nil)
		if err != nil {
			t.Fatal(err)
		}
		joined, _ := ix.TextSearch(c[1], all, 0, 200, nil)
		// "ها أنتم" is also the end of a longer word before أنتم
		if joined.Verses == 0 || apart.Verses < joined.Verses || apart.Verses > joined.Verses && c[1] != "هاأنتم" {
			t.Errorf("%q: %d verses, %q: %d", c[0], apart.Verses, c[1], joined.Verses)
		}
		n, _ := ix.Count(c[0], "i", true, all, "", 0, 1)
		if n.Total != apart.Occurrences {
			t.Errorf("count %q: %d want %d", c[0], n.Total, apart.Occurrences)
		}
		for _, o := range []Options{{}, {Whole: true}} {
			for _, q := range []string{"", `"`} {
				a, err := ix.Search(q+c[0]+q, all, o)
				b, _ := ix.Search(q+c[1]+q, all, o)
				if err != nil || b.Verses == 0 || a.Verses != b.Verses {
					t.Errorf("words %s%s%s whole=%v: %v, %d verses want %d", q, c[0], q, o.Whole, err, a.Verses, b.Verses)
				}
			}
		}
		t.Logf("%q: %d verses", c[0], apart.Verses)
	}
	// a call the text does not have stays two words
	if r, _ := ix.Search("يا رسول الله", all, Options{}); r.Verses == 0 {
		t.Error("يا رسول الله should still find the verses with both")
	}
	// the end of a longer word is still found
	if r, _ := ix.TextSearch("يا والآخرة", all, 0, 1, nil); r.Verses == 0 {
		t.Error("يا والآخرة should be found in الدنيا والآخرة")
	}
}

func (t *textIndex) lineOf(v int) string {
	end := len(t.text)
	if v+1 < len(t.starts) {
		end = t.starts[v+1]
	}
	return strings.TrimSuffix(string(t.text[t.starts[v]:end]), "\n")
}

func TestRootsAndBareWords(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	res, err := ix.Search("جذر:رحم", all, Options{Limit: 5})
	if err != nil || res.Occurrences < 300 {
		t.Fatalf("root رحم: %v %+v", err, res)
	}
	// brute: every word whose corpus root folds to رحم
	want := 0
	for _, v := range ix.Verses {
		for _, r := range v.R {
			if Normalize(r) == "رحم" {
				want++
			}
		}
	}
	if res.Occurrences != want {
		t.Fatalf("root رحم: got %d want %d", res.Occurrences, want)
	}
	st := ix.Stats(all, 5)
	for _, w := range st.LongestWords {
		if strings.HasPrefix(w.W, "و") && w.W != "" {
			// a leading و here would have to be a root letter, never the conjunction
			t.Logf("longest starts with و: %s", w.W)
		}
	}
	t.Logf("longest (%d): %v; top roots %v", st.LongestLen, st.LongestWords, st.TopRoots)
}

// a verse pasted with its punctuation, brackets and number finds what the bare words find
func TestPunctuation(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	text := func(q string) int {
		r, err := ix.TextSearch(q, all, 0, 1, nil)
		if err != nil {
			t.Fatalf("%q: %v", q, err)
		}
		return r.Occurrences
	}
	words := func(q string) *Result {
		r, err := ix.Search(q, all, Options{})
		if err != nil {
			t.Fatalf("%q: %v", q, err)
		}
		return r
	}
	for q, bare := range map[string]string{
		"الحمد لله، رب":               "الحمد لله رب",
		"الحمد لله،رب":                "الحمد لله رب",
		"غفور رحيم.":                  "غفور رحيم",
		"﴿ الحمد لله رب العالمين ﴾":   "الحمد لله رب العالمين",
		"﴿الحمد لله رب العالمين﴾ [٢]": "الحمد لله رب العالمين",
	} {
		if n, want := text(q), text(bare); n != want || n == 0 {
			t.Errorf("text %q: %d, want %d", q, n, want)
		}
	}
	for q, bare := range map[string]string{
		"الله، الرحمن":   "الله الرحمن",
		`"غفور رحيم."`:   `"غفور رحيم"`,
		"“غفور رحيم”":    `"غفور رحيم"`,
		"الله - الرحمن":  "الله الرحمن",
		"الله؟ -الرحمن.": "الله -الرحمن",
	} {
		if n, want := words(q).Occurrences, words(bare).Occurrences; n != want || n == 0 {
			t.Errorf("words %q: %d, want %d", q, n, want)
		}
	}
	// with the phrase and without it make up the whole
	with, without := words(`الله "غفور رحيم"`).Verses, words(`الله -"غفور رحيم"`).Verses
	if n := words("الله").Verses; with == 0 || with+without != n {
		t.Errorf("%d with the phrase, %d without, of %d", with, without, n)
	}
}

func TestExcludeForms(t *testing.T) {
	ix := load(t)
	all := Scope{0, len(ix.Verses)}
	full, _ := ix.TextSearch("موسى", all, 0, 1, nil)
	var ya int
	for _, v := range full.Terms[0].Variants {
		if v.W == "ياموسي" {
			ya = v.N
		}
	}
	less, _ := ix.TextSearch("موسى", all, 0, 1, map[string]bool{"ياموسي": true})
	if ya == 0 || less.Occurrences != full.Occurrences-ya {
		t.Fatalf("exclude ياموسي: %d - %d != %d", full.Occurrences, ya, less.Occurrences)
	}
}

// Mutashabihat: LCS length checked against brute force, links symmetric, known pairs found.
func TestSimilar(t *testing.T) {
	ix := load(t)
	r := rand.New(rand.NewSource(9))
	brute := func(a, b []string) int { // plain O(mn) DP, independent of lcsMarks
		prev := make([]int, len(b)+1)
		for i := range a {
			cur := make([]int, len(b)+1)
			for j := range b {
				if a[i] == b[j] {
					cur[j+1] = prev[j] + 1
				} else {
					cur[j+1] = max(prev[j+1], cur[j])
				}
			}
			prev = cur
		}
		return prev[len(b)]
	}
	ws := ix.words["i+n"]
	for i := 0; i < 300; i++ {
		a, b := ws[r.Intn(len(ws))], ws[r.Intn(len(ws))]
		inA, inB, l := lcsMarks(a, b)
		if want := brute(a, b); l != want {
			t.Fatalf("lcs %d want %d", l, want)
		}
		// the marked words, read in order, are the same sequence on both sides
		var sa, sb []string
		for k, ok := range inA {
			if ok {
				sa = append(sa, a[k])
			}
		}
		for k, ok := range inB {
			if ok {
				sb = append(sb, b[k])
			}
		}
		if strings.Join(sa, " ") != strings.Join(sb, " ") || len(sa) != l {
			t.Fatalf("lcs marks disagree: %v vs %v", sa, sb)
		}
	}
	d := ix.similar()
	at := func(s, a int) int {
		for v, vv := range ix.Verses {
			if vv.S == s && vv.A == a {
				return v
			}
		}
		return -1
	}
	linked := func(x, y int) bool {
		for _, l := range d.links[x] {
			if l.V == y {
				return true
			}
		}
		return false
	}
	for v, ls := range d.links {
		for _, l := range ls {
			if !linked(l.V, v) {
				t.Fatalf("link %d→%d not symmetric", v, l.V)
			}
		}
	}
	for _, p := range [][4]int{{2, 48, 2, 123}, {22, 62, 31, 30}, {12, 22, 28, 14}, {55, 13, 55, 16}} {
		if !linked(at(p[0], p[1]), at(p[2], p[3])) {
			t.Fatalf("expected %d:%d ~ %d:%d", p[0], p[1], p[2], p[3])
		}
	}
}

func TestSimilarTo(t *testing.T) {
	ix := load(t)
	find := func(s, a int) int {
		for i, v := range ix.Verses {
			if v.S == s && v.A == a {
				return i
			}
		}
		t.Fatalf("no verse %d:%d", s, a)
		return -1
	}
	// 2:48 and 2:123 are the classic pair
	g := ix.SimilarTo(find(2, 48))
	if len(g.Others) == 0 || g.Others[0].S != 2 || g.Others[0].A != 123 {
		t.Fatalf("2:48: want 2:123 first, got %+v", g.Others)
	}
	for i, o := range g.Others {
		if o.Score < simToMin || i > 0 && o.Score > g.Others[i-1].Score {
			t.Fatalf("2:48: bad score/order at %d", i)
		}
	}
	// 55:13 is repeated word for word 30 more times
	same := 0
	for _, o := range ix.SimilarTo(find(55, 13)).Others {
		if o.Same {
			same++
		}
	}
	if same != 30 {
		t.Fatalf("55:13: want 30 repeats, got %d", same)
	}
	// every pair the ready-made lists hold is found here too, with the same score
	for _, v := range ix.similar().verses[:200] {
		got := map[[2]int]float64{}
		all := ix.SimilarTo(v)
		for _, o := range all.Others {
			got[[2]int{o.S, o.A}] = o.Score
		}
		for _, l := range ix.similar().links[v] {
			o := ix.Verses[l.V]
			if sc, ok := got[[2]int{o.S, o.A}]; len(all.Others) < simToMax && (!ok || sc != l.Score) {
				t.Fatalf("verse %d missing %d:%d", v, o.S, o.A)
			}
		}
	}
}
