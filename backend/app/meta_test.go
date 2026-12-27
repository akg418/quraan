package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func call(t *testing.T, h http.Handler, method, url, body, token string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, url, strings.NewReader(body))
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestMeta(t *testing.T) {
	t.Setenv("ADMIN_TOKEN", "secret")
	t.Setenv("KV_REST_API_URL", "")
	t.Setenv("UPSTASH_REDIS_REST_URL", "")
	mux := http.NewServeMux()
	meta(mux)

	if w := call(t, mux, "GET", "/api/app/latest", "", ""); w.Code != 200 || !strings.Contains(w.Body.String(), `"version":0`) {
		t.Fatalf("latest before config: %d %s", w.Code, w.Body)
	}
	if w := call(t, mux, "PUT", "/api/admin/config", `{"version":9}`, "wrong"); w.Code != 401 {
		t.Fatalf("bad token: %d", w.Code)
	}
	if w := call(t, mux, "PUT", "/api/admin/config", `{"version":9,"url":"ftp://x"}`, "secret"); w.Code != 400 {
		t.Fatalf("bad url accepted: %d", w.Code)
	}
	if w := call(t, mux, "PUT", "/api/admin/config", `{"version":9,"name":"1.8","message":"حدّث","url":"https://x.test/a.apk"}`, "secret"); w.Code != 200 {
		t.Fatalf("set config: %d %s", w.Code, w.Body)
	}
	var c AppConfig
	json.Unmarshal(call(t, mux, "GET", "/api/app/latest", "", "").Body.Bytes(), &c)
	if c.Version != 9 || c.Message != "حدّث" {
		t.Fatalf("latest: %+v", c)
	}

	for _, p := range []string{
		`{"id":"device-aaaa1","kind":"web"}`, `{"id":"device-aaaa1","kind":"web"}`, `{"id":"device-bbbb2","kind":"web"}`,
		`{"id":"device-cccc3","kind":"app","build":0}`, `{"id":"device-dddd4","kind":"app","build":9}`,
	} {
		if w := call(t, mux, "POST", "/api/ping", p, ""); w.Code != 204 {
			t.Fatalf("ping %s: %d", p, w.Code)
		}
	}
	if w := call(t, mux, "POST", "/api/ping", `{"id":"x","kind":"web"}`, ""); w.Code != 400 {
		t.Fatalf("short id accepted: %d", w.Code)
	}
	if w := call(t, mux, "GET", "/api/download", "", ""); w.Code != 302 || w.Header().Get("Location") != "https://x.test/a.apk" {
		t.Fatalf("download: %d %s", w.Code, w.Header().Get("Location"))
	}
	for u, want := range map[string]string{"https://x.test/": "/quraan.apk", "https://x.test/a.APK?v=2": "https://x.test/a.APK?v=2", "": "/quraan.apk"} {
		if !isAPK(u) && want != "/quraan.apk" || isAPK(u) && want != u {
			t.Fatalf("isAPK(%q) disagrees with %q", u, want)
		}
	}
	call(t, mux, "POST", "/api/download", "", "")

	var s struct {
		Web, App, Downloads map[string]int
		Builds              map[string]int
	}
	json.Unmarshal(call(t, mux, "GET", "/api/admin/stats", "", "secret").Body.Bytes(), &s)
	if s.Web["total"] != 2 || s.Web["today"] != 2 || s.App["month"] != 2 || s.Downloads["total"] != 2 || s.Downloads["today"] != 2 ||
		s.Builds["0"] != 1 || s.Builds["9"] != 1 {
		t.Fatalf("stats: %+v", s)
	}
}

// One address can't fill the statistics: what it sends past perDay is taken quietly and not counted.
func TestOneAddressADay(t *testing.T) {
	t.Setenv("ADMIN_TOKEN", "secret")
	t.Setenv("KV_REST_API_URL", "")
	t.Setenv("UPSTASH_REDIS_REST_URL", "")
	mux := http.NewServeMux()
	meta(mux)
	n := 0
	send := func(ip, url, body string) int {
		r := httptest.NewRequest("POST", url, strings.NewReader(body))
		r.Header.Set("X-Forwarded-For", ip)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w.Code
	}
	ping := func(ip string, build int) int {
		n++
		return send(ip, "/api/ping", fmt.Sprintf(`{"id":"device-%06d","kind":"app","build":%d}`, n, build))
	}
	for range perDay + 50 {
		if c := ping("203.0.113.7", 26); c != 204 {
			t.Fatalf("ping: %d", c)
		}
		send("203.0.113.7", "/api/download", "")
	}
	ping("203.0.113.8", 26) // another address is still counted
	for i := range perDay + 50 {
		ping(fmt.Sprintf("2001:db8:1:2::%x", i+1), 26) // one IPv6 line, a new address each time
	}
	if c := ping("203.0.113.9", maxBuild+1); c != 400 {
		t.Fatalf("a build that is not ours: %d", c)
	}
	var s struct {
		App, Downloads map[string]int
	}
	json.Unmarshal(call(t, mux, "GET", "/api/admin/stats", "", "secret").Body.Bytes(), &s)
	if want := 2*perDay + 1; s.App["today"] != want || s.Downloads["today"] != perDay {
		t.Fatalf("counted %d devices and %d downloads, want %d and %d", s.App["today"], s.Downloads["today"], want, perDay)
	}
}
