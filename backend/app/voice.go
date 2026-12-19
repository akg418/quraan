package app

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"

	"quraan/backend/search"
)

// Recitation by voice: the browser turns speech into letters on the device; here those letters are found in the
// mushaf (GET /api/voice/find) and the words from a verse on are listed for following (GET /api/voice/words).

// fold keeps the letters of a word that are compared: must match fold() in frontend/src/voice/fold.ts.
func fold(w string) string {
	w = strings.NewReplacer("و\u0670", "ا", "ى\u0670", "ا").Replace(w)
	out := make([]rune, 0, len(w)/2)
	for _, c := range w {
		switch c {
		case 'ٱ', 'أ', 'إ', 'آ', '\u0670':
			c = 'ا'
		case 'ؤ':
			c = 'و'
		case 'ئ', 'ى':
			c = 'ي'
		case 'ة':
			c = 'ه'
		}
		if c < 'ا' || c > 'ي' || (c > 'غ' && c < 'ف') || (c == 'ا' && len(out) > 0 && out[len(out)-1] == 'ا') {
			continue
		}
		out = append(out, c)
	}
	return string(out)
}

type voiceWord struct{ v, p, at int } // verse index, word number in it (from 1), first letter's place in text

type voiceIndex struct {
	verses []search.Verse
	text   []rune // every word's letters, joined
	words  []voiceWord
	grams  map[[4]rune][]int32
}

var voice = sync.OnceValue(func() *voiceIndex {
	ix := &voiceIndex{grams: map[[4]rune][]int32{}}
	mustDecode("data/verses.json", &ix.verses)
	for vi, v := range ix.verses {
		for wi, w := range v.U {
			ix.words = append(ix.words, voiceWord{vi, wi + 1, len(ix.text)})
			ix.text = append(ix.text, []rune(fold(w))...)
		}
	}
	for i := 0; i+4 <= len(ix.text); i++ {
		g := [4]rune(ix.text[i : i+4])
		ix.grams[g] = append(ix.grams[g], int32(i))
	}
	return ix
})

// nearest fits q anywhere inside t: the fewest edits, and where in t the match begins
func nearest(q, t []rune) (int, int) {
	prev, from := make([]int, len(t)+1), make([]int, len(t)+1)
	for j := range from {
		from[j] = j
	}
	for i := 1; i <= len(q); i++ {
		cur, f := make([]int, len(t)+1), make([]int, len(t)+1)
		cur[0] = i
		for j := 1; j <= len(t); j++ {
			c := 1
			if q[i-1] == t[j-1] {
				c = 0
			}
			cur[j], f[j] = prev[j-1]+c, from[j-1]
			if v := prev[j] + 1; v < cur[j] {
				cur[j], f[j] = v, from[j]
			}
			if v := cur[j-1] + 1; v < cur[j] {
				cur[j], f[j] = v, f[j-1]
			}
		}
		prev, from = cur, f
	}
	best := 0
	for j := range prev {
		if prev[j] < prev[best] {
			best = j
		}
	}
	return prev[best], from[best]
}

// drops an opening formula said before the verse, when enough follows it
func dropOpening(q []rune, opening string) []rune {
	o := []rune(fold(opening))
	if len(q) < len(o) {
		return q
	}
	best, cut := len(o), 0
	for end := len(o) - 4; end <= len(o)+4 && end <= len(q); end++ {
		if d := distance(q[:end], o); d < best {
			best, cut = d, end
		}
	}
	if best*10 <= len(o)*3 {
		return q[cut:]
	}
	return q
}

func distance(a, b []rune) int {
	prev := make([]int, len(b)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(a); i++ {
		cur := make([]int, len(b)+1)
		cur[0] = i
		for j := 1; j <= len(b); j++ {
			c := 1
			if a[i-1] == b[j-1] {
				c = 0
			}
			cur[j] = min(prev[j-1]+c, prev[j]+1, cur[j-1]+1)
		}
		prev = cur
	}
	return prev[len(b)]
}

type voiceHit struct {
	S     int     `json:"s"`
	A     int     `json:"a"`
	P     int     `json:"p"` // the word the match begins at
	Page  int     `json:"page"`
	Score float64 `json:"score"` // share of the letters that agree
}

func (ix *voiceIndex) find(q []rune) []voiceHit {
	if len(q) > 160 {
		q = q[len(q)-160:]
	}
	votes := map[int]int{}
	for i := 0; i+4 <= len(q); i++ {
		for _, at := range ix.grams[[4]rune(q[i:i+4])] {
			votes[(int(at)-i+len(q))/8]++
		}
	}
	type cand struct{ b, n int }
	cands := make([]cand, 0, len(votes))
	for b, n := range votes {
		cands = append(cands, cand{b, n + votes[b+1]})
	}
	sort.Slice(cands, func(i, j int) bool {
		return cands[i].n > cands[j].n || (cands[i].n == cands[j].n && cands[i].b < cands[j].b)
	})
	hits := []voiceHit{}
	seen := map[int]bool{}
	for _, c := range cands[:min(len(cands), 60)] {
		lo := max(0, c.b*8-len(q)-10)
		hi := min(len(ix.text), lo+len(q)+40)
		if lo >= hi {
			continue
		}
		d, from := nearest(q, ix.text[lo:hi])
		at := lo + from
		// the word the match begins in, or the next one when it begins at the very end of a word
		w := sort.Search(len(ix.words), func(i int) bool { return ix.words[i].at > at }) - 1
		if w+1 < len(ix.words) && ix.words[w+1].at-at <= 1 && at > ix.words[w].at {
			w++
		}
		if seen[w] {
			continue
		}
		seen[w] = true
		v := ix.verses[ix.words[w].v]
		hits = append(hits, voiceHit{v.S, v.A, ix.words[w].p, v.P, 1 - float64(d)/float64(len(q))})
	}
	sort.SliceStable(hits, func(i, j int) bool { return hits[i].Score > hits[j].Score })
	return hits[:min(len(hits), 5)]
}

func voiceRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/voice/find", func(w http.ResponseWriter, r *http.Request) {
		q := []rune(fold(r.URL.Query().Get("q")))
		q = dropOpening(q, "أعوذ بالله من الشيطان الرجيم")
		if rest := dropOpening(q, "بسم الله الرحمن الرحيم"); len(rest) != len(q) {
			q = rest // the basmala alone opens every surah: wait for what follows
		}
		w.Header().Set("Cache-Control", "no-store")
		if len(q) < 8 {
			writeJSON(w, 200, map[string]any{"hits": []voiceHit{}, "letters": len(q)})
			return
		}
		writeJSON(w, 200, map[string]any{"hits": voice().find(q), "letters": len(q)})
	})
	mux.HandleFunc("GET /api/voice/words", func(w http.ResponseWriter, r *http.Request) {
		s, _ := strconv.Atoi(r.URL.Query().Get("s"))
		a, _ := strconv.Atoi(r.URL.Query().Get("a"))
		ix := voice()
		from := sort.Search(len(ix.verses), func(i int) bool {
			v := ix.verses[i]
			return v.S > s || (v.S == s && v.A >= a)
		})
		if s < 1 || a < 1 || from == len(ix.verses) || ix.verses[from].S != s || ix.verses[from].A != a {
			writeJSON(w, 404, map[string]string{"error": "verse not found"})
			return
		}
		type verse struct {
			S    int      `json:"s"`
			A    int      `json:"a"`
			Page int      `json:"page"`
			W    []string `json:"w"`
		}
		out := []verse{}
		for n := 0; from < len(ix.verses) && n < 250; from++ {
			v := ix.verses[from]
			out = append(out, verse{v.S, v.A, v.P, v.U})
			n += len(v.U)
		}
		writeJSON(w, 200, map[string]any{"verses": out})
	})
}
