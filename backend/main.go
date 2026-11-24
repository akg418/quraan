// Local development server: serves the API on :8787 (or $PORT). Vercel uses api/index.go instead.
package main

import (
	"log"
	"net/http"
	"os"

	"quraan/backend/app"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8787"
	}
	p, s := app.Stats()
	log.Printf("quraan api on :%s (%d pages, %d surahs)", port, p, s)
	log.Fatal(http.ListenAndServe(":"+port, app.Handler()))
}
