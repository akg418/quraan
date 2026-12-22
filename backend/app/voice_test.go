package app

import (
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"testing"
)

// what the speech model writes (its marks, slips and opening formulas included) must lead to the right verse
func TestVoiceFind(t *testing.T) {
	for _, c := range []struct {
		q       string
		s, a, p int
	}{
		{"قُلْ أَعُوذُ بِرَبِّ ٱلنَّاسِ مَلِكِ ٱلنَّاسِ", 114, 1, 1},
		{"أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم تبارك الذي بيده الملك", 67, 1, 1},
		{"يوم يشر المره من اخير وامه وابيه", 80, 34, 1}, // misheard letters
		{"ٱلَّذِى هُمْ فِيهِ مُخْتَلِفُونَ كَلَّا سَيَعْلَمُونَ", 78, 3, 1},
		{"وَمِنَ ٱلَّيْلِ فَتَهَجَّدْ بِهِۦ نَافِلَةًۭ", 17, 79, 1},
		// folded outputs emitted from HisnLabs Tajweed v2 phonetic script (hamzat wasl & silent letters omitted in speech)
		{"قلهولاهاحدالهصمد", 112, 1, 1},
		{"ولذينيومنونبماانزلاليك", 2, 4, 1},
		{"صراطلذينانعمتعليهمغيرلمغضوبعليهم", 1, 7, 1},
	} {
		w := httptest.NewRecorder()
		Handler().ServeHTTP(w, httptest.NewRequest("GET", "/api/voice/find?q="+url.QueryEscape(c.q), nil))
		var d struct{ Hits []voiceHit }
		if err := json.Unmarshal(w.Body.Bytes(), &d); err != nil || len(d.Hits) == 0 {
			t.Fatalf("%s: no hits (%v)", c.q, err)
		}
		if h := d.Hits[0]; h.S != c.s || h.A != c.a || h.P != c.p {
			t.Errorf("%s: got %d:%d word %d, want %d:%d word %d", c.q, h.S, h.A, h.P, c.s, c.a, c.p)
		}
	}
	// the basmala alone opens every surah: no guess
	w := httptest.NewRecorder()
	Handler().ServeHTTP(w, httptest.NewRequest("GET", "/api/voice/find?q="+url.QueryEscape("بسم الله الرحمن الرحيم"), nil))
	if got := w.Body.String(); got[:10] != `{"hits":[]` {
		t.Errorf("basmala alone: %s", got)
	}
}

func TestFold(t *testing.T) {
	for in, want := range map[string]string{"ٱلصَّلَوٰةَ": "الصلاه", "هُدًۭى": "هدي", "ٱلرَّحْمَـٰنِ": "الرحمان", "ءَامَنُوا۟": "امنوا", "شَىْءٍۢ": "شي"} {
		if got := fold(in); got != want {
			t.Errorf("fold(%s) = %s, want %s", in, got, want)
		}
	}
}
