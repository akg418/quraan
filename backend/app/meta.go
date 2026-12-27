package app

// Light routes that never load the Quran data: the app's update notice (set from the admin dashboard),
// anonymous usage counts, and the APK download counter. They keep their state in Upstash Redis
// (the Vercel Marketplace integration sets KV_REST_API_URL / KV_REST_API_TOKEN); without it, in memory.

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	_ "time/tzdata" // Africa/Cairo on hosts without a zoneinfo database
)

// AppConfig is what the dashboard publishes: the newest Android build and the notice shown to older ones.
type AppConfig struct {
	Version int    `json:"version"` // newest versionCode; 0 = no notice
	Name    string `json:"name"`    // shown to people, e.g. "1.8"
	Message string `json:"message"`
	URL     string `json:"url"` // where to get it; empty = the site's /quraan.apk
}

const (
	keyConfig = "app:config"
	dayTTL    = 400 * 24 * 3600 // daily keys are kept a bit over a year
	perDay    = 100             // counted from one address in a day (a phone company or a school shares one among many)
	maxBuild  = 1000            // a versionCode above it is not ours (26 in December 2026)
)

var (
	idRe  = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)
	cairo = func() *time.Location {
		if l, err := time.LoadLocation("Africa/Cairo"); err == nil {
			return l
		}
		return time.UTC
	}()
)

func day(t time.Time) string { return t.In(cairo).Format("2006-01-02") }

// lastDays returns the keys prefix+date for the n days ending today.
func lastDays(prefix string, n int, now time.Time) []any {
	out := make([]any, n)
	for i := range n {
		out[i] = prefix + day(now.AddDate(0, 0, -i))
	}
	return out
}

// addressOf is who a request came from. Vercel writes X-Forwarded-For itself, so it can't be made up there. An IPv6
// line has a whole /64 to itself: it counts as one address.
func addressOf(r *http.Request) string {
	ip := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-For"), ",")[0])
	if ip == "" {
		ip, _, _ = net.SplitHostPort(r.RemoteAddr)
	}
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return ""
	}
	if a = a.Unmap().WithZone(""); a.Is6() {
		p, _ := a.Prefix(64)
		return p.String()
	}
	return a.String()
}

// dailyLimit answers whether one address may do a thing (what) once more today, up to limit times. The address itself is
// not kept: only a keyed hash of it with the date, for two days.
func dailyLimit(st store, key []byte) func(what string, r *http.Request, limit int) (bool, error) {
	return func(what string, r *http.Request, limit int) (bool, error) {
		h := hmac.New(sha256.New, key)
		io.WriteString(h, day(time.Now())+" "+addressOf(r)) //nolint:errcheck // a hash never fails
		k := "ip:" + what + ":" + hex.EncodeToString(h.Sum(nil)[:12])
		res, err := st.do([]any{"INCR", k}, []any{"EXPIRE", k, 2 * 24 * 3600})
		if err != nil {
			return false, err
		}
		return toInt(res[0]) <= limit, nil
	}
}

func meta(mux *http.ServeMux) {
	st := newStore()
	admin := os.Getenv("ADMIN_TOKEN")

	contest(mux, st)
	may := dailyLimit(st, []byte(admin+os.Getenv("KV_REST_API_TOKEN")+os.Getenv("UPSTASH_REDIS_REST_TOKEN")))
	// The counts are open to anyone, so one address adds perDay to each of them a day and no more.
	mayCount := func(what string, r *http.Request) (bool, error) { return may(what, r, perDay) }
	reportRoute(mux, st, may, mailbox.send)

	mux.HandleFunc("GET /api/app/latest", func(w http.ResponseWriter, r *http.Request) {
		c, err := loadConfig(st)
		if err != nil {
			c = AppConfig{} // no notice rather than an error page
		}
		w.Header().Set("Cache-Control", "public, max-age=0, s-maxage=60")
		writeJSON(w, 200, c)
	})

	// one ping per device per day (the client keeps the date): unique visitors and app users
	mux.HandleFunc("POST /api/ping", func(w http.ResponseWriter, r *http.Request) {
		var p struct {
			ID    string `json:"id"`
			Kind  string `json:"kind"`
			Build int    `json:"build"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 512)).Decode(&p) != nil || !idRe.MatchString(p.ID) ||
			(p.Kind != "web" && p.Kind != "app") || p.Build < 0 || p.Build > maxBuild {
			http.Error(w, "bad ping", 400)
			return
		}
		ok, err := mayCount("ping", r)
		if err != nil {
			http.Error(w, "store", 503)
			return
		}
		if !ok {
			w.WriteHeader(204) // not counted; the page has no use for knowing
			return
		}
		d := day(time.Now())
		cmds := [][]any{
			{"PFADD", p.Kind + ":all", p.ID},
			{"PFADD", p.Kind + ":d:" + d, p.ID},
			{"EXPIRE", p.Kind + ":d:" + d, dayTTL},
		}
		if p.Kind == "app" {
			b := strconv.Itoa(p.Build)
			cmds = append(cmds, []any{"SADD", "app:builds", b},
				[]any{"PFADD", "app:b:" + b + ":d:" + d, p.ID}, []any{"EXPIRE", "app:b:" + b + ":d:" + d, dayTTL})
		}
		if _, err := st.do(cmds...); err != nil {
			http.Error(w, "store", 503)
			return
		}
		w.WriteHeader(204)
	})

	countDownload := func(r *http.Request) {
		if ok, err := mayCount("dl", r); err != nil || !ok {
			return
		}
		d := day(time.Now())
		st.do([]any{"INCR", "dl:all"}, []any{"INCR", "dl:d:" + d}, []any{"EXPIRE", "dl:d:" + d, dayTTL}) //nolint:errcheck // counting must not block the download
	}
	// the site's "download the app" button: count, then hand over the APK
	mux.HandleFunc("GET /api/download", func(w http.ResponseWriter, r *http.Request) {
		countDownload(r)
		to := "/quraan.apk"
		// the dashboard's link may be a page (the update notice's "read more"); only an APK replaces the file
		if c, err := loadConfig(st); err == nil && isAPK(c.URL) {
			to = c.URL
		}
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, to, http.StatusFound)
	})
	// the in-app update button opens the APK elsewhere; it only reports the download
	mux.HandleFunc("POST /api/download", func(w http.ResponseWriter, r *http.Request) {
		countDownload(r)
		w.WriteHeader(204)
	})

	authed := func(w http.ResponseWriter, r *http.Request) bool {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if admin == "" {
			http.Error(w, "ADMIN_TOKEN is not set on the server", 503)
			return false
		}
		if subtle.ConstantTimeCompare([]byte(got), []byte(admin)) != 1 {
			http.Error(w, "wrong token", 401)
			return false
		}
		w.Header().Set("Cache-Control", "no-store")
		return true
	}

	mux.HandleFunc("GET /api/admin/stats", func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r) {
			return
		}
		now := time.Now()
		pf := func(keys ...any) []any { return append([]any{"PFCOUNT"}, keys...) }
		res, err := st.do(
			pf("web:all"), pf("web:d:"+day(now)), pf(lastDays("web:d:", 7, now)...), pf(lastDays("web:d:", 30, now)...),
			pf("app:all"), pf("app:d:"+day(now)), pf(lastDays("app:d:", 7, now)...), pf(lastDays("app:d:", 30, now)...),
			[]any{"GET", "dl:all"}, append([]any{"MGET"}, lastDays("dl:d:", 30, now)...),
			[]any{"SMEMBERS", "app:builds"},
		)
		if err != nil {
			http.Error(w, err.Error(), 503)
			return
		}
		dl30 := toInts(res[9])
		builds := map[string]int{}
		if bs := toStrings(res[10]); len(bs) > 0 {
			cmds := make([][]any, len(bs))
			for i, b := range bs {
				cmds[i] = pf(lastDays("app:b:"+b+":d:", 30, now)...)
			}
			if br, err := st.do(cmds...); err == nil {
				for i, b := range bs {
					builds[b] = toInt(br[i])
				}
			}
		}
		writeJSON(w, 200, map[string]any{
			"store":     st.name(),
			"web":       map[string]int{"total": toInt(res[0]), "today": toInt(res[1]), "week": toInt(res[2]), "month": toInt(res[3])},
			"app":       map[string]int{"total": toInt(res[4]), "today": toInt(res[5]), "week": toInt(res[6]), "month": toInt(res[7])},
			"downloads": map[string]int{"total": toInt(res[8]), "today": dl30[0], "week": sum(dl30[:7]), "month": sum(dl30)},
			"builds":    builds, // app users in the last 30 days by versionCode ("0" = 1.7 or older)
		})
	})

	mux.HandleFunc("GET /api/admin/config", func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r) {
			return
		}
		c, err := loadConfig(st)
		if err != nil {
			http.Error(w, err.Error(), 503)
			return
		}
		writeJSON(w, 200, c)
	})

	mux.HandleFunc("PUT /api/admin/config", func(w http.ResponseWriter, r *http.Request) {
		if !authed(w, r) {
			return
		}
		var c AppConfig
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&c); err != nil {
			http.Error(w, "bad json", 400)
			return
		}
		c.Name, c.Message, c.URL = strings.TrimSpace(c.Name), strings.TrimSpace(c.Message), strings.TrimSpace(c.URL)
		if err := c.valid(); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		b, _ := json.Marshal(c)
		if _, err := st.do([]any{"SET", keyConfig, string(b)}); err != nil {
			http.Error(w, err.Error(), 503)
			return
		}
		writeJSON(w, 200, c)
	})
}

func (c AppConfig) valid() error {
	switch {
	case c.Version < 0 || c.Version > 1_000_000:
		return errors.New("version must be a versionCode (0 turns the notice off)")
	case len([]rune(c.Name)) > 20:
		return errors.New("name: 20 characters at most")
	case len([]rune(c.Message)) > 600:
		return errors.New("message: 600 characters at most")
	case len(c.URL) > 500 || (c.URL != "" && !strings.HasPrefix(c.URL, "https://") && !strings.HasPrefix(c.URL, "/")):
		return errors.New("url must start with https:// or /")
	}
	return nil
}

func loadConfig(st store) (AppConfig, error) {
	var c AppConfig
	res, err := st.do([]any{"GET", keyConfig})
	if err != nil {
		return c, err
	}
	if s, ok := res[0].(string); ok && s != "" {
		err = json.Unmarshal([]byte(s), &c)
	}
	return c, err
}

// ---------- store ----------

type store interface {
	do(cmds ...[]any) ([]any, error) // a pipeline: one result per command
	name() string
}

func newStore() store {
	url, tok := os.Getenv("KV_REST_API_URL"), os.Getenv("KV_REST_API_TOKEN")
	if url == "" {
		url, tok = os.Getenv("UPSTASH_REDIS_REST_URL"), os.Getenv("UPSTASH_REDIS_REST_TOKEN")
	}
	if url != "" && tok != "" {
		return &upstash{url: strings.TrimRight(url, "/"), token: tok, c: &http.Client{Timeout: 5 * time.Second}}
	}
	return newMemStore()
}

// upstash talks to Upstash Redis over its REST pipeline endpoint.
type upstash struct {
	url, token string
	c          *http.Client
}

func (u *upstash) name() string { return "redis" }

func (u *upstash) do(cmds ...[]any) ([]any, error) {
	args := make([][]string, len(cmds))
	for i, c := range cmds {
		for _, a := range c {
			args[i] = append(args[i], fmt.Sprint(a))
		}
	}
	body, _ := json.Marshal(args)
	req, _ := http.NewRequest("POST", u.url+"/pipeline", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+u.token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := u.c.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("redis: %s", resp.Status)
	}
	var out []struct {
		Result any    `json:"result"`
		Error  string `json:"error"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || len(out) != len(cmds) {
		return nil, errors.New("redis: bad reply")
	}
	res := make([]any, len(out))
	for i, o := range out {
		if o.Error != "" {
			return nil, errors.New("redis: " + o.Error)
		}
		res[i] = o.Result
	}
	return res, nil
}

// memStore runs the same commands in memory (local runs, and the app's offline API): exact sets stand in
// for HyperLogLogs, and nothing outlives the process.
type memStore struct {
	mu   sync.Mutex
	strs map[string]string
	sets map[string]map[string]bool
	ends map[string]time.Time // when a key goes
}

func newMemStore() *memStore {
	return &memStore{strs: map[string]string{}, sets: map[string]map[string]bool{}, ends: map[string]time.Time{}}
}

func (m *memStore) name() string { return "memory" }

func (m *memStore) do(cmds ...[]any) ([]any, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	for k, t := range m.ends {
		if now.After(t) {
			m.drop(k)
		}
	}
	res := make([]any, len(cmds))
	for i, c := range cmds {
		a := make([]string, len(c))
		for j, v := range c {
			a[j] = fmt.Sprint(v)
		}
		switch a[0] {
		case "GET":
			if v, ok := m.strs[a[1]]; ok {
				res[i] = v
			}
		case "SET":
			nx, ttl := false, 0
			for j := 3; j < len(a); j++ {
				if a[j] == "NX" {
					nx = true
				} else if a[j] == "EX" && j+1 < len(a) {
					ttl, _ = strconv.Atoi(a[j+1])
				}
			}
			if _, had := m.strs[a[1]]; had && nx {
				continue
			}
			m.put(a[1], a[2], ttl)
			res[i] = "OK"
		case "DEL":
			m.drop(a[1])
			res[i] = float64(1)
		case "EVAL": // one of our own scripts, with one key: EVAL script 1 key args...
			f, ok := scripts[a[1]]
			if !ok {
				return nil, errors.New("memStore: unknown script")
			}
			res[i] = float64(f(m, a[3], a[4:]))
		case "MGET":
			out := make([]any, len(a)-1)
			for j, k := range a[1:] {
				if v, ok := m.strs[k]; ok {
					out[j] = v
				}
			}
			res[i] = out
		case "INCR":
			n, _ := strconv.Atoi(m.strs[a[1]])
			m.strs[a[1]] = strconv.Itoa(n + 1)
			res[i] = float64(n + 1)
		case "PFADD", "SADD":
			s := m.sets[a[1]]
			if s == nil {
				s = map[string]bool{}
				m.sets[a[1]] = s
			}
			for _, v := range a[2:] {
				s[v] = true
			}
			res[i] = float64(1)
		case "PFCOUNT":
			u := map[string]bool{}
			for _, k := range a[1:] {
				for v := range m.sets[k] {
					u[v] = true
				}
			}
			res[i] = float64(len(u))
		case "SMEMBERS":
			out := []any{}
			for v := range m.sets[a[1]] {
				out = append(out, v)
			}
			res[i] = out
		case "SREM":
			for _, v := range a[2:] {
				delete(m.sets[a[1]], v)
			}
			res[i] = float64(1)
		case "EXPIRE":
			ttl, _ := strconv.Atoi(a[2])
			m.ends[a[1]] = now.Add(time.Duration(ttl) * time.Second)
			res[i] = float64(1)
		default:
			return nil, errors.New("memStore: unsupported " + a[0])
		}
	}
	return res, nil
}

func (m *memStore) drop(k string) { delete(m.strs, k); delete(m.sets, k); delete(m.ends, k) }

// put sets a key as Redis does: what was left of its time is forgotten. ttl 0: it stays
func (m *memStore) put(k, v string, ttl int) {
	m.strs[k] = v
	delete(m.ends, k)
	if ttl > 0 {
		m.ends[k] = time.Now().Add(time.Duration(ttl) * time.Second)
	}
}

// ---------- reply helpers (Upstash returns numbers as JSON numbers and GET values as strings) ----------

func toInt(v any) int {
	switch x := v.(type) {
	case float64:
		return int(x)
	case string:
		n, _ := strconv.Atoi(x)
		return n
	}
	return 0
}

func toInts(v any) []int {
	xs, _ := v.([]any)
	out := make([]int, 30)
	for i := range min(len(xs), 30) {
		out[i] = toInt(xs[i])
	}
	return out
}

func toStrings(v any) []string {
	xs, _ := v.([]any)
	out := make([]string, 0, len(xs))
	for _, x := range xs {
		out = append(out, fmt.Sprint(x))
	}
	return out
}

func sum(xs []int) int {
	t := 0
	for _, x := range xs {
		t += x
	}
	return t
}

func isAPK(u string) bool {
	p, err := url.Parse(u)
	return err == nil && strings.HasSuffix(strings.ToLower(p.Path), ".apk")
}
