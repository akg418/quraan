// The API inside the Android app, for use without internet: listens on a free loopback port, prints it
// on the first line of stdout, and exits when the app closes its stdin (so it never outlives the app).
package main

import (
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"

	"quraan/backend/app"
)

func main() {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(ln.Addr().(*net.TCPAddr).Port)
	go func() { io.Copy(io.Discard, os.Stdin); os.Exit(0) }()
	app.Stats() // load the data now, before the first request
	log.Fatal(http.Serve(ln, app.Handler()))
}
