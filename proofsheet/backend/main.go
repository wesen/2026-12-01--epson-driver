// proofsheet-backend keeps the data of the Proofsheet app and prints for it.
//
//	proofsheet-backend serve [data folder]
//	                              first line on stdin: the token. First line on stdout: {"port":…}.
//	                              Stops when stdin is closed, after finishing a job that is being sent.
//	proofsheet-backend version
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/wesen/proofsheet/backend/mdns"
	"github.com/wesen/proofsheet/backend/printing"
	"github.com/wesen/proofsheet/backend/server"
	"github.com/wesen/proofsheet/backend/store"
)

var version = "0.1.0"

func main() {
	if len(os.Args) == 2 && os.Args[1] == "version" {
		fmt.Println(version)
		return
	}
	if len(os.Args) < 2 || len(os.Args) > 3 || os.Args[1] != "serve" {
		fmt.Fprintln(os.Stderr, "usage: proofsheet-backend serve [data folder] | version")
		os.Exit(2)
	}
	var data *store.Store
	var err error
	if len(os.Args) == 3 {
		data, err = store.Open(os.Args[2])
	}
	if err == nil {
		err = serve(os.Stdin, os.Stdout, data)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "proofsheet-backend:", err)
		os.Exit(1)
	}
}

func serve(in io.Reader, out io.Writer, data *store.Store) error {
	signal.Ignore(os.Interrupt, syscall.SIGHUP) // the app closes stdin instead, so that a job can be finished
	if a, err := netip.ParseAddrPort(os.Getenv("PROOFSHEET_MDNS")); err == nil && a.Addr().IsLoopback() {
		mdns.Group = net.UDPAddrFromAddrPort(a) // tests use a fake network
	}
	r := bufio.NewReader(in)
	line, err := r.ReadString('\n')
	token := strings.TrimSpace(line)
	if err != nil || len(token) < 32 {
		return fmt.Errorf("the first line of input must be a token of at least 32 characters")
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	port, p := l.Addr().(*net.TCPAddr).Port, printing.New(mdns.Dial)
	srv := &http.Server{Handler: server.Handler(server.Options{Token: token, Port: port, Version: version, Printing: p, Store: data, Find: mdns.Find}), ReadHeaderTimeout: 5 * time.Second, MaxHeaderBytes: 1 << 16}
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		_, _ = io.Copy(io.Discard, r) // until the app ends
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx) // lets a save finish
	}()
	if err := json.NewEncoder(out).Encode(map[string]int{"port": port}); err != nil {
		return err
	}
	if err := srv.Serve(l); err != http.ErrServerClosed {
		return err
	}
	<-stopped
	p.Wait()
	return nil
}
