// Package server offers the backend on this computer only. Every request needs the token.
package server

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/wesen/proofsheet/backend/escpr"
	"github.com/wesen/proofsheet/backend/mdns"
	"github.com/wesen/proofsheet/backend/printing"
	"github.com/wesen/proofsheet/backend/store"
)

// SpecHeader holds the settings of a page: JSON in base64. The body holds its pixels.
const SpecHeader = "X-Proofsheet-Spec"

type Options struct {
	Token    string
	Port     int
	Version  string
	Printing *printing.Service
	Store    *store.Store // nil: no data folder
	Find     func(context.Context, time.Duration) ([]mdns.Printer, error)
}

func Handler(o Options) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, map[string]any{"version": o.Version, "papers": escpr.Papers()})
	})
	mux.HandleFunc("GET /api/printer/discover", func(w http.ResponseWriter, r *http.Request) {
		found, err := o.Find(r.Context(), 3*time.Second)
		if err != nil {
			problem(w, 502, err)
			return
		}
		answer(w, found)
	})
	mux.HandleFunc("POST /api/printer/state", withURI(func(w http.ResponseWriter, r *http.Request, uri string) {
		ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		s, err := o.Printing.Status(ctx, uri)
		if err != nil {
			problem(w, 502, err)
			return
		}
		answer(w, s)
	}))
	mux.HandleFunc("POST /api/printer/nozzle-check", withURI(func(w http.ResponseWriter, _ *http.Request, uri string) { answer(w, o.Printing.NozzleCheck(uri)) }))
	mux.HandleFunc("POST /api/printer/clean", withURI(func(w http.ResponseWriter, _ *http.Request, uri string) { answer(w, o.Printing.CleanHead(uri)) }))
	if o.Store != nil {
		files(mux, o.Store)
	}
	mux.HandleFunc("POST /api/print/check", func(w http.ResponseWriter, r *http.Request) {
		if _, err := readSpec(r); err != nil {
			problem(w, 400, err)
			return
		}
		answer(w, map[string]bool{"ok": true})
	})
	mux.HandleFunc("POST /api/print", func(w http.ResponseWriter, r *http.Request) {
		spec, err := readSpec(r)
		if err != nil {
			problem(w, 400, err)
			return
		}
		want := 3 * spec.Width * spec.Height
		page := make([]byte, want)
		if _, err := io.ReadFull(r.Body, page); err != nil {
			problem(w, 400, fmt.Errorf("the page is not complete"))
			return
		}
		if n, _ := r.Body.Read(make([]byte, 1)); n > 0 {
			problem(w, 400, fmt.Errorf("the page has too many pixels"))
			return
		}
		answer(w, o.Printing.Print(spec, page))
	})
	return guard(o, mux)
}

// readSpec reads and checks the settings of a page.
func readSpec(r *http.Request) (spec printing.Spec, err error) {
	if err = specFrom(r, &spec); err != nil {
		return spec, err
	}
	return spec, spec.Check()
}

func specFrom(r *http.Request, to any) error {
	b, err := base64.StdEncoding.DecodeString(r.Header.Get(SpecHeader))
	if err != nil {
		return err
	}
	d := json.NewDecoder(strings.NewReader(string(b)))
	d.DisallowUnknownFields()
	return d.Decode(to)
}

// guard: only programs on this computer that know the token. The Host check keeps web pages out.
func guard(o Options, next http.Handler) http.Handler {
	want, host := sha256.Sum256([]byte("Bearer "+o.Token)), fmt.Sprintf("127.0.0.1:%d", o.Port)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := sha256.Sum256([]byte(r.Header.Get("Authorization")))
		if o.Token == "" || r.Host != host || r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
			problem(w, 403, fmt.Errorf("not allowed"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

func withURI(f func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			URI string `json:"uri"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&q); err != nil {
			problem(w, 400, err)
			return
		}
		f(w, r, q.URI)
	}
}
func answer(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}
func problem(w http.ResponseWriter, status int, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
}
