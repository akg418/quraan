package app

import (
	"bufio"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"strings"
	"testing"
	"time"
)

func TestReport(t *testing.T) {
	for _, k := range []string{"KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "MAIL_USER", "MAIL_PASSWORD", "REPORT_TO", "MAIL_SERVER"} {
		t.Setenv(k, "")
	}
	var sent [][]byte
	var to []string
	fail := false
	mux := http.NewServeMux()
	st := newStore()
	reportRoute(mux, st, dailyLimit(st, nil), func(m mailbox, b []byte) error {
		if fail {
			return errors.New("550 a@x.test refused")
		}
		sent, to = append(sent, b), m.to
		return nil
	})
	const good = `{"title":"خطأ في الصوت\r\nBcc: z@x.test","text":"سورة ق\nالآية ٩"}`

	if w := call(t, mux, "POST", "/api/report", good, ""); w.Code != 503 {
		t.Fatalf("with no mailbox: %d", w.Code)
	}
	t.Setenv("MAIL_USER", "from@x.test")
	t.Setenv("MAIL_PASSWORD", "abcd efgh")
	t.Setenv("REPORT_TO", "a@x.test, b@x.test")
	for _, bad := range []string{`{`, `{"title":"","text":"x"}`, `{"title":"x","text":" \n "}`,
		`{"title":"` + strings.Repeat("ا", reportTitleMax+1) + `","text":"x"}`, `{"title":"x","text":"` + strings.Repeat("ا", reportTextMax+1) + `"}`} {
		if w := call(t, mux, "POST", "/api/report", bad, ""); w.Code != 400 {
			t.Fatalf("%.40s: %d", bad, w.Code)
		}
	}
	if w := call(t, mux, "POST", "/api/report", `{"title":"x","text":"y","site":"http://spam"}`, ""); w.Code != 204 || len(sent) != 0 {
		t.Fatalf("a program's report: %d, %d sent", w.Code, len(sent))
	}

	if w := call(t, mux, "POST", "/api/report", good, ""); w.Code != 200 || len(sent) != 1 || strings.Join(to, " ") != "a@x.test b@x.test" {
		t.Fatalf("report: %d, %d sent to %v", w.Code, len(sent), to)
	}
	m, err := mail.ReadMessage(strings.NewReader(string(sent[0])))
	if err != nil {
		t.Fatal(err)
	}
	subject, _ := new(mime.WordDecoder).DecodeHeader(m.Header.Get("Subject"))
	raw, _ := io.ReadAll(base64.NewDecoder(base64.StdEncoding, m.Body))
	if m.Header.Get("Bcc") != "" || subject != "بلاغ: خطأ في الصوت Bcc: z@x.test" || !strings.Contains(string(raw), "سورة ق\nالآية ٩") {
		t.Fatalf("message: %q %q %s", m.Header, subject, raw)
	}

	fail = true
	if w := call(t, mux, "POST", "/api/report", good, ""); w.Code != 502 || strings.Contains(w.Body.String(), "@") {
		t.Fatalf("not sent: %d %s", w.Code, w.Body)
	}
	fail = false
	last := 0
	for range reportsPerDay {
		last = call(t, mux, "POST", "/api/report", good, "").Code
	}
	if last != 429 || len(sent) != reportsPerDay-1 {
		t.Fatalf("limit: %d after %d sent", last, len(sent))
	}
}

// The talk with the mail server itself, against a small one that writes down what it is told.
func TestMailboxSend(t *testing.T) {
	web := httptest.NewTLSServer(nil) // only for its certificate
	defer web.Close()
	ln, err := tls.Listen("tcp", "127.0.0.1:0", web.TLS)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	heard := make(chan []string, 1)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		var got []string
		defer func() { heard <- got }()
		say := func(s string) { io.WriteString(c, s+"\r\n") } //nolint:errcheck // the test fails on what it heard
		say("220 ready")
		in, data := bufio.NewScanner(c), false
		for in.Scan() {
			l := in.Text()
			got = append(got, l)
			switch {
			case data && l != ".":
			case data:
				data = false
				say("250 taken")
			case strings.HasPrefix(l, "EHLO"):
				say("250-here\r\n250 AUTH PLAIN")
			case strings.HasPrefix(l, "AUTH"):
				say("235 ok")
			case l == "DATA":
				data = true
				say("354 go on")
			case l == "QUIT":
				say("221 bye")
				return
			default:
				say("250 ok")
			}
		}
	}()
	roots := x509.NewCertPool()
	roots.AddCert(web.Certificate())
	m := mailbox{server: ln.Addr().String(), user: "from@x.test", password: "p", to: []string{"a@x.test", "b@x.test"}, roots: roots}
	if err := m.send(m.message("عنوان", "نص", time.Now())); err != nil {
		t.Fatal(err)
	}
	talk := strings.Join(<-heard, "\n")
	for _, want := range []string{"MAIL FROM:<from@x.test>", "RCPT TO:<a@x.test>", "RCPT TO:<b@x.test>", "Subject: =?utf-8?b?", "\n.\nQUIT"} {
		if !strings.Contains(talk, want) {
			t.Errorf("%q was not said in:\n%s", want, talk)
		}
	}
}
