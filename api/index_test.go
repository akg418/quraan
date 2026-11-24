package handler

import (
	"net/http/httptest"
	"strings"
	"testing"
)

// The Vercel rewrite delivers /api/index?__path=<route>&<original query>; the handler must serve <route>.
func TestRewrittenPaths(t *testing.T) {
	for _, c := range []struct{ url, want string }{
		{"/api/index?__path=health", `"ok":true`},
		{"/api/index?__path=pages/2", `"number":2`},
		{"/api/index?__path=search&q=%D9%85%D9%88%D8%B3%D9%89&limit=0", `"occurrences":136`},
		{"/api/pages/3", `"number":3`}, // original URL kept by the platform
	} {
		w := httptest.NewRecorder()
		Handler(w, httptest.NewRequest("GET", c.url, nil))
		if w.Code != 200 || !strings.Contains(w.Body.String(), c.want) {
			t.Fatalf("%s → %d %.120s", c.url, w.Code, w.Body.String())
		}
	}
}
