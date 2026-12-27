package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type ctClient struct {
	t   *testing.T
	h   http.Handler
	tok string
}

func (c *ctClient) call(method, path, body string) (int, map[string]any) {
	q := httptest.NewRequest(method, "/api/contest/"+path, strings.NewReader(body))
	q.Header.Set("Authorization", "Bearer "+c.tok)
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, q)
	var v map[string]any
	json.Unmarshal(w.Body.Bytes(), &v)
	return w.Code, v
}
func (c *ctClient) must(method, path, body string) map[string]any {
	c.t.Helper()
	code, v := c.call(method, path, body)
	if code != 200 {
		c.t.Fatalf("%s %s: %d %v", method, path, code, v)
	}
	return v
}

// contestAt gives the API over a store: in memory, or REDIS_URL's REST address for the real scripts
func contestAt() http.Handler {
	mux := http.NewServeMux()
	var s store = newMemStore()
	if u := os.Getenv("TEST_REDIS_REST"); u != "" {
		s = &upstash{url: u, token: "x", c: http.DefaultClient}
	}
	contest(mux, s)
	return mux
}

func enter(t *testing.T, h http.Handler, name string) *ctClient {
	t.Helper()
	c := &ctClient{t: t, h: h}
	c.tok = c.must("POST", "name", `{"name":"`+name+`"}`)["token"].(string)
	return c
}

const byTurns = `{"mode":"turns","secs":30,"rounds":1,"ahead":2,"segs":[{"kind":"juz","from":30,"to":30}]}`
const together = `{"mode":"together","secs":120,"ahead":1,"opening":true,"segs":[{"kind":"surah","s":78,"from":1,"to":40}]}`

func num(v any) int { f, _ := v.(float64); return int(f) }

func TestContestNames(t *testing.T) {
	h := contestAt()
	a := enter(t, h, "أحمد خالد")
	x := &ctClient{t: t, h: h}
	if code, _ := x.call("POST", "name", `{"name":"احمد_خالد"}`); code != 409 {
		t.Fatalf("the same name twice: %d", code)
	}
	if code, v := x.call("POST", "name", `{"name":"sh4rm0ta"}`); code != 422 || !strings.Contains(v["error"].(string), "اتقِ الله") {
		t.Fatalf("rude name: %d %v", code, v)
	}
	a.must("POST", "bye", "")
	b := enter(t, h, "احمد_خالد")
	if code, _ := a.call("GET", "rooms", ""); code != 401 {
		t.Fatalf("a name given up is not its holder's any more: %d", code)
	}
	b.must("GET", "rooms", "")
	if code, _ := x.call("GET", "rooms", ""); code != 401 {
		t.Fatalf("without a name: %d", code)
	}
	b.must("POST", "bye", "")
}

func TestContestTurns(t *testing.T) {
	t.Parallel()
	h := contestAt()
	a, b, c := enter(t, h, "تجربة أ"), enter(t, h, "تجربة ب"), enter(t, h, "تجربة ج")
	id := a.must("POST", "rooms", `{"max":2,"password":"سر","rules":`+byTurns+`}`)["id"].(string)
	at := "rooms/" + id
	if code, _ := b.call("POST", at+"/join", `{"password":"x"}`); code != 403 {
		t.Fatalf("wrong password: %d", code)
	}
	list := fmt.Sprint(b.must("GET", "rooms", ""))
	if !strings.Contains(list, id) || strings.Contains(list, "pass") {
		t.Fatalf("list: %s", list)
	}
	b.must("POST", at+"/join", `{"password":"سر"}`)
	if code, _ := c.call("POST", at+"/join", `{"password":"سر"}`); code != 409 {
		t.Fatalf("a full room: %d", code)
	}
	if code, _ := c.call("GET", at, ""); code != 403 {
		t.Fatalf("a stranger: %d", code)
	}
	if v := a.must("POST", at+"/rules", `{"max":3,`+byTurns[1:]); num(v["max"]) != 3 {
		t.Fatalf("a bigger room: %v", v)
	}
	c.must("POST", at+"/join", `{"password":"سر"}`)
	if code, _ := a.call("POST", at+"/rules", `{"max":2,`+byTurns[1:]); code != 409 {
		t.Fatalf("a room smaller than those in it: %d", code)
	}
	c.must("POST", at+"/leave", `{}`)
	if v := a.must("POST", at+"/rules", byTurns); num(v["max"]) != 3 { // as pages older than this ask
		t.Fatalf("the size was lost: %v", v)
	}
	if code, _ := a.call("POST", at+"/start", ""); code != 409 {
		t.Fatalf("started before all were ready: %d", code)
	}
	a.must("POST", at+"/ready", `{"on":true}`)
	b.must("POST", at+"/ready", `{"on":true}`)
	if code, _ := b.call("POST", at+"/start", ""); code != 403 {
		t.Fatalf("a guest started it: %d", code)
	}
	v := a.must("POST", at+"/start", "")
	if s := fmt.Sprint(v); v["phase"] != "play" || strings.Contains(s, "asks") || strings.Contains(s, "tok") {
		t.Fatalf("view: %s", s)
	}
	if code, _ := a.call("POST", at+"/answer", `{"n":0,"r":"right","ms":10}`); code != 400 {
		t.Fatalf("answered before it began: %d", code)
	}
	if code, _ := b.call("POST", at+"/answer", `{"n":0,"r":"right","ms":10}`); code != 400 {
		t.Fatalf("answered out of turn: %d", code)
	}
	time.Sleep(3100 * time.Millisecond)
	v = a.must("POST", at+"/answer", `{"n":0,"r":"right","ms":15000,"slips":[{"s":78,"a":2,"p":1}]}`)
	if p := v["players"].([]any)[0].(map[string]any); num(p["pts"]) != 8+3 || num(v["by"]) != 1 { // half the time left: 2.5, rounded
		t.Fatalf("score: %v", v)
	}
	a.must("POST", at+"/answer", `{"n":0,"r":"right","ms":15000}`) // sent twice: counted once
	time.Sleep(3100 * time.Millisecond)
	v = b.must("POST", at+"/answer", `{"n":1,"r":"skip","ms":4000}`)
	if v["phase"] != "done" || len(v["answers"].([]any)) != 2 || len(v["asks"].([]any)) != 2 {
		t.Fatalf("end: %v", v)
	}
	if v = a.must("POST", at+"/again", ""); v["phase"] != "lobby" || len(v["players"].([]any)) != 2 {
		t.Fatalf("again: %v", v)
	}
	a.must("POST", at+"/leave", "{}")
	if v = b.must("GET", at, ""); num(v["host"]) != 0 || len(v["players"].([]any)) != 1 {
		t.Fatalf("the host left: %v", v)
	}
	b.must("POST", at+"/leave", "{}")
	for _, x := range []*ctClient{a, b, c} {
		x.must("POST", "bye", "")
	}
}

// many answering at the same moment: none is lost
func TestContestTogether(t *testing.T) {
	t.Parallel()
	h := contestAt()
	const n = 6
	cs := make([]*ctClient, n)
	for i := range cs {
		cs[i] = enter(t, h, fmt.Sprint("معًا ", i))
	}
	at := "rooms/" + cs[0].must("POST", "rooms", `{"max":10,"rules":`+together+`}`)["id"].(string)
	var wg sync.WaitGroup
	all := func(f func(c *ctClient)) {
		for _, c := range cs {
			wg.Add(1)
			go func() { defer wg.Done(); f(c) }()
		}
		wg.Wait()
	}
	all(func(c *ctClient) { c.call("POST", at+"/join", "{}"); c.call("POST", at+"/ready", `{"on":true}`) })
	first := cs[0].must("POST", at+"/start", "")["ask"]
	time.Sleep(3100 * time.Millisecond)
	all(func(c *ctClient) {
		for k := range 4 {
			if code, v := c.call("POST", at+"/answer", fmt.Sprintf(`{"n":%d,"r":"right","ms":5000}`, k)); code != 200 {
				t.Errorf("answer: %d %v", code, v)
			}
		}
	})
	v := cs[1].must("GET", at, "")
	for _, p := range v["players"].([]any) {
		if num(p.(map[string]any)["pts"]) != 40 {
			t.Fatalf("lost answers: %v", v["players"])
		}
	}
	if num(v["n"]) != 4 || fmt.Sprint(v["ask"]) == fmt.Sprint(first) {
		t.Fatalf("question: %v", v)
	}
	for _, c := range cs {
		c.must("POST", at+"/leave", "{}")
		c.must("POST", "bye", "")
	}
}

func TestContestClock(t *testing.T) {
	r := &ctRoom{Phase: "play", Rules: ctRules{Mode: "turns", Secs: 30, Rounds: 2}, Start: 1000, Players: []ctPlayer{{Seen: 1000}, {Seen: 1000}}}
	r.Asks = make([]ctAsk, 4)
	if r.settle(32_000) || r.Turn != 0 {
		t.Fatal("too early")
	}
	r.Players[0].Seen = 60_000 // the second has not been heard from
	if !r.settle(60_000) || r.Turn != 2 || r.Answers[0].R != "time" || !r.Players[1].Gone {
		t.Fatalf("%+v", r)
	}
	r = &ctRoom{Phase: "play", Rules: ctRules{Mode: "together", Secs: 60}, Start: 1000, Players: []ctPlayer{{Seen: 65_000}}, Asks: make([]ctAsk, 3)}
	if r.settle(62_000); r.Phase != "play" {
		t.Fatal("ended early")
	}
	if r.settle(65_000); r.Phase != "done" {
		t.Fatal("did not end")
	}
}

func TestContestQuestions(t *testing.T) {
	pool := ctPool([]ctSeg{{Kind: "surah", S: 112, From: 1, To: 4}, {Kind: "juz", From: 1, To: 1}, {Kind: "surah", S: 114, From: 1, To: 6}})
	if fmt.Sprint(pool) != "[[0 147] [6221 6224] [6230 6235]]" {
		t.Fatal(pool)
	}
	for _, q := range ctQuestions(pool, 5, 400) {
		in := false
		for _, r := range pool {
			in = in || q.G >= r[0] && q.To <= r[1]
		}
		if !in || q.To != q.G+5 {
			t.Fatal(q)
		}
	}
	if q := ctQuestions([][2]int{{10, 11}}, 5, 3); len(q) != 3 || q[0] != (ctAsk{10, 11}) {
		t.Fatal(q)
	}
	for _, bad := range []ctSeg{{Kind: "surah", S: 115, From: 1, To: 1}, {Kind: "surah", S: 1, From: 1, To: 8}, {Kind: "juz", From: 0, To: 1}, {Kind: "x", From: 1, To: 1}} {
		if ctPool([]ctSeg{bad}) != nil {
			t.Fatal(bad)
		}
	}
}

// The scripts on a real Redis: TEST_REDIS_REST is the address of something that speaks Upstash's /pipeline to it
func TestContestScripts(t *testing.T) {
	if os.Getenv("TEST_REDIS_REST") == "" {
		t.Skip()
	}
	s := &upstash{url: os.Getenv("TEST_REDIS_REST"), token: "x", c: http.DefaultClient}
	m := newMemStore()
	for _, c := range [][]any{
		{"EVAL", luaHold, 1, "ct:x", "a", 5}, {"EVAL", luaHold, 1, "ct:x", "b", 5}, {"EVAL", luaFree, 1, "ct:x", "b", 0}, {"EVAL", luaFree, 1, "ct:x", "a", 0},
		{"EVAL", luaHold, 1, "ct:x", "b", 5}, {"EVAL", luaFree, 1, "ct:x", "b", 0}, {"EVAL", luaSwap, 1, "ct:y", "", "1|{}", 5}, {"EVAL", luaSwap, 1, "ct:y", "", "1|{}", 5},
		{"EVAL", luaSwap, 1, "ct:y", "1", "2|{}", 5}, {"EVAL", luaSwap, 1, "ct:y", "1", "3|{}", 5}, {"SET", "ct:z", "1", "NX", "EX", 5}, {"SET", "ct:z", "1", "NX", "EX", 5}, {"DEL", "ct:z"}, {"DEL", "ct:y"},
	} {
		a, err := s.do(c)
		b, _ := m.do(c)
		if err != nil || fmt.Sprint(a) != fmt.Sprint(b) {
			t.Errorf("%v: redis %v %v, memory %v", c, a, err, b)
		}
	}
}

// the owner makes a room private or public after it is opened
func TestContestDoor(t *testing.T) {
	t.Parallel()
	h := contestAt()
	a, b, c := enter(t, h, "باب أ"), enter(t, h, "باب ب"), enter(t, h, "باب ج")
	at := "rooms/" + a.must("POST", "rooms", `{"max":4,"rules":`+byTurns+`}`)["id"].(string)
	set := func(pw string) map[string]any {
		return a.must("POST", at+"/rules", `{"password":"`+pw+`",`+byTurns[1:])
	}
	if v := set("سر"); v["locked"] != true {
		t.Fatalf("not private: %v", v)
	}
	if code, _ := b.call("POST", at+"/join", `{}`); code != 403 {
		t.Fatalf("in without the password: %d", code)
	}
	if v := a.must("POST", at+"/rules", byTurns); v["locked"] != true { // none given: as it was
		t.Fatalf("the password was lost: %v", v)
	}
	b.must("POST", at+"/join", `{"password":"سر"}`)
	if code, _ := b.call("POST", at+"/rules", `{"password":"",`+byTurns[1:]); code != 403 {
		t.Fatalf("a guest opened the room: %d", code)
	}
	if code, _ := a.call("POST", at+"/rules", `{"password":"`+strings.Repeat("س", 31)+`",`+byTurns[1:]); code != 400 {
		t.Fatalf("a password too long: %d", code)
	}
	if v := set(""); v["locked"] != false {
		t.Fatalf("not public: %v", v)
	}
	c.must("POST", at+"/join", `{}`)
	for _, x := range []*ctClient{a, b, c} {
		x.must("POST", "bye", "")
	}
}
