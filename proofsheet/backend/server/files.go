package server

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/wesen/proofsheet/backend/pages"
	"github.com/wesen/proofsheet/backend/queue"
	"github.com/wesen/proofsheet/backend/store"
)

// sRGB is made by makeSrgb in src/shared/icc/make.ts. A test checks that they are equal.
//
//go:embed srgb.icc
var sRGB []byte

// pageSpec of a page that goes into a file or a print queue.
type pageSpec struct {
	Width  int    `json:"width"`
	Height int    `json:"height"`
	PPI    int    `json:"ppi"`
	Title  string `json:"title"`
	Embed  string `json:"embed"` // "", "sRGB" or the id of a profile
	Path   string `json:"path"`
	Format string `json:"format"` // tiff, pdf
	queue.Spec
}

func (p pageSpec) check(toQueue bool) error {
	if p.Width < 1 || p.Height < 1 || p.Width > 40000 || p.Height > 40000 || p.PPI < 72 || p.PPI > 1440 {
		return errors.New("the page has a size that is not possible")
	}
	if toQueue {
		_, err := p.Args("x", p.Title)
		return err
	}
	if !filepath.IsAbs(p.Path) || (p.Format != "tiff" && p.Format != "pdf") {
		return errors.New("expected a full path, and tiff or pdf")
	}
	return nil
}

func (p pageSpec) info(s *store.Store) (pages.Info, error) {
	out := pages.Info{Width: p.Width, Height: p.Height, PPI: p.PPI, Title: p.Title}
	if p.Embed == "sRGB" {
		out.ICC = sRGB
	} else if p.Embed != "" {
		b, err := s.Profile(p.Embed)
		if err == nil && b == nil {
			err = errors.New("the color profile to embed is gone")
		}
		if err != nil {
			return out, err
		}
		out.ICC = b
	}
	return out, nil
}

// write the page to a file. The file appears when it is complete; an older one stays until then.
func (p pageSpec) write(s *store.Store, pixels io.Reader) (err error) {
	info, err := p.info(s)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(filepath.Join(filepath.Dir(p.Path), fmt.Sprintf(".%s.%d.partial", filepath.Base(p.Path), os.Getpid())), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o666)
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if p.Format == "pdf" {
		err = pages.PDF(f, info, pixels)
	} else {
		err = pages.TIFF(f, info, pixels)
	}
	if err == nil {
		if n, _ := pixels.Read(make([]byte, 1)); n > 0 {
			err = errors.New("the page has too many pixels")
		}
	}
	if err = errors.Join(err, f.Sync(), f.Close()); err != nil {
		return err
	}
	return os.Rename(f.Name(), p.Path)
}

func readPageSpec(r *http.Request, toQueue bool) (p pageSpec, err error) {
	if err = specFrom(r, &p); err == nil {
		err = p.check(toQueue)
	}
	return
}

func bytesAnswer(w http.ResponseWriter, b []byte, err error) {
	switch {
	case err != nil:
		problem(w, 400, err)
	case b == nil:
		problem(w, 404, errors.New("not there"))
	default:
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.Itoa(len(b)))
		_, _ = w.Write(b)
	}
}
func done(w http.ResponseWriter, err error) {
	if err != nil {
		problem(w, 400, err)
		return
	}
	answer(w, map[string]bool{"ok": true})
}
func body(w http.ResponseWriter, r *http.Request, limit int64) ([]byte, error) {
	return io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
}

type asked struct {
	Path  string   `json:"path"`
	Paths []string `json:"paths"`
}

// withAsked reads a small JSON question.
func withAsked(f func(http.ResponseWriter, *http.Request, asked)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var q asked
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<20)).Decode(&q); err != nil {
			problem(w, 400, err)
			return
		}
		f(w, r, q)
	}
}

func files(mux *http.ServeMux, s *store.Store) {
	mux.HandleFunc("GET /api/workspace", func(w http.ResponseWriter, r *http.Request) {
		l, err := s.Load(r.URL.Query().Get("name"))
		if err != nil {
			problem(w, 500, err)
			return
		}
		answer(w, l)
	})
	mux.HandleFunc("PUT /api/workspace", func(w http.ResponseWriter, r *http.Request) {
		b, err := body(w, r, 1<<30)
		if err == nil {
			err = s.Save(r.URL.Query().Get("name"), b)
		}
		done(w, err)
	})
	mux.HandleFunc("GET /api/workspace/current", func(w http.ResponseWriter, _ *http.Request) { answer(w, map[string]string{"name": s.Current()}) })
	mux.HandleFunc("PUT /api/workspace/current", func(w http.ResponseWriter, r *http.Request) { done(w, s.SetCurrent(r.URL.Query().Get("name"))) })

	mux.HandleFunc("POST /api/photos", withAsked(func(w http.ResponseWriter, _ *http.Request, q asked) { answer(w, store.Photos(q.Paths)) }))
	mux.HandleFunc("POST /api/photos/pasted", func(w http.ResponseWriter, r *http.Request) {
		b, err := body(w, r, 1<<30+1)
		if err != nil {
			problem(w, 400, err)
			return
		}
		f, err := s.SavePasted(b, time.Now())
		if err != nil {
			problem(w, 400, err)
			return
		}
		answer(w, f)
	})
	mux.HandleFunc("POST /api/photos/exist", withAsked(func(w http.ResponseWriter, _ *http.Request, q asked) { answer(w, store.Exist(q.Paths)) }))
	mux.HandleFunc("POST /api/photos/read", withAsked(func(w http.ResponseWriter, _ *http.Request, q asked) {
		f, size, err := store.OpenPhoto(q.Path)
		if err != nil {
			problem(w, 400, err)
			return
		}
		defer f.Close()
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
		_, _ = io.CopyN(w, f, size)
	}))
	mux.HandleFunc("GET /api/thumb", func(w http.ResponseWriter, r *http.Request) {
		b, err := s.Thumb(r.URL.Query().Get("key"))
		bytesAnswer(w, b, err)
	})
	mux.HandleFunc("PUT /api/thumb", func(w http.ResponseWriter, r *http.Request) {
		b, err := body(w, r, 1<<22)
		if err == nil {
			err = s.SetThumb(r.URL.Query().Get("key"), b)
		}
		done(w, err)
	})

	mux.HandleFunc("GET /api/profiles", func(w http.ResponseWriter, _ *http.Request) { answer(w, s.InstalledProfiles()) })
	mux.HandleFunc("GET /api/profile", func(w http.ResponseWriter, r *http.Request) {
		b, err := s.Profile(r.URL.Query().Get("id"))
		bytesAnswer(w, b, err)
	})
	mux.HandleFunc("PUT /api/profile", func(w http.ResponseWriter, r *http.Request) {
		b, err := body(w, r, store.MaxProfile)
		var id string
		if err == nil {
			id, err = s.AddProfile(b)
		}
		if err != nil {
			problem(w, 400, err)
			return
		}
		answer(w, map[string]string{"id": id})
	})
	mux.HandleFunc("POST /api/profile/import", withAsked(func(w http.ResponseWriter, r *http.Request, q asked) {
		p, err := s.ImportProfile(q.Path, r.URL.Query().Has("listed"))
		if err != nil {
			problem(w, 400, err)
			return
		}
		answer(w, p)
	}))

	mux.HandleFunc("GET /api/queues", func(w http.ResponseWriter, r *http.Request) { answer(w, queue.List(r.Context())) })
	for path, toQueue := range map[string]bool{"file": false, "queue": true} {
		mux.HandleFunc("POST /api/"+path+"/check", func(w http.ResponseWriter, r *http.Request) {
			p, err := readPageSpec(r, toQueue)
			if err == nil {
				_, err = p.info(s)
			}
			done(w, err)
		})
	}
	mux.HandleFunc("POST /api/file", func(w http.ResponseWriter, r *http.Request) {
		p, err := readPageSpec(r, false)
		if err == nil {
			err = p.write(s, r.Body)
		}
		if err != nil {
			_, _ = io.Copy(io.Discard, r.Body) // or the sender may miss the answer
			problem(w, 400, err)
			return
		}
		answer(w, map[string]string{"state": "done", "message": "Saved " + p.Path, "details": p.Path})
	})
	mux.HandleFunc("POST /api/queue", func(w http.ResponseWriter, r *http.Request) {
		p, err := readPageSpec(r, true)
		var dir string
		if err == nil {
			dir, err = os.MkdirTemp("", "proofsheet-")
		}
		if err == nil {
			defer os.RemoveAll(dir)
			p.Path, p.Format = filepath.Join(dir, "page.pdf"), "pdf"
			err = p.write(s, r.Body)
		}
		if err != nil {
			_, _ = io.Copy(io.Discard, r.Body)
			problem(w, 400, err)
			return
		}
		answer(w, queue.Print(r.Context(), p.Spec, p.Path, p.Title))
	})
}
