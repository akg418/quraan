package search

import (
	"index/suffixarray"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
)

type Verse struct {
	S int      `json:"s"`
	A int      `json:"a"`
	P int      `json:"p"`
	J int      `json:"j"`
	H int      `json:"h"`
	U []string `json:"u"` // mushaf (uthmani) words
	I []string `json:"i"` // imlaei words aligned with U (nil when not aligned)
	R []string `json:"r"` // root of each word (Quranic Arabic Corpus), "" for particles
	L []string `json:"l"` // lemma of each word
	C []int    `json:"c"` // leading و/ف particle letters glued to the word (not part of it)
}

// lemmaKey folds a corpus lemma; the corpus writes a leading madda as "ءا" (ءاخِرَة = آخرة).
func lemmaKey(s string) string { return strings.ReplaceAll(Normalize(s), "ءا", "ا") }

// senseKey: "lemma/root" (root optional) → posting key for exactly that dictionary entry.
func senseKey(s string) string {
	l, r, ok := strings.Cut(s, "/")
	if !ok {
		return vocKey(l)
	}
	return vocKey(l) + "/" + Normalize(r)
}

// vocKey folds letters like lemmaKey but keeps the vowels, prefixed so it never collides.
func vocKey(s string) string {
	s = strings.ReplaceAll(s, "ءا", "آ")
	// vowels on one letter are sorted, so shadda+fatha and fatha+shadda (typing order) match
	var b strings.Builder
	b.WriteString("#")
	var marks []rune
	flush := func() {
		sort.Slice(marks, func(i, j int) bool { return marks[i] < marks[j] })
		b.WriteString(string(marks))
		marks = marks[:0]
	}
	for _, r := range s {
		if isHaraka(r) {
			marks = append(marks, r)
			continue
		}
		if isMark(r) {
			continue
		}
		flush()
		b.WriteString(Normalize(string(r)))
	}
	flush()
	return b.String()
}

// Bare returns word w of verse v in folded modern spelling without its leading و/ف particles.
func (ix *Index) Bare(v, w int) string {
	vv := ix.Verses[v]
	r := []rune(ix.words["i+n"][v][w])
	c := 0
	if w < len(vv.C) {
		c = min(vv.C[w], len(r))
	}
	return string(r[c:])
}

// vocab is a sorted dictionary of word forms with their posting lists.
type vocab struct {
	words []string
	post  [][]posting
	id    map[string]int
	// reversed forms sorted (and their word ids), for suffix ("ends with") lookups by binary search
	rev func() ([]string, []int)
	// suffix array over "\x00w1\x00w2..." for "contains" lookups, with the start offset of each word in it
	sa func() (*suffixarray.Index, []int)
}

// newVocab collects the form of every word (skipping empty ones); postings come out sorted.
func newVocab(verses []Verse, form func(v, w int) string) *vocab {
	forms := map[string][]posting{}
	for vi := range verses {
		for wi := range verses[vi].U {
			if f := form(vi, wi); f != "" {
				forms[f] = append(forms[f], mkPost(vi, wi))
			}
		}
	}
	v := &vocab{words: make([]string, 0, len(forms)), id: make(map[string]int, len(forms))}
	for w := range forms {
		v.words = append(v.words, w)
	}
	sort.Strings(v.words)
	v.post = make([][]posting, len(v.words))
	for i, w := range v.words {
		v.id[w] = i
		v.post[i] = forms[w]
	}
	v.rev = sync.OnceValues(v.buildRev)
	v.sa = sync.OnceValues(v.buildSA)
	return v
}

func (v *vocab) buildRev() ([]string, []int) {
	type entry struct {
		rev string
		id  int
	}
	es := make([]entry, len(v.words))
	for i, w := range v.words {
		es[i] = entry{reverse(w), i}
	}
	sort.Slice(es, func(a, b int) bool { return es[a].rev < es[b].rev })
	rev, ids := make([]string, len(es)), make([]int, len(es))
	for i, e := range es {
		rev[i], ids[i] = e.rev, e.id
	}
	return rev, ids
}

func (v *vocab) buildSA() (*suffixarray.Index, []int) {
	var buf strings.Builder
	offsets := make([]int, len(v.words))
	for i, w := range v.words {
		buf.WriteByte(0)
		offsets[i] = buf.Len()
		buf.WriteString(w)
	}
	return suffixarray.New([]byte(buf.String())), offsets
}

func dedupe(ps []posting) []posting {
	out := ps[:0]
	for i, p := range ps {
		if i == 0 || p != ps[i-1] {
			out = append(out, p)
		}
	}
	return out
}

// prefixRange returns word ids whose form starts with p: two binary searches on the sorted list.
func (v *vocab) prefixRange(p string) []int {
	lo := sort.SearchStrings(v.words, p)
	hi := sort.SearchStrings(v.words, p+"\U0010FFFF")
	ids := make([]int, 0, hi-lo)
	for i := lo; i < hi; i++ {
		ids = append(ids, i)
	}
	return ids
}

func (v *vocab) suffixRange(s string) []int {
	r := reverse(s)
	rev, revID := v.rev()
	lo := sort.SearchStrings(rev, r)
	hi := sort.SearchStrings(rev, r+"\U0010FFFF")
	ids := make([]int, 0, hi-lo)
	for i := lo; i < hi; i++ {
		ids = append(ids, revID[i])
	}
	sort.Ints(ids)
	return ids
}

func (v *vocab) containsRange(s string) []int {
	sa, offsets := v.sa()
	hits := sa.Lookup([]byte(s), -1)
	seen := map[int]bool{}
	for _, off := range hits {
		// the word containing byte offset off: last word start <= off
		id := sort.SearchInts(offsets, off+1) - 1
		if id >= 0 {
			seen[id] = true
		}
	}
	ids := make([]int, 0, len(seen))
	for id := range seen {
		ids = append(ids, id)
	}
	sort.Ints(ids)
	return ids
}

// textIndex is one script of the whole Quran as a single string (verses separated by '\n'),
// with a suffix array for substring counting and verse start offsets to map hits back.
type textIndex struct {
	text   []byte
	sa     *suffixarray.Index
	starts []int
}

func buildText(verses []Verse, word func(v, w int) string) *textIndex {
	t := &textIndex{starts: make([]int, len(verses))}
	var b strings.Builder
	for vi := range verses {
		t.starts[vi] = b.Len()
		for wi := range verses[vi].U {
			if wi > 0 {
				b.WriteByte(' ')
			}
			b.WriteString(word(vi, wi))
		}
		b.WriteByte('\n')
	}
	t.text = []byte(b.String())
	t.sa = suffixarray.New(t.text)
	return t
}

// find locates a needle whose leading/trailing space means "word boundary"; verse edges count as
// boundaries too (" موسى " matches موسى ending a verse). Returns offsets and length of the letters.
func (t *textIndex) find(needle string) ([]int, int) {
	core := strings.Trim(needle, " ")
	lead, trail := strings.HasPrefix(needle, " "), strings.HasSuffix(needle, " ")
	edge := func(i int) bool { return i < 0 || i >= len(t.text) || t.text[i] == ' ' || t.text[i] == '\n' }
	all := t.sa.Lookup([]byte(core), -1)
	out := all[:0]
	for _, off := range all {
		if (!lead || edge(off-1)) && (!trail || edge(off+len(core))) {
			out = append(out, off)
		}
	}
	return out, len(core)
}

func (t *textIndex) verseOf(off int) int { return sort.SearchInts(t.starts, off+1) - 1 }

// Index answers every kind of search. No search needs all of it, so each part is built the first time one
// does: building everything at once kept the first search after a cold start waiting for over two seconds.
type Index struct {
	Verses []Verse
	*Bounds
	norm   func() *vocab // folded modern-spelling forms → loose search
	bare   func() *vocab // folded words without leading و/ف particles: whole-word موسى matches وموسى
	normU  func() *vocab // folded rasm forms: fallback when the modern spelling has no match (سموت, الصلوة)
	exactU func() *vocab
	exact  func() *vocab // forms with tashkeel → diacritics-sensitive search
	// texts: "u" = mushaf letters, "i" = imlaei letters; "+n" = folded
	texts   map[string]func() *textIndex
	letters func() *letterSums
	morph   func() *morphology
	// per script ("u+n", "i+n"): folded words of every verse, as laid out in texts[script]
	words map[string][][]string
	maps  []atomic.Pointer[wordMaps] // per verse, see mapsOf
}

// letterSums counts mushaf letters: pre[letter][v] = count in verses [0, v)
type letterSums struct {
	letters []rune
	pre     map[rune][]int32
}

// morphology: folded root / lemma → postings, roots sorted for prefix suggestions
type morphology struct {
	rootPost, lemmaPost map[string][]posting
	lemmaSenses         map[string][]string // folded lemma → its distinct vocalized lemmas, when several
	roots               []string
}

// modern is word w in modern spelling, or as the mushaf writes it when the verse has none aligned.
func (v *Verse) modern(w int) string {
	if v.I != nil {
		return v.I[w]
	}
	return v.U[w]
}

func New(verses []Verse) *Index {
	ix := &Index{Verses: verses, Bounds: NewBounds(verses), maps: make([]atomic.Pointer[wordMaps], len(verses))}
	uN, iN := make([][]string, len(verses)), make([][]string, len(verses))
	for vi := range verses {
		v := &verses[vi]
		u, i := make([]string, len(v.U)), make([]string, len(v.U))
		for w := range v.U {
			u[w], i[w] = Normalize(v.U[w]), Normalize(v.modern(w))
		}
		uN[vi], iN[vi] = u, i
	}
	ix.words = map[string][][]string{"u+n": uN, "i+n": iN}

	vocabOf := func(form func(v, w int) string) func() *vocab {
		return sync.OnceValue(func() *vocab { return newVocab(verses, form) })
	}
	// The rasm can hide letters the reading has (صـٰبرين ⊃ "صبر", قـٰل = "قل"), so word search matches
	// the modern spelling; rasm forms are a separate fallback vocabulary.
	ix.norm = vocabOf(func(v, w int) string { return iN[v][w] })
	ix.normU = vocabOf(func(v, w int) string { return uN[v][w] })
	ix.exact = vocabOf(func(v, w int) string { return Exact(verses[v].modern(w)) })
	ix.exactU = vocabOf(func(v, w int) string { return Exact(verses[v].U[w]) })
	ix.bare = vocabOf(ix.Bare)

	textOf := func(word func(v, w int) string) func() *textIndex {
		return sync.OnceValue(func() *textIndex { return buildText(verses, word) })
	}
	ix.texts = map[string]func() *textIndex{
		"u":   textOf(func(v, w int) string { return Letters(verses[v].U[w]) }),
		"i":   textOf(func(v, w int) string { return Letters(verses[v].modern(w)) }),
		"u+n": textOf(func(v, w int) string { return uN[v][w] }),
		"i+n": textOf(func(v, w int) string { return iN[v][w] }),
	}
	ix.letters = sync.OnceValue(func() *letterSums { return buildLetters(verses) })
	ix.morph = sync.OnceValue(func() *morphology { return buildMorphology(verses) })
	return ix
}

func buildLetters(verses []Verse) *letterSums {
	ls := &letterSums{pre: map[rune][]int32{}}
	for vi, v := range verses {
		for _, w := range v.U {
			for _, r := range Letters(w) {
				if ls.pre[r] == nil {
					ls.letters = append(ls.letters, r)
					ls.pre[r] = make([]int32, len(verses)+1)
				}
				ls.pre[r][vi+1]++
			}
		}
	}
	sort.Slice(ls.letters, func(a, b int) bool { return ls.letters[a] < ls.letters[b] })
	for _, p := range ls.pre {
		for i := 1; i < len(p); i++ {
			p[i] += p[i-1]
		}
	}
	return ls
}

func buildMorphology(verses []Verse) *morphology {
	m := &morphology{rootPost: map[string][]posting{}, lemmaPost: map[string][]posting{}, lemmaSenses: map[string][]string{}}
	lemmaVoc := map[string]map[string]bool{}
	for vi, v := range verses {
		for wi := range v.U {
			if wi < len(v.R) && v.R[wi] != "" {
				k := Normalize(v.R[wi])
				m.rootPost[k] = append(m.rootPost[k], mkPost(vi, wi))
			}
			if wi < len(v.L) && v.L[wi] != "" {
				k := lemmaKey(v.L[wi])
				m.lemmaPost[k] = append(m.lemmaPost[k], mkPost(vi, wi))
				// vocalized key keeps homographs apart: عادٌ (the people) vs عادَ (returned)
				// and the root splits same-spelled lemmas: عاد/عود (the people) vs عاد/عدو (transgressor)
				vk := vocKey(v.L[wi])
				m.lemmaPost[vk] = append(m.lemmaPost[vk], mkPost(vi, wi))
				sense := strings.ReplaceAll(v.L[wi], "ءا", "آ")
				if wi < len(v.R) && v.R[wi] != "" {
					sense += "/" + v.R[wi]
					sk := senseKey(sense)
					m.lemmaPost[sk] = append(m.lemmaPost[sk], mkPost(vi, wi))
				}
				if lemmaVoc[k] == nil {
					lemmaVoc[k] = map[string]bool{}
				}
				lemmaVoc[k][sense] = true
			}
		}
	}
	for r := range m.rootPost {
		m.roots = append(m.roots, r)
	}
	sort.Strings(m.roots)
	for k, senses := range lemmaVoc {
		if len(senses) > 1 {
			for l := range senses {
				m.lemmaSenses[k] = append(m.lemmaSenses[k], l)
			}
			sort.Strings(m.lemmaSenses[k])
		}
	}
	return m
}

// Bounds is where each surah, juz and hizb begins: enough to read a scope, without building the index.
type Bounds struct {
	verses []Verse
	// first verse index of each surah/juz/hizb (1-based, with sentinel at n+1)
	surahFirst, juzFirst, hizbFirst []int
}

func NewBounds(verses []Verse) *Bounds {
	return &Bounds{
		verses:     verses,
		surahFirst: firsts(verses, 114, func(v Verse) int { return v.S }),
		juzFirst:   firsts(verses, 30, func(v Verse) int { return v.J }),
		hizbFirst:  firsts(verses, 60, func(v Verse) int { return v.H }),
	}
}

func firsts(verses []Verse, n int, key func(Verse) int) []int {
	f := make([]int, n+2)
	for i := range f {
		f[i] = -1
	}
	for vi := len(verses) - 1; vi >= 0; vi-- {
		f[key(verses[vi])] = vi
	}
	f[n+1] = len(verses)
	return f
}
