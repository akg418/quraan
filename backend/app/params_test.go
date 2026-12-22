package app

import (
	"net/http/httptest"
	"testing"
)

// numbers out of range in a URL must get an answer, not crash the request
func TestOddNumbers(t *testing.T) {
	for _, u := range []string{
		"/api/search?q=%D9%85%D9%88%D8%B3%D9%89&offset=-1",
		"/api/search?q=%D9%85%D9%88%D8%B3%D9%89&mode=words&offset=-9223372036854775808",
		"/api/search?q=%D9%85%D9%88%D8%B3%D9%89&offset=999999&limit=-5",
		"/api/count?q=%D9%85&offset=-1",
		"/api/stats?top=0",
		"/api/stats?top=-1&scope=page:900",
		"/api/similar?top=-1&scope=surah:1",
	} {
		w := httptest.NewRecorder()
		Handler().ServeHTTP(w, httptest.NewRequest("GET", u, nil))
		if w.Code != 200 {
			t.Errorf("%s: %d %.80s", u, w.Code, w.Body)
		}
	}
}
