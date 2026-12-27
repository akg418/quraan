package search

import (
	"errors"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

type CountHit struct {
	S     int      `json:"s"`
	A     int      `json:"a"`
	P     int      `json:"p"`
	N     int      `json:"n"`
	Words []string `json:"words"`
}

type CountResult struct {
	Query  string     `json:"query"`
	Needle string     `json:"needle"` // what was actually searched after folding
	Method string     `json:"method"` // "prefix-sums" or "suffix-array"
	Total  int        `json:"total"`
	Verses int        `json:"verses"`
	Surahs int        `json:"surahs"`
	Dist   []int      `json:"dist"`
	Hits   []CountHit `json:"hits"`
	Sort   string     `json:"sort"`
}

// Count counts every occurrence of a letter or any text (also inside words, overlapping allowed).
// script: "u" mushaf rasm, "i" modern spelling. fold: unify alef/hamza/yaa/taa-marbuta forms.
// A single unfolded letter in the mushaf script is answered from prefix sums in O(1) per verse;
// anything else uses the suffix array: O(m log n) to find all hits.
func (ix *Index) Count(q, script string, fold bool, sc Scope, sortBy string, offset, limit int) (*CountResult, error) {
	if script != "i" {
		script = "u"
	}
	key := script
	if fold {
		key += "+n"
	}
	needle := textNeedle(q, fold)
	if needle == "" {
		return nil, errors.New("empty query")
	}
	n := len(ix.Verses)
	per := make([]int, n)
	r := &CountResult{Query: q, Needle: needle, Dist: make([]int, 115), Sort: sortBy}

	if rn, size := utf8.DecodeRuneInString(needle); size == len(needle) && key == "u" && ix.letters().pre[rn] != nil {
		r.Method = "prefix-sums"
		p := ix.letters().pre[rn]
		for v := sc.Lo; v < sc.Hi; v++ {
			per[v] = int(p[v+1] - p[v])
		}
	} else {
		r.Method = "suffix-array"
		t := ix.texts[key]()
		count := func(needle string) (found bool) {
			for _, nd := range spellings(needle) {
				offs, _ := t.find(nd)
				for _, off := range offs {
					if v := t.verseOf(off); v >= sc.Lo && v < sc.Hi {
						per[v]++
						found = true
					}
				}
			}
			return found
		}
		if !count(needle) && fold {
			for _, way := range hamzaWays(needle) {
				count(way)
			}
		}
	}

	var order []int
	for v := sc.Lo; v < sc.Hi; v++ {
		if per[v] > 0 {
			order = append(order, v)
			r.Total += per[v]
			s := ix.Verses[v].S
			if r.Dist[s] == 0 {
				r.Surahs++
			}
			r.Dist[s] += per[v]
		}
	}
	r.Verses = len(order)
	if sortBy == "count" {
		sort.SliceStable(order, func(a, b int) bool { return per[order[a]] > per[order[b]] })
	}
	limit = pageSize(limit)
	for i := offset; i < len(order) && i < offset+limit; i++ {
		v := ix.Verses[order[i]]
		r.Hits = append(r.Hits, CountHit{v.S, v.A, v.P, per[order[i]], v.U})
	}
	return r, nil
}

// textNeedle cleans a count query like the indexed text: spaces are kept (collapsed to one) because
// they mark word boundaries — " سب" means a word starting with سب.
func textNeedle(q string, fold bool) string {
	var b strings.Builder
	space, stop := false, false // since the last letter
	for _, r := range q {
		if unicode.IsSpace(r) {
			space = true
			continue
		}
		if isStop(r) {
			stop = true
			continue
		}
		var c string
		if fold {
			c = Normalize(string(r))
		} else {
			c = Letters(string(r))
		}
		if c == "" {
			continue
		}
		if (space || stop) && b.Len() > 0 || space && strings.HasPrefix(q, " ") && b.Len() == 0 {
			b.WriteByte(' ')
		}
		space, stop = false, false
		b.WriteString(c)
	}
	if space && !stop && b.Len() > 0 { // "رحيم ﴾" ends with the word, not with a space asked for
		b.WriteByte(' ')
	}
	return b.String()
}

// joinsNext reports that the text writes w and the word after it as one, though people type them apart: the calling
// يا (ياأيها, وياقوم) and هاأنتم.
func joinsNext(w, next string) bool {
	switch Normalize(w) {
	case "يا", "ويا", "فيا":
		return next != ""
	case "ها":
		return strings.HasPrefix(Normalize(next), "انتم")
	}
	return false
}

// spellings is the needle, and also the needle with a يا typed apart joined to its word. The needle itself stays,
// because its first word may be the end of a longer one ("يا وال" is in "الدنيا والآخرة").
func spellings(needle string) []string {
	var b strings.Builder
	words := strings.SplitAfter(needle, " ")
	for i, w := range words {
		if i+1 < len(words) && joinsNext(w, words[i+1]) {
			w = strings.TrimSuffix(w, " ")
		}
		b.WriteString(w)
	}
	if joined := b.String(); joined != needle {
		return []string{needle, joined}
	}
	return []string{needle}
}

type LetterStat struct {
	L string `json:"l"`
	N int    `json:"n"`
}

type Stats struct {
	Verses       int          `json:"verses"`
	Words        int          `json:"words"`
	UniqueWords  int          `json:"uniqueWords"`
	Letters      int          `json:"letters"`
	LetterFreq   []LetterStat `json:"letterFreq"`
	TopWords     []Variant    `json:"topWords"`
	LongestWords []Variant    `json:"longestWords"` // every form tied for most letters (folded modern spelling)
	LongestLen   int          `json:"longestLen"`
	TopRoots     []Variant    `json:"topRoots"`
	Roots        int          `json:"roots"` // distinct roots in scope
	LongestVerse struct {
		S int `json:"s"`
		A int `json:"a"`
		P int `json:"p"`
		W int `json:"w"`
	} `json:"longestVerse"`
}

// Stats summarises a scope: letter frequencies come from prefix sums (O(letters) per query).
func (ix *Index) Stats(sc Scope, top int) *Stats {
	st := &Stats{Verses: sc.Hi - sc.Lo}
	for _, l := range ix.letters().letters {
		c := int(ix.letters().pre[l][sc.Hi] - ix.letters().pre[l][sc.Lo])
		if c > 0 {
			st.LetterFreq = append(st.LetterFreq, LetterStat{string(l), c})
			st.Letters += c
		}
	}
	sort.Slice(st.LetterFreq, func(a, b int) bool { return st.LetterFreq[a].N > st.LetterFreq[b].N })
	freq, bare, roots := map[string]int{}, map[string]int{}, map[string]int{}
	for v := sc.Lo; v < sc.Hi; v++ {
		vv := ix.Verses[v]
		st.Words += len(vv.U)
		if len(vv.U) > st.LongestVerse.W {
			st.LongestVerse.S, st.LongestVerse.A, st.LongestVerse.P, st.LongestVerse.W = vv.S, vv.A, vv.P, len(vv.U)
		}
		for wi := range vv.U {
			// word length without leading و/ف particles: "والمستغفرين" is the word "المستغفرين"
			bw := ix.Bare(v, wi)
			freq[ix.words["i+n"][v][wi]]++
			bare[bw]++
			if l := utf8.RuneCountInString(bw); l > st.LongestLen {
				st.LongestLen = l
			}
			if wi < len(vv.R) && vv.R[wi] != "" {
				roots[Normalize(vv.R[wi])]++
			}
		}
	}
	st.UniqueWords = len(freq)
	for w, n := range bare {
		if utf8.RuneCountInString(w) == st.LongestLen {
			st.LongestWords = append(st.LongestWords, Variant{w, n})
		}
	}
	sort.Slice(st.LongestWords, func(a, b int) bool { return st.LongestWords[a].W < st.LongestWords[b].W })
	vars := make([]Variant, 0, len(freq))
	for w, n := range freq {
		vars = append(vars, Variant{w, n})
	}
	st.TopWords = topVariants(vars, top)
	rv := make([]Variant, 0, len(roots))
	for r, n := range roots {
		rv = append(rv, Variant{r, n})
	}
	st.Roots = len(roots)
	st.TopRoots = topVariants(rv, top)
	return st
}
