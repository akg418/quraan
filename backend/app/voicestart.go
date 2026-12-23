package app

import (
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
)

// Where a recitation begins, from its first few letters (GET /api/voice/find?start=1). voice.go compares what was heard
// with the written words, which is enough to follow someone; here so little is known yet that the text is taken as it is
// said, running on: «وَمِنَ ٱلنَّاسِ» is heard «ومنناس».

var (
	solar   = regexp.MustCompile(`ٱل([\x{0621}-\x{064A}][\x{064E}-\x{0650}]?\x{0651})`)
	tanween = regexp.MustCompile(`[\x{064B}-\x{064D}][^\x{0621}-\x{063A}\x{0641}-\x{0648}]*$|\x{064B}[اى]`)
	mute    = regexp.MustCompile(`وا\x{06DF}?$`)
	weak    = regexp.MustCompile(`[اوىي]\x{06DF}?[\x{06D6}-\x{06DB}]*$`)
	endTa   = regexp.MustCompile(`ة[^\x{0621}-\x{064A}]*$`)
	endNun  = regexp.MustCompile(`ن[\x{06D6}-\x{06DB}]*$`)
)

// the letters each word of a verse is heard with
func spoken(u []string) [][]rune {
	out := make([][]rune, len(u))
	for i, t := range u {
		last := i == len(u)-1
		s := solar.ReplaceAllString(t, "ٱ$1")
		if i > 0 {
			s = strings.TrimPrefix(s, "ٱ")
		}
		if rest := strings.TrimPrefix(s, "ٱ"); rest != s {
			s = "ا" + rest
		}
		f := []rune(fold(strings.ReplaceAll(mute.ReplaceAllString(s, "و"), "ٱ", ""))) // «وَٱلْأَرْضِ» is «ولارض»
		cut := func() { f = f[:len(f)-1] }
		switch {
		case last || len(f) < 2:
		case endTa.MatchString(t):
			f[len(f)-1] = 'ت'
		case strings.HasPrefix(u[i+1], "ٱ") && weak.MatchString(t) && strings.ContainsRune("اوي", f[len(f)-1]):
			cut() // «فِى ٱلْأَرْضِ»
		case endNun.MatchString(t) && strings.ContainsRune("لر", []rune(u[i+1])[0]):
			cut() // «مِن رَّبِّهِمْ»
		}
		if !last && tanween.MatchString(t) {
			if n := len(f); n > 1 && strings.Contains(t, "\u064B") && !endTa.MatchString(t) && strings.ContainsRune("اي", f[n-1]) {
				cut() // «هُدًۭى»
			}
			if !strings.ContainsRune("لريوم", []rune(u[i+1])[0]) { // «وُجُوهٌۭ يَوْمَئِذٍۢ» is heard «وجوهيومئذ»
				f = append(f, 'ن')
			}
		}
		out[i] = f
	}
	return out
}

// the same letter twice in a row is one: a doubled letter, or two words that meet on it
func single(q []rune) []rune {
	out := q[:0:0]
	for _, c := range q {
		if n := len(out); n == 0 || out[n-1] != c {
			out = append(out, c)
		}
	}
	return out
}

type startIndex struct {
	text  []rune
	words []voiceWord
	grams map[[3]rune][]int32
	ends  [115]int // where each surah's letters end: no one runs on from one into the next
}

var starts = sync.OnceValue(func() *startIndex {
	ix := &startIndex{grams: map[[3]rune][]int32{}}
	for vi, v := range verses() {
		for wi, f := range spoken(v.U) {
			at := len(ix.text)
			for _, c := range f {
				if n := len(ix.text); n == 0 || ix.text[n-1] != c || (wi == 0 && n == at) {
					ix.text = append(ix.text, c)
				}
			}
			ix.ends[v.S] = len(ix.text)
			ix.words = append(ix.words, voiceWord{vi, wi + 1, at})
		}
	}
	for i := 0; i+3 <= len(ix.text); i++ {
		g := [3]rune(ix.text[i : i+3])
		ix.grams[g] = append(ix.grams[g], int32(i))
	}
	return ix
})

var alike = []string{"سصزث", "تطد", "دض", "ذظزض", "هح", "خح", "قكغ", "اع", "نم", "لن", "رغ", "بم"} // as NEAR in frontend/src/voice/track.ts

// what each letter costs, and each taken for another, worked out once: a search weighs a million pairs
const firstLetter, letters = 'ء', 'ي' - 'ء' + 1

type costTable struct {
	one  [letters]float64
	swap [letters][letters]float64
}

var costs = sync.OnceValue(func() *costTable {
	t := &costTable{}
	for a := range t.one {
		t.one[a] = 1
		if strings.ContainsRune("اويه", rune(a+firstLetter)) {
			t.one[a] = 0.5
		}
	}
	for a := range t.swap {
		for b := range t.swap[a] {
			t.swap[a][b] = (t.one[a] + t.one[b]) / 2
			for _, g := range alike {
				if strings.ContainsRune(g, rune(a+firstLetter)) && strings.ContainsRune(g, rune(b+firstLetter)) {
					t.swap[a][b] = 0.4
				}
			}
		}
		t.swap[a][a] = 0
	}
	return t
})

// how badly q fits each beginning of t; q's last letter may have been cut in the middle
func fitted(q, t []rune) []float64 {
	c := costs()
	prev, cur := make([]float64, len(t)+1), make([]float64, len(t)+1)
	for j, b := range t {
		prev[j+1] = prev[j] + c.one[b-firstLetter]
	}
	for i, a := range q {
		k := 1.0
		if i == len(q)-1 {
			k = 0.4
		}
		swap, lost := &c.swap[a-firstLetter], k*c.one[a-firstLetter]
		cur[0] = prev[0] + lost
		for j, b := range t {
			b -= firstLetter
			cur[j+1] = min(prev[j]+k*swap[b], prev[j+1]+lost, cur[j]+c.one[b])
		}
		prev, cur = cur, prev
	}
	return prev
}
func astray(q, t []rune) float64 { return slices.Min(fitted(q, t)) }

// what is said before a verse and is not where it begins
var openings = sync.OnceValue(func() [][]rune {
	out := [][]rune{}
	for _, s := range []string{"أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيْطَـٰنِ ٱلرَّجِيمِ", "بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ"} {
		f := []rune{}
		for _, w := range spoken(strings.Fields(s)) {
			f = append(f, w...)
		}
		out = append(out, single(f))
	}
	return out
})

// q after the opening formulas; nothing while one is still being said
func afterOpenings(q []rune) []rune {
	for _, o := range openings() {
		n := float64(len(o))
		best, cut := 0.25*n, 0
		for end := len(o) - 4; end <= min(len(o)+4, len(q)); end++ {
			if d := fitted(q[:end], o)[len(o)]; d < best {
				best, cut = d, end
			}
		}
		if cut > 0 {
			q = q[cut:]
		} else if len(q) < len(o)+3 && astray(q, o) <= 0.2*float64(len(q)) {
			return nil
		}
	}
	return q
}

type startHit struct {
	S    int     `json:"s"`
	A    int     `json:"a"`
	P    int     `json:"p"`
	Page int     `json:"page"`
	Off  float64 `json:"off"` // letters that disagree, the weak ones and those a microphone confuses counting less
}

// the words the letters may begin at, best first
func (ix *startIndex) find(q []rune) []startHit {
	if q = afterOpenings(single(q)); len(q) < 8 {
		return []startHit{}
	}
	if len(q) > 60 {
		q = q[:60]
	}
	votes := map[int]int{}
	for i := 0; i+3 <= len(q); i++ {
		for _, at := range ix.grams[[3]rune(q[i:i+3])] {
			votes[int(at)-i]++
		}
	}
	// letters lost or added on the way move the later ones: the places beside count too
	near := map[int]int{} // by word
	for at, n := range votes {
		for w := sort.Search(len(ix.words), func(i int) bool { return ix.words[i].at >= at-2 }); w < len(ix.words) && ix.words[w].at <= at+3; w++ {
			near[w] += n
		}
	}
	type cand struct{ w, n int }
	cands := make([]cand, 0, len(near))
	for w, n := range near {
		if ix.words[w].p == 1 {
			n++
		}
		cands = append(cands, cand{w, n})
	}
	sort.Slice(cands, func(i, j int) bool {
		return cands[i].n > cands[j].n || (cands[i].n == cands[j].n && cands[i].w < cands[j].w)
	})
	hits := []startHit{}
	vs := verses()
	for _, c := range cands[:min(len(cands), 250)] {
		at := ix.words[c.w].at
		v := vs[ix.words[c.w].v]
		hits = append(hits, startHit{v.S, v.A, ix.words[c.w].p, v.P, astray(q, ix.text[at:min(ix.ends[v.S], at+len(q)+8)])})
	}
	sort.SliceStable(hits, func(i, j int) bool { return hits[i].Off < hits[j].Off })
	return hits[:min(len(hits), 12)]
}
