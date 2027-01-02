package app

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// the words of a verse's readings: [first word, how many, the word, its faces]
type readingRow struct {
	pos, n int
	word   string
	faces  []json.RawMessage
}

func (r *readingRow) UnmarshalJSON(b []byte) error {
	return json.Unmarshal(b, &[]any{&r.pos, &r.n, &r.word, &r.faces})
}

func rowsOf(t *testing.T, k string) []readingRow {
	t.Helper()
	var rows []readingRow
	if err := json.Unmarshal(qiraatData.V[k].W, &rows); err != nil {
		t.Fatalf("%s: %v", k, err)
	}
	return rows
}

func loadQiraat(t *testing.T) {
	t.Helper()
	r := httptest.NewRecorder()
	Handler().ServeHTTP(r, httptest.NewRequest("GET", "/api/qiraat/1", nil))
	if r.Code != 200 {
		t.Fatalf("page 1: %d", r.Code)
	}
}

// Every note is on a word, every word it is on is in its verse, and every reference ends at a word that has that note,
// written the same, with the same faces and the same readers.
func TestTawjihTies(t *testing.T) {
	loadQiraat(t)
	words := map[string]int{}
	for _, v := range verses() {
		words[fmt.Sprintf("%d:%d", v.S, v.A)] = len(v.U)
	}
	used := make([]bool, len(qiraatData.Easy))
	table, refs := 0, 0
	for k, v := range qiraatData.V {
		rows := rowsOf(t, k)
		if len(v.E) != len(v.EM) {
			t.Fatalf("%s: %d notes, %d lists of words", k, len(v.E), len(v.EM))
		}
		noted := map[int]bool{}
		for i, n := range v.E {
			if n < 0 || n >= len(used) || len(v.EM[i]) == 0 {
				t.Fatalf("%s: note %d is out of the list or on no word", k, n)
			}
			used[n] = true
			for _, w := range v.EM[i] {
				if w < 0 || w >= len(rows) {
					t.Fatalf("%s: note %d is on word %d of %d", k, n, w, len(rows))
				}
				noted[w] = true
			}
		}
		for i, r := range rows {
			if len(r.faces) > 0 {
				table++
			} else if !noted[i] || r.pos < 1 || r.pos+r.n-1 > words[k] {
				t.Errorf("%s «%s»: no readings and no note, or not in the verse", k, r.word)
			}
		}
		for i, to := range v.R {
			refs++
			w, _ := strconv.Atoi(i)
			var s, a, p int
			if _, err := fmt.Sscanf(to.At, "%d:%d:%d", &s, &a, &p); err != nil || noted[w] || len(to.Notes) == 0 {
				t.Fatalf("%s word %s: bad reference %v", k, i, to)
			}
			there := fmt.Sprintf("%d:%d", s, a)
			at := slices.IndexFunc(rowsOf(t, there), func(r readingRow) bool {
				return r.pos == p && plain(r.word) == plain(rows[w].word) && sameFaces(r.faces, rows[w].faces)
			})
			if at < 0 {
				t.Errorf("%s «%s»: not the same word at %s", k, rows[w].word, to.At)
				continue
			}
			for _, n := range to.Notes {
				if e := slices.Index(qiraatData.V[there].E, n); e < 0 || !slices.Contains(qiraatData.V[there].EM[e], at) {
					t.Errorf("%s «%s»: note %d is not on the word at %s", k, rows[w].word, n, to.At)
				}
			}
		}
	}
	if i := slices.Index(used, false); i >= 0 {
		t.Errorf("note %d is on no verse: %.80s", i, qiraatData.Easy[i])
	}
	if len(used) != 1743 || table != 5739 || refs != 91 {
		t.Errorf("%d notes, %d rows, %d references; want 1743, 5739, 91", len(used), table, refs)
	}
}

var pauses = regexp.MustCompile(`[\x{06D6}-\x{06ED}\x{0640}]`)

func plain(s string) string {
	return strings.Trim(strings.Join(strings.Fields(pauses.ReplaceAllString(s, "")), " "), " .")
}

func sameFaces(a, b []json.RawMessage) bool {
	set := func(faces []json.RawMessage) []string {
		var out []string
		for _, f := range faces {
			var text string
			var by []int
			if json.Unmarshal(f, &[]any{&text, &by}) != nil {
				return nil
			}
			slices.Sort(by)
			out = append(out, fmt.Sprint(plain(text), by))
		}
		slices.Sort(out)
		return out
	}
	return slices.Equal(set(a), set(b))
}

// The texts are whole: tags closed, brackets closed, two vowels on no letter, nothing the page cannot show.
func TestTawjihTexts(t *testing.T) {
	loadQiraat(t)
	tags := regexp.MustCompile(`<[^>]*>`)
	twice := regexp.MustCompile(`[\x{064B}-\x{0650}\x{0652}]{2}`)
	alone := regexp.MustCompile(`(^|[^\x{0621}-\x{065F}\x{0670}\x{0671}\x{06D6}-\x{06ED}])[\x{064B}-\x{0652}]`)
	odd := regexp.MustCompile(`[\x{E000}-\x{F8FF}\x{FFFD}\x{200B}-\x{200F}\x{202A}-\x{202E}]`)
	// al-Kisai by his first name, written as the preposition
	ali := regexp.MustCompile(`(حمزة|عمرو|نافع|كثير|حفص|شعبة|عامر) وعلى( |$)`)
	// names that no reader has: slips of print for ابن عامر, أبو عمرو, أبو جعفر and خلف
	nobody := regexp.MustCompile(`ابن عاصم|أبو عامر|أبو عمر |(كثير|شعبة|عمرو) و?(عمرو|جعفر) |وحلف `)
	headed := 0
	for i, h := range qiraatData.Easy {
		if m := nobody.FindString(h); m != "" {
			t.Errorf("note %d names a reader there is not: %q", i, m)
		}
		if strings.HasPrefix(h, `<p class="tafsir-w">الكلمة في المصحف: `) {
			headed++
			if strings.Count(h, "<p") < 2 {
				t.Errorf("note %d has a heading and nothing under it", i)
			}
		}
		if ali.MatchString(h) {
			t.Errorf("note %d: %s", i, ali.FindString(h))
		}
		text := tags.ReplaceAllString(h, "")
		if strings.TrimSpace(text) == "" || odd.MatchString(text) {
			t.Errorf("note %d is empty or has a character no font shows: %.80s", i, text)
		}
		if twice.MatchString(text) {
			t.Errorf("note %d has two vowels on one letter: %s", i, twice.FindString(text))
		}
		if alone.MatchString(text) {
			t.Errorf("note %d has a vowel on no letter: %s", i, alone.FindString(text))
		}
		for _, tag := range []string{"p", "span"} {
			if strings.Count(h, "<"+tag) != strings.Count(h, "</"+tag+">") {
				t.Errorf("note %d: <%s> is left open", i, tag)
			}
		}
		if strings.Count(text, "(") != strings.Count(text, ")") || strings.Count(text, "﴿") != strings.Count(text, "﴾") {
			t.Errorf("note %d: a bracket is left open: %.80s", i, text)
		}
	}
	if headed != 1365 {
		t.Errorf("%d notes open with the mushaf's word, want 1365", headed)
	}
}

// A page brings the text of every note it names, those of its references with them, in both layouts.
func TestPageQiraat(t *testing.T) {
	h := Handler()
	for _, m := range []string{"", "?m=v2"} {
		for n := 1; n <= 604; n++ {
			r := httptest.NewRecorder()
			h.ServeHTTP(r, httptest.NewRequest("GET", fmt.Sprintf("/api/qiraat/%d%s", n, m), nil))
			var page struct {
				Easy map[string]string `json:"easy"`
				V    map[string]struct {
					E []int               `json:"e"`
					R map[string]tawjihAt `json:"r"`
				} `json:"v"`
			}
			if err := json.Unmarshal(r.Body.Bytes(), &page); r.Code != 200 || err != nil {
				t.Fatalf("page %d%s: %d %v", n, m, r.Code, err)
			}
			for k, v := range page.V {
				need := v.E
				for _, to := range v.R {
					need = append(need, to.Notes...)
				}
				for _, i := range need {
					if page.Easy[strconv.Itoa(i)] == "" {
						t.Errorf("page %d%s, %s: note %d has no text", n, m, k, i)
					}
				}
			}
		}
	}
}

func TestReaders(t *testing.T) {
	r := httptest.NewRecorder()
	Handler().ServeHTTP(r, httptest.NewRequest("GET", "/api/qiraat/readers", nil))
	var page struct {
		Title    string
		Sections []struct{ Title, HTML string }
	}
	if err := json.Unmarshal(r.Body.Bytes(), &page); r.Code != 200 || err != nil || page.Title == "" || len(page.Sections) != 12 {
		t.Fatalf("%d %v %q, %d sections", r.Code, err, page.Title, len(page.Sections))
	}
}

// Of a reading across two verses, the word that ends the first has the text alone: the reciter stops on it. The one that opens
// the second plays its own verse where its own part of the reading is heard there (qiraat-wasl.mjs).
func TestJoinedReadings(t *testing.T) {
	loadQiraat(t)
	type word struct {
		pos, n int
		text   string
		files  []string
	}
	words := func(at string) (out []word) {
		var raw [][]json.RawMessage
		if v := qiraatData.V[at].W; len(v) > 0 && json.Unmarshal(v, &raw) != nil {
			t.Fatal(at)
		}
		for _, w := range raw {
			var x word
			var faces [][]any
			if json.Unmarshal(w[0], &x.pos) != nil || json.Unmarshal(w[1], &x.n) != nil || json.Unmarshal(w[2], &x.text) != nil || json.Unmarshal(w[3], &faces) != nil {
				t.Fatal(at)
			}
			for _, f := range faces {
				if len(f) > 2 {
					x.files = append(x.files, f[2].(string))
				}
			}
			out = append(out, x)
		}
		return out
	}

	both := 0
	for at := range qiraatData.V {
		var s, a int
		fmt.Sscanf(at, "%d:%d", &s, &a)
		next := words(fmt.Sprintf("%d:%d", s, a+1))
		for _, w := range words(at) {
			for _, x := range next {
				if x.text == w.text && x.pos == 1 && w.pos > 1 && len(strings.Fields(w.text)) > w.n {
					both++
					if len(w.files) > 0 {
						t.Errorf("%s %s: the verse ends on it, and it plays %v", at, w.text, w.files)
					}
				}
			}
		}
	}
	if both < 13 {
		t.Errorf("only %d readings written at both verses", both)
	}

	for _, c := range []struct{ at, text, want string }{
		{"1:3", "الرَّحِيمِ مَالِكِ", ""},
		{"1:4", "الرَّحِيمِ مَالِكِ", "288/001004.mp3 272/001003.mp3 277/001004.mp3"},
		{"19:1", "كهيعص ذِكْرُ", ""},
		{"19:2", "كهيعص ذِكْرُ", "283/019001.mp3 270/019001.mp3 261/019001.mp3 257/019001.mp3"}, // both verses are one in these mushafs
		{"42:11", "الْبَصِيرُ لَهُ", ""},
		{"42:12", "الْبَصِيرُ لَهُ", ""},
		{"2:286", "الْمَصِيرُ لاَ", ""}, // nothing but the joining differs
		{"81:24", "الْغَيْبِ بِضَنِينٍ وَمَا", ""},
	} {
		found := false
		for _, w := range words(c.at) {
			if w.text == c.text {
				found = true
				if got := strings.Join(w.files, " "); got != c.want {
					t.Errorf("%s: %q, want %q", c.at, got, c.want)
				}
			}
		}
		if !found {
			t.Errorf("%s: no %s", c.at, c.text)
		}
	}
}

// The mushafs of the Kufan count number their files as ours: a word plays its own verse in them, never the one beside it.
func TestAudioOfItsVerse(t *testing.T) {
	loadQiraat(t)
	kufi := map[string]bool{"عاصم": true, "حمزة": true, "الكسائي": true, "خلف": true}
	checked := 0
	for at, v := range qiraatData.V {
		var s, a int
		fmt.Sscanf(at, "%d:%d", &s, &a)
		var words [][]json.RawMessage
		if len(v.W) > 0 && json.Unmarshal(v.W, &words) != nil {
			t.Fatal(at)
		}
		for _, w := range words {
			var faces [][]any
			if json.Unmarshal(w[3], &faces) != nil {
				t.Fatal(at)
			}
			for _, f := range faces {
				if len(f) < 4 || !kufi[qiraatData.Rawis[int(f[3].(float64))][1]] {
					continue
				}
				checked++
				if file := f[2].(string); !strings.HasSuffix(file, fmt.Sprintf("%03d%03d.mp3", s, a)) {
					t.Errorf("%s %s plays %s", at, w[2], file)
				}
			}
		}
	}
	if checked < 6000 {
		t.Errorf("only %d recordings checked", checked)
	}
}

// The other counts divide some verses elsewhere: their files were listened to, and these stood a verse off.
func TestAudioMended(t *testing.T) {
	loadQiraat(t)
	for at, want := range map[string][2]string{
		"11:78":  {"286/011077.mp3", "286/011076.mp3"},
		"11:123": {"257/011122.mp3", "257/011121.mp3"},
		"67:18":  {"272/067018.mp3", "272/067019.mp3"},
		"73:6":   {"257/073006.mp3", "257/073005.mp3"},
	} {
		words := string(qiraatData.V[at].W)
		if !strings.Contains(words, want[0]) || strings.Contains(words, want[1]) {
			t.Errorf("%s: want %s and not %s", at, want[0], want[1])
		}
	}
}
