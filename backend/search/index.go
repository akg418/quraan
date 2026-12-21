package search

import (
	"index/suffixarray"
	"sort"
	"strings"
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
	// reversed forms sorted, for suffix ("ends with") lookups by binary search
	rev   []string
	revID []int
	// suffix array over "\x00w1\x00w2..." for "contains" lookups
	sa      *suffixarray.Index
	offsets []int // start offset of each word in the joined buffer
}

func buildVocab(forms map[string][]posting) *vocab {
	v := &vocab{id: map[string]int{}}
	for w := range forms {
		v.words = append(v.words, w)
	}
	sort.Strings(v.words)
	v.post = make([][]posting, len(v.words))
	var buf strings.Builder
	for i, w := range v.words {
		v.id[w] = i
		ps := forms[w]
		sort.Slice(ps, func(a, b int) bool { return ps[a] < ps[b] })
		v.post[i] = dedupe(ps)
		buf.WriteByte(0)
		v.offsets = append(v.offsets, buf.Len())
		buf.WriteString(w)
	}
	v.sa = suffixarray.New([]byte(buf.String()))
	v.rev = make([]string, len(v.words))
	v.revID = make([]int, len(v.words))
	idx := make([]int, len(v.words))
	for i := range idx {
		idx[i] = i
	}
	sort.Slice(idx, func(a, b int) bool { return reverse(v.words[idx[a]]) < reverse(v.words[idx[b]]) })
	for i, id := range idx {
		v.rev[i] = reverse(v.words[id])
		v.revID[i] = id
	}
	return v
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
	lo := sort.SearchStrings(v.rev, r)
	hi := sort.SearchStrings(v.rev, r+"\U0010FFFF")
	ids := make([]int, 0, hi-lo)
	for i := lo; i < hi; i++ {
		ids = append(ids, v.revID[i])
	}
	sort.Ints(ids)
	return ids
}

func (v *vocab) containsRange(s string) []int {
	hits := v.sa.Lookup([]byte(s), -1)
	seen := map[int]bool{}
	for _, off := range hits {
		// the word containing byte offset off: last word start <= off
		id := sort.SearchInts(v.offsets, off+1) - 1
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

func buildText(lines []string) *textIndex {
	t := &textIndex{}
	var b strings.Builder
	for _, l := range lines {
		t.starts = append(t.starts, b.Len())
		b.WriteString(l)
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

type Index struct {
	Verses []Verse
	*Bounds
	norm   *vocab // folded modern-spelling forms → loose search
	bare   *vocab // folded words without leading و/ف particles: whole-word موسى matches وموسى
	normU  *vocab // folded rasm forms: fallback when the modern spelling has no match (سموت, الصلوة)
	exactU *vocab
	exact  *vocab // forms with tashkeel → diacritics-sensitive search
	// texts: "u" = mushaf letters, "i" = imlaei letters; "+n" = folded
	texts map[string]*textIndex
	// letter prefix sums over mushaf letters: pre[letter][v] = count in verses [0, v)
	letters []rune
	pre     map[rune][]int32
	// per script ("u+n", "i+n"): folded words of every verse, as laid out in texts[script]
	words map[string][][]string
	// u2orig[v][w][k] = rune index in the mushaf word where folded letter k starts (+ sentinel)
	u2orig [][][]int
	// i2u[v][w][k] = folded mushaf letter aligned with folded modern-spelling letter k
	i2u [][][]int
	// morphology: folded root / lemma → postings, roots sorted for prefix suggestions
	rootPost, lemmaPost map[string][]posting
	lemmaSenses         map[string][]string // folded lemma → its distinct vocalized lemmas, when several
	roots               []string
	// word frequencies (folded imlaei forms) for stats
	wordFreq   []wordCount
	totalWords int
}

type wordCount struct {
	W string `json:"w"`
	N int    `json:"n"`
}

func New(verses []Verse) *Index {
	ix := &Index{Verses: verses, Bounds: NewBounds(verses), texts: map[string]*textIndex{}, pre: map[rune][]int32{}, words: map[string][][]string{}}
	normForms := map[string][]posting{}
	exactForms := map[string][]posting{}
	normU, exactU := map[string][]posting{}, map[string][]posting{}
	lemmaVoc := map[string]map[string]bool{}
	freq := map[string]int{}
	lines := map[string][]string{}

	for vi, v := range verses {
		var uL, iL []string
		for wi, uw := range v.U {
			p := mkPost(vi, wi)
			// The rasm can hide letters the reading has (صـٰبرين ⊃ "صبر", قـٰل = "قل"), so word
			// search matches the modern spelling; rasm forms are a separate fallback vocabulary.
			primary := uw
			if v.I != nil {
				primary = v.I[wi]
			}
			if n := Normalize(primary); n != "" {
				normForms[n] = append(normForms[n], p)
			}
			if e := Exact(primary); e != "" {
				exactForms[e] = append(exactForms[e], p)
			}
			if n := Normalize(uw); n != "" {
				normU[n] = append(normU[n], p)
			}
			if e := Exact(uw); e != "" {
				exactU[e] = append(exactU[e], p)
			}
			freq[Normalize(primary)]++
			ix.totalWords++
			uL = append(uL, Letters(uw))
			iL = append(iL, Letters(primary))
		}
		lines["u"] = append(lines["u"], strings.Join(uL, " "))
		lines["i"] = append(lines["i"], strings.Join(iL, " "))
		// folded lines are built word by word: Normalize drops spaces, so join after folding
		uN, iN := make([]string, len(uL)), make([]string, len(iL))
		for k := range uL {
			uN[k], iN[k] = Normalize(uL[k]), Normalize(iL[k])
		}
		lines["u+n"] = append(lines["u+n"], strings.Join(uN, " "))
		lines["i+n"] = append(lines["i+n"], strings.Join(iN, " "))
		ix.words["u+n"] = append(ix.words["u+n"], uN)
		ix.words["i+n"] = append(ix.words["i+n"], iN)
		ix.buildWordMaps(v, uN, iN)
	}
	ix.rootPost, ix.lemmaPost = map[string][]posting{}, map[string][]posting{}
	for vi, v := range verses {
		for wi := range v.U {
			if wi < len(v.R) && v.R[wi] != "" {
				k := Normalize(v.R[wi])
				ix.rootPost[k] = append(ix.rootPost[k], mkPost(vi, wi))
			}
			if wi < len(v.L) && v.L[wi] != "" {
				k := lemmaKey(v.L[wi])
				ix.lemmaPost[k] = append(ix.lemmaPost[k], mkPost(vi, wi))
				// vocalized key keeps homographs apart: عادٌ (the people) vs عادَ (returned)
				// and the root splits same-spelled lemmas: عاد/عود (the people) vs عاد/عدو (transgressor)
				vk := vocKey(v.L[wi])
				ix.lemmaPost[vk] = append(ix.lemmaPost[vk], mkPost(vi, wi))
				sense := strings.ReplaceAll(v.L[wi], "ءا", "آ")
				if wi < len(v.R) && v.R[wi] != "" {
					sense += "/" + v.R[wi]
					sk := senseKey(sense)
					ix.lemmaPost[sk] = append(ix.lemmaPost[sk], mkPost(vi, wi))
				}
				if lemmaVoc[k] == nil {
					lemmaVoc[k] = map[string]bool{}
				}
				lemmaVoc[k][sense] = true
			}
		}
	}
	for r := range ix.rootPost {
		ix.roots = append(ix.roots, r)
	}
	sort.Strings(ix.roots)
	ix.norm = buildVocab(normForms)
	ix.exact = buildVocab(exactForms)
	ix.normU, ix.exactU = buildVocab(normU), buildVocab(exactU)
	bareForms := map[string][]posting{}
	for vi := range verses {
		for wi := range verses[vi].U {
			if b := ix.Bare(vi, wi); b != "" {
				bareForms[b] = append(bareForms[b], mkPost(vi, wi))
			}
		}
	}
	ix.bare = buildVocab(bareForms)
	ix.lemmaSenses = map[string][]string{}
	for k, m := range lemmaVoc {
		if len(m) > 1 {
			for l := range m {
				ix.lemmaSenses[k] = append(ix.lemmaSenses[k], l)
			}
			sort.Strings(ix.lemmaSenses[k])
		}
	}
	for k, l := range lines {
		ix.texts[k] = buildText(l)
	}

	// letter prefix sums over the mushaf letters
	set := map[rune]bool{}
	for _, l := range lines["u"] {
		for _, r := range l {
			if r != ' ' {
				set[r] = true
			}
		}
	}
	for r := range set {
		ix.letters = append(ix.letters, r)
		ix.pre[r] = make([]int32, len(verses)+1)
	}
	sort.Slice(ix.letters, func(a, b int) bool { return ix.letters[a] < ix.letters[b] })
	for vi, l := range lines["u"] {
		for _, r := range ix.letters {
			ix.pre[r][vi+1] = ix.pre[r][vi]
		}
		for _, r := range l {
			if r != ' ' {
				ix.pre[r][vi+1]++
			}
		}
	}

	for w, n := range freq {
		ix.wordFreq = append(ix.wordFreq, wordCount{w, n})
	}
	sort.Slice(ix.wordFreq, func(a, b int) bool {
		if ix.wordFreq[a].N != ix.wordFreq[b].N {
			return ix.wordFreq[a].N > ix.wordFreq[b].N
		}
		return ix.wordFreq[a].W < ix.wordFreq[b].W
	})
	return ix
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
