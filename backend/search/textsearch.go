package search

import (
	"errors"
	"sort"
	"strings"
	"unicode/utf8"
)

// Seg highlights runes [From, To) of word W of a verse's mushaf text.
type Seg struct {
	W    int `json:"w"`
	From int `json:"from"`
	To   int `json:"to"`
}

// wordMaps is how the folded letters of one verse's words map back to the displayed mushaf text.
type wordMaps struct {
	u2orig [][]int // [w][k] = rune index in the mushaf word where folded letter k starts (+ sentinel)
	i2u    [][]int // [w][k] = folded mushaf letter aligned with folded modern-spelling letter k
}

// mapsOf works them out the first time verse v is shown in a result. Two requests may both do it: same answer.
func (ix *Index) mapsOf(v int) *wordMaps {
	if m := ix.maps[v].Load(); m != nil {
		return m
	}
	words := ix.Verses[v].U
	uN, iN := ix.words["u+n"][v], ix.words["i+n"][v]
	maps := &wordMaps{make([][]int, len(words)), make([][]int, len(words))}
	for w, word := range words {
		var m []int
		n := 0
		for _, r := range word {
			if !isMark(r) && !isHaraka(r) {
				m = append(m, n)
			}
			n++
		}
		maps.u2orig[w] = append(m, n) // sentinel: end of word
		maps.i2u[w] = alignRunes([]rune(iN[w]), []rune(uN[w]))
	}
	ix.maps[v].Store(maps)
	return maps
}

// alignRunes maps every rune of a to a rune of b using a Levenshtein alignment (backtrace of the DP):
// matches and substitutions pair up directly; letters only in a borrow the nearest position in b.
// Used to colour the right letters of a mushaf word when the match was found in modern spelling.
func alignRunes(a, b []rune) []int {
	n, m := len(a), len(b)
	dp := make([][]int, n+1)
	for i := range dp {
		dp[i] = make([]int, m+1)
		dp[i][0] = i
	}
	for j := 0; j <= m; j++ {
		dp[0][j] = j
	}
	for i := 1; i <= n; i++ {
		for j := 1; j <= m; j++ {
			c := 1
			if a[i-1] == b[j-1] {
				c = 0
			}
			dp[i][j] = min(dp[i-1][j-1]+c, dp[i-1][j]+1, dp[i][j-1]+1)
		}
	}
	out := make([]int, n)
	i, j := n, m
	for i > 0 {
		switch {
		case j > 0 && dp[i][j] == dp[i-1][j-1]+boolInt(a[i-1] != b[j-1]):
			out[i-1] = j - 1
			i, j = i-1, j-1
		case dp[i][j] == dp[i-1][j]+1:
			out[i-1] = max(0, min(j, m-1)) // letter only in a: stick to the neighbour
			i--
		default:
			j--
		}
	}
	return out
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// segsFor converts a folded-letter range [k0,k1) of word w (in script key) to a mushaf-text segment.
func (ix *Index) segsFor(key string, v, w, k0, k1 int) Seg {
	um := ix.mapsOf(v).u2orig[w]
	if key == "i+n" {
		im := ix.mapsOf(v).i2u[w]
		if len(im) == 0 || len(um) <= 1 {
			return Seg{w, 0, um[len(um)-1]}
		}
		u0, u1 := im[k0], im[k1-1]+1
		if u1 <= u0 {
			u1 = u0 + 1
		}
		k0, k1 = u0, min(u1, len(um)-1)
	}
	return Seg{w, um[k0], um[k1]}
}

// mapRange turns a byte range of a folded verse line into per-word highlight segments.
func (ix *Index) mapRange(key string, v, a, b int) []Seg {
	var segs []Seg
	pos := 0
	for w, word := range ix.words[key][v] {
		ws, we := pos, pos+len(word)
		pos = we + 1 // the joining space
		lo, hi := max(a, ws), min(b, we)
		if lo >= hi {
			continue
		}
		k0 := utf8.RuneCountInString(word[:lo-ws])
		k1 := utf8.RuneCountInString(word[:hi-ws])
		segs = append(segs, ix.segsFor(key, v, w, k0, k1))
	}
	return segs
}

// TextSearch finds an exact letter sequence anywhere in the text — inside words and across word
// boundaries (spaces in the query must match spaces). Both spellings are searched through their
// suffix arrays (O(m log n) per lookup); hits are mapped back to the mushaf text and deduplicated.
// textMatches finds every occurrence of q's letter sequence (both spellings, deduplicated):
// verse → (start word, start rune) → highlighted segments.
func (ix *Index) textMatches(q string, sc Scope, exclude map[string]bool) (needle string, per map[int]map[[2]int][]Seg, words map[string]int, err error) {
	needle = textNeedle(q, true)
	if len([]rune(needle)) == 0 || needle == " " {
		return "", nil, nil, errors.New("empty query")
	}
	per = map[int]map[[2]int][]Seg{} // verse → (start word, start rune) → segments
	words = map[string]int{}         // whole words that contain the match (single-word hits)
	// Modern spelling is authoritative: the rasm drops letters the reading has (صـٰبرين holds
	// "صبر", قـٰل reads قال), so rasm matches count only for verses without an aligned modern
	// text, or when the query has no modern-spelling match at all (typed in rasm: سموت).
	look := func(key string, needles []string) {
		t := ix.texts[key]()
		rasmOnly := key == "u+n" && len(per) > 0
		for _, nd := range needles {
			offs, ln := t.find(nd)
			for _, off := range offs {
				v := t.verseOf(off)
				if v < sc.Lo || v >= sc.Hi {
					continue
				}
				if rasmOnly && ix.Verses[v].I != nil {
					continue
				}
				local := off - t.starts[v]
				segs := ix.mapRange(key, v, local, local+ln)
				if len(segs) == 0 || ix.excluded(v, segs, exclude) {
					continue
				}
				k := [2]int{segs[0].W, segs[0].From}
				if per[v] == nil {
					per[v] = map[[2]int][]Seg{}
				}
				if _, dup := per[v][k]; dup {
					continue
				}
				// the same occurrence found in the other spelling can map a letter or two apart
				near := false
				for kk := range per[v] {
					if kk[0] == k[0] && abs(kk[1]-k[1]) <= 1 {
						near = true
						break
					}
				}
				if near {
					continue
				}
				per[v][k] = segs
				if len(segs) == 1 {
					words[ix.words[key][v][segs[0].W]]++
				}
			}
		}
	}
	look("i+n", spellings(needle))
	look("u+n", spellings(needle))
	if len(per) == 0 {
		for _, way := range hamzaWays(needle) {
			look("i+n", spellings(way))
		}
	}

	return needle, per, words, nil
}

func (ix *Index) TextSearch(q string, sc Scope, offset, limit int, exclude map[string]bool) (*Result, error) {
	needle, per, words, err := ix.textMatches(q, sc, exclude)
	if err != nil {
		return nil, err
	}
	verses := make([]int, 0, len(per))
	for v := range per {
		verses = append(verses, v)
	}
	sort.Ints(verses)
	r := &Result{Query: q, Dist: make([]int, 115), DistOcc: make([]int, 115), Verses: len(verses)}
	for _, v := range verses {
		n := len(per[v])
		r.Occurrences += n
		s := ix.Verses[v].S
		if r.Dist[s] == 0 {
			r.Surahs++
		}
		r.Dist[s]++
		r.DistOcc[s] += n
	}
	vars := make([]Variant, 0, len(words))
	for w, n := range words {
		vars = append(vars, Variant{w, n})
	}
	if r.Occurrences == 0 && !strings.Contains(strings.TrimSpace(needle), " ") {
		r.DidYouMean = ix.didYouMean(ix.norm(), strings.TrimSpace(needle), sc)
	}
	r.Terms = []TermStat{{Term: q, Kind: "text", Total: r.Occurrences, Verses: r.Verses, InResults: r.Occurrences, Variants: topVariants(vars, 40)}}

	limit = pageSize(limit)
	for i := offset; i < len(verses) && i < offset+limit; i++ {
		v := verses[i]
		vv := ix.Verses[v]
		h := Hit{S: vv.S, A: vv.A, P: vv.P, Words: vv.U, N: len(per[v])}
		for _, segs := range per[v] {
			h.Segs = append(h.Segs, segs...)
		}
		h.Segs = mergeSegs(h.Segs)
		r.Hits = append(r.Hits, h)
	}
	return r, nil
}

// excluded reports whether a hit touches a word form the user removed from the count.
func (ix *Index) excluded(v int, segs []Seg, ex map[string]bool) bool {
	if len(ex) == 0 {
		return false
	}
	for _, g := range segs {
		if ix.formExcluded(v, g.W, ex) {
			return true
		}
	}
	return false
}

func (ix *Index) formExcluded(v, w int, ex map[string]bool) bool {
	return ex[ix.words["i+n"][v][w]] || ex[ix.words["u+n"][v][w]] || ex[ix.Bare(v, w)]
}

func abs(x int) int {
	if x < 0 {
		return -x
	}
	return x
}

// mergeSegs sorts segments and merges overlapping ones within the same word.
func mergeSegs(s []Seg) []Seg {
	sort.Slice(s, func(i, j int) bool {
		if s[i].W != s[j].W {
			return s[i].W < s[j].W
		}
		return s[i].From < s[j].From
	})
	out := s[:0]
	for _, x := range s {
		if n := len(out); n > 0 && out[n-1].W == x.W && x.From <= out[n-1].To {
			out[n-1].To = max(out[n-1].To, x.To)
			continue
		}
		out = append(out, x)
	}
	return out
}

// wordSegs highlights every occurrence of a folded needle inside word w of verse v
// (mushaf spelling first, then modern spelling mapped back); whole word if not found.
func (ix *Index) wordSegs(v, w int, needles []string) []Seg {
	var out []Seg
	for _, key := range []string{"u+n", "i+n"} {
		word := ix.words[key][v][w]
		for _, nd := range needles {
			if nd == "" {
				continue
			}
			for from := 0; ; {
				j := indexFrom(word, nd, from)
				if j < 0 {
					break
				}
				k0 := utf8.RuneCountInString(word[:j])
				k1 := k0 + utf8.RuneCountInString(nd)
				out = append(out, ix.segsFor(key, v, w, k0, k1))
				from = j + len(nd)
			}
		}
		if len(out) > 0 {
			return mergeSegs(out)
		}
	}
	um := ix.mapsOf(v).u2orig[w]
	return []Seg{{w, 0, um[len(um)-1]}}
}

func indexFrom(s, sub string, from int) int {
	if from > len(s) {
		return -1
	}
	for i := from; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}

// Occ is one occurrence for in-reader navigation: where it is and which words to light up.
type Occ struct {
	S   int    `json:"s"`
	A   int    `json:"a"`
	P   int    `json:"p"` // mushaf page
	W   []int  `json:"w"` // 1-based word positions in the verse
	Ctx string `json:"c"` // a few words around it
}

// FindAll lists every occurrence in mushaf order (same matching as TextSearch).
func (ix *Index) FindAll(q string) ([]Occ, error) {
	_, per, _, err := ix.textMatches(q, Scope{0, len(ix.Verses)}, nil)
	if err != nil {
		return nil, err
	}
	verses := make([]int, 0, len(per))
	for v := range per {
		verses = append(verses, v)
	}
	sort.Ints(verses)
	out := []Occ{}
	for _, v := range verses {
		keys := make([][2]int, 0, len(per[v]))
		for k := range per[v] {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool {
			return keys[i][0] < keys[j][0] || keys[i][0] == keys[j][0] && keys[i][1] < keys[j][1]
		})
		vv := ix.Verses[v]
		for _, k := range keys {
			o := Occ{S: vv.S, A: vv.A, P: vv.P}
			lo, hi := len(vv.U), -1
			for _, g := range per[v][k] {
				if len(o.W) == 0 || o.W[len(o.W)-1] != g.W+1 {
					o.W = append(o.W, g.W+1)
				}
				lo, hi = min(lo, g.W), max(hi, g.W)
			}
			o.Ctx = strings.Join(vv.U[max(0, lo-3):min(len(vv.U), hi+4)], " ")
			out = append(out, o)
		}
	}
	return out, nil
}
