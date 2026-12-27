package app

// The recitation contest: people take a name for as long as they are here, open rooms (public, or with a password) and
// recite against each other, by turns or all at once. Speech is judged on each one's own device; the server keeps the
// room: who is in it, the questions, the clock and the score.
//
// A room is one JSON value in the store, changed only by compare-and-set, so any instance of the server may answer. No
// process waits for the clock: whoever asks for the room next finds what is overdue and settles it.

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	mrand "math/rand/v2"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	nameTTL   = 90      // seconds a name is kept for someone not heard from
	reloadTTL = 15      // and after the page was closed: it may only be reloading
	roomTTL   = 15 * 60 // an abandoned room
	seenEvery = 10_000  // ms between two notes that a player is still here
	awayLobby = 60_000  // ms unheard from before a player is out of the lobby
	awayPlay  = 35_000  // and before their turns are passed over
	countIn   = 4_000   // ms before the first question, and between two turns
	late      = 3_000   // ms an answer may take to arrive
	maxAsk    = 80      // questions when all recite at once
	ctRooms   = "ct:rooms"
)

type ctSeg struct {
	Kind string `json:"kind"`
	S    int    `json:"s,omitempty"`
	From int    `json:"from"`
	To   int    `json:"to"`
}
type ctRules struct {
	Mode    string  `json:"mode"`    // turns: one after another. together: all at once
	Secs    int     `json:"secs"`    // of a turn, or of the whole
	Rounds  int     `json:"rounds"`  // turns each
	Ahead   int     `json:"ahead"`   // verses to recite after the one shown
	Opening bool    `json:"opening"` // only the first words of each
	Segs    []ctSeg `json:"segs"`
}
type ctPlayer struct {
	Name  string `json:"name"`
	Tok   string `json:"tok"` // hash of their token
	Seen  int64  `json:"seen"`
	Ready bool   `json:"ready"`
	Gone  bool   `json:"gone,omitempty"`
}
type ctAsk struct {
	G  int `json:"g"`  // the verse shown, counted from 0 through the mushaf
	To int `json:"to"` // the last to recite
}
type ctSlip struct {
	S int `json:"s"`
	A int `json:"a"`
	P int `json:"p"`
}
type ctAnswer struct {
	By    int      `json:"by"`
	N     int      `json:"n"`
	R     string   `json:"r"` // right, skip (they said they don't know), time
	Ms    int      `json:"ms"`
	Slips []ctSlip `json:"slips,omitempty"`
	Pts   int      `json:"pts"`
}
type ctRoom struct {
	V       int        `json:"v"`
	ID      string     `json:"id"`
	Pass    string     `json:"pass,omitempty"`
	Max     int        `json:"max"`
	Rules   ctRules    `json:"rules"`
	Phase   string     `json:"phase"` // lobby, play, done
	Host    int        `json:"host"`
	Players []ctPlayer `json:"players"`
	Asks    []ctAsk    `json:"asks,omitempty"`
	Turn    int        `json:"turn"`
	Start   int64      `json:"start"` // of the turn, or of the whole
	Answers []ctAnswer `json:"answers,omitempty"`
}

type ctError struct {
	status int
	msg    string
}

func (e *ctError) Error() string          { return e.msg }
func ctFail(status int, msg string) error { return &ctError{status, msg} }

var (
	errNoRoom   = ctFail(404, "هذه الغرفة لم تعد موجودة")
	errNotIn    = ctFail(403, "لست في هذه الغرفة")
	errBad      = ctFail(400, "طلب غير صحيح")
	errNoName   = ctFail(401, "اختر اسمك أولًا")
	errHostOnly = ctFail(403, "هذا لصاحب الغرفة")
)

// ---------- the store's scripts, each with what it does in memory ----------

const (
	// keep a name for its holder, taking it again if it had lapsed: 1, or 0 when someone else has it
	luaHold = `local v=redis.call('GET',KEYS[1]) if v and v~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2]) return 1`
	// let a name go after so many seconds, if it is theirs
	luaFree = `if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('EXPIRE',KEYS[1],ARGV[2]) return 1`
	// change a room only if it is still at the version read ("" : there is none)
	luaSwap = `local v=redis.call('GET',KEYS[1]) or '' if (string.match(v,'^%d+') or '')~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) return 1`
)

var scripts = map[string]func(m *memStore, key string, args []string) int{
	luaHold: func(m *memStore, k string, a []string) int {
		if v, ok := m.strs[k]; ok && v != a[0] {
			return 0
		}
		ttl, _ := strconv.Atoi(a[1])
		m.put(k, a[0], ttl)
		return 1
	},
	luaFree: func(m *memStore, k string, a []string) int {
		if m.strs[k] != a[0] {
			return 0
		}
		if ttl, _ := strconv.Atoi(a[1]); ttl > 0 {
			m.put(k, a[0], ttl)
		} else {
			m.drop(k)
		}
		return 1
	},
	luaSwap: func(m *memStore, k string, a []string) int {
		if v, _, _ := strings.Cut(m.strs[k], "|"); v != a[0] {
			return 0
		}
		ttl, _ := strconv.Atoi(a[2])
		m.put(k, a[1], ttl)
		return 1
	},
}

// ---------- the scope ----------

// how many verses come before each surah, and the juz and hizb, without loading the mushaf
var ctVerses = sync.OnceValue(func() (x struct {
	before    []int // before[s-1]; the last is them all
	juz, hizb [][2]int
}) {
	var ss []Surah
	var d struct{ Juz, Hizb []Division }
	mustDecode("data/surahs.json", &ss)
	mustDecode("data/divisions.json", &d)
	x.before = []int{0}
	for _, s := range ss {
		x.before = append(x.before, x.before[len(x.before)-1]+s.VersesCount)
	}
	runs := func(ds []Division) (out [][2]int) {
		for _, v := range ds {
			out = append(out, [2]int{x.before[v.First.S-1] + v.First.A - 1, x.before[v.Last.S-1] + v.Last.A - 1})
		}
		return
	}
	x.juz, x.hizb = runs(d.Juz), runs(d.Hizb)
	return
})

// the scope as sorted runs of verses that don't meet, as poolOf() in frontend/src/recitePool.ts; nil when it is not one
func ctPool(segs []ctSeg) [][2]int {
	x := ctVerses()
	runs := [][2]int{}
	for _, g := range segs {
		switch g.Kind {
		case "surah":
			if g.S < 1 || g.S >= len(x.before) || g.From < 1 || g.To < g.From || g.To > x.before[g.S]-x.before[g.S-1] {
				return nil
			}
			runs = append(runs, [2]int{x.before[g.S-1] + g.From - 1, x.before[g.S-1] + g.To - 1})
		case "juz", "hizb":
			list := x.juz
			if g.Kind == "hizb" {
				list = x.hizb
			}
			if g.From < 1 || g.To < g.From || g.To > len(list) {
				return nil
			}
			runs = append(runs, [2]int{list[g.From-1][0], list[g.To-1][1]})
		default:
			return nil
		}
	}
	sort.Slice(runs, func(i, j int) bool { return runs[i][0] < runs[j][0] })
	out := [][2]int{}
	for _, r := range runs {
		if n := len(out); n > 0 && r[0] <= out[n-1][1]+1 {
			out[n-1][1] = max(out[n-1][1], r[1])
		} else {
			out = append(out, r)
		}
	}
	return out
}

// n questions, none twice until all have been asked. What is to be recited stays inside the scope: where a run is too
// short for as many verses as were asked for, to its end.
func ctQuestions(pool [][2]int, ahead, n int) []ctAsk {
	whole, short := []ctAsk{}, []ctAsk{}
	for _, r := range pool {
		for g := r[0]; g < r[1]; g++ {
			if g+ahead <= r[1] {
				whole = append(whole, ctAsk{g, g + ahead})
			} else {
				short = append(short, ctAsk{g, r[1]})
			}
		}
	}
	if len(whole) == 0 {
		whole = short
	}
	out := []ctAsk{}
	for len(whole) > 0 && len(out) < n {
		mrand.Shuffle(len(whole), func(i, j int) { whole[i], whole[j] = whole[j], whole[i] })
		if k := len(whole); k > 1 && len(out) > 0 && out[len(out)-1] == whole[0] {
			whole[0], whole[k-1] = whole[k-1], whole[0]
		}
		out = append(out, whole[:min(len(whole), n-len(out))]...)
	}
	return out
}

func (c *ctRules) valid() error {
	between := func(v, lo, hi int) bool { return v >= lo && v <= hi }
	if c.Mode == "turns" && !(between(c.Secs, 15, 180) && between(c.Rounds, 1, 10)) ||
		c.Mode == "together" && !between(c.Secs, 60, 900) || c.Mode != "turns" && c.Mode != "together" ||
		!between(c.Ahead, 1, 10) || !between(len(c.Segs), 1, 20) {
		return errBad
	}
	pool := ctPool(c.Segs)
	if pool == nil {
		return errBad
	}
	if len(ctQuestions(pool, c.Ahead, 1)) == 0 {
		return ctFail(400, "اختر نطاقًا فيه آيتان متتاليتان على الأقل")
	}
	return nil
}

// ---------- the room ----------

func (r *ctRoom) find(tok string) int {
	for i, p := range r.Players {
		if p.Tok == tok {
			return i
		}
	}
	return -1
}
func (r *ctRoom) here() (n int) {
	for _, p := range r.Players {
		if !p.Gone {
			n++
		}
	}
	return
}
func (r *ctRoom) turns() int { return r.Rules.Rounds * len(r.Players) }
func (r *ctRoom) answered(by int) (n int) {
	for _, a := range r.Answers {
		if a.By == by {
			n++
		}
	}
	return
}
func (r *ctRoom) limit() int { return r.Rules.Secs * 1000 }

// drop takes a player out: of the lobby altogether, of a contest under way only as one who left, for the report
func (r *ctRoom) drop(i int) {
	if r.Phase == "lobby" {
		r.Players = append(r.Players[:i:i], r.Players[i+1:]...)
		if r.Host > i {
			r.Host--
		} else if r.Host == i {
			r.Host = 0
		}
		return
	}
	r.Players[i].Gone = true
	if r.Host == i {
		for j, p := range r.Players {
			if !p.Gone {
				r.Host = j
				break
			}
		}
	}
}

// settle does all that is overdue, and tells whether anything was
func (r *ctRoom) settle(now int64) (changed bool) {
	away := int64(awayLobby)
	if r.Phase == "play" {
		away = awayPlay
	}
	for i := len(r.Players) - 1; i >= 0; i-- {
		if p := r.Players[i]; !p.Gone && now-p.Seen > away {
			r.drop(i)
			changed = true
		}
	}
	if r.Phase != "play" {
		return
	}
	if r.Rules.Mode == "together" {
		over := now > r.Start+int64(r.limit())+late
		if !over && now > r.Start {
			over = true // everyone has been through all the questions
			for i, p := range r.Players {
				over = over && (p.Gone || r.answered(i) >= len(r.Asks))
			}
		}
		if over {
			r.Phase = "done"
			changed = true
		}
		return
	}
	for r.Turn < r.turns() {
		by := r.Turn % len(r.Players)
		if r.Players[by].Gone {
			r.Turn++
			r.Start = max(r.Start, now+1000)
		} else if now > r.Start+int64(r.limit())+late {
			r.Answers = append(r.Answers, ctAnswer{By: by, N: r.Turn, R: "time", Ms: r.limit()})
			r.Turn++
			r.Start = now + countIn
		} else {
			break
		}
		changed = true
	}
	if r.Turn >= r.turns() {
		r.Phase = "done"
		changed = true
	}
	return
}

// 10 for a right answer, 2 less for each slip put right on the way but never under 4; by turns, up to 5 more for speed
func (r *ctRoom) points(a ctAnswer) int {
	if a.R != "right" {
		return 0
	}
	n := max(4, 10-2*len(a.Slips))
	if r.Rules.Mode == "turns" {
		n += int(math.Round(5 * float64(r.limit()-a.Ms) / float64(r.limit())))
	}
	return n
}

func (r *ctRoom) answer(by int, a ctAnswer, now int64) error {
	if r.Phase != "play" {
		return nil // it came after the end: they are given the room as it is
	}
	if a.R != "right" && a.R != "skip" && a.R != "time" || len(a.Slips) > 30 || a.Ms < 0 {
		return errBad
	}
	for _, s := range a.Slips {
		if s.S < 1 || s.S > 114 || s.A < 0 || s.A > 286 || s.P < 1 || s.P > 200 {
			return errBad
		}
	}
	a.By = by
	due := r.Turn
	if r.Rules.Mode == "together" {
		due = r.answered(by)
	}
	if a.N < due {
		return nil // sent again after an answer that was lost
	}
	if a.N > due || now < r.Start-1000 || r.Rules.Mode == "turns" && r.Turn%len(r.Players) != by || due >= len(r.Asks) {
		return errBad
	}
	if a.Ms > r.limit() {
		a.Ms = r.limit()
		if a.R == "right" {
			a.R = "time"
		}
	}
	a.Pts = r.points(a)
	r.Answers = append(r.Answers, a)
	if r.Rules.Mode == "turns" {
		r.Turn++
		r.Start = now + countIn
	}
	return nil
}

// view is the room as one of its players may see it: the questions to come are not told
func (r *ctRoom) view(me int, now int64) map[string]any {
	type score struct {
		Name  string `json:"name"`
		Ready bool   `json:"ready"`
		Gone  bool   `json:"gone"`
		Pts   int    `json:"pts"`
		Right int    `json:"right"`
		Skip  int    `json:"skip"`
		Time  int    `json:"time"`
		Slips int    `json:"slips"`
		Ms    int    `json:"ms"` // spent on the right ones
	}
	ps := make([]score, len(r.Players))
	for i, p := range r.Players {
		ps[i] = score{Name: p.Name, Ready: p.Ready, Gone: p.Gone}
	}
	for _, a := range r.Answers {
		p := &ps[a.By]
		p.Pts += a.Pts
		p.Slips += len(a.Slips)
		switch a.R {
		case "right":
			p.Right++
			p.Ms += a.Ms
		case "skip":
			p.Skip++
		default:
			p.Time++
		}
	}
	v := map[string]any{"id": r.ID, "v": r.V, "now": now, "phase": r.Phase, "locked": r.Pass != "", "max": r.Max, "rules": r.Rules, "host": r.Host, "me": me, "players": ps}
	switch r.Phase {
	case "play":
		n := r.Turn
		if r.Rules.Mode == "together" {
			n = r.answered(me)
		} else {
			v["by"], v["of"] = r.Turn%len(r.Players), r.turns()
			if k := len(r.Answers); k > 0 {
				v["last"] = map[string]any{"answer": r.Answers[k-1], "ask": r.Asks[r.Answers[k-1].N]}
			}
		}
		v["n"], v["start"] = n, r.Start
		if n < len(r.Asks) {
			v["ask"] = r.Asks[n]
		}
		if r.Rules.Mode == "together" && n+1 < len(r.Asks) {
			v["next"] = r.Asks[n+1] // so that no one waits for the network between two
		}
	case "done":
		v["answers"], v["asks"] = r.Answers, r.Asks
	}
	return v
}

// ---------- keeping it ----------

type ctStore struct{ store }

func ctKey(id string) string { return "ct:r:" + id }

func (st ctStore) load(id string) (*ctRoom, error) {
	res, err := st.do([]any{"GET", ctKey(id)})
	if err != nil {
		return nil, err
	}
	return ctDecode(res[0])
}

func ctDecode(v any) (*ctRoom, error) {
	s, _ := v.(string)
	_, body, ok := strings.Cut(s, "|")
	if !ok {
		return nil, errNoRoom
	}
	r := &ctRoom{}
	return r, json.Unmarshal([]byte(body), r)
}

// swap keeps the room if no one has changed it since it was read. Its place on the list goes with its phase.
func (st ctStore) swap(r *ctRoom, was string) (bool, error) {
	r.V++
	b, _ := json.Marshal(r)
	ttl := roomTTL
	list := []any{"SREM", ctRooms, r.ID}
	if r.here() == 0 {
		ttl = 1
	} else if r.Phase == "lobby" {
		list[0] = "SADD"
	}
	res, err := st.do([]any{"EVAL", luaSwap, 1, ctKey(r.ID), was, strconv.Itoa(r.V) + "|" + string(b), ttl}, list)
	if err != nil {
		return false, err
	}
	return toInt(res[0]) == 1, nil
}

func (st ctStore) change(id string, f func(r *ctRoom, now int64) error) (*ctRoom, error) {
	for try := range 14 {
		r, err := st.load(id)
		if err != nil {
			return nil, err
		}
		now := time.Now().UnixMilli()
		r.settle(now)
		if err := f(r, now); err != nil {
			return nil, err
		}
		r.settle(now)
		if ok, err := st.swap(r, strconv.Itoa(r.V)); err != nil {
			return nil, err
		} else if ok {
			return r, nil
		}
		time.Sleep(time.Duration(5+mrand.IntN(20*(try+1))) * time.Millisecond)
	}
	return nil, ctFail(503, "الغرفة مشغولة، أعد المحاولة")
}

// ---------- who is asking ----------

// A token is random letters and the name it holds
type ctWho struct{ name, tok, hash string }

func ctHash(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:12]) }

func ctFrom(r *http.Request) (ctWho, error) {
	tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	secret, enc, ok := strings.Cut(tok, ".")
	name, err := base64.RawURLEncoding.DecodeString(enc)
	if !ok || err != nil || len(secret) != 32 || len(tok) > 200 {
		return ctWho{}, errNoName
	}
	n, err := cleanName(string(name))
	if err != nil || n != string(name) {
		return ctWho{}, errNoName
	}
	return ctWho{n, tok, ctHash(tok)}, nil
}

func (st ctStore) hold(w ctWho) error {
	res, err := st.do([]any{"EVAL", luaHold, 1, "ct:n:" + nameKey(w.name), w.tok, nameTTL})
	if err != nil {
		return err
	}
	if toInt(res[0]) != 1 {
		return ctFail(401, "أخذ غيرك هذا الاسم بعد غيابك، اختر اسمًا آخر")
	}
	return nil
}

func contest(mux *http.ServeMux, s store) {
	st := ctStore{s}
	const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	newID := func() string {
		b := make([]byte, 6)
		rand.Read(b)
		for i := range b {
			b[i] = letters[int(b[i])%len(letters)]
		}
		return string(b)
	}
	handle := func(pattern string, f func(r *http.Request, body func(any) error) (any, error)) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			v, err := f(r, func(x any) error {
				if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(x) != nil {
					return errBad
				}
				return nil
			})
			if err != nil {
				status, msg := 503, "تعذّر الاتصال بالخادم، أعد المحاولة"
				var e *ctError
				if errors.As(err, &e) {
					status, msg = e.status, e.msg
				}
				writeJSON(w, status, map[string]string{"error": msg})
				return
			}
			writeJSON(w, 200, v)
		})
	}
	// a change to the room by someone in it
	act := func(pattern string, f func(r *ctRoom, me int, now int64, body func(any) error) error) {
		handle(pattern, func(q *http.Request, body func(any) error) (any, error) {
			who, err := ctFrom(q)
			if err != nil {
				return nil, err
			}
			var raw json.RawMessage // read once: the change may be tried again
			if q.ContentLength != 0 {
				if err := body(&raw); err != nil {
					return nil, err
				}
			}
			read := func(x any) error {
				if json.Unmarshal(raw, x) != nil {
					return errBad
				}
				return nil
			}
			var at int64
			r, err := st.change(q.PathValue("id"), func(r *ctRoom, now int64) error {
				me := r.find(who.hash)
				if me < 0 {
					return errNotIn
				}
				r.Players[me].Seen, at = now, now
				r.Players[me].Gone = false
				return f(r, me, now, read)
			})
			if err != nil {
				return nil, err
			}
			me := r.find(who.hash)
			if me < 0 {
				return map[string]any{"left": true}, nil
			}
			return r.view(me, at), nil
		})
	}

	handle("POST /api/contest/name", func(q *http.Request, body func(any) error) (any, error) {
		var p struct{ Name string }
		if err := body(&p); err != nil {
			return nil, err
		}
		name, err := cleanName(p.Name)
		if err != nil {
			return nil, ctFail(422, err.Error())
		}
		b := make([]byte, 16)
		rand.Read(b)
		tok := hex.EncodeToString(b) + "." + base64.RawURLEncoding.EncodeToString([]byte(name))
		res, err := st.do([]any{"SET", "ct:n:" + nameKey(name), tok, "NX", "EX", nameTTL})
		if err != nil {
			return nil, err
		}
		if res[0] == nil {
			return nil, ctFail(409, "هذا الاسم مستخدم الآن، اختر غيره")
		}
		return map[string]string{"name": name, "token": tok}, nil
	})
	// they are leaving: the name is anyone's. ?soon: the page is closing, or only reloading
	handle("POST /api/contest/bye", func(q *http.Request, _ func(any) error) (any, error) {
		who, err := ctFrom(q)
		if err != nil {
			return nil, err
		}
		key := "ct:n:" + nameKey(who.name)
		ttl := 0
		if q.URL.Query().Has("soon") {
			ttl = reloadTTL
		}
		_, err = st.do([]any{"EVAL", luaFree, 1, key, who.tok, ttl})
		return map[string]bool{"ok": true}, err
	})

	// the rooms waiting for people; asking also keeps the name
	handle("GET /api/contest/rooms", func(q *http.Request, _ func(any) error) (any, error) {
		who, err := ctFrom(q)
		if err != nil {
			return nil, err
		}
		if err := st.hold(who); err != nil {
			return nil, err
		}
		res, err := st.do([]any{"SMEMBERS", ctRooms})
		if err != nil {
			return nil, err
		}
		type item struct {
			ID     string  `json:"id"`
			Host   string  `json:"host"`
			N      int     `json:"n"`
			Max    int     `json:"max"`
			Locked bool    `json:"locked"`
			Rules  ctRules `json:"rules"`
		}
		out := []item{}
		if ids := toStrings(res[0]); len(ids) > 0 {
			get, dead := []any{"MGET"}, []any{"SREM", ctRooms}
			for _, id := range ids[:min(len(ids), 100)] {
				get = append(get, ctKey(id))
			}
			if res, err = st.do(get); err != nil {
				return nil, err
			}
			vs, _ := res[0].([]any)
			now := time.Now().UnixMilli()
			for i, v := range vs {
				r, err := ctDecode(v)
				if err == nil {
					r.settle(now)
				}
				if err != nil || r.here() == 0 || r.Phase != "lobby" {
					dead = append(dead, ids[i])
				} else {
					out = append(out, item{r.ID, r.Players[r.Host].Name, len(r.Players), r.Max, r.Pass != "", r.Rules})
				}
			}
			if len(dead) > 2 {
				st.do(dead) //nolint:errcheck // left for the next one who asks
			}
		}
		sort.Slice(out, func(i, j int) bool {
			if a, b := out[i].N < out[i].Max, out[j].N < out[j].Max; a != b {
				return a
			}
			return out[i].ID < out[j].ID
		})
		return map[string]any{"rooms": out[:min(len(out), 40)]}, nil
	})

	handle("POST /api/contest/rooms", func(q *http.Request, body func(any) error) (any, error) {
		who, err := ctFrom(q)
		if err != nil {
			return nil, err
		}
		var p struct {
			Rules    ctRules
			Max      int
			Password string
		}
		if err := body(&p); err != nil {
			return nil, err
		}
		if p.Max < 2 || p.Max > 10 || utf8.RuneCountInString(p.Password) > 30 {
			return nil, errBad
		}
		if err := p.Rules.valid(); err != nil {
			return nil, err
		}
		if err := st.hold(who); err != nil {
			return nil, err
		}
		now := time.Now().UnixMilli()
		for range 5 {
			r := &ctRoom{ID: newID(), Max: p.Max, Rules: p.Rules, Phase: "lobby", Players: []ctPlayer{{Name: who.name, Tok: who.hash, Seen: now}}}
			if p.Password != "" {
				r.Pass = ctHash(r.ID + p.Password)
			}
			if ok, err := st.swap(r, ""); err != nil {
				return nil, err
			} else if ok {
				return r.view(0, now), nil
			}
		}
		return nil, errors.New("no free id")
	})

	handle("POST /api/contest/rooms/{id}/join", func(q *http.Request, body func(any) error) (any, error) {
		who, err := ctFrom(q)
		if err != nil {
			return nil, err
		}
		var p struct{ Password string }
		if err := body(&p); err != nil {
			return nil, err
		}
		if err := st.hold(who); err != nil {
			return nil, err
		}
		id := q.PathValue("id")
		tries := "ct:w:" + id
		if res, err := st.do([]any{"GET", tries}); err != nil {
			return nil, err
		} else if toInt(res[0]) >= 10 {
			return nil, ctFail(429, "محاولات كثيرة، انتظر دقيقة")
		}
		var at int64
		r, err := st.change(id, func(r *ctRoom, now int64) error {
			at = now
			if i := r.find(who.hash); i >= 0 { // back after a reload
				r.Players[i].Seen, r.Players[i].Gone = now, false
				return nil
			}
			switch {
			case r.here() == 0:
				return errNoRoom
			case r.Pass != "" && r.Pass != ctHash(r.ID+p.Password):
				return ctFail(403, "كلمة المرور غير صحيحة")
			case r.Phase != "lobby":
				return ctFail(409, "بدأت المسابقة في هذه الغرفة")
			case len(r.Players) >= r.Max:
				return ctFail(409, "الغرفة مكتملة")
			}
			r.Players = append(r.Players, ctPlayer{Name: who.name, Tok: who.hash, Seen: now})
			return nil
		})
		if err != nil {
			var e *ctError
			if p.Password != "" && errors.As(err, &e) && e.status == 403 {
				st.do([]any{"INCR", tries}, []any{"EXPIRE", tries, 60}) //nolint:errcheck // only a count
			}
			return nil, err
		}
		return r.view(r.find(who.hash), at), nil
	})

	// asked for again and again by everyone in the room: one read, and a write only when something is due
	handle("GET /api/contest/rooms/{id}", func(q *http.Request, _ func(any) error) (any, error) {
		who, err := ctFrom(q)
		if err != nil {
			return nil, err
		}
		id := q.PathValue("id")
		r, err := st.load(id)
		if err != nil {
			return nil, err
		}
		me, now := r.find(who.hash), time.Now().UnixMilli()
		if me < 0 {
			return nil, errNotIn
		}
		seen := now-r.Players[me].Seen > seenEvery || r.Players[me].Gone
		if seen {
			if err := st.hold(who); err != nil {
				return nil, err
			}
			r.Players[me].Seen = now
		}
		if r.settle(now) || seen {
			if r, err = st.change(id, func(r *ctRoom, t int64) error {
				i := r.find(who.hash)
				if i < 0 {
					return errNotIn
				}
				now, r.Players[i].Seen = t, t
				r.Players[i].Gone = false
				return nil
			}); err != nil {
				return nil, err
			}
			me = r.find(who.hash)
		}
		return r.view(me, now), nil
	})

	act("POST /api/contest/rooms/{id}/ready", func(r *ctRoom, me int, _ int64, body func(any) error) error {
		var p struct{ On bool }
		if err := body(&p); err != nil {
			return err
		}
		r.Players[me].Ready = p.On
		return nil
	})
	act("POST /api/contest/rooms/{id}/rules", func(r *ctRoom, me int, _ int64, body func(any) error) error {
		var p struct {
			ctRules
			Max      int     // 0 from a page older than this: as it was
			Password *string // none: as it was. Empty: open to anyone
		}
		if err := body(&p); err != nil {
			return err
		}
		if me != r.Host {
			return errHostOnly
		}
		if r.Phase != "lobby" {
			return ctFail(409, "بدأت المسابقة")
		}
		if err := p.valid(); err != nil {
			return err
		}
		if p.Max != 0 {
			if p.Max < 2 || p.Max > 10 {
				return errBad
			}
			if p.Max < len(r.Players) {
				return ctFail(409, "في الغرفة متسابقون أكثر من ذلك")
			}
			r.Max = p.Max
		}
		if p.Password != nil {
			if utf8.RuneCountInString(*p.Password) > 30 {
				return errBad
			}
			r.Pass = ""
			if *p.Password != "" {
				r.Pass = ctHash(r.ID + *p.Password)
			}
		}
		r.Rules = p.ctRules
		return nil
	})
	act("POST /api/contest/rooms/{id}/start", func(r *ctRoom, me int, now int64, _ func(any) error) error {
		if me != r.Host {
			return errHostOnly
		}
		if r.Phase != "lobby" {
			return nil
		}
		if len(r.Players) < 2 {
			return ctFail(409, "انتظر متسابقًا آخر على الأقل")
		}
		for _, p := range r.Players {
			if !p.Ready {
				return ctFail(409, "انتظر حتى يستعد الجميع")
			}
		}
		n := maxAsk
		if r.Rules.Mode == "turns" {
			n = r.turns()
		}
		r.Asks = ctQuestions(ctPool(r.Rules.Segs), r.Rules.Ahead, n)
		r.Phase, r.Turn, r.Answers, r.Start = "play", 0, nil, now+countIn
		return nil
	})
	act("POST /api/contest/rooms/{id}/answer", func(r *ctRoom, me int, now int64, body func(any) error) error {
		var a ctAnswer
		if err := body(&a); err != nil {
			return err
		}
		return r.answer(me, a, now)
	})
	// the same people once more
	act("POST /api/contest/rooms/{id}/again", func(r *ctRoom, me int, _ int64, _ func(any) error) error {
		if me != r.Host {
			return errHostOnly
		}
		if r.Phase != "done" {
			return nil
		}
		r.Phase, r.Asks, r.Answers, r.Turn = "lobby", nil, nil, 0
		for i := len(r.Players) - 1; i >= 0; i-- {
			if r.Players[i].Gone {
				r.drop(i)
			}
		}
		return nil
	})
	// soon: the page is closing, or only reloading. The place is kept as long as the name is
	act("POST /api/contest/rooms/{id}/leave", func(r *ctRoom, me int, now int64, body func(any) error) error {
		var p struct{ Soon bool }
		if err := body(&p); err != nil {
			return err
		}
		if !p.Soon {
			r.drop(me)
			return nil
		}
		away := int64(awayLobby)
		if r.Phase == "play" {
			away = awayPlay
		}
		r.Players[me].Seen = now - away + reloadTTL*1000
		return nil
	})
}
