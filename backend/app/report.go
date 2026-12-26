package app

// POST /api/report: what a reader writes on the site's report page, sent by email. The addresses it goes to and the
// mailbox it is sent from are settings of the server (REPORT_TO, MAIL_USER, MAIL_PASSWORD), never in the code or in an
// answer: the repository is public.

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
	"strings"
	"time"
	"unicode"
)

const (
	reportsPerDay    = 10  // from one address
	allReportsPerDay = 200 // from everyone: a flood must not use up the mailbox's own daily limit
	reportTitleMax   = 120
	reportTextMax    = 4000
)

type mailbox struct {
	server, user, password string
	to                     []string
	roots                  *x509.CertPool // the system's own but in tests
}

func newMailbox() (mailbox, error) {
	m := mailbox{
		server:   os.Getenv("MAIL_SERVER"),
		user:     strings.TrimSpace(os.Getenv("MAIL_USER")),
		password: strings.ReplaceAll(os.Getenv("MAIL_PASSWORD"), " ", ""), // Google shows an app password in groups of four
	}
	if m.server == "" {
		m.server = "smtp.gmail.com:465"
	}
	list, err := mail.ParseAddressList(os.Getenv("REPORT_TO"))
	if err != nil || m.user == "" || m.password == "" {
		return m, errors.New("REPORT_TO, MAIL_USER and MAIL_PASSWORD are not all set")
	}
	for _, a := range list {
		m.to = append(m.to, a.Address)
	}
	return m, nil
}

// message is the whole email. The title is a reader's text in a header: it is encoded, so it cannot add headers.
func (m mailbox) message(title, text string, now time.Time) []byte {
	var b bytes.Buffer
	fmt.Fprintf(&b, "From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\n", (&mail.Address{Name: "بلاغات المصحف", Address: m.user}).String(),
		strings.Join(m.to, ", "), mime.BEncoding.Encode("utf-8", "بلاغ: "+title), now.Format(time.RFC1123Z))
	b.WriteString("MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")
	for s := base64.StdEncoding.EncodeToString([]byte(text)); s != ""; {
		n := min(76, len(s))
		b.WriteString(s[:n] + "\r\n")
		s = s[n:]
	}
	return b.Bytes()
}

func (m mailbox) send(msg []byte) error {
	host, _, err := net.SplitHostPort(m.server)
	if err != nil {
		return err
	}
	conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 5 * time.Second}, "tcp", m.server, &tls.Config{ServerName: host, RootCAs: m.roots})
	if err != nil {
		return err
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(8 * time.Second)) //nolint:errcheck // the calls below fail by themselves
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	if err := c.Auth(smtp.PlainAuth("", m.user, m.password, host)); err != nil {
		return err
	}
	if err := c.Mail(m.user); err != nil {
		return err
	}
	for _, to := range m.to {
		if err := c.Rcpt(to); err != nil {
			return err
		}
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(msg); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	c.Quit() //nolint:errcheck // it has been taken already
	return nil
}

// tidy drops what is not text (new lines stay when lines is set) and the space around it.
func tidy(s string, lines bool) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		switch {
		case r == '\n' && lines:
			return r
		case r == '\n' || r == '\t':
			return ' '
		case unicode.IsControl(r):
			return -1
		}
		return r
	}, s))
}

// reportRoute: may says whether one address may do a thing once more today; send is the mailbox's own but in tests.
func reportRoute(mux *http.ServeMux, st store, may func(what string, r *http.Request, limit int) (bool, error), send func(mailbox, []byte) error) {
	mux.HandleFunc("POST /api/report", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		var p struct {
			Title string `json:"title"`
			Text  string `json:"text"`
			Site  string `json:"site"` // a field no reader sees: only a program fills it in
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10)).Decode(&p) != nil {
			http.Error(w, "bad report", 400)
			return
		}
		title, text := tidy(p.Title, false), tidy(p.Text, true)
		if title == "" || text == "" || len([]rune(title)) > reportTitleMax || len([]rune(text)) > reportTextMax {
			http.Error(w, "bad report", 400)
			return
		}
		if p.Site != "" {
			w.WriteHeader(204) // it need not know
			return
		}
		m, err := newMailbox()
		if err != nil {
			log.Print("report: ", err)
			http.Error(w, "reports are not set up", 503)
			return
		}
		ok, err := may("report", r, reportsPerDay)
		if err == nil && ok {
			k := "report:d:" + day(time.Now())
			var res []any
			if res, err = st.do([]any{"INCR", k}, []any{"EXPIRE", k, 2 * 24 * 3600}); err == nil {
				ok = toInt(res[0]) <= allReportsPerDay
			}
		}
		if err != nil {
			http.Error(w, "store", 503)
			return
		}
		if !ok {
			http.Error(w, "too many reports today", 429)
			return
		}
		ua := []rune(tidy(r.UserAgent(), false))
		body := title + "\n\n" + text + "\n\n---\n" + string(ua[:min(len(ua), 400)]) + "\n"
		if err := send(m, m.message(title, body, time.Now())); err != nil {
			log.Print("report: ", err) // the server's own words may hold an address: not for the reader
			http.Error(w, "not sent", 502)
			return
		}
		io.WriteString(w, "{}") //nolint:errcheck // sent already
	})
}
