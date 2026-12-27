// Package app is the HTTP API: embedded Quran data, the search index, and every /api route.
// Used by the local server (backend/main.go) and the Vercel function (api/index.go).
package app

import (
	"bytes"
	"embed"
	"fmt"
	"hash/fnv"
	"time"

	"encoding/json"
	"log"
	"math/rand/v2"
	"net/http"
	"quraan/backend/search"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
)

//go:embed data/pages.json data/pages-v2.json data/lines-v4.json data/surahs.json data/divisions.json data/verses.json data/moved-v2.json data/meanings.json data/asbab.json data/surah-info.json data/qiraat.json data/usul.json
var dataFS embed.FS

type Word struct {
	T string `json:"t"`
	G string `json:"g,omitempty"` // glyph code in a printed mushaf's page font (pages-v1/v2 only)
	E int    `json:"e"`
	S int    `json:"s"`
	A int    `json:"a"`
	P int    `json:"p,omitempty"` // 1-based position of the word in its verse (names its word-audio file)
	C int    `json:"c,omitempty"` // 1: goes on from the word before it, which the print breaks over two lines
}

type Line struct {
	Type  string `json:"type"`
	Surah int    `json:"surah,omitempty"`
	Words []Word `json:"words,omitempty"`
}

type Page struct {
	Number int    `json:"number"`
	Juz    int    `json:"juz"`
	Hizb   int    `json:"hizb"`
	Rub    int    `json:"rub"`
	Lines  []Line `json:"lines"`
}

type Surah struct {
	ID           int    `json:"id"`
	Name         string `json:"name"`
	NameSimple   string `json:"nameSimple"`
	Revelation   string `json:"revelation"`
	VersesCount  int    `json:"versesCount"`
	BismillahPre bool   `json:"bismillahPre"`
	StartPage    int    `json:"startPage"`
	EndPage      int    `json:"endPage"`
}

type VerseRef struct {
	S int `json:"s"`
	A int `json:"a"`
}

// Division is a juz or hizb: a contiguous verse range.
type Division struct {
	Number      int      `json:"number"`
	First       VerseRef `json:"first"`
	Last        VerseRef `json:"last"`
	StartPage   int      `json:"startPage"`
	EndPage     int      `json:"endPage"`
	VersesCount int      `json:"versesCount"`
}

var (
	pages  []Page
	surahs []Surah
	divs   struct {
		Juz  []Division `json:"juz"`
		Hizb []Division `json:"hizb"`
	}
)

// numberWords sets each word's position within its verse; verses can span pages, so count across the whole mushaf
func numberWords(pages []Page) {
	pos := map[[2]int]int{}
	for pi := range pages {
		for li := range pages[pi].Lines {
			ws := pages[pi].Lines[li].Words
			for wi := range ws {
				if ws[wi].E == 0 {
					k := [2]int{ws[wi].S, ws[wi].A}
					if ws[wi].C == 0 {
						pos[k]++
					}
					ws[wi].P = pos[k]
				}
			}
		}
	}
}

// the 1421 Madinah print (v2) has its own line breaks, loaded on first request; the default layout (pages.json)
// is the 1405 print (v1) and carries its glyphs too
var pagesV2 = sync.OnceValue(func() (ps []Page) { mustDecode("data/pages-v2.json", &ps); numberWords(ps); return })

// the tajweed print (v4) has the 1421 one's words on every page, but breaks most pages into other lines
var pagesV4 = sync.OnceValue(func() []Page {
	var own map[int][]int // page → its lines: how many words, 0 for a basmala, or minus a surah's number for its title
	mustDecode("data/lines-v4.json", &own)
	ps := slices.Clone(pagesV2())
	for n, lines := range own {
		ps[n-1].Lines = relined(ps[n-1].Lines, lines)
	}
	return ps
})

// relined lays a page's words on other lines.
func relined(from []Line, lines []int) []Line {
	var words []Word
	for _, l := range from {
		words = append(words, l.Words...)
	}
	out := make([]Line, len(lines))
	for i, n := range lines {
		switch {
		case n > 0:
			out[i], words = Line{Type: "text", Words: words[:n:n]}, words[n:]
		case n < 0:
			out[i] = Line{Type: "surah", Surah: -n}
		default:
			out[i] = Line{Type: "bismillah", Surah: words[0].S}
		}
	}
	return out
}

func printPages(m string) []Page {
	switch m {
	case "v2":
		return pagesV2()
	case "v4":
		return pagesV4()
	}
	return pages
}

// أسباب النزول, decoded on first request
var asbab struct {
	once  sync.Once
	Books []string            `json:"books"`
	Texts []string            `json:"texts"`
	V     map[string][][2]int `json:"v"` // "s:a" → [[book, text index], ...]
}

// تعريف ومقاصد السور (from quranpedia.net), decoded on first request
var surahInfo struct {
	once   sync.Once
	Source string                     `json:"source"`
	Surahs map[string]json.RawMessage `json:"surahs"`
}

func load() {
	mustDecode("data/pages.json", &pages)
	mustDecode("data/surahs.json", &surahs)
	mustDecode("data/divisions.json", &divs)
	numberWords(pages)
	go index() // build the search index in the background: the mushaf's pages don't wait for it
}

// verses is the text itself, decoded once and shared: looking a verse up needs nothing more, so those routes
// don't wait for the search index.
var verses = sync.OnceValue(func() (vs []search.Verse) { mustDecode("data/verses.json", &vs); return })
var bounds = sync.OnceValue(func() *search.Bounds { return search.NewBounds(verses()) })

// verseAt is the place of surah:ayah in verses, or -1.
func verseAt(s, a int) int {
	vs := verses()
	i := sort.Search(len(vs), func(i int) bool { return vs[i].S > s || vs[i].S == s && vs[i].A >= a })
	if i == len(vs) || vs[i].S != s || vs[i].A != a {
		return -1
	}
	return i
}

// movedV2 holds the verses that the 1422 print has on another page than the 1405 one ("s:a" → page). A verse's P is
// always its 1405 page: the site turns it into the open print's, and so must anything that takes pages from it.
var movedV2 = sync.OnceValue(func() (m map[string]int) { mustDecode("data/moved-v2.json", &m); return })

func pageIn(m string, v search.Verse) int {
	if m == "v2" || m == "v4" {
		if p, ok := movedV2()[fmt.Sprintf("%d:%d", v.S, v.A)]; ok {
			return p
		}
	}
	return v.P
}

// index is the search index, about 80% of the startup work; the first search waits for it if needed.
var index = sync.OnceValue(func() *search.Index {
	vs := verses()
	start := time.Now()
	ix := search.New(vs)
	log.Printf("search index built in %v", time.Since(start))
	return ix
})

// القراءات المتواترة وتوجيهها (توجيه مبسّط + حجة القراءات لابن زنجلة + شرح طيبة النشر للنويري), decoded on first request
var qiraatData struct {
	once        sync.Once
	Source      string          `json:"source"`
	DumpVersion string          `json:"quranpedia_dump_version"`
	TawjihBook  string          `json:"tawjihBook"`
	NuwayriBook string          `json:"nuwayriBook"`
	EasyBook    string          `json:"easyBook"`
	Sources     json.RawMessage `json:"sources"`
	AudioBase   string          `json:"audioBase"`
	Rawis       [][]string      `json:"rawis"`
	Tawjih      []string        `json:"tawjih"`
	Nuwayri     []string        `json:"nuwayri"`
	Easy        []string        `json:"easy"`
	V           map[string]struct {
		W  json.RawMessage `json:"w"`
		T  []int           `json:"t,omitempty"`
		N  []int           `json:"n,omitempty"`
		TM [][]int         `json:"tm,omitempty"` // per tawjih text: the verse's words it discusses
		NM [][]int         `json:"nm,omitempty"`
		E  []int           `json:"e,omitempty"` // the simplified tawjih
		EM [][]int         `json:"em,omitempty"`
		U  []string        `json:"u,omitempty"`
	} `json:"v"`
}

var usulData struct {
	once        sync.Once
	DumpVersion string          `json:"quranpedia_dump_version"`
	Source      json.RawMessage `json:"source"`
	Chapters    []struct {
		ID       string `json:"id"`
		Title    string `json:"title"`
		Summary  string `json:"summary"`
		Book     string `json:"book"` // the book it is from, where it is not the source of all the others
		Sections []struct {
			Title string `json:"title"`
			HTML  string `json:"html"`
		} `json:"sections"`
	} `json:"chapters"`
}
var meanings struct {
	once  sync.Once
	Books []string                   `json:"books"`
	V     map[string]json.RawMessage `json:"v"` // "s:a" → [[pos, len, book, text, meaning], ...]
}

func intParam(r *http.Request, k string, d int) int {
	if v, err := strconv.Atoi(r.URL.Query().Get(k)); err == nil {
		return v
	}
	return d
}

// offsetParam is how many results to pass over: a negative one would index before the first.
func offsetParam(r *http.Request) int { return max(0, intParam(r, "offset", 0)) }

// timed wraps a result with how long the engine took, in microseconds.
func timed[T any](start time.Time, v T) map[string]any {
	b, _ := json.Marshal(v)
	var m map[string]any
	json.Unmarshal(b, &m)
	m["tookUs"] = time.Since(start).Microseconds()
	return m
}

func mustDecode(path string, v any) {
	b, err := dataFS.ReadFile(path)
	if err != nil {
		log.Fatal(err)
	}
	if err := json.Unmarshal(b, v); err != nil {
		log.Fatal(err)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// etagged buffers each 200 response and tags it with a hash of its body, and sets how it may be cached.
// Every answer here depends only on the data shipped with the deployment, so Vercel's CDN keeps it
// (s-maxage; the CDN cache starts empty on each deployment) and readers get it from a nearby edge instead
// of waiting on the function. Browsers revalidate unversioned URLs every time (a bodiless 304 when nothing
// changed); URLs with ?v= (page data) are kept for a month, so turning to a page already seen is instant.
// Bump that v in the frontend whenever page data changes (a stale day-long copy once hid new word positions).
const (
	ccEdge      = "public, max-age=0, must-revalidate, s-maxage=31536000"
	ccVersioned = "public, max-age=2592000, s-maxage=31536000, immutable"
)

func etagged(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec := &bufWriter{h: http.Header{}, code: 200}
		next.ServeHTTP(rec, r)
		for k, v := range rec.h {
			w.Header()[k] = v
		}
		if rec.code == 200 && r.Method == http.MethodGet && rec.h.Get("Cache-Control") != "no-store" {
			sum := fnv.New64a()
			sum.Write(rec.buf.Bytes())
			etag := fmt.Sprintf(`"%x"`, sum.Sum64())
			w.Header().Set("ETag", etag)
			if rec.h.Get("Cache-Control") == "" {
				cc := ccEdge
				if r.URL.Query().Has("v") {
					cc = ccVersioned
				}
				w.Header().Set("Cache-Control", cc)
			}
			if r.Header.Get("If-None-Match") == etag {
				w.WriteHeader(http.StatusNotModified)
				return
			}
		}
		w.WriteHeader(rec.code)
		w.Write(rec.buf.Bytes())
	})
}

type bufWriter struct {
	h    http.Header
	code int
	buf  bytes.Buffer
}

func (b *bufWriter) Header() http.Header         { return b.h }
func (b *bufWriter) WriteHeader(c int)           { b.code = c }
func (b *bufWriter) Write(p []byte) (int, error) { return b.buf.Write(p) }

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

var (
	once    sync.Once
	handler http.Handler
	data    = sync.OnceValue(build)
)

// Handler returns the API. Data loads and the index builds on first use of a Quran route (once per
// instance), so a serverless cold start pays it on its first request only; the light routes in meta.go
// (update notice, usage counts) never load it.
func Handler() http.Handler {
	once.Do(func() {
		mux := http.NewServeMux()
		meta(mux)
		mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { data().ServeHTTP(w, r) }))
		handler = cors(mux)
	})
	return handler
}

// Stats reports what was loaded, for the startup log.
func Stats() (nPages, nSurahs int) { data(); return len(pages), len(surahs) }

func build() http.Handler {
	load()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true, "pages": len(pages)})
	})
	mux.HandleFunc("GET /api/surahs", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, surahs)
	})
	mux.HandleFunc("GET /api/surah-info/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.Atoi(r.PathValue("id"))
		if err != nil || id < 1 || id > len(surahs) {
			writeJSON(w, 404, map[string]string{"error": "surah not found"})
			return
		}
		surahInfo.once.Do(func() { mustDecode("data/surah-info.json", &surahInfo) })
		raw, ok := surahInfo.Surahs[strconv.Itoa(id)]
		if !ok {
			writeJSON(w, 404, map[string]string{"error": "surah info not found"})
			return
		}
		writeJSON(w, 200, map[string]any{"source": surahInfo.Source, "info": raw})
	})
	// words per verse ([surah-1][ayah-1]): word audio files are numbered 1..n within each verse
	mux.HandleFunc("GET /api/wordcounts", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=86400, s-maxage=31536000")
		writeJSON(w, 200, wordCounts())
	})
	mux.HandleFunc("GET /api/juz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, divs.Juz)
	})
	mux.HandleFunc("GET /api/hizb", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, divs.Hizb)
	})
	mux.HandleFunc("GET /api/pages/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, err := strconv.Atoi(r.PathValue("n"))
		if err != nil || n < 1 || n > len(pages) {
			writeJSON(w, 404, map[string]string{"error": "page not found"})
			return
		}
		writeJSON(w, 200, printPages(r.URL.Query().Get("m"))[n-1])
	})
	// أسباب النزول of one verse: {books, items: [{book, html}]}
	mux.HandleFunc("GET /api/asbab", func(w http.ResponseWriter, r *http.Request) {
		asbab.once.Do(func() { mustDecode("data/asbab.json", &asbab) })
		items := []map[string]any{}
		for _, x := range asbab.V[fmt.Sprintf("%d:%d", intParam(r, "s", 0), intParam(r, "a", 0))] {
			items = append(items, map[string]any{"book": asbab.Books[x[0]], "html": asbab.Texts[x[1]]})
		}
		writeJSON(w, 200, map[string]any{"items": items})
	})
	// which verses on a page have أسباب نزول (to mark them)
	mux.HandleFunc("GET /api/asbab/page/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, err := strconv.Atoi(r.PathValue("n"))
		if err != nil || n < 1 || n > len(pages) {
			writeJSON(w, 404, map[string]string{"error": "page not found"})
			return
		}
		asbab.once.Do(func() { mustDecode("data/asbab.json", &asbab) })
		keys := []string{}
		seen := map[string]bool{}
		for _, l := range printPages(r.URL.Query().Get("m"))[n-1].Lines {
			for _, wd := range l.Words {
				k := fmt.Sprintf("%d:%d", wd.S, wd.A)
				if _, ok := asbab.V[k]; ok && !seen[k] {
					seen[k] = true
					keys = append(keys, k)
				}
			}
		}
		writeJSON(w, 200, keys)
	})

	// meanings of the words on a page: {books, v: {"s:a": [[pos, len, book, text, meaning]...]}}
	mux.HandleFunc("GET /api/meanings/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, err := strconv.Atoi(r.PathValue("n"))
		if err != nil || n < 1 || n > len(pages) {
			writeJSON(w, 404, map[string]string{"error": "page not found"})
			return
		}
		meanings.once.Do(func() { mustDecode("data/meanings.json", &meanings) })
		v := map[string]json.RawMessage{}
		for _, l := range printPages(r.URL.Query().Get("m"))[n-1].Lines {
			for _, wd := range l.Words {
				k := fmt.Sprintf("%d:%d", wd.S, wd.A)
				if m, ok := meanings.V[k]; ok {
					v[k] = m
				}
			}
		}
		writeJSON(w, 200, map[string]any{"books": meanings.Books, "v": v})
	})
	// أصول القراءات (شرح طيبة النشر — النويري): TOC and per-chapter full text
	mux.HandleFunc("GET /api/qiraat/usul", func(w http.ResponseWriter, r *http.Request) {
		usulData.once.Do(func() { mustDecode("data/usul.json", &usulData) })
		toc := make([]map[string]any, 0, len(usulData.Chapters))
		for _, ch := range usulData.Chapters {
			toc = append(toc, map[string]any{
				"id":           ch.ID,
				"title":        ch.Title,
				"summary":      ch.Summary,
				"sectionCount": len(ch.Sections),
			})
		}
		writeJSON(w, 200, map[string]any{
			"quranpedia_dump_version": usulData.DumpVersion,
			"source":                  usulData.Source,
			"chapters":                toc,
		})
	})
	mux.HandleFunc("GET /api/qiraat/usul/{id}", func(w http.ResponseWriter, r *http.Request) {
		usulData.once.Do(func() { mustDecode("data/usul.json", &usulData) })
		id := r.PathValue("id")
		for _, ch := range usulData.Chapters {
			if ch.ID == id {
				var source any = usulData.Source
				if ch.Book != "" {
					source = map[string]string{"name": ch.Book}
				}
				writeJSON(w, 200, map[string]any{
					"source":   source,
					"id":       ch.ID,
					"title":    ch.Title,
					"sections": ch.Sections,
				})
				return
			}
		}
		writeJSON(w, 404, map[string]string{"error": "chapter not found"})
	})
	// Qira'at and Tawjih (حجة القراءات لابن زنجلة + شرح طيبة النشر للنويري) for all verses on a page
	mux.HandleFunc("GET /api/qiraat/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, err := strconv.Atoi(r.PathValue("n"))
		if err != nil || n < 1 || n > len(pages) {
			writeJSON(w, 404, map[string]string{"error": "page not found"})
			return
		}
		qiraatData.once.Do(func() { mustDecode("data/qiraat.json", &qiraatData) })
		v := map[string]any{}
		tawjih := map[string]string{}
		nuwayri := map[string]string{}
		easy := map[string]string{}
		seen := map[string]bool{}
		for _, l := range printPages(r.URL.Query().Get("m"))[n-1].Lines {
			for _, wd := range l.Words {
				k := fmt.Sprintf("%d:%d", wd.S, wd.A)
				if seen[k] {
					continue
				}
				seen[k] = true
				if entry, ok := qiraatData.V[k]; ok {
					v[k] = entry
					for _, ti := range entry.T {
						if ti >= 0 && ti < len(qiraatData.Tawjih) {
							tawjih[strconv.Itoa(ti)] = qiraatData.Tawjih[ti]
						}
					}
					for _, ni := range entry.N {
						if ni >= 0 && ni < len(qiraatData.Nuwayri) {
							nuwayri[strconv.Itoa(ni)] = qiraatData.Nuwayri[ni]
						}
					}
					for _, ei := range entry.E {
						if ei >= 0 && ei < len(qiraatData.Easy) {
							easy[strconv.Itoa(ei)] = qiraatData.Easy[ei]
						}
					}
				}
			}
		}
		writeJSON(w, 200, map[string]any{
			"tawjihBook":  qiraatData.TawjihBook,
			"nuwayriBook": qiraatData.NuwayriBook,
			"sources":     qiraatData.Sources,
			"audioBase":   qiraatData.AudioBase,
			"rawis":       qiraatData.Rawis,
			"tawjih":      tawjih,
			"nuwayri":     nuwayri,
			"easyBook":    qiraatData.EasyBook,
			"easy":        easy,
			"v":           v,
		})
	})
	voiceRoutes(mux)
	// revision quiz: a random verse in scope (or on the given pages) and the verse after it
	mux.HandleFunc("GET /api/quiz", func(w http.ResponseWriter, r *http.Request) {
		sc, err := bounds().ParseScope(r.URL.Query().Get("scope"))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		onPage := map[int]bool{}
		for _, p := range strings.Split(r.URL.Query().Get("pages"), ",") {
			if n, err := strconv.Atoi(p); err == nil {
				onPage[n] = true
			}
		}
		m := r.URL.Query().Get("m") // the print the pages are of
		var pool []int              // a verse qualifies if it has a next verse in the same surah
		for v := sc.Lo; v < sc.Hi && v+1 < len(verses()); v++ {
			if verses()[v+1].S == verses()[v].S && (len(onPage) == 0 || onPage[pageIn(m, verses()[v])]) {
				pool = append(pool, v)
			}
		}
		if len(pool) == 0 {
			writeJSON(w, 404, map[string]string{"error": "no verses in scope"})
			return
		}
		v := pool[rand.IntN(len(pool))]
		show := func(i int) map[string]any {
			vv := verses()[i]
			return map[string]any{"s": vv.S, "a": vv.A, "p": vv.P, "words": vv.U}
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, 200, map[string]any{"verse": show(v), "next": show(v + 1), "pool": len(pool)})
	})
	// one verse by surah:ayah plus the verse after it (null at the surah's end), for the recitation drill
	mux.HandleFunc("GET /api/verse", func(w http.ResponseWriter, r *http.Request) {
		vs, s := verses(), intParam(r, "s", 0)
		i := verseAt(s, intParam(r, "a", 0))
		if i < 0 {
			writeJSON(w, 404, map[string]string{"error": "verse not found"})
			return
		}
		show := func(v search.Verse) map[string]any { return map[string]any{"s": v.S, "a": v.A, "p": v.P, "words": v.U} }
		var next any
		if i+1 < len(vs) && vs[i+1].S == s {
			next = show(vs[i+1])
		}
		writeJSON(w, 200, map[string]any{"verse": show(vs[i]), "next": next})
	})
	// mutashabihat: verses with near-identical wording; ?scope=surah:N, or ?top=N for the closest pairs
	mux.HandleFunc("GET /api/similar", func(w http.ResponseWriter, r *http.Request) {
		sc, err := index().ParseScope(r.URL.Query().Get("scope"))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, timed(time.Now(), index().Similar(sc, intParam(r, "top", 0))))
	})
	// one verse's look-alikes (30% and up), best first
	mux.HandleFunc("GET /api/similar-verse", func(w http.ResponseWriter, r *http.Request) {
		i := verseAt(intParam(r, "s", 0), intParam(r, "a", 0))
		if i < 0 {
			writeJSON(w, 404, map[string]string{"error": "verse not found"})
			return
		}
		writeJSON(w, 200, index().SimilarTo(i))
	})
	// every occurrence of a letter sequence, for searching inside the reader
	mux.HandleFunc("GET /api/find", func(w http.ResponseWriter, r *http.Request) {
		occ, err := index().FindAll(r.URL.Query().Get("q"))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"total": len(occ), "occ": occ})
	})
	mux.HandleFunc("GET /api/search", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		sc, err := index().ParseScope(q.Get("scope"))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		var exclude map[string]bool
		if ex := q.Get("ex"); ex != "" {
			exclude = map[string]bool{}
			for _, w := range strings.Split(ex, ",") {
				if n := search.Normalize(w); n != "" {
					exclude[n] = true
				}
			}
		}
		start := time.Now()
		var res *search.Result
		if q.Get("mode") == "words" {
			res, err = index().Search(q.Get("q"), sc, search.Options{
				Exact: q.Get("exact") == "1", Whole: q.Get("whole") == "1", Near: intParam(r, "near", 0), Exclude: exclude,
				Offset: offsetParam(r), Limit: intParam(r, "limit", 30),
			})
		} else { // default: exact letter sequence, inside and across words
			res, err = index().TextSearch(q.Get("q"), sc, offsetParam(r), intParam(r, "limit", 30), exclude)
		}
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, timed(start, res))
	})
	mux.HandleFunc("GET /api/count", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		sc, err := index().ParseScope(q.Get("scope"))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		start := time.Now()
		res, err := index().Count(q.Get("q"), q.Get("script"), q.Get("fold") != "0", sc, q.Get("sort"), offsetParam(r), intParam(r, "limit", 30))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, timed(start, res))
	})
	mux.HandleFunc("GET /api/stats", func(w http.ResponseWriter, r *http.Request) {
		sc, err := index().ParseScope(r.URL.Query().Get("scope"))
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": err.Error()})
			return
		}
		start := time.Now()
		writeJSON(w, 200, timed(start, index().Stats(sc, intParam(r, "top", 40))))
	})
	mux.HandleFunc("GET /api/suggest", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, index().Suggest(r.URL.Query().Get("q"), 8, r.URL.Query().Get("kind") == "root"))
	})

	return cors(etagged(mux))
}

var wordCountsOnce = sync.OnceValue(func() [][]int {
	wc := make([][]int, len(surahs))
	for i, su := range surahs {
		wc[i] = make([]int, su.VersesCount)
	}
	for _, pg := range pages {
		for _, l := range pg.Lines {
			for _, w := range l.Words {
				if w.S >= 1 && w.S <= len(wc) && w.A >= 1 && w.A <= len(wc[w.S-1]) && w.P > wc[w.S-1][w.A-1] {
					wc[w.S-1][w.A-1] = w.P
				}
			}
		}
	}
	return wc
})

func wordCounts() [][]int { return wordCountsOnce() }
