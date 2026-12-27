package search

import (
	"container/heap"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

// Scope is a half-open range of verse indexes [Lo, Hi).
type Scope struct{ Lo, Hi int }

// ParseScope accepts "", "surah:2", "surah:2-5", "juz:30", "hizb:7", "page:1-50".
func (b *Bounds) ParseScope(s string) (Scope, error) {
	all := Scope{0, len(b.verses)}
	if s == "" || s == "all" {
		return all, nil
	}
	kind, rng, ok := strings.Cut(s, ":")
	if !ok {
		return all, errors.New("scope must look like surah:2")
	}
	lo, hi, found := strings.Cut(rng, "-")
	x, err1 := strconv.Atoi(lo)
	y := x
	var err2 error
	if found {
		y, err2 = strconv.Atoi(hi)
	}
	if err1 != nil || err2 != nil || y < x {
		return all, errors.New("bad scope range")
	}
	var first []int
	switch kind {
	case "surah":
		first = b.surahFirst
	case "juz":
		first = b.juzFirst
	case "hizb":
		first = b.hizbFirst
	case "page":
		lo := sort.Search(len(b.verses), func(i int) bool { return b.verses[i].P >= x })
		hi := sort.Search(len(b.verses), func(i int) bool { return b.verses[i].P > y })
		return Scope{lo, hi}, nil
	default:
		return all, fmt.Errorf("unknown scope %q", kind)
	}
	if x < 1 || y > len(first)-2 {
		return all, errors.New("scope out of range")
	}
	return Scope{first[x], first[y+1]}, nil
}

type termKind int

const (
	kWord termKind = iota
	kPrefix
	kSuffix
	kContains
	kFuzzy
	kPhrase
	kRoot  // جذر:رحم — every word built on the root
	kLemma // أصل:رحمة — every form of one dictionary word
)

type term struct {
	Raw   string
	kind  termKind
	text  string   // normalized
	parts []string // phrase words
	neg   bool
	alts  []term
}

// parseQuery: space = all terms in the same verse; "a b" phrase; -x exclude; a|b either;
// x* starts with; *x ends with; *x* contains; x~ approximate spelling. Any other punctuation is a space.
// inText reports that some word of the text holds these letters: a يا typed apart is joined to its word only then.
func parseQuery(q string, exact, whole bool, inText func(string) bool) ([]term, error) {
	norm := Normalize
	if exact {
		norm = Exact
	}
	var toks []string
	var cur strings.Builder
	inQ, open := false, `"` // open: `-"` for a phrase left out
	for _, r := range q {
		if isStop(r) && !strings.ContainsRune(`"«»“”*-:/`, r) {
			r = ' '
		}
		switch {
		case strings.ContainsRune(`"«»“”`, r):
			if inQ {
				toks = append(toks, open+cur.String())
				cur.Reset()
			} else {
				open = `"`
				if cur.String() == "-" {
					open = `-"`
				} else if cur.Len() > 0 {
					toks = append(toks, cur.String())
				}
				cur.Reset()
			}
			inQ = !inQ
		case unicode.IsSpace(r) && !inQ:
			if cur.Len() > 0 {
				toks = append(toks, cur.String())
				cur.Reset()
			}
		default:
			cur.WriteRune(r)
		}
	}
	if cur.Len() > 0 {
		if inQ {
			toks = append(toks, open+cur.String())
		} else {
			toks = append(toks, cur.String())
		}
	}

	joinYa := func(ws []string) []string {
		var out []string
		for i := 0; i < len(ws); i++ {
			if i+1 < len(ws) && !strings.ContainsAny(ws[i+1], `"-|:`) && !strings.HasPrefix(ws[i+1], "*") &&
				joinsNext(ws[i], ws[i+1]) && inText(Normalize(ws[i]+strings.TrimRight(ws[i+1], "*~"))) {
				out = append(out, ws[i]+ws[i+1])
				i++
				continue
			}
			out = append(out, ws[i])
		}
		return out
	}
	toks = joinYa(toks)

	respell := func(w string) string {
		if ways := hamzaWays(w); ways != nil && !inText(w) {
			for _, way := range ways {
				if inText(way) {
					return way
				}
			}
		}
		return w
	}

	simple := func(raw string) (term, bool) {
		t := term{Raw: raw}
		s := raw
		for _, p := range []struct {
			pre  []string
			kind termKind
		}{{[]string{"جذر:", "root:"}, kRoot}, {[]string{"أصل:", "اصل:", "lemma:"}, kLemma}} {
			for _, pre := range p.pre {
				if strings.HasPrefix(s, pre) {
					t.kind, t.text = p.kind, Normalize(strings.TrimPrefix(s, pre))
					if p.kind == kLemma {
						raw := strings.TrimPrefix(s, pre)
						t.text = lemmaKey(raw)
						if strings.HasPrefix(raw, "=") || hasHaraka(raw) { // أصل:=عاد → only that exact lemma
							t.text = senseKey(strings.TrimPrefix(raw, "="))
						}
					}
					return t, t.text != ""
				}
			}
		}
		switch {
		case strings.HasSuffix(s, "~"):
			t.kind, s = kFuzzy, strings.TrimSuffix(s, "~")
		case strings.HasPrefix(s, "*") && strings.HasSuffix(s, "*") && len(s) > 2:
			t.kind, s = kContains, strings.Trim(s, "*")
		case strings.HasPrefix(s, "*"):
			t.kind, s = kSuffix, strings.TrimPrefix(s, "*")
		case strings.HasSuffix(s, "*"):
			t.kind, s = kPrefix, strings.TrimSuffix(s, "*")
		case !whole:
			t.kind = kContains // default: the letters may sit inside a longer word (موسى ⊂ وموسى)
		}
		t.text = respell(norm(s))
		return t, t.text != ""
	}

	var terms []term
	for _, tok := range toks {
		if tok == "-" {
			continue
		}
		if phrase, ok := strings.CutPrefix(strings.TrimPrefix(tok, "-"), `"`); ok {
			words := joinYa(strings.Fields(phrase))
			t := term{Raw: strings.Join(words, " "), kind: kPhrase, neg: tok[0] == '-'}
			for _, w := range words {
				if n := respell(norm(w)); n != "" {
					t.parts = append(t.parts, n)
				}
			}
			if len(t.parts) == 1 {
				t.kind, t.text = kWord, t.parts[0]
			}
			if len(t.parts) > 0 {
				terms = append(terms, t)
			}
			continue
		}
		neg := strings.HasPrefix(tok, "-") && len(tok) > 1
		if neg {
			tok = tok[1:]
		}
		if strings.Contains(tok, "|") {
			t := term{Raw: tok, neg: neg}
			for _, a := range strings.Split(tok, "|") {
				if st, ok := simple(a); ok {
					t.alts = append(t.alts, st)
				}
			}
			if len(t.alts) > 0 {
				terms = append(terms, t)
			}
			continue
		}
		if t, ok := simple(tok); ok {
			t.neg = neg
			terms = append(terms, t)
		}
	}
	if len(terms) == 0 {
		return nil, errors.New("empty query")
	}
	return terms, nil
}

type Variant struct {
	W string `json:"w"`
	N int    `json:"n"`
}

type evaluated struct {
	starts   []posting // occurrences (phrase: first word)
	hl       []posting // positions to highlight
	variants []Variant
}

func (ix *Index) voc(exact bool) *vocab {
	if exact {
		return ix.exact()
	}
	return ix.norm()
}

func clip(ps []posting, sc Scope) []posting {
	lo := sort.Search(len(ps), func(i int) bool { return ps[i] >= mkPost(sc.Lo, 0) })
	hi := sort.Search(len(ps), func(i int) bool { return ps[i] >= mkPost(sc.Hi, 0) })
	return ps[lo:hi]
}

func (ix *Index) fuzzyIDs(v *vocab, w string) []int {
	k := 1
	if n := len([]rune(w)); n >= 6 {
		k = 2
	} else if n <= 2 {
		k = 0
	}
	a := []rune(w)
	var ids []int
	for id, cand := range v.words {
		if editDistanceAtMost(a, []rune(cand), k) <= k {
			ids = append(ids, id)
		}
	}
	return ids
}

func (ix *Index) evalTerm(t term, exact bool, sc Scope) evaluated {
	if len(t.alts) > 0 {
		var starts, hls [][]posting
		var vars []Variant
		for _, a := range t.alts {
			e := ix.evalTerm(a, exact, sc)
			starts, hls = append(starts, e.starts), append(hls, e.hl)
			vars = append(vars, e.variants...)
		}
		return evaluated{mergeK(starts), mergeK(hls), topVariants(vars, 30)}
	}
	if t.kind == kPhrase {
		v := ix.voc(exact)
		lists := make([][]posting, len(t.parts))
		for i, p := range t.parts {
			pv := v
			id, ok := pv.id[p]
			if !ok { // each phrase word may be typed in rasm spelling
				pv = ix.vocU(exact)
				if id, ok = pv.id[p]; !ok {
					return evaluated{}
				}
			}
			lists[i] = clip(pv.post[id], sc)
		}
		var starts, hl []posting
		for _, p := range lists[0] {
			ok := true
			for i := 1; i < len(lists) && ok; i++ {
				want := p + posting(i)
				if pw(p)+i > 255 {
					ok = false
					break
				}
				j := sort.Search(len(lists[i]), func(k int) bool { return lists[i][k] >= want })
				ok = j < len(lists[i]) && lists[i][j] == want
			}
			if ok {
				starts = append(starts, p)
				for i := range lists {
					hl = append(hl, p+posting(i))
				}
			}
		}
		return evaluated{starts, hl, []Variant{{t.Raw, len(starts)}}}
	}

	if t.kind == kRoot || t.kind == kLemma {
		src := ix.morph().rootPost
		if t.kind == kLemma {
			src = ix.morph().lemmaPost
		}
		key := t.text
		if _, ok := src[key]; !ok && strings.HasPrefix(key, "ال") { // أصل:الكوثر → كوثر
			key = strings.TrimPrefix(key, "ال")
		}
		ps := clip(src[key], sc)
		forms := map[string]int{}
		for _, p := range ps {
			forms[ix.Bare(pv(p), pw(p))]++
		}
		vars := make([]Variant, 0, len(forms))
		for w, n := range forms {
			vars = append(vars, Variant{w, n})
		}
		return evaluated{ps, ps, topVariants(vars, 40)}
	}

	v := ix.voc(exact)
	if t.kind == kWord && !exact { // the word as written, or after its leading و/ف (موسى ⊂ وموسى, ولا = ولا)
		var lists [][]posting
		if id, ok := ix.bare().id[t.text]; ok {
			lists = append(lists, clip(ix.bare().post[id], sc))
		}
		if id, ok := v.id[t.text]; ok {
			lists = append(lists, clip(v.post[id], sc))
		}
		if len(lists) > 0 {
			c := dedupe(mergeK(lists))
			return evaluated{c, c, wordForms(ix, c)}
		}
	}
	ids := idsFor(ix, v, t)
	if len(ids) == 0 { // the query may be typed in rasm spelling (سموت)
		v = ix.vocU(exact)
		ids = idsFor(ix, v, t)
	}
	lists := make([][]posting, 0, len(ids))
	vars := make([]Variant, 0, len(ids))
	for _, id := range ids {
		c := clip(v.post[id], sc)
		if len(c) > 0 {
			lists = append(lists, c)
			vars = append(vars, Variant{v.words[id], len(c)})
		}
	}
	all := mergeK(lists)
	return evaluated{all, all, topVariants(vars, 30)}
}

func (ix *Index) vocU(exact bool) *vocab {
	if exact {
		return ix.exactU()
	}
	return ix.normU()
}

func idsFor(ix *Index, v *vocab, t term) []int {
	var ids []int
	switch t.kind {
	case kWord:
		if id, ok := v.id[t.text]; ok {
			ids = []int{id}
		}
	case kPrefix:
		ids = v.prefixRange(t.text)
	case kSuffix:
		ids = v.suffixRange(t.text)
	case kContains:
		ids = v.containsRange(t.text)
	case kFuzzy:
		ids = ix.fuzzyIDs(v, t.text)
	}
	return ids
}

// topVariants keeps the k most frequent with a size-k min-heap: O(n log k). Equal counts go by the alphabet: they come out
// of a map, and would change places from one request to the next.
func topVariants(vs []Variant, k int) []Variant {
	if k <= 0 {
		return []Variant{}
	}
	h := &varHeap{}
	for _, v := range vs {
		if h.Len() < k {
			heap.Push(h, v)
		} else if v.before((*h)[0]) {
			(*h)[0] = v
			heap.Fix(h, 0)
		}
	}
	out := make([]Variant, h.Len())
	for i := len(out) - 1; i >= 0; i-- {
		out[i] = heap.Pop(h).(Variant)
	}
	return out
}

func (v Variant) before(o Variant) bool { return v.N > o.N || v.N == o.N && v.W < o.W }

type varHeap []Variant

func (h varHeap) Len() int           { return len(h) }
func (h varHeap) Less(i, j int) bool { return h[j].before(h[i]) }
func (h varHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *varHeap) Push(x any)        { *h = append(*h, x.(Variant)) }
func (h *varHeap) Pop() any          { o := *h; x := o[len(o)-1]; *h = o[:len(o)-1]; return x }

type TermStat struct {
	Term      string    `json:"term"`
	Kind      string    `json:"kind"`
	Neg       bool      `json:"neg"`
	Total     int       `json:"total"`     // occurrences in scope
	Verses    int       `json:"verses"`    // verses containing it in scope
	InResults int       `json:"inResults"` // occurrences inside the matching verses
	Variants  []Variant `json:"variants"`
	Senses    []Variant `json:"senses,omitempty"` // lemma homographs (عاد: the people / returned), each with its count
}

type Hit struct {
	S     int      `json:"s"`
	A     int      `json:"a"`
	P     int      `json:"p"`
	Words []string `json:"words"`
	HL    []int    `json:"hl"`
	Segs  []Seg    `json:"segs"`
	N     int      `json:"n"`
}

type Result struct {
	Query       string     `json:"query"`
	Terms       []TermStat `json:"terms"`
	Verses      int        `json:"verses"`
	Occurrences int        `json:"occurrences"`
	Surahs      int        `json:"surahs"`
	Dist        []int      `json:"dist"`    // matching verses per surah (index 1..114)
	DistOcc     []int      `json:"distOcc"` // occurrences per surah
	Hits        []Hit      `json:"hits"`
	DidYouMean  []Variant  `json:"didYouMean,omitempty"`
}

var kindName = map[termKind]string{kWord: "word", kPrefix: "prefix", kSuffix: "suffix", kContains: "contains", kFuzzy: "fuzzy", kPhrase: "phrase", kRoot: "root", kLemma: "lemma"}

type Options struct {
	Exact         bool
	Whole         bool            // match whole words only (default: inside words too)
	Near          int             // 0 = anywhere in the verse
	Exclude       map[string]bool // folded word forms removed from the count
	Offset, Limit int
}

// pageSize is how many hits an answer holds: 30 unless asked, 200 at most.
func pageSize(limit int) int {
	if limit <= 0 {
		return 30
	}
	return min(limit, 200)
}

func (ix *Index) Search(q string, sc Scope, o Options) (*Result, error) {
	terms, err := parseQuery(q, o.Exact, o.Whole, func(s string) bool { return len(ix.norm().containsRange(s)) > 0 })
	if err != nil {
		return nil, err
	}
	type ev struct {
		t      term
		e      evaluated
		verses []int
	}
	var pos, neg []ev
	for _, t := range terms {
		e := ix.evalTerm(t, o.Exact, sc)
		if len(o.Exclude) > 0 && !t.neg {
			keep := func(ps []posting) []posting {
				out := make([]posting, 0, len(ps))
				for _, p := range ps {
					if !ix.formExcluded(pv(p), pw(p), o.Exclude) {
						out = append(out, p)
					}
				}
				return out
			}
			e.starts, e.hl = keep(e.starts), keep(e.hl)
		}
		x := ev{t, e, verseSet(e.starts)}
		if t.neg {
			neg = append(neg, x)
		} else {
			pos = append(pos, x)
		}
	}
	if len(pos) == 0 {
		return nil, errors.New("query needs at least one term that is not excluded")
	}

	// AND over verses: intersect smallest-first so every step is as cheap as possible
	order := make([]int, len(pos))
	for i := range order {
		order[i] = i
	}
	sort.Slice(order, func(a, b int) bool { return len(pos[order[a]].verses) < len(pos[order[b]].verses) })
	res := pos[order[0]].verses
	for _, i := range order[1:] {
		res = intersect(res, pos[i].verses)
	}
	for _, n := range neg {
		res = subtract(res, n.verses)
	}

	// positions of term i inside verse v
	posIn := func(ps []posting, v int) []int {
		lo := sort.Search(len(ps), func(k int) bool { return ps[k] >= mkPost(v, 0) })
		var out []int
		for k := lo; k < len(ps) && pv(ps[k]) == v; k++ {
			out = append(out, pw(ps[k]))
		}
		return out
	}
	if o.Near > 0 && len(pos) > 1 {
		kept := res[:0:0]
		for _, v := range res {
			lists := make([][]int, len(pos))
			for i, p := range pos {
				lists[i] = posIn(p.e.starts, v)
			}
			if smallestWindow(lists) <= o.Near {
				kept = append(kept, v)
			}
		}
		res = kept
	}

	inRes := make([]bool, len(ix.Verses))
	for _, v := range res {
		inRes[v] = true
	}
	occ := make([]int, len(ix.Verses))
	r := &Result{Query: q, Dist: make([]int, 115), DistOcc: make([]int, 115), Verses: len(res)}
	addStat := func(x ev) {
		st := TermStat{Term: x.t.Raw, Kind: kindName[x.t.kind], Neg: x.t.neg, Total: len(x.e.starts), Verses: len(x.verses), Variants: x.e.variants}
		if x.t.kind == kLemma {
			key := x.t.text
			if _, ok := ix.morph().lemmaSenses[key]; !ok {
				key = strings.TrimPrefix(key, "ال")
			}
			for _, l := range ix.morph().lemmaSenses[key] {
				if n := len(clip(ix.morph().lemmaPost[senseKey(l)], sc)); n > 0 {
					st.Senses = append(st.Senses, Variant{l, n})
				}
			}
		}
		if len(x.t.alts) > 0 {
			st.Kind = "or"
		}
		if !x.t.neg {
			for _, p := range x.e.starts {
				if inRes[pv(p)] {
					st.InResults++
					occ[pv(p)]++
				}
			}
			r.Occurrences += st.InResults
		}
		r.Terms = append(r.Terms, st)
	}
	for _, x := range pos {
		addStat(x)
	}
	for _, x := range neg {
		addStat(x)
	}
	for _, v := range res {
		s := ix.Verses[v].S
		if r.Dist[s] == 0 {
			r.Surahs++
		}
		r.Dist[s]++
		r.DistOcc[s] += occ[v]
	}

	o.Limit = pageSize(o.Limit)
	// folded needles used to colour just the matched letters inside each highlighted word
	var needles []string
	for _, p := range pos {
		for _, t := range append([]term{p.t}, p.t.alts...) {
			if t.kind != kFuzzy && t.kind != kRoot && t.kind != kLemma && t.text != "" {
				needles = append(needles, Normalize(t.text))
			}
		}
	}
	for i := o.Offset; i < len(res) && i < o.Offset+o.Limit; i++ {
		v := res[i]
		vv := ix.Verses[v]
		h := Hit{S: vv.S, A: vv.A, P: vv.P, Words: vv.U, N: occ[v]}
		seen := map[int]bool{}
		for _, p := range pos {
			for _, w := range posIn(p.e.hl, v) {
				if !seen[w] {
					seen[w] = true
					h.HL = append(h.HL, w)
				}
			}
		}
		sort.Ints(h.HL)
		morph := map[int]bool{}
		for _, p := range pos {
			if p.t.kind == kRoot || p.t.kind == kLemma {
				for _, w := range posIn(p.e.hl, v) {
					morph[w] = true
				}
			}
		}
		for _, w := range h.HL {
			if morph[w] {
				h.Segs = append(h.Segs, ix.stemSeg(v, w))
			} else {
				h.Segs = append(h.Segs, ix.wordSegs(v, w, needles)...)
			}
		}
		r.Hits = append(r.Hits, h)
	}

	if len(res) == 0 && len(pos) == 1 && (pos[0].t.kind == kWord || pos[0].t.kind == kContains) && len(pos[0].t.alts) == 0 {
		r.DidYouMean = ix.didYouMean(ix.voc(o.Exact), pos[0].t.text, sc)
	}
	return r, nil
}

// stemSeg highlights a whole word except its leading و/ف particles.
func (ix *Index) stemSeg(v, w int) Seg {
	um := ix.mapsOf(v).u2orig[w]
	c := 0
	if vv := ix.Verses[v]; w < len(vv.C) {
		c = min(vv.C[w], len(um)-1)
	}
	return Seg{w, um[c], um[len(um)-1]}
}

// Suggest returns the most frequent words (or roots) starting with prefix (folded).
func (ix *Index) Suggest(prefix string, k int, roots bool) []Variant {
	p := Normalize(prefix)
	if p == "" {
		return nil
	}
	var vars []Variant
	if roots {
		lo := sort.SearchStrings(ix.morph().roots, p)
		for i := lo; i < len(ix.morph().roots) && strings.HasPrefix(ix.morph().roots[i], p); i++ {
			vars = append(vars, Variant{ix.morph().roots[i], len(ix.morph().rootPost[ix.morph().roots[i]])})
		}
		return topVariants(vars, k)
	}
	for _, id := range ix.norm().prefixRange(p) {
		vars = append(vars, Variant{ix.norm().words[id], len(ix.norm().post[id])})
	}
	return topVariants(vars, k)
}

// didYouMean: the most frequent words within a small edit distance of a query that found nothing.
func (ix *Index) didYouMean(v *vocab, text string, sc Scope) []Variant {
	var vars []Variant
	for _, id := range ix.fuzzyIDs(v, text) {
		if c := clip(v.post[id], sc); len(c) > 0 {
			vars = append(vars, Variant{v.words[id], len(c)})
		}
	}
	return topVariants(vars, 6)
}

// wordForms tallies the surface (folded modern) forms behind a posting list.
func wordForms(ix *Index, ps []posting) []Variant {
	m := map[string]int{}
	for _, p := range ps {
		m[ix.words["i+n"][pv(p)][pw(p)]]++
	}
	vars := make([]Variant, 0, len(m))
	for w, n := range m {
		vars = append(vars, Variant{w, n})
	}
	return topVariants(vars, 30)
}
