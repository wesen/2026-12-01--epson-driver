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
	"sync"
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
	// What waits at the printer, from everyone.
	mux.HandleFunc("POST /api/printer/jobs", withURI(func(w http.ResponseWriter, r *http.Request, uri string) {
		ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		jobs, err := o.Printing.Jobs(ctx, uri)
		if err != nil {
			problem(w, 502, err)
			return
		}
		answer(w, jobs)
	}))
	mux.HandleFunc("POST /api/printer/cancel-job", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			URI  string `json:"uri"`
			Job  int    `json:"job"`
			Name string `json:"name"`
		}
		if read(w, r, &q) {
			answer(w, o.Printing.CancelJob(q.URI, q.Job, q.Name))
		}
	})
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
		canceled, done := o.Printing.Expect(spec.ID) // before the page is read, so that it can be canceled from the start
		defer done()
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
		s := newLines(w)
		s.last(o.Printing.Print(canceled, spec, page, s.progress))
	})
	mux.HandleFunc("POST /api/print/cancel", func(w http.ResponseWriter, r *http.Request) {
		var q struct {
			ID string `json:"id"`
		}
		if read(w, r, &q) {
			answer(w, map[string]bool{"found": o.Printing.Cancel(q.ID)})
		}
	})
	return guard(o, mux)
}

// lines answers with one JSON value per line: {"progress": …} while something happens, and {"result": …} at the end.
type lines struct {
	mu   sync.Mutex
	w    http.ResponseWriter
	at   time.Time
	step string
	end  bool
}

func newLines(w http.ResponseWriter) *lines {
	w.Header().Set("Content-Type", "application/x-ndjson")
	return &lines{w: w}
}
func (l *lines) write(v any) {
	c := http.NewResponseController(l.w)
	_ = c.SetWriteDeadline(time.Now().Add(5 * time.Second)) // an app that hangs must not stop a print
	_ = json.NewEncoder(l.w).Encode(v)
	_ = c.Flush()
}

// progress may be called from another goroutine, even after the end.
func (l *lines) progress(p printing.Progress) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.end || (p.Step == "send" && l.step == "send" && p.Sent < p.Total && time.Since(l.at) < 100*time.Millisecond) {
		return
	}
	l.at, l.step = time.Now(), p.Step
	l.write(map[string]any{"progress": p})
}
func (l *lines) last(r printing.Result) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.end = true
	l.write(map[string]any{"result": r})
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
		if read(w, r, &q) {
			f(w, r, q.URI)
		}
	}
}

// read a short question. False: it was not understood, and that is answered.
func read(w http.ResponseWriter, r *http.Request, to any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(to); err != nil {
		problem(w, 400, err)
		return false
	}
	return true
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
