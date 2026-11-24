// Vercel serverless function: every /api/* request is rewritten here (see vercel.json) and served
// by the same handler as the local server.
package handler

import (
	"net/http"
	"strings"

	"quraan/backend/app"
)

func Handler(w http.ResponseWriter, r *http.Request) {
	// vercel.json rewrites /api/<path> to /api/index?__path=<path>; restore the original route
	// (if the platform already kept the original URL, __path is absent and nothing changes).
	if p := r.URL.Query().Get("__path"); p != "" {
		q := r.URL.Query()
		q.Del("__path")
		r.URL.Path = "/api/" + strings.TrimPrefix(p, "/")
		r.URL.RawPath = ""
		r.URL.RawQuery = q.Encode()
	}
	app.Handler().ServeHTTP(w, r)
}
