package search

import (
	"sort"
	"sync"
)

// Mutashabihat: verses whose wording nearly matches another verse (the classic trap when memorizing,
// e.g. 2:48 vs 2:123). Candidates share a 3-word phrase (inverted index over word trigrams, skipping
// trigrams so common they say nothing); each candidate pair is scored with a word-level LCS
// (Dice = 2·LCS / (|a|+|b|)), and the LCS backtrace marks the words that differ.

const (
	simMin      = 0.6 // Dice threshold
	simMinLCS   = 3   // at least this many words in common
	simMaxGroup = 60  // a trigram in more verses than this is a stock phrase, not a lead
)

type SimLink struct {
	V     int     // other verse (index)
	Score float64 // 1 = identical wording
	Diff  []int   // word indexes in *this* verse that the other verse lacks
	ODiff []int   // word indexes in the other verse that this verse lacks
}

type simData struct {
	links   map[int][]SimLink // verse → similar verses, best first
	verses  []int             // verses that have at least one link, mushaf order
	bySurah [115]int          // verses with links per surah
}

var (
	simOnce sync.Once
	sim     simData
)

func (ix *Index) similar() *simData {
	simOnce.Do(func() { sim = ix.buildSimilar() })
	return &sim
}

func (ix *Index) buildSimilar() simData {
	words := ix.words["i+n"] // folded modern-spelling words (same count as the mushaf words)
	type tri [3]string
	grams := map[tri][]int{}
	for v, ws := range words {
		seen := map[tri]bool{}
		for k := 0; k+2 < len(ws); k++ {
			g := tri{ws[k], ws[k+1], ws[k+2]}
			if !seen[g] {
				seen[g] = true
				grams[g] = append(grams[g], v)
			}
		}
	}
	cand := map[[2]int]bool{}
	for _, vs := range grams {
		if len(vs) < 2 || len(vs) > simMaxGroup {
			continue
		}
		for i := range vs {
			for j := i + 1; j < len(vs); j++ {
				cand[[2]int{vs[i], vs[j]}] = true
			}
		}
	}
	d := simData{links: map[int][]SimLink{}}
	for p := range cand {
		a, b := words[p[0]], words[p[1]]
		inA, inB, l := lcsMarks(a, b)
		score := 2 * float64(l) / float64(len(a)+len(b))
		if score < simMin || l < simMinLCS {
			continue
		}
		da, db := missing(inA), missing(inB)
		d.links[p[0]] = append(d.links[p[0]], SimLink{V: p[1], Score: score, Diff: da, ODiff: db})
		d.links[p[1]] = append(d.links[p[1]], SimLink{V: p[0], Score: score, Diff: db, ODiff: da})
	}
	for v, ls := range d.links {
		sort.Slice(ls, func(i, j int) bool {
			return ls[i].Score > ls[j].Score || ls[i].Score == ls[j].Score && ls[i].V < ls[j].V
		})
		d.verses = append(d.verses, v)
		d.bySurah[ix.Verses[v].S]++
	}
	sort.Ints(d.verses)
	return d
}

// lcsMarks: word-level longest common subsequence; marks which words of a and b are part of it.
func lcsMarks(a, b []string) ([]bool, []bool, int) {
	m, n := len(a), len(b)
	dp := make([][]int32, m+1)
	for i := range dp {
		dp[i] = make([]int32, n+1)
	}
	for i := m - 1; i >= 0; i-- {
		for j := n - 1; j >= 0; j-- {
			if a[i] == b[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else {
				dp[i][j] = max(dp[i+1][j], dp[i][j+1])
			}
		}
	}
	inA, inB := make([]bool, m), make([]bool, n)
	for i, j := 0, 0; i < m && j < n; {
		switch {
		case a[i] == b[j]:
			inA[i], inB[j] = true, true
			i, j = i+1, j+1
		case dp[i+1][j] >= dp[i][j+1]:
			i++
		default:
			j++
		}
	}
	return inA, inB, int(dp[0][0])
}

func missing(in []bool) []int {
	out := []int{}
	for i, ok := range in {
		if !ok {
			out = append(out, i)
		}
	}
	return out
}

// ---- API shapes ----

type SimVerse struct {
	S     int      `json:"s"`
	A     int      `json:"a"`
	P     int      `json:"p"`
	Words []string `json:"words"`
	Diff  []int    `json:"diff"` // words that differ from the verse it is compared with
}

type SimOther struct {
	SimVerse
	Score float64 `json:"score"`
	Same  bool    `json:"same"`  // identical wording (a repeated verse)
	VDiff []int   `json:"vdiff"` // words of the main verse that this one lacks
}

type SimGroup struct {
	Verse  SimVerse   `json:"verse"`
	Others []SimOther `json:"others"`
}

type SimResult struct {
	Groups  []SimGroup `json:"groups"`
	BySurah []int      `json:"bySurah"` // verses with similar verses, per surah (index = surah)
	Verses  int        `json:"verses"`  // total such verses in the whole Quran
	Pairs   int        `json:"pairs"`
}

func (ix *Index) sv(v int, diff []int) SimVerse {
	vv := ix.Verses[v]
	return SimVerse{S: vv.S, A: vv.A, P: vv.P, Words: vv.U, Diff: diff}
}

// Similar returns, for every verse in scope that has look-alikes, those verses with the differing
// words marked on both sides. top>0 instead lists the closest non-identical pairs in the whole Quran.
func (ix *Index) Similar(sc Scope, top int) *SimResult {
	d := ix.similar()
	r := &SimResult{BySurah: d.bySurah[:], Verses: len(d.verses)}
	for _, ls := range d.links {
		r.Pairs += len(ls)
	}
	r.Pairs /= 2
	if top > 0 {
		type pr struct {
			a int
			l SimLink
		}
		var all []pr
		for a, ls := range d.links {
			for _, l := range ls {
				if a < l.V && l.Score < 1 {
					all = append(all, pr{a, l})
				}
			}
		}
		sort.Slice(all, func(i, j int) bool {
			if all[i].l.Score != all[j].l.Score {
				return all[i].l.Score > all[j].l.Score
			}
			return all[i].a < all[j].a || all[i].a == all[j].a && all[i].l.V < all[j].l.V
		})
		for _, p := range all[:min(top, len(all))] {
			r.Groups = append(r.Groups, SimGroup{Verse: ix.sv(p.a, p.l.Diff), Others: []SimOther{{SimVerse: ix.sv(p.l.V, p.l.ODiff), Score: p.l.Score, VDiff: p.l.Diff}}})
		}
		return r
	}
	for _, v := range d.verses {
		if v < sc.Lo || v >= sc.Hi {
			continue
		}
		g := SimGroup{Verse: ix.sv(v, nil)}
		for _, l := range d.links[v] {
			o := SimOther{SimVerse: ix.sv(l.V, l.ODiff), Score: l.Score, Same: len(l.Diff) == 0 && len(l.ODiff) == 0, VDiff: l.Diff}
			o.SimVerse.Diff = l.ODiff
			g.Others = append(g.Others, o)
		}
		// mark on the main verse every word that differs from at least one look-alike
		marked := map[int]bool{}
		for _, l := range d.links[v] {
			for _, w := range l.Diff {
				marked[w] = true
			}
		}
		for w := range marked {
			g.Verse.Diff = append(g.Verse.Diff, w)
		}
		sort.Ints(g.Verse.Diff)
		r.Groups = append(r.Groups, g)
	}
	return r
}

const (
	simToMin = 0.3 // SimilarTo reaches further down than the ready-made lists
	simToMax = 100
)

// SimilarTo compares one verse with the whole Quran, best match first (for the search by verse).
func (ix *Index) SimilarTo(v int) SimGroup {
	words := ix.words["i+n"]
	a := words[v]
	g := SimGroup{Verse: ix.sv(v, nil), Others: []SimOther{}}
	for o, b := range words {
		n := len(a) + len(b)
		if o == v || n == 0 || 2*float64(min(len(a), len(b)))/float64(n) < simToMin {
			continue
		}
		inA, inB, l := lcsMarks(a, b)
		score := 2 * float64(l) / float64(n)
		if score < simToMin || l < 2 && score < 1 {
			continue
		}
		g.Others = append(g.Others, SimOther{SimVerse: ix.sv(o, missing(inB)), Score: score, Same: score == 1, VDiff: missing(inA)})
	}
	sort.SliceStable(g.Others, func(i, j int) bool { return g.Others[i].Score > g.Others[j].Score })
	g.Others = g.Others[:min(simToMax, len(g.Others))]
	return g
}
